import { ETAPAS, temAcompanhamento, type StatusAcompanhamento } from '@/features/acompanhamento/status'
import type { FiltroFrete, FiltroPagamento } from '@/features/pedidos/queries'
import { param } from '@/lib/utils'

export const PAGAMENTOS = {
  pago: 'Pagos',
  em_aberto: 'Não pagos',
  pendente: 'Ainda não cobrados',
  cobrado: 'Cobrados e não pagos',
  estornado: 'Estornados',
} satisfies Record<FiltroPagamento, string>

export const FRETES = {
  fixo_15: 'Fixo R$ 15',
  outros: 'Outros fretes',
  a_cotar: 'A cotar',
  cotado: 'Cotado',
  vip: 'VIP de qualquer valor',
} satisfies Record<FiltroFrete, string>

/** Etapa do acompanhamento da Caixa VIP; `sem_etapa` = caixa paga em que a equipe ainda não escolheu. */
export type FiltroEtapa = StatusAcompanhamento | 'sem_etapa'

export const ETAPAS_DO_FILTRO: Record<FiltroEtapa, string> = {
  ...(Object.fromEntries(ETAPAS.map((e) => [e.id, e.curto])) as Record<StatusAcompanhamento, string>),
  sem_etapa: 'Sem etapa',
}

/** Em que etapa o pedido entra no filtro (null = ainda não há o que acompanhar). */
export function etapaDoPedido(pedido: {
  caixa: string | null
  status_pagamento: string | null
  status_acompanhamento: StatusAcompanhamento | null
}): FiltroEtapa | null {
  if (!temAcompanhamento(pedido)) return null
  return pedido.status_acompanhamento ?? 'sem_etapa'
}

export function filtrosVip(busca: Record<string, string | string[] | undefined>) {
  return {
    pre_venda: param(busca.pre_venda),
    de: param(busca.de),
    ate: param(busca.ate),
    pagamento: (Object.keys(PAGAMENTOS) as FiltroPagamento[]).find((p) => p === param(busca.pagamento)),
    frete: (Object.keys(FRETES) as FiltroFrete[]).find((f) => f === param(busca.frete)),
    caixa: param(busca.caixa) === 'aberta' ? 'aberta' : undefined,
    etapa: (Object.keys(ETAPAS_DO_FILTRO) as FiltroEtapa[]).find((e) => e === param(busca.etapa)),
  }
}

export type FiltrosVip = ReturnType<typeof filtrosVip>

export function linkVip(filtros: Partial<FiltrosVip>) {
  const busca = new URLSearchParams()
  for (const [chave, valor] of Object.entries(filtros)) {
    if (valor) busca.set(chave, valor)
  }
  return busca.size ? `/grupo-vip?${busca}` : '/grupo-vip'
}

/** Etiquetas de envio: de um pedido (`pedido`) ou de todos os pedidos do filtro do Grupo VIP. */
export function linkEtiquetas(filtros: Partial<FiltrosVip> & { pedido?: string; formato?: string }) {
  const busca = new URLSearchParams()
  for (const [chave, valor] of Object.entries(filtros)) {
    if (valor) busca.set(chave, valor)
  }
  return busca.size ? `/grupo-vip/etiquetas?${busca}` : '/grupo-vip/etiquetas'
}
