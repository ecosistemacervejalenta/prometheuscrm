import 'server-only'

import { createHmac, timingSafeEqual } from 'node:crypto'

/**
 * Chamadas à API do Mercado Pago — Checkout Transparente pela API de Orders (a de Payments
 * será descontinuada). Um PIX = uma order com um pagamento pix (bank_transfer); um cartão =
 * uma order com um pagamento credit_card feito com o token que o navegador gerou.
 * Docs: https://www.mercadopago.com.br/developers/pt/docs/checkout-api-orders/payment-integration/pix
 *       https://www.mercadopago.com.br/developers/pt/docs/checkout-api-orders/payment-integration/cards
 */

const API = 'https://api.mercadopago.com'

export type ContaMercadoPago = { id: string; nome: string | null; email: string | null }

/**
 * Order já traduzida para o vocabulário que o banco entende (registrar_status_pix):
 * approved | pending | cancelled | rejected | refunded | charged_back.
 */
export type OrderMercadoPago = {
  id: string
  status: string
  statusDetalhe: string | null
  /** Cartão recusado: o motivo que o Mercado Pago deu (insufficient_amount, high_risk...). */
  motivo: string | null
  meio: 'pix' | 'cartao'
  valor: number
  aprovadoEm: string | null
  referencia: string | null
  copiaECola: string | null
  qrCodeBase64: string | null
  linkMp: string | null
  parcelas: number | null
  bandeira: string | null
}

export class ErroMercadoPago extends Error {
  constructor(
    mensagem: string,
    readonly status: number,
  ) {
    super(mensagem)
  }
}

type CorpoOrder = {
  id: string
  status?: string
  status_detail?: string | null
  total_amount?: string
  total_paid_amount?: string | null
  external_reference?: string | null
  last_updated_date?: string | null
  transactions?: {
    payments?: Array<{
      id?: string
      status?: string
      status_detail?: string
      paid_amount?: string | null
      payment_method?: {
        id?: string
        type?: string
        installments?: number
        qr_code?: string
        qr_code_base64?: string
        ticket_url?: string
      }
    }>
  }
}

type CorpoErro = {
  message?: string
  errors?: Array<{ code?: string; message?: string; details?: string[] }>
  cause?: Array<{ description?: string }>
  /** Cartão recusado: o Mercado Pago responde com erro (402) e a order criada aqui dentro. */
  data?: CorpoOrder
}

type Chamada = RequestInit & { idempotencia?: string; cabecalhos?: Record<string, string>; esperaMs?: number }

async function requisitar<T>(token: string, caminho: string, init?: Chamada): Promise<{ status: number; ok: boolean; corpo: (T & CorpoErro) | null }> {
  const { idempotencia, cabecalhos, esperaMs, ...resto } = init ?? {}
  const resposta = await fetch(`${API}${caminho}`, {
    ...resto,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...(idempotencia ? { 'X-Idempotency-Key': idempotencia } : {}),
      ...cabecalhos,
    },
    cache: 'no-store',
    signal: AbortSignal.timeout(esperaMs ?? 15_000),
  })
  const corpo = (await resposta.json().catch(() => null)) as (T & CorpoErro) | null
  return { status: resposta.status, ok: resposta.ok, corpo }
}

function motivoDoErro(status: number, corpo: CorpoErro | null): string {
  return (
    corpo?.errors?.[0]?.details?.[0] || corpo?.errors?.[0]?.message || corpo?.cause?.[0]?.description || corpo?.message || `HTTP ${status}`
  )
}

async function chamar<T>(token: string, caminho: string, init?: Chamada): Promise<T> {
  const { status, ok, corpo } = await requisitar<T>(token, caminho, init)
  if (!ok || !corpo) throw new ErroMercadoPago(traduzirErro(status, motivoDoErro(status, corpo)), status)
  return corpo
}

function traduzirErro(status: number, motivo: string): string {
  if (status === 401) return 'O Mercado Pago recusou o Access Token (inválido ou revogado). Gere um novo em Suas integrações › Credenciais de produção.'
  if (status === 403) return `O Mercado Pago bloqueou a operação nesta conta: ${motivo}. Confira se a conta tem chave PIX cadastrada.`
  return `Mercado Pago: ${motivo}`
}

