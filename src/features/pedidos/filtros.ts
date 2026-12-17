import { CANAIS, STATUS_PEDIDO } from '@/lib/rotulos'
import { param } from '@/lib/utils'
import type { CanalVenda, StatusPedido } from '@/types'

import type { FiltroNota, FiltroPagamento } from './queries'

const PAGAMENTOS: FiltroPagamento[] = ['em_aberto', 'pendente', 'cobrado', 'pago', 'estornado']

/** Filtros da lista de Pedidos (a mesma leitura na lista e na lista de separação). */
export function lerFiltrosPedidos(busca: Record<string, string | string[] | undefined>) {
  const canal = param(busca.canal) as CanalVenda | undefined
  const pagamento = param(busca.pagamento) as FiltroPagamento | undefined
  const status = param(busca.status) as StatusPedido | undefined
  const nota = param(busca.nota) as FiltroNota | undefined
  return {
    q: param(busca.q),
    canal: canal && canal in CANAIS ? canal : undefined,
    pagamento: pagamento && PAGAMENTOS.includes(pagamento) ? pagamento : undefined,
    status: status && status in STATUS_PEDIDO ? status : undefined,
    nota: nota === 'liberados' || nota === 'sem_nota' ? nota : undefined,
  }
}

/** Os filtros de volta na URL (só os preenchidos). */
export function filtrosNaUrl(filtros: Partial<Record<string, string | undefined>>) {
  const params = new URLSearchParams()
  for (const [chave, valor] of Object.entries(filtros)) if (valor) params.set(chave, valor)
  const texto = params.toString()
  return texto ? `?${texto}` : ''
}
