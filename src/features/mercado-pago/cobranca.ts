import 'server-only'

import type { SupabaseClient } from '@supabase/supabase-js'

import { envServidor } from '@/lib/env.server'
import type { Database } from '@/types/database.types'

import {
  cancelarOrder,
  consultarConta,
  consultarOrder,
  consultarParcelas,
  criarOrderCartao,
  criarOrderPix,
  ErroMercadoPago,
  mensagemDaRecusa,
  type OrderMercadoPago,
} from './api'
import { taxaDaLojaSemJuros, totalCobrindoTaxa } from './taxas'

/**
 * PIX e cartão de crédito dos pedidos pelo Mercado Pago. Roda SÓ com a chave secreta do
 * Supabase (link público, webhook e rotina): o Access Token sai do Vault só aqui.
 */

type Banco = SupabaseClient<Database>

/** O que o link do cliente precisa para pagar (nunca leva dados de outros pedidos). */
export type SituacaoPix =
  | { situacao: 'sem_integracao' }
  | { situacao: 'pago' | 'cancelado' | 'aguardando_frete'; numero: number; pago: number; total: number }
  | {
      situacao: 'pendente'
      numero: number
      pago: number
      total: number
      valor: number
      copiaECola: string
      qrCodeBase64: string | null
      expiraEm: string | null
    }
  | { situacao: 'erro'; mensagem: string }

