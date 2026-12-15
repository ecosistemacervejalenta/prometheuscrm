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

export function filtrosVip(busca: Record<string, string | string[] | undefined>) {
  return {
    pre_venda: param(busca.pre_venda),
    de: param(busca.de),
    ate: param(busca.ate),
    pagamento: (Object.keys(PAGAMENTOS) as FiltroPagamento[]).find((p) => p === param(busca.pagamento)),
    frete: (Object.keys(FRETES) as FiltroFrete[]).find((f) => f === param(busca.frete)),
    caixa: param(busca.caixa) === 'aberta' ? 'aberta' : undefined,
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
