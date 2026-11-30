import 'server-only'

import { AutorizacaoExpirada } from '@/features/marketplaces/mercado-livre'

import type { CustosDoEnvioMl, EnvioMl, PagamentoMp, PedidoMl } from './calculo'

/**
 * Leituras do Mercado Livre e do Mercado Pago para a conferência de vendas (somente GET).
 * O token da conta do Mercado Livre vale também no Mercado Pago (é a mesma conta): é lá que o
 * pagamento informa o líquido e cada cobrança da venda.
 */

const ML = 'https://api.mercadolibre.com'
const MP = 'https://api.mercadopago.com'
const TENTATIVAS = 3

const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** GET com o token. Nulo quando o recurso não existe (404). 429 e 5xx tentam de novo. */
async function ler<T>(acesso: string, url: string, cabecalhos: Record<string, string> = {}): Promise<T | null> {
  for (let tentativa = 1; ; tentativa++) {
    let resposta: Response
    try {
      resposta = await fetch(url, {
        headers: { Authorization: `Bearer ${acesso}`, Accept: 'application/json', ...cabecalhos },
        cache: 'no-store',
        signal: AbortSignal.timeout(15_000),
      })
    } catch (erro) {
      if (tentativa < TENTATIVAS) {
        await esperar(500 * tentativa)
        continue
      }
      throw new Error(`Sem resposta do Mercado Livre em ${new URL(url).pathname} (${erro instanceof Error ? erro.message : 'rede'}).`)
    }
    if (resposta.ok) return (await resposta.json().catch(() => null)) as T | null
    if (resposta.status === 404) return null
    if ((resposta.status === 429 || resposta.status >= 500) && tentativa < TENTATIVAS) {
      await esperar(resposta.status === 429 ? 2000 * tentativa : 700 * tentativa)
      continue
    }
    const corpo = (await resposta.json().catch(() => null)) as { message?: string; error?: string } | null
    const motivo = corpo?.message ?? corpo?.error ?? `HTTP ${resposta.status}`
    if (resposta.status === 401) throw new AutorizacaoExpirada(`O Mercado Livre recusou o acesso (${motivo}).`)
    throw new Error(`O Mercado Livre respondeu ${resposta.status} em ${new URL(url).pathname} (${motivo}).`)
  }
}

/** Pedidos por página na busca (o máximo da API é 50). */
export const PEDIDOS_POR_PAGINA = 50

/**
 * Pedidos da conta, do mais antigo para o mais novo (pela data de criação).
 * `atualizadosDesde`: mexidos desde então (venda nova, pagamento, cancelamento, entrega).
 * `criadosDesde`/`criadosAte`: janela de criação (importação do histórico).
 */
export async function buscarPedidos(
  acesso: string,
  contaId: string,
  filtro: { atualizadosDesde?: string; criadosDesde?: string; criadosAte?: string; offset?: number },
): Promise<{ pedidos: PedidoMl[]; total: number }> {
  const params = new URLSearchParams({ seller: contaId, sort: 'date_asc', limit: String(PEDIDOS_POR_PAGINA), offset: String(filtro.offset ?? 0) })
  if (filtro.atualizadosDesde) params.set('order.date_last_updated.from', filtro.atualizadosDesde)
  if (filtro.criadosDesde) params.set('order.date_created.from', filtro.criadosDesde)
  if (filtro.criadosAte) params.set('order.date_created.to', filtro.criadosAte)
  const r = await ler<{ results?: PedidoMl[]; paging?: { total?: number } }>(acesso, `${ML}/orders/search?${params}`)
  return { pedidos: r?.results ?? [], total: r?.paging?.total ?? 0 }
}

export function obterPedido(acesso: string, id: number | string) {
  return ler<PedidoMl>(acesso, `${ML}/orders/${id}`)
}

/** Ids dos pedidos de um carrinho (pack). Nulo se o carrinho não existe. */
export async function pedidosDoCarrinho(acesso: string, packId: number | string): Promise<number[] | null> {
  const r = await ler<{ orders?: Array<{ id?: number }> }>(acesso, `${ML}/packs/${packId}`)
  if (!r) return null
  return (r.orders ?? []).map((o) => o.id).filter((id): id is number => typeof id === 'number')
}

/** Pagamento no Mercado Pago: líquido (net_received_amount), cobranças e liberação do dinheiro. */
export function obterPagamento(acesso: string, id: number | string) {
  return ler<PagamentoMp>(acesso, `${MP}/v1/payments/${id}`)
}

/** Quanto do frete é da loja e quanto é do comprador. */
export function obterCustosDoEnvio(acesso: string, envioId: number | string) {
  return ler<CustosDoEnvioMl>(acesso, `${ML}/shipments/${envioId}/costs`)
}

/** Envio (status e tipo de logística: coleta, agência, Full, Flex). */
export function obterEnvio(acesso: string, envioId: number | string) {
  return ler<EnvioMl>(acesso, `${ML}/shipments/${envioId}`, { 'x-format-new': 'true' })
}

/**
 * Ids dos pagamentos aprovados ligados ao envio. Em carrinho, o frete que o comprador paga vem
 * num pagamento à parte (no Mercado Pago, "marketplace_shipment"), que não aparece nos pedidos.
 */
export async function pagamentosAprovadosDoEnvio(acesso: string, envioId: number | string): Promise<number[]> {
  const lista = await ler<Array<{ payment_id?: number | null; status?: string | null }>>(acesso, `${ML}/shipments/${envioId}/payments`)
  if (!Array.isArray(lista)) return []
  return lista.filter((p) => p.status === 'approved' && typeof p.payment_id === 'number').map((p) => p.payment_id as number)
}