/** Status da order → vocabulário do banco (ver tabela "Status da order" na documentação). */
function statusDoBanco(status: string, detalhe: string | null): string {
  switch (status) {
    case 'processed':
      return 'approved' // accredited (ou partially_refunded: o PIX entrou)
    case 'refunded':
      return 'refunded'
    case 'charged_back':
      return 'charged_back'
    case 'canceled':
      return 'cancelled' // canceled | expired
    case 'failed':
      return detalhe === 'expired' ? 'cancelled' : 'rejected'
    default:
      return 'pending' // created | processing | action_required (waiting_transfer...)
  }
}

function converterOrder(o: CorpoOrder): OrderMercadoPago {
  const pagamento = o.transactions?.payments?.[0]
  const metodo = pagamento?.payment_method
  const status = o.status ?? 'created'
  const detalhe = o.status_detail ?? pagamento?.status_detail ?? null
  const cartao = Boolean(metodo?.type && metodo.type !== 'bank_transfer')
  // No cartão o motivo da recusa vem no pagamento (a order só diz "failed").
  const motivo = pagamento?.status_detail && pagamento.status_detail !== detalhe ? pagamento.status_detail : null
  return {
    id: o.id,
    status: statusDoBanco(status, detalhe),
    statusDetalhe: [status, detalhe, motivo].filter(Boolean).join('/'),
    motivo: status === 'failed' ? (motivo ?? detalhe) : null,
    meio: cartao ? 'cartao' : 'pix',
    valor: Number(o.total_paid_amount || pagamento?.paid_amount || o.total_amount || 0),
    aprovadoEm: status === 'processed' ? (o.last_updated_date ?? null) : null,
    referencia: o.external_reference ?? null,
    copiaECola: metodo?.qr_code ?? null,
    qrCodeBase64: metodo?.qr_code_base64 ?? null,
    linkMp: metodo?.ticket_url ?? null,
    parcelas: cartao && Number(metodo?.installments) > 0 ? Number(metodo?.installments) : null,
    bandeira: cartao ? (metodo?.id ?? null) : null,
  }
}

/** Confere o token e devolve a conta dona dele. */
export async function consultarConta(token: string): Promise<ContaMercadoPago> {
  const eu = await chamar<{ id: number; nickname?: string; email?: string; first_name?: string; last_name?: string }>(token, '/users/me')
  const nomePessoa = [eu.first_name, eu.last_name].filter(Boolean).join(' ')
  return { id: String(eu.id), nome: eu.nickname || nomePessoa || null, email: eu.email ?? null }
}

const valorMercadoPago = (valor: number) => (Math.round(valor * 100) / 100).toFixed(2)

/**
 * Cria a order PIX. Sem expiration_time: o PIX vale o padrão do Mercado Pago (24 h),
 * igual à validade gravada na cobrança.
 */
export async function criarOrderPix(
  token: string,
  dados: { cobrancaId: string; valor: number; email: string },
): Promise<OrderMercadoPago> {
  const valor = valorMercadoPago(dados.valor)
  const corpo = await chamar<CorpoOrder>(token, '/v1/orders', {
    method: 'POST',
    // Mesma chave = mesma order: repetir a chamada nunca cria um 2º PIX.
    idempotencia: dados.cobrancaId,
    body: JSON.stringify({
      type: 'online',
      processing_mode: 'automatic',
      total_amount: valor,
      external_reference: dados.cobrancaId,
      payer: { email: dados.email },
      transactions: { payments: [{ amount: valor, payment_method: { id: 'pix', type: 'bank_transfer' } }] },
    }),
  })
  return converterOrder(corpo)
}

export type DadosCartao = {
  cobrancaId: string
  /** Valor passado no cartão (o Mercado Pago soma os juros do parcelamento por conta dele). */
  valor: number
  email: string
  nome: string | null
  documento: { tipo: 'CPF' | 'CNPJ'; numero: string } | null
  /** Token de uso único que o formulário do Mercado Pago gerou no navegador. */
  token: string
  bandeira: string
  tipo: 'credit_card' | 'prepaid_card'
  parcelas: number
  /** Identificador do aparelho (antifraude do Mercado Pago), quando o navegador informa. */
  aparelho: string | null
}

/**
 * Cria a order do cartão e já processa (modo automático). Aprovado → `approved`; recusado →
 * `rejected` com o `motivo`; em análise → `pending`. O Mercado Pago responde a recusa com
 * HTTP 402 e a order dentro de `data`: aqui ela é resultado, não erro.
 */