type Preparo = {
  situacao: 'pago' | 'cancelado' | 'aguardando_frete' | 'pendente' | 'criar'
  pedido_id: string
  numero: number
  total: number
  pago: number
  devido: number
  cliente_nome: string | null
  cliente_email: string | null
  pre_venda_titulo: string | null
  cobranca?: {
    id: string
    valor: number
    expira_em: string | null
    copia_e_cola: string | null
    qr_code_base64: string | null
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Validade do PIX: o padrão do Mercado Pago para orders PIX (24 h). */
const VALIDADE_MINUTOS = 24 * 60
/** Intervalo mínimo entre duas conferências diretas no Mercado Pago para a mesma cobrança. */
const CONSULTA_MINIMA_MS = 8_000

export async function credenciais(db: Banco): Promise<{ token: string; segredoWebhook: string | null } | null> {
  // Modo de teste (só fora de produção): credenciais de TESTE da aplicação, nada é cobrado de verdade.
  const teste = envServidor.mercadoPagoTeste
  if (teste) return { token: teste.accessToken, segredoWebhook: null }
  const { data } = await db.rpc('credenciais_mercado_pago')
  const linha = data?.[0]
  return linha?.access_token ? { token: linha.access_token, segredoWebhook: linha.segredo_webhook || null } : null
}

export async function mercadoPagoConectado(db: Banco): Promise<boolean> {
  const { data } = await db.from('integracao_mercado_pago').select('conta_id').eq('id', 1).maybeSingle()
  return Boolean(data?.conta_id)
}

const emailValido = (email: string | null | undefined) => {
  const limpo = email?.trim()
  return limpo && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(limpo) ? limpo : null
}

/** Endereço próprio por pedido, no domínio do CRM (o Mercado Pago exige um e-mail do pagador). */
function emailDoPedido(numero: number, site: string): string {
  const dominio = new URL(site).hostname.replace(/^www\./, '')
  return `pedido${numero}@${dominio.includes('.') ? dominio : 'prometheuscrm.com.br'}`
}

function emailDoPagador(preparo: Pick<Preparo, 'cliente_email' | 'numero'>, site: string): string {
  return emailValido(preparo.cliente_email) ?? emailDoPedido(preparo.numero, site)
}

function respostaDoPreparo(p: Preparo): SituacaoPix {
  const base = { numero: Number(p.numero), pago: Number(p.pago), total: Number(p.total) }
  if (p.situacao === 'pendente' && p.cobranca?.copia_e_cola) {
    return {
      situacao: 'pendente',
      ...base,
      valor: Number(p.cobranca.valor),
      copiaECola: p.cobranca.copia_e_cola,
      qrCodeBase64: p.cobranca.qr_code_base64,
      expiraEm: p.cobranca.expira_em,
    }
  }
  if (p.situacao === 'pago' || p.situacao === 'cancelado' || p.situacao === 'aguardando_frete') return { situacao: p.situacao, ...base }
  return { situacao: 'erro', mensagem: 'Não foi possível gerar o PIX agora.' }
}

/**
 * PIX do que falta pagar no pedido: reaproveita um ainda válido ou cria no Mercado Pago.
 * `site` monta a URL do webhook (domínio por onde o cliente abriu o link).
 */
export async function obterPixDoPedido(db: Banco, pedidoId: string, site: string): Promise<SituacaoPix> {
  const acesso = await credenciais(db)
  if (!acesso) return { situacao: 'sem_integracao' }

  const { data, error } = await db.rpc('preparar_cobranca_pix', { p_pedido_id: pedidoId, p_validade_minutos: VALIDADE_MINUTOS })
  if (error || !data) {
    console.error('[mercado-pago] preparar cobrança', error)
    return { situacao: 'erro', mensagem: 'Pedido não encontrado.' }
  }
  const preparo = data as unknown as Preparo
  if (preparo.situacao !== 'criar' || !preparo.cobranca) return respostaDoPreparo(preparo)

  const cobranca = preparo.cobranca
  try {
    // Avisos de pagamento chegam pelo webhook configurado no painel (tópico Order); a tela e a rotina também conferem.
    const pagamento = await criarOrderPix(acesso.token, {
      cobrancaId: cobranca.id,
      valor: Number(cobranca.valor),
      email: emailDoPagador(preparo, site),
    })
    if (!pagamento.copiaECola) throw new ErroMercadoPago('O Mercado Pago não devolveu o código PIX.', 502)

    await db.rpc('concluir_cobranca_pix', {
      p_cobranca_id: cobranca.id,
      p_dados: {
        mp_pagamento_id: pagamento.id,
        copia_e_cola: pagamento.copiaECola,
        qr_code_base64: pagamento.qrCodeBase64,
        link_mp: pagamento.linkMp,
      },
    })
    return {
      situacao: 'pendente',
      numero: Number(preparo.numero),
      pago: Number(preparo.pago),
      total: Number(preparo.total),
      valor: Number(cobranca.valor),
      copiaECola: pagamento.copiaECola,
      qrCodeBase64: pagamento.qrCodeBase64,
      expiraEm: cobranca.expira_em,
    }
  } catch (e) {
    const mensagem = e instanceof Error ? e.message : 'erro'
    console.error('[mercado-pago] criar PIX', mensagem)
    await db.rpc('concluir_cobranca_pix', { p_cobranca_id: cobranca.id, p_dados: { erro: mensagem } })
    if (e instanceof ErroMercadoPago && e.status === 401) {
      await db.from('integracao_mercado_pago').update({ ultimo_erro: mensagem }).eq('id', 1)
    }
    return { situacao: 'erro', mensagem: 'Não foi possível gerar o PIX agora.' }
  }
}

// -----------------------------------------------------------------------------
// Cartão de crédito
// -----------------------------------------------------------------------------

/** Regras do cartão no link. `teste` = credenciais de teste (.env.local): nada é cobrado de verdade. */
export type ConfigCartao = { publicKey: string; parcelasMax: number; acrescimo: number; teste: boolean }

/** O link oferece cartão? Só com o Mercado Pago conectado, a Public Key salva e o cartão ligado. */
export async function configCartao(db: Banco): Promise<ConfigCartao | null> {
  const { data, error } = await db
    .from('integracao_mercado_pago')
    .select('conta_id, public_key, cartao_ativo, cartao_parcelas_max, cartao_acrescimo')
    .eq('id', 1)
    .maybeSingle()
  // Banco ainda sem as colunas do cartão (migration não aplicada): o link segue só com PIX.
  if (error || !data?.conta_id) return null
  const regras = { parcelasMax: data.cartao_parcelas_max, acrescimo: Number(data.cartao_acrescimo) }
  const teste = envServidor.mercadoPagoTeste
  if (teste) return { ...regras, publicKey: teste.publicKey, teste: true }
  return data.cartao_ativo && data.public_key ? { ...regras, publicKey: data.public_key, teste: false } : null
}

/** O que a tela precisa para montar o formulário do cartão (sem dados pessoais do cliente). */
export type SituacaoCartao =
  | { situacao: 'indisponivel' | 'pago' | 'cancelado' | 'aguardando_frete' | 'em_analise' | 'muitas_tentativas' }
  | {
      situacao: 'disponivel'
      numero: number
      pago: number
      /** Quanto falta do pedido. */
      devido: number
      /** Quanto passa no cartão (devido + acréscimo). */
      valor: number
      /** Acréscimo do cartão, em %. */
      acrescimo: number
      parcelasMax: number
      publicKey: string
      /**
       * E-mail para o formulário não perguntar de novo quando o cliente já tem um no cadastro.
       * É um endereço do próprio pedido: o e-mail verdadeiro não sai do servidor.
       */
      emailFormulario: string | null
      teste: boolean
    }

type PreparoCartao = {
  situacao: 'pago' | 'cancelado' | 'aguardando_frete' | 'em_andamento' | 'muitas_tentativas' | 'disponivel' | 'valor_mudou' | 'criar'
  numero: number
  total: number
  pago: number
  devido: number
  valor_cobrado: number
  acrescimo: number
  parcelas_max: number
  frete: string | null
  cliente_nome: string | null
  cliente_email: string | null
  cobranca?: { id: string; valor: number; valor_cobrado: number }
}

export async function obterCartaoDoPedido(db: Banco, pedidoId: string, site: string): Promise<SituacaoCartao> {
  const config = await configCartao(db)
  if (!config) return { situacao: 'indisponivel' }
  const { data, error } = await db.rpc('preparar_cobranca_cartao', { p_pedido_id: pedidoId })
  if (error || !data) {
    console.error('[mercado-pago] consultar cartão', error?.message)
    return { situacao: 'indisponivel' }
  }
  const p = data as unknown as PreparoCartao
  if (p.situacao === 'em_andamento') return { situacao: 'em_analise' }
  if (p.situacao !== 'disponivel') {
    return { situacao: p.situacao === 'pago' || p.situacao === 'cancelado' || p.situacao === 'aguardando_frete' || p.situacao === 'muitas_tentativas' ? p.situacao : 'indisponivel' }
  }
  return {
    situacao: 'disponivel',
    numero: Number(p.numero),
    pago: Number(p.pago),
    devido: Number(p.devido),
    valor: Number(p.valor_cobrado),
    acrescimo: Number(p.acrescimo),
    parcelasMax: config.parcelasMax,
    publicKey: config.publicKey,
    emailFormulario: emailValido(p.cliente_email) ? emailDoPedido(Number(p.numero), site) : null,
    teste: config.teste,
  }
}

/** Uma opção de parcelamento do link: o que o cliente vê e o que vai para o Mercado Pago. */
export type OpcaoParcela = {
  parcelas: number
  valorParcela: number
  /** Total que o cliente paga no cartão (com os juros, quando houver). */
  total: number
  /** Valor da order no Mercado Pago (os juros do parcelamento comum o Mercado Pago soma por conta dele). */
  cobrado: number
}

export type OpcoesDoCartao =
  | { situacao: 'ok'; opcoes: OpcaoParcela[] }
  | { situacao: 'indisponivel' | 'debito' | 'desconhecido' | 'erro'; mensagem: string }

type CalculoParcelas =
  | {
      situacao: 'ok'
      bandeira: string
      tipo: 'credit_card' | 'prepaid_card'
      /** taxaLoja: % que o Mercado Pago desconta da loja numa parcela "sem juros" (null nas demais). */
      opcoes: Array<OpcaoParcela & { taxaLoja: number | null }>
    }
  | Exclude<OpcoesDoCartao, { situacao: 'ok' }>

/**
 * Parcelas do cartão no link. Regra da loja (2026-12-10): o cliente paga os juros e a loja
 * recebe o valor integral. 1x = valor com o acréscimo do cartão; parcelas com juros do
 * Mercado Pago = juros pagos pelo cliente, como o Mercado Pago calcula; parcelas "sem juros"
 * da conta (a loja pagaria a taxa) = total que cobre a taxa da loja (tabela em taxas.ts).
 */
async function calcularParcelas(db: Banco, pedidoId: string, bin: string): Promise<CalculoParcelas> {
  const [config, acesso] = await Promise.all([configCartao(db), credenciais(db)])
  if (!config || !acesso) return { situacao: 'indisponivel', mensagem: 'O pagamento com cartão não está disponível agora. Pague com PIX.' }
  const { data, error } = await db.rpc('preparar_cobranca_cartao', { p_pedido_id: pedidoId })
  if (error || !data) {
    console.error('[mercado-pago] parcelas do cartão', error?.message)
    return { situacao: 'erro', mensagem: ERRO_CARTAO }
  }
  const preparo = data as unknown as PreparoCartao
  if (preparo.situacao !== 'disponivel') return { situacao: 'indisponivel', mensagem: 'O pagamento deste pedido mudou. Recarregue a página.' }
  const valor = Number(preparo.valor_cobrado)
  const devido = Number(preparo.devido)

  let mp: Awaited<ReturnType<typeof consultarParcelas>>
  try {
    mp = await consultarParcelas(acesso.token, valor, bin)
  } catch (e) {
    console.error('[mercado-pago] consultar parcelas', e instanceof Error ? e.message : e)
    return { situacao: 'erro', mensagem: 'Não conseguimos consultar as parcelas agora. Tente de novo em instantes ou pague com PIX.' }
  }
  if (!mp) return { situacao: 'desconhecido', mensagem: 'Não reconhecemos este cartão. Confira o número.' }
  if (mp.tipo === 'debit_card') return { situacao: 'debito', mensagem: 'Este é um cartão de débito. Use um cartão de crédito ou pague com PIX.' }
  if (mp.tipo !== 'credit_card' && mp.tipo !== 'prepaid_card') {
    return { situacao: 'desconhecido', mensagem: 'Este cartão não serve para esta compra. Use um cartão de crédito ou pague com PIX.' }
  }

  // Só no modo de teste local: a conta de teste não tem "sem juros"; a variável simula as parcelas.
  const semJurosDeTeste = config.teste ? (envServidor.mercadoPagoTeste?.semJuros ?? []) : []
  type Opcao = OpcaoParcela & { taxaLoja: number | null }
  const opcoes = mp.parcelas
    .filter((p) => p.parcelas <= config.parcelasMax)
    .flatMap((p): Opcao[] => {
      if (p.parcelas === 1) return [{ parcelas: 1, valorParcela: valor, total: valor, cobrado: valor, taxaLoja: null }]
      if (!p.lojaPagaJuros && !semJurosDeTeste.includes(p.parcelas)) {
        return [{ parcelas: p.parcelas, valorParcela: p.valorParcela, total: p.total, cobrado: valor, taxaLoja: null }]
      }
      const taxa = taxaDaLojaSemJuros(p.parcelas)
      if (taxa === null) return [] // "sem juros" numa parcela que a tabela não conhece: melhor não oferecer
      const total = totalCobrindoTaxa(devido, taxa, valor)
      return [{ parcelas: p.parcelas, valorParcela: Math.round((total / p.parcelas) * 100) / 100, total, cobrado: total, taxaLoja: taxa }]
    })
  if (!opcoes.some((o) => o.parcelas === 1)) opcoes.unshift({ parcelas: 1, valorParcela: valor, total: valor, cobrado: valor, taxaLoja: null })
  return { situacao: 'ok', bandeira: mp.bandeira, tipo: mp.tipo, opcoes }
}

/** O que a tela mostra no seletor de parcelas, para o cartão digitado (pelos primeiros dígitos). */
export async function obterParcelasDoCartao(db: Banco, pedidoId: string, bin: string): Promise<OpcoesDoCartao> {
  const calculo = await calcularParcelas(db, pedidoId, bin)
  if (calculo.situacao !== 'ok') return calculo
  return { situacao: 'ok', opcoes: calculo.opcoes.map(({ parcelas, valorParcela, total, cobrado }) => ({ parcelas, valorParcela, total, cobrado })) }
}

/** O que o formulário do cartão devolveu no navegador (nunca o número do cartão: só o token). */
export type PagamentoCartao = {
  /** Valor da opção que a tela mostrou (`cobrado`): se a caixa mudou nesse meio-tempo, nada é cobrado. */
  valor: number
  token: string
  /** Primeiros dígitos do cartão: o servidor refaz as parcelas com o Mercado Pago (bandeira e regra da loja). */
  bin: string
  parcelas: number
  email: string | null
  documento: { tipo: 'CPF' | 'CNPJ'; numero: string } | null
  finalCartao: string | null
  aparelho: string | null
}

export type ResultadoCartao =
  | { situacao: 'pago' | 'aguardando_frete' | 'em_analise' | 'valor_mudou' | 'cancelado' | 'muitas_tentativas' }
  | { situacao: 'recusado' | 'erro'; mensagem: string }

const ERRO_CARTAO = 'Não foi possível processar o cartão agora. Tente de novo em instantes ou pague com PIX.'

/** Cartão aprovado: os PIX ainda em aberto deste pedido deixam de valer (o cliente não paga duas vezes). */
async function cancelarPixPendentes(db: Banco, token: string, pedidoId: string) {
  const { data: pendentes } = await db
    .from('cobrancas_pix')
    .select('id, mp_pagamento_id')
    .eq('pedido_id', pedidoId)
    .eq('meio', 'pix')
    .eq('status', 'pendente')
    .not('mp_pagamento_id', 'is', null)
  for (const c of pendentes ?? []) {
    try {
      await registrar(db, await cancelarOrder(token, c.mp_pagamento_id!), c.id)
    } catch (e) {
      console.warn('[mercado-pago] cancelar PIX pendente', c.mp_pagamento_id, e instanceof Error ? e.message : e)
    }
  }
}

/**
 * Passa o que falta do pedido no cartão. O valor sai sempre do banco (nunca do navegador);
 * cada tentativa é uma linha em cobrancas_pix e uma order no Mercado Pago com a mesma chave
 * de idempotência — repetir a chamada não cobra duas vezes.
 */
export async function pagarPedidoNoCartao(db: Banco, pedidoId: string, dados: PagamentoCartao, site: string): Promise<ResultadoCartao> {
  const [config, acesso] = await Promise.all([configCartao(db), credenciais(db)])
  if (!config || !acesso) return { situacao: 'erro', mensagem: 'O pagamento com cartão não está disponível agora. Pague com PIX.' }
  if (dados.parcelas > config.parcelasMax) return { situacao: 'erro', mensagem: `Parcelamos em até ${config.parcelasMax}x. Escolha outra quantidade de parcelas.` }

  // As parcelas saem de novo do Mercado Pago aqui (nunca do navegador): bandeira, juros e a regra da loja.
  const calculo = await calcularParcelas(db, pedidoId, dados.bin)
  if (calculo.situacao !== 'ok') return { situacao: 'erro', mensagem: calculo.mensagem }
  const opcao = calculo.opcoes.find((o) => o.parcelas === dados.parcelas)
  if (!opcao) return { situacao: 'erro', mensagem: 'Escolha de novo o número de parcelas — nada foi cobrado.' }

  const { data, error } = await db.rpc('preparar_cobranca_cartao', {
    p_pedido_id: pedidoId,
    p_valor_esperado: dados.valor,
    ...(opcao.taxaLoja !== null ? { p_taxa_loja: opcao.taxaLoja } : {}),
  })
  if (error || !data) {
    console.error('[mercado-pago] preparar cartão', error?.message)
    return { situacao: 'erro', mensagem: ERRO_CARTAO }
  }
  const preparo = data as unknown as PreparoCartao
  if (preparo.situacao === 'em_andamento') return { situacao: 'em_analise' }
  if (preparo.situacao !== 'criar' || !preparo.cobranca) {
    return preparo.situacao === 'disponivel' || preparo.situacao === 'criar' ? { situacao: 'erro', mensagem: ERRO_CARTAO } : { situacao: preparo.situacao }
  }

  const cobranca = preparo.cobranca
  const pedir = () =>
    criarOrderCartao(acesso.token, {
      cobrancaId: cobranca.id,
      valor: Number(cobranca.valor_cobrado),
      email: emailValido(preparo.cliente_email) ?? emailValido(dados.email) ?? emailDoPedido(Number(preparo.numero), site),
      nome: preparo.cliente_nome,
      documento: dados.documento,
      token: dados.token,
      bandeira: calculo.bandeira,
      tipo: calculo.tipo,
      parcelas: dados.parcelas,
      aparelho: dados.aparelho,
    })
  /** Sem resposta clara (rede, 5xx): a order pode ter sido criada — não dá para chamar de erro. */
  const incerto = (e: unknown) => !(e instanceof ErroMercadoPago) || e.status >= 500

  let order: OrderMercadoPago
  try {
    // Uma 2ª chamada com a mesma chave de idempotência só devolve o resultado da 1ª.
    order = await pedir().catch((e) => (incerto(e) ? pedir() : Promise.reject(e)))
  } catch (e) {
    const mensagem = e instanceof Error ? e.message : 'erro'
    console.error('[mercado-pago] cartão', mensagem)
    // Fica "criando": o aviso do Mercado Pago (ou a próxima conferência) diz o que aconteceu.
    if (incerto(e)) return { situacao: 'em_analise' }
    await db.rpc('concluir_cobranca_cartao', { p_cobranca_id: cobranca.id, p_dados: { erro: mensagem } })
    if (e instanceof ErroMercadoPago && e.status === 401) {
      await db.from('integracao_mercado_pago').update({ ultimo_erro: mensagem }).eq('id', 1)
    }
    return { situacao: 'erro', mensagem: ERRO_CARTAO }
  }

  try {
    const resultado = await registrar(db, order, cobranca.id, dados.finalCartao)
    if (resultado?.status === 'pago') {
      await cancelarPixPendentes(db, acesso.token, pedidoId)
      return { situacao: !resultado.quitou && preparo.frete === 'a_cotar' ? 'aguardando_frete' : 'pago' }
    }
    if (resultado?.status === 'pendente') return { situacao: 'em_analise' }
    if (resultado?.status === 'recusado') return { situacao: 'recusado', mensagem: mensagemDaRecusa(order.motivo) }
  } catch (e) {
    // O Mercado Pago já respondeu; se a gravação falhou, o aviso e a rotina refazem a baixa.
    console.error('[mercado-pago] registrar cartão', e instanceof Error ? e.message : e)
    if (order.status === 'approved' || order.status === 'pending') return { situacao: 'em_analise' }
  }
  return order.status === 'rejected' ? { situacao: 'recusado', mensagem: mensagemDaRecusa(order.motivo) } : { situacao: 'erro', mensagem: ERRO_CARTAO }
}

/** Grava no CRM a situação de uma order conferida na API (fonte da verdade). */
async function registrar(db: Banco, pagamento: OrderMercadoPago, cobrancaId: string | null, finalCartao?: string | null) {
  const id = cobrancaId ?? (pagamento.referencia && UUID.test(pagamento.referencia) ? pagamento.referencia : null)
  // Cartão: guarda parcelas e bandeira antes da baixa (o aviso da equipe sai com "em 3x").
  if (pagamento.meio === 'cartao' && id) {
    const { error } = await db.rpc('concluir_cobranca_cartao', {
      p_cobranca_id: id,
      p_dados: { mp_pagamento_id: pagamento.id, parcelas: pagamento.parcelas, bandeira: pagamento.bandeira, final_cartao: finalCartao ?? null },
    })
    if (error) console.error('[mercado-pago] dados do cartão', error.message)
  }
  const { data, error } = await db.rpc('registrar_status_pix', {
    p_cobranca_id: id,
    p_mp_pagamento_id: pagamento.id,
    p_status_mp: pagamento.status,
    p_valor_pago: pagamento.valor,
    p_pago_em: pagamento.aprovadoEm,
    p_detalhe: pagamento.statusDetalhe,
  })
  if (error) throw error
  return data as { pedido_id: string; numero: number; status: string; quitou: boolean } | null
}

/** Webhook: busca a order no Mercado Pago e dá baixa se for de um pedido do CRM. */
export async function sincronizarOrder(db: Banco, orderId: string) {
  const acesso = await credenciais(db)
  if (!acesso) return null
  const pagamento = await consultarOrder(acesso.token, orderId)
  if (pagamento.referencia && !UUID.test(pagamento.referencia)) return null // venda de outra origem
  return registrar(db, pagamento, null)
}

export type SituacaoConferida = 'pago' | 'pendente' | 'aguardando_frete' | 'expirado'

/**
 * O link pergunta "já pagou?" a cada poucos segundos. Lê o banco; se a cobrança (PIX ou
 * cartão em análise) ainda está pendente, confere direto no Mercado Pago (no máximo a cada
 * CONSULTA_MINIMA_MS). 'expirado' = não há mais o que esperar dessa cobrança (PIX vencido,
 * cartão não aprovado): a tela oferece gerar outro PIX ou tentar o cartão de novo.
 */
export async function conferirPagamentoDoPedido(db: Banco, pedidoId: string, meio: 'pix' | 'cartao' = 'pix'): Promise<SituacaoConferida> {
  const ultima = (filtrarMeio: boolean) => {
    const consulta = db.from('cobrancas_pix').select('id, status, mp_pagamento_id, consultado_em, expira_em, criado_em').eq('pedido_id', pedidoId)
    return (filtrarMeio ? consulta.eq('meio', meio) : consulta).order('criado_em', { ascending: false }).limit(1).maybeSingle()
  }
  const [{ data: pedido }, comMeio] = await Promise.all([
    db.from('pedidos').select('status_pagamento, frete').eq('id', pedidoId).maybeSingle(),
    ultima(true),
  ])
  // Banco ainda sem a coluna "meio" (migration do cartão não aplicada): só existe PIX.
  const cobranca = comMeio.error && meio === 'pix' ? (await ultima(false)).data : comMeio.data
  if (!pedido) return 'expirado'
  if (pedido.status_pagamento === 'pago') return 'pago'
  const aCotar = pedido.frete === 'a_cotar'
  if (!cobranca) return meio === 'pix' ? 'pendente' : 'expirado'
  if (cobranca.status === 'pago') return aCotar ? 'aguardando_frete' : meio === 'pix' ? 'pendente' : 'pago'
  if (cobranca.status === 'criando') {
    // Cartão sem resposta do Mercado Pago: espera o aviso por 2 min; depois libera nova tentativa.
    const recemCriada = Date.now() - new Date(cobranca.criado_em).getTime() < 2 * 60_000
    return meio === 'pix' || recemCriada ? 'pendente' : 'expirado'
  }
  if (cobranca.status !== 'pendente' || !cobranca.mp_pagamento_id) return 'expirado'

  const recente = cobranca.consultado_em && Date.now() - new Date(cobranca.consultado_em).getTime() < CONSULTA_MINIMA_MS
  if (recente) return 'pendente'

  const acesso = await credenciais(db)
  if (!acesso) return 'pendente'
  await db.from('cobrancas_pix').update({ consultado_em: new Date().toISOString() }).eq('id', cobranca.id)
  try {
    const resultado = await registrar(db, await consultarOrder(acesso.token, cobranca.mp_pagamento_id), cobranca.id)
    if (resultado?.status === 'pago') return resultado.quitou ? 'pago' : aCotar ? 'aguardando_frete' : meio === 'pix' ? 'pendente' : 'pago'
    if (resultado && resultado.status !== 'pendente') return 'expirado'
  } catch (e) {
    console.error('[mercado-pago] conferir pagamento', e instanceof Error ? e.message : e)
  }
  return 'pendente'
}

/** Rotina: confere os PIX pendentes (rede de segurança para avisos perdidos). */
export async function reconciliarPendentes(db: Banco): Promise<{ conferidos: number; pagos: number; erros: number }> {
  const acesso = await credenciais(db)
  if (!acesso) return { conferidos: 0, pagos: 0, erros: 0 }
  const desde = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString()
  const { data: pendentes } = await db
    .from('cobrancas_pix')
    .select('id, mp_pagamento_id')
    .eq('status', 'pendente')
    .gte('criado_em', desde)
    .not('mp_pagamento_id', 'is', null)
    .order('criado_em')
    .limit(200)

  let pagos = 0
  let erros = 0
  for (const c of pendentes ?? []) {
    try {
      const r = await registrar(db, await consultarOrder(acesso.token, c.mp_pagamento_id!), c.id)
      if (r?.status === 'pago') pagos++
    } catch (e) {
      erros++
      console.error('[mercado-pago] reconciliar', c.mp_pagamento_id, e instanceof Error ? e.message : e)
    }
  }
  return { conferidos: pendentes?.length ?? 0, pagos, erros }
}

/** "Testar conexão" da tela de configurações. */
export async function verificarConexao(db: Banco): Promise<{ ok: boolean; mensagem: string }> {
  const acesso = await credenciais(db)
  if (!acesso) return { ok: false, mensagem: 'O Mercado Pago não está conectado.' }
  try {
    const conta = await consultarConta(acesso.token)
    await db
      .from('integracao_mercado_pago')
      .update({ conta_id: conta.id, conta_nome: conta.nome, conta_email: conta.email, verificado_em: new Date().toISOString(), ultimo_erro: null })
      .eq('id', 1)
    return { ok: true, mensagem: `Conexão OK: conta ${conta.nome ?? conta.id}.` }
  } catch (e) {
    const mensagem = e instanceof Error ? e.message : 'Falha ao falar com o Mercado Pago.'
    await db.from('integracao_mercado_pago').update({ ultimo_erro: mensagem, verificado_em: new Date().toISOString() }).eq('id', 1)
    return { ok: false, mensagem }
  }
}
