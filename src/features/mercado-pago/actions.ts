'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'

import { errosDeValidacao, falha, sucesso, traduzirErro, type EstadoAcao } from '@/lib/acoes'
import { exigirAdmin, exigirEquipe } from '@/lib/auth'
import { envServidor } from '@/lib/env.server'
import { urlDaRequisicao } from '@/lib/url'
import { checkbox, formParaObjeto } from '@/lib/validacao'

import { conferirPublicKey, consultarConta } from './api'

const opcional = (max: number, mensagem: string) =>
  z.preprocess((v) => (typeof v === 'string' && v.trim() ? v.trim() : null), z.string().max(max, mensagem).nullable())

const esquemaConexao = z.object({
  // Vazio mantém o token já salvo (para só trocar a assinatura do webhook).
  token: opcional(300, 'Token grande demais — confira o que foi copiado.').refine(
    (v) => v === null || /^APP_USR-[\w-]+$/.test(v),
    'Use o Access Token de PRODUÇÃO (começa com APP_USR-). O de teste (TEST-) não recebe PIX de verdade.',
  ),
  segredo_webhook: opcional(200, 'Assinatura grande demais — confira o que foi copiado.'),
})

/** Public Key: "APP_USR-" + identificador curto. O Access Token (secreto) é bem mais comprido. */
const PUBLIC_KEY = /^APP_USR-[0-9a-z-]{20,48}$/i
const PARECE_ACCESS_TOKEN = /^APP_USR-\d{10,}-\d{6}-/

const esquemaCartao = z.object({
  public_key: opcional(300, 'Texto grande demais — confira o que foi copiado.')
    .refine((v) => v === null || !PARECE_ACCESS_TOKEN.test(v), 'Isso é o Access Token (secreto). Cole aqui a Public Key, que fica logo acima dele no Mercado Pago.')
    .refine((v) => v === null || PUBLIC_KEY.test(v), 'Use a Public Key de PRODUÇÃO (começa com APP_USR-).'),
  cartao_ativo: checkbox,
  cartao_parcelas_max: z.coerce.number('Escolha o máximo de parcelas.').int().min(1, 'No mínimo 1 parcela.').max(18, 'No máximo 18 parcelas.'),
  cartao_acrescimo: z.preprocess(
    (v) => (typeof v === 'string' ? v.replace('%', '').replace(',', '.').trim() || '0' : v),
    z.coerce.number('Informe o acréscimo em % (ex.: 4,5).').min(0, 'O acréscimo não pode ser negativo.').max(20, 'O acréscimo vai até 20%.'),
  ),
})

function atualizarTela() {
  revalidatePath('/configuracoes', 'layout')
}

/** Liga/desliga o cartão de crédito no link e guarda as regras (parcelas e acréscimo). */
export async function salvarCartaoMercadoPago(_: EstadoAcao, formData: FormData): Promise<EstadoAcao> {
  const { supabase } = await exigirAdmin()
  const dados = esquemaCartao.safeParse(formParaObjeto(formData))
  if (!dados.success) return errosDeValidacao(dados.error)
  const { public_key, cartao_ativo, cartao_parcelas_max, cartao_acrescimo } = dados.data
  if (cartao_ativo && !public_key) return falha('Cole a Public Key de produção para ligar o cartão.')

  // A mesma consulta que o formulário do cartão faz: chave errada não chega ao link do cliente.
  if (public_key && (await conferirPublicKey(public_key)) === false) {
    return falha('O Mercado Pago não reconheceu essa Public Key. Copie de novo em Suas integrações › Credenciais de produção.')
  }

  const { error } = await supabase.rpc('salvar_cartao_mercado_pago', {
    p_public_key: public_key ?? '',
    p_ativo: cartao_ativo,
    p_parcelas_max: cartao_parcelas_max,
    p_acrescimo: cartao_acrescimo,
  })
  if (error) return falha(traduzirErro(error))
  atualizarTela()
  revalidatePath('/p/[slug]', 'page')
  revalidatePath('/pagar/[id]', 'page')
  return sucesso(
    cartao_ativo
      ? `Cartão de crédito ligado: o link oferece PIX ou cartão em até ${cartao_parcelas_max}x${cartao_acrescimo > 0 ? `, com ${String(cartao_acrescimo).replace('.', ',')}% de acréscimo no cartão` : ''}.`
      : 'Cartão de crédito desligado: o link mostra só o PIX.',
  )
}

export async function salvarConexaoMercadoPago(_: EstadoAcao, formData: FormData): Promise<EstadoAcao> {
  const { supabase } = await exigirAdmin()
  const dados = esquemaConexao.safeParse(formParaObjeto(formData))
  if (!dados.success) return errosDeValidacao(dados.error)
  const { token, segredo_webhook } = dados.data

  // O token novo é conferido no Mercado Pago antes de ir para o Vault.
  let conta: Awaited<ReturnType<typeof consultarConta>> | null = null
  if (token) {
    try {
      conta = await consultarConta(token)
    } catch (e) {
      return falha(e instanceof Error ? e.message : 'Não foi possível conferir o token no Mercado Pago.')
    }
  }

  const { error } = await supabase.rpc('salvar_conexao_mercado_pago', {
    p_token: token ?? '',
    p_conta: conta ? { id: conta.id, nome: conta.nome, email: conta.email } : {},
    p_segredo_webhook: segredo_webhook ?? '',
  })
  if (error) return falha(traduzirErro(error))
  atualizarTela()
  revalidatePath('/p/[slug]', 'page')
  return sucesso(conta ? `Mercado Pago conectado: conta ${conta.nome ?? conta.id}. O link da pré-venda já mostra o PIX automático.` : 'Dados salvos.')
}

export async function testarConexaoMercadoPago(): Promise<EstadoAcao> {
  await exigirEquipe()
  if (!envServidor.cronSecret) return falha('Configure CRON_SECRET na Vercel para testar a conexão.')
  try {
    const resposta = await fetch(`${await urlDaRequisicao()}/api/cron/mercado-pago`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${envServidor.cronSecret}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ acao: 'verificar' }),
      cache: 'no-store',
    })
    const corpo = (await resposta.json().catch(() => null)) as { ok?: boolean; mensagem?: string } | null
    atualizarTela()
    if (!corpo?.ok) return falha(corpo?.mensagem ?? `A rotina recusou o pedido (HTTP ${resposta.status}).`)
    return sucesso(corpo.mensagem)
  } catch (e) {
    console.error('[mercado-pago] testar conexão', e)
    return falha('Não foi possível falar com a rotina do Mercado Pago. Tente de novo em instantes.')
  }
}

export async function desconectarMercadoPago(): Promise<EstadoAcao> {
  const { supabase } = await exigirAdmin()
  const { error } = await supabase.rpc('desconectar_mercado_pago')
  if (error) return falha(traduzirErro(error))
  atualizarTela()
  revalidatePath('/p/[slug]', 'page')
  return sucesso('Mercado Pago desconectado. O link volta a mostrar a chave PIX e o envio do comprovante.')
}
