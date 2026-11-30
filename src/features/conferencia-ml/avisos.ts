import 'server-only'

import { conversaDoNumero, enviarTextoDeSistema, ErroUazapi, uazapiConfigurada } from '@/features/atendimento/uazapi'
import type { createAdminClient } from '@/lib/supabase/admin'

import { fecharVenda, mensagemDePrejuizo, passaDaTolerancia, type VendaApurada, type VendaConferida } from './calculo'

/**
 * Avisos de prejuízo no WhatsApp. Quem manda é o WhatsApp da loja (uazapi), direto pelo CRM,
 * como mensagem de sistema (fica fora do Atendimento). Cada venda avisa uma vez cada número
 * (função registrar_avisos_prejuizo); o que falhar é tentado de novo pela rotina. Prejuízo de
 * centavos não avisa: só o que passar da tolerância (ml_conferencia.aviso_tolerancia).
 */

type Admin = ReturnType<typeof createAdminClient>

type Aviso = { id: string; numero: string; mensagem: string; tentativas: number }

const MAX_TENTATIVAS = 5
const JANELA_REENVIO_MS = 48 * 3600_000

export const linkDaVenda = (site: string, id: number | string) => `${site}/mercado-livre/${id}`

/** Manda um aviso e grava o resultado. Número sem WhatsApp não é tentado de novo. */
export async function enviarAviso(supabase: Admin, aviso: Aviso): Promise<{ ok: boolean; erro?: string }> {
  const falhar = async (erro: string, definitivo: boolean) => {
    const tentativas = aviso.tentativas + 1
    await supabase
      .from('ml_avisos_prejuizo')
      .update({ tentativas, erro: erro.slice(0, 500), status: definitivo || tentativas >= MAX_TENTATIVAS ? 'falhou' : 'pendente' })
      .eq('id', aviso.id)
    return { ok: false, erro }
  }
  if (!uazapiConfigurada()) return falhar('O WhatsApp da loja não está configurado (UAZAPI_URL e UAZAPI_TOKEN na Vercel).', false)
  try {
    const conversa = await conversaDoNumero(aviso.numero)
    if (!conversa) return falhar('Este número não tem WhatsApp. Confira em Mercado Livre › Ajustes.', true)
    await enviarTextoDeSistema(conversa, aviso.mensagem, aviso.id)
    await supabase
      .from('ml_avisos_prejuizo')
      .update({ status: 'enviado', enviado_em: new Date().toISOString(), tentativas: aviso.tentativas + 1, erro: null })
      .eq('id', aviso.id)
    return { ok: true }
  } catch (erro) {
    const texto = erro instanceof ErroUazapi || erro instanceof Error ? erro.message : 'Falha ao enviar pelo WhatsApp.'
    console.error('[conferencia-ml] aviso de prejuízo', aviso.numero, texto)
    return falhar(texto, false)
  }
}

/**
 * Venda (ou produto dela) com prejuízo acima da tolerância: cria os avisos — se ainda não avisou
 * e a venda é de depois de ligar a conferência — e manda na hora. Devolve quantos avisos nasceram.
 */
export async function avisarPrejuizo(supabase: Admin, venda: VendaConferida, site: string, tolerancia: number): Promise<number> {
  if (!passaDaTolerancia(venda, tolerancia)) return 0
  const { data, error } = await supabase.rpc('registrar_avisos_prejuizo', {
    p_venda_id: venda.id,
    p_mensagem: mensagemDePrejuizo(venda, linkDaVenda(site, venda.id)),
  })
  if (error) {
    console.error('[conferencia-ml] registrar aviso', venda.id, error.message)
    return 0
  }
  for (const aviso of data ?? []) await enviarAviso(supabase, aviso)
  return data?.length ?? 0
}

/** Rotina: tenta de novo os avisos que não saíram (até 5 vezes, por 48 horas). */
export async function processarAvisosPendentes(supabase: Admin): Promise<number> {
  const { data } = await supabase
    .from('ml_avisos_prejuizo')
    .select('id, numero, mensagem, tentativas')
    .eq('status', 'pendente')
    .lt('tentativas', MAX_TENTATIVAS)
    .gte('criado_em', new Date(Date.now() - JANELA_REENVIO_MS).toISOString())
    .order('criado_em')
    .limit(20)
  let enviados = 0
  for (const aviso of data ?? []) if ((await enviarAviso(supabase, aviso)).ok) enviados++
  return enviados
}

/** Venda de exemplo para a mensagem de teste (uma cerveja barata com frete caro). */
function vendaDeExemplo(): VendaConferida {
  const apurada: VendaApurada = {
    id: 2000000000000000,
    pack_id: null,
    pedidos: [2000000000000000],
    vendida_em: new Date().toISOString(),
    comprador: 'COMPRADOR_EXEMPLO',
    status: 'paga',
    unidades: 1,
    valor_produtos: 26.9,
    frete_comprador: 0,
    pago_comprador: 26.9,
    tarifas: 3.77,
    frete_total: 18.44,
    frete_loja: 18.44,
    frete_descontado: false,
    outros_ajustes: 0,
    reembolsado: 0,
    liquido_ml: 23.13,
    liquido: 4.69,
    liberacao_em: null,
    liberado: false,
    valores_finais: false,
    logistica: 'xd_drop_off',
    envio_id: null,
    envio_status: 'ready_to_ship',
    cobrancas: [],
    revisar: null,
    atualizada_ml_em: null,
    itens: [
      {
        pedido_id: 2000000000000000,
        linha: 0,
        item_id: 'MLB0000000000',
        titulo: 'Cerveja de exemplo 310ml',
        sku: '000',
        tipo_anuncio: 'gold_special',
        quantidade: 1,
        preco_unitario: 26.9,
        valor: 26.9,
        tarifa: 3.77,
        cancelado: false,
      },
    ],
  }
  return fecharVenda(apurada, () => ({ olist_id: null, custo_unitario: 9.5, custo_origem: 'preco_custo' }), {
    impostoPercentual: 0,
    custoExtraVenda: 0,
    custoFlex: 0,
  })
}

/** Botão de teste: manda uma mensagem de exemplo, marcada como TESTE, para os números dos avisos. */
export async function enviarAvisoDeTeste(
  supabase: Admin,
  perfilId: string,
  site: string,
): Promise<{ enviados: string[]; falhas: Array<{ numero: string; erro: string }> }> {
  const { data: config } = await supabase.from('ml_conferencia').select('aviso_numeros').eq('id', 1).maybeSingle()
  const numeros = config?.aviso_numeros ?? []
  const mensagem = mensagemDePrejuizo(vendaDeExemplo(), `${site}/mercado-livre`, { teste: true })
  const enviados: string[] = []
  const falhas: Array<{ numero: string; erro: string }> = []
  for (const numero of numeros) {
    const { data: aviso, error } = await supabase
      .from('ml_avisos_prejuizo')
      .insert({ numero, mensagem, teste: true, criado_por: perfilId })
      .select('id, numero, mensagem, tentativas')
      .single()
    if (error || !aviso) {
      falhas.push({ numero, erro: error?.message ?? 'Não foi possível registrar o teste.' })
      continue
    }
    // Teste não entra na fila de reenvio: o que falhar fica como falha.
    const resultado = await enviarAviso(supabase, { ...aviso, tentativas: MAX_TENTATIVAS - 1 })
    if (resultado.ok) enviados.push(numero)
    else falhas.push({ numero, erro: resultado.erro ?? 'Falha ao enviar.' })
  }
  return { enviados, falhas }
}
