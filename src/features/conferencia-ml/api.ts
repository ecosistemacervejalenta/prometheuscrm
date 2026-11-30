import 'server-only'

import { AutorizacaoExpirada } from '@/features/marketplaces/mercado-livre'

import type { CustosDoEnvioMl, EnvioMl, PagamentoMp, PedidoMl } from './calculo'
import type { DetalheDaReclamacao, DevolucaoMl, ReclamacaoMl } from './casos'

/**
 * Leituras do Mercado Livre e do Mercado Pago para a conferência de vendas (somente GET).
 * O token da conta do Mercado Livre vale também no Mercado Pago (é a mesma conta): é lá que o
 * pagamento informa o líquido e cada cobrança da venda.
 */

const ML = 'https://api.mercadolibre.com'
const MP = 'https://api.mercadopago.com'
const TENTATIVAS = 3

const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms))

/**
 * GET com o token. Nulo quando o recurso não existe (404, ou os status de `nuloEm`). 429 e 5xx
 * tentam de novo. Resposta parcial (206) vale como resposta.
 */
async function ler<T>(acesso: string, url: string, cabecalhos: Record<string, string> = {}, nuloEm: number[] = []): Promise<T | null> {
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
    if (resposta.status === 404 || nuloEm.includes(resposta.status)) return null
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

// ---------------------------------------------------------------------------------------------
// Devoluções e estornos: reclamações, devoluções e envios não entregues

/** Reclamações por página (o máximo da API é 100). */
export const RECLAMACOES_POR_PAGINA = 100

/** Data como a busca de reclamações exige (com milissegundos e fuso). */
const dataDaBusca = (d: string) => new Date(d).toISOString().replace('Z', '+00:00')

/**
 * Reclamações em que a loja é a reclamada. A API exige o status (uma busca para as abertas,
 * outra para as encerradas) e aceita a janela por criação ou por última mexida.
 */
export async function buscarReclamacoes(
  acesso: string,
  contaId: string,
  filtro: { status: 'opened' | 'closed'; campo: 'date_created' | 'last_updated'; desde: string; offset?: number },
): Promise<ReclamacaoMl[]> {
  const params = new URLSearchParams({
    'players.user_id': contaId,
    'players.role': 'respondent',
    status: filtro.status,
    range: `${filtro.campo}:after:${dataDaBusca(filtro.desde)}`,
    sort: `${filtro.campo}:asc`,
    limit: String(RECLAMACOES_POR_PAGINA),
    offset: String(filtro.offset ?? 0),
  })
  const r = await ler<{ data?: ReclamacaoMl[] }>(acesso, `${ML}/post-purchase/v1/claims/search?${params}`)
  return r?.data ?? []
}

export function obterReclamacao(acesso: string, id: number | string) {
  return ler<ReclamacaoMl>(acesso, `${ML}/post-purchase/v1/claims/${id}`)
}

/** O que o Mercado Livre diz do caso (título, descrição, prazo e de quem é a próxima ação). */
export function obterDetalheDaReclamacao(acesso: string, id: number | string) {
  return ler<DetalheDaReclamacao>(acesso, `${ML}/post-purchase/v1/claims/${id}/detail`, {}, [400, 401, 403])
}

/** Motivo da reclamação em texto (o que o comprador escolheu). */
export async function obterMotivoDaReclamacao(acesso: string, motivoId: string): Promise<string | null> {
  const r = await ler<{ detail?: string | null }>(acesso, `${ML}/post-purchase/v1/claims/reasons/${motivoId}`, {}, [400, 401, 403])
  return r?.detail?.trim() || null
}

/** Devolução do produto ligada à reclamação (nulo quando não há devolução). */
export function obterDevolucao(acesso: string, reclamacaoId: number | string) {
  return ler<DevolucaoMl>(acesso, `${ML}/post-purchase/v2/claims/${reclamacaoId}/returns`, {}, [400, 401, 403])
}

/** Pedidos que viajam num envio (reclamação aberta pelo envio, não pelo pedido). */
export async function pedidosDoEnvio(acesso: string, envioId: number | string): Promise<number[]> {
  // Atenção: aqui o Mercado Livre devolve o número do pedido como TEXTO ("2000012345678901").
  const itens = await ler<Array<{ order_id?: number | string | null }>>(acesso, `${ML}/shipments/${envioId}/items`, {}, [400, 403])
  if (!Array.isArray(itens)) return []
  return [...new Set(itens.map((i) => Number(i.order_id)).filter((id) => Number.isSafeInteger(id) && id > 0))]
}