export async function criarOrderCartao(token: string, dados: DadosCartao): Promise<OrderMercadoPago> {
  const valor = valorMercadoPago(dados.valor)
  const [primeiroNome, ...sobrenome] = (dados.nome ?? '').trim().split(/\s+/).filter(Boolean)
  const { status, ok, corpo } = await requisitar<CorpoOrder>(token, '/v1/orders', {
    method: 'POST',
    // Mesma chave = mesma order: repetir a chamada (rede caiu) nunca passa o cartão duas vezes.
    idempotencia: dados.cobrancaId,
    cabecalhos: dados.aparelho ? { 'X-meli-session-id': dados.aparelho } : undefined,
    esperaMs: 25_000,
    body: JSON.stringify({
      type: 'online',
      processing_mode: 'automatic',
      total_amount: valor,
      external_reference: dados.cobrancaId,
      payer: {
        email: dados.email,
        ...(primeiroNome ? { first_name: primeiroNome } : {}),
        ...(sobrenome.length ? { last_name: sobrenome.join(' ') } : {}),
        ...(dados.documento ? { identification: { type: dados.documento.tipo, number: dados.documento.numero } } : {}),
      },
      transactions: {
        payments: [
          {
            amount: valor,
            payment_method: { id: dados.bandeira, type: dados.tipo, token: dados.token, installments: dados.parcelas },
          },
        ],
      },
    }),
  })
  const order = corpo?.id ? corpo : corpo?.data?.id ? corpo.data : null
  if (order) return converterOrder(order)
  if (ok) throw new ErroMercadoPago('O Mercado Pago não devolveu o pagamento do cartão.', 502)
  throw new ErroMercadoPago(traduzirErro(status, motivoDoErro(status, corpo)), status)
}

export async function consultarOrder(token: string, id: string): Promise<OrderMercadoPago> {
  return converterOrder(await chamar<CorpoOrder>(token, `/v1/orders/${encodeURIComponent(id)}`))
}

/** Cancela uma order ainda não paga (PIX pendente): o código deixa de valer. */
export async function cancelarOrder(token: string, id: string): Promise<OrderMercadoPago> {
  return converterOrder(
    await chamar<CorpoOrder>(token, `/v1/orders/${encodeURIComponent(id)}/cancel`, { method: 'POST', idempotencia: `cancelar-${id}` }),
  )
}

/** Uma linha das parcelas que o Mercado Pago oferece para o cartão e o valor. */
export type ParcelaMercadoPago = {
  parcelas: number
  /** Juros ao mês pagos pelo cliente (%); 0 = sem juros para o cliente. */
  taxaCliente: number
  valorParcela: number
  /** Total que o cliente paga, já com os juros do Mercado Pago. */
  total: number
  /** true = "sem juros" ligado na conta: quem paga a taxa do parcelamento é a loja. */
  lojaPagaJuros: boolean
}

export type ParcelasMercadoPago = {
  bandeira: string
  tipo: 'credit_card' | 'prepaid_card' | 'debit_card' | string
  parcelas: ParcelaMercadoPago[]
}

type CorpoParcelas = Array<{
  payment_method_id?: string
  payment_type_id?: string
  payer_costs?: Array<{
    installments?: number
    installment_rate?: number
    installment_amount?: number
    total_amount?: number
    labels?: string[]
  }>
}>

/**
 * Parcelas que o Mercado Pago oferece para este cartão (pelos primeiros dígitos, o "bin") e
 * este valor — as mesmas que o formulário mostraria. O rótulo "interest_deduction_by_collector"
 * marca as parcelas "sem juros" pagas pela loja (parcelado vendedor). null = cartão desconhecido.
 */
export async function consultarParcelas(token: string, valor: number, bin: string): Promise<ParcelasMercadoPago | null> {
  const consulta = new URLSearchParams({ amount: valorMercadoPago(valor), bin })
  const lista = await chamar<CorpoParcelas>(token, `/v1/payment_methods/installments?${consulta}`)
  const linhas = Array.isArray(lista) ? lista : []
  // Crédito primeiro; débito só para a tela avisar que não serve.
  const escolhida =
    linhas.find((l) => l.payment_type_id === 'credit_card') ?? linhas.find((l) => l.payment_type_id === 'prepaid_card') ?? linhas[0]
  if (!escolhida?.payment_method_id) return null
  return {
    bandeira: escolhida.payment_method_id,
    tipo: escolhida.payment_type_id ?? 'credit_card',
    parcelas: (escolhida.payer_costs ?? [])
      .filter((p) => Number.isInteger(p.installments) && (p.installments ?? 0) >= 1)
      .map((p) => {
        const parcelas = p.installments!
        const taxaCliente = Number(p.installment_rate ?? 0)
        return {
          parcelas,
          taxaCliente,
          valorParcela: Number(p.installment_amount ?? 0),
          total: Math.round(Number(p.total_amount ?? 0) * 100) / 100,
          lojaPagaJuros: parcelas > 1 && ((p.labels ?? []).includes('interest_deduction_by_collector') || taxaCliente === 0),
        }
      }),
  }
}

