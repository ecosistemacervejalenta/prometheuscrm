import 'server-only'

import { exigirEquipe } from '@/lib/auth'
import type { Tables } from '@/types/database.types'

import { notaNaLista, type EnderecoDoPedido, type NotaNaLista } from './olist-corpo'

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

type PedidoDaLista = {
  id: string | null
  canal: string | null
  status: string | null
  status_pagamento: string | null
  endereco_entrega: unknown
}

/**
 * Nota do Grupo VIP de cada pedido da lista de Pedidos (selo "Liberado p/ envio" e quem entra
 * na emissão em lote). Se a consulta falhar, a lista abre sem os selos.
 */
export async function notasDosPedidos(pedidos: PedidoDaLista[]): Promise<Record<string, NotaNaLista>> {
  const vip = pedidos.filter((p): p is PedidoDaLista & { id: string } => Boolean(p.id) && p.canal === 'grupo_vip' && p.status !== 'cancelado')
  if (!vip.length) return {}
  const { supabase } = await exigirEquipe()
  const ids = vip.map((p) => p.id)
  const [extras, notas] = await Promise.all([
    supabase.from('pedidos').select('id, caixa, frete, clientes(cpf)').in('id', ids),
    supabase
      .from('notas_vip_olist')
      .select('pedido_id, situacao, olist_nota_numero, olist_pedido_id, erro, erro_incerto, pedida_em, iniciada_em')
      .in('pedido_id', ids),
  ])
  if (extras.error || notas.error) {
    console.error('[notas] selos da lista de pedidos', extras.error ?? notas.error)
    return {}
  }
  const idsOlist = notas.data.map((n) => n.olist_pedido_id).filter((id): id is number => id !== null)
  const cancelados = new Set<number>()
  if (idsOlist.length) {
    const { data } = await supabase.from('pedidos_erp').select('id').in('id', idsOlist).eq('situacao', 2)
    for (const p of data ?? []) cancelados.add(p.id)
  }

  const agora = Date.now()
  const resultado: Record<string, NotaNaLista> = {}
  for (const p of vip) {
    const extra = extras.data.find((e) => e.id === p.id)
    const n = notas.data.find((x) => x.pedido_id === p.id)
    const nota = notaNaLista(
      {
        canal: p.canal,
        status: p.status,
        status_pagamento: p.status_pagamento,
        caixa: extra?.caixa ?? null,
        frete: extra?.frete ?? null,
        cpf: extra?.clientes?.cpf ?? null,
        endereco_entrega: (p.endereco_entrega ?? null) as EnderecoDoPedido | null,
      },
      n ? { ...n, canceladoNaOlist: n.olist_pedido_id !== null && cancelados.has(n.olist_pedido_id) } : null,
      agora,
    )
    if (nota) resultado[p.id] = nota
  }
  return resultado
}
