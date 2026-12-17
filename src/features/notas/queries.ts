import 'server-only'

import { exigirEquipe } from '@/lib/auth'
import type { Tables } from '@/types/database.types'

export type NotaVipDoPedido = Tables<'notas_vip_olist'> & {
  /** O pedido da Olist desta nota aparece como cancelado nos pedidos sincronizados. */
  canceladoNaOlist: boolean
}

/** A nota do Grupo VIP na Olist de um pedido do CRM (null se ninguém pediu ainda). */
export async function notaVipDoPedido(pedidoId: string): Promise<NotaVipDoPedido | null> {
  const { supabase } = await exigirEquipe()
  const { data } = await supabase.from('notas_vip_olist').select('*').eq('pedido_id', pedidoId).maybeSingle()
  if (!data) return null
  let canceladoNaOlist = false
  if (data.olist_pedido_id) {
    const { data: erp } = await supabase.from('pedidos_erp').select('situacao').eq('id', data.olist_pedido_id).maybeSingle()
    canceladoNaOlist = erp?.situacao === 2
  }
  return { ...data, canceladoNaOlist }
}