/**
 * Confere a Public Key no Mercado Pago (a mesma consulta que o formulário do cartão faz).
 * true = aceita; false = o Mercado Pago disse que é inválida; null = não deu para conferir agora.
 */
export async function conferirPublicKey(publicKey: string): Promise<boolean | null> {
  try {
    const resposta = await fetch(`${API}/v1/payment_methods?public_key=${encodeURIComponent(publicKey)}`, {
      cache: 'no-store',
      signal: AbortSignal.timeout(10_000),
    })
    if (resposta.ok) return true
    return resposta.status === 400 || resposta.status === 401 || resposta.status === 404 ? false : null
  } catch {
    return null
  }
}

/** Motivo da recusa do cartão em palavras para o cliente (nunca o código cru do Mercado Pago). */
export function mensagemDaRecusa(motivo: string | null): string {
  const m = (motivo ?? '').toLowerCase()
  if (m.includes('insufficient')) return 'O cartão não tem limite disponível para esta compra. Tente outro cartão ou pague com PIX.'
  if (m.includes('security_code')) return 'O código de segurança (CVV) não confere. Confira os 3 dígitos do verso e tente de novo.'
  if (m.includes('date')) return 'A validade do cartão não confere. Confira mês e ano e tente de novo.'
  if (m.includes('bad_filled') || m.includes('card_number') || m.includes('invalid_card')) {
    return 'Algum dado do cartão não confere. Confira número, validade, CVV e nome e tente de novo.'
  }
  if (m.includes('call_for_authorize')) return 'O banco pediu que você autorize esta compra. Ligue para o banco do cartão (ou libere no app) e tente de novo.'
  if (m.includes('disabled') || m.includes('locked')) return 'Este cartão está bloqueado ou inativo. Fale com o banco, tente outro cartão ou pague com PIX.'
  if (m.includes('installments')) return 'Este cartão não aceita esse número de parcelas. Escolha outra quantidade e tente de novo.'
  if (m.includes('duplicated')) return 'Já existe um pagamento igual a este feito há pouco. Aguarde alguns minutos antes de tentar de novo.'
  if (m.includes('max_attempts')) return 'Este cartão atingiu o limite de tentativas. Tente outro cartão ou pague com PIX.'
  if (m.includes('amount_limit')) return 'O valor passa do limite deste cartão para compras online. Tente outro cartão ou pague com PIX.'
  if (m.includes('high_risk') || m.includes('blacklist') || m.includes('fraud')) {
    return 'O pagamento não foi aprovado pela análise de segurança. Tente outro cartão ou pague com PIX.'
  }
  return 'O banco não aprovou o pagamento neste cartão. Tente outro cartão ou pague com PIX.'
}

/**
 * Confere o cabeçalho x-signature do webhook ("ts=...,v1=...").
 * Manifesto: id:{data.id};request-id:{x-request-id};ts:{ts}; — HMAC-SHA256 com a assinatura secreta.
 */
export function assinaturaValida(
  segredo: string,
  { assinatura, requestId, dataId }: { assinatura: string; requestId: string | null; dataId: string | null },
): boolean {
  const partes = Object.fromEntries(
    assinatura.split(',').map((parte) => {
      const [chave, ...valor] = parte.split('=')
      return [chave?.trim(), valor.join('=').trim()]
    }),
  )
  const { ts, v1 } = partes as { ts?: string; v1?: string }
  if (!ts || !v1) return false

  // A documentação manda o data.id em minúsculas; o SDK oficial usa como veio. Aceita os dois.
  const formas = new Set([dataId?.toLowerCase() ?? null, dataId])
  const recebida = Buffer.from(v1)
  return [...formas].some((id) => {
    const manifesto = `${id ? `id:${id};` : ''}${requestId ? `request-id:${requestId};` : ''}ts:${ts};`
    const esperada = Buffer.from(createHmac('sha256', segredo).update(manifesto).digest('hex'))
    return esperada.length === recebida.length && timingSafeEqual(esperada, recebida)
  })
}
