import { TIPO_ACOMPANHAMENTO, statusDaAtividade } from '@/features/acompanhamento/status'
import 'server-only'

import { comprovantesMercadoPago } from '@/features/mercado-pago/comprovantes'
import { exigirEquipe } from '@/lib/auth'
import { termoBusca } from '@/lib/utils'
import type { CanalVenda, SituacaoFrete, StatusPagamento, StatusPedido } from '@/types'

export const PEDIDOS_POR_PAGINA = 30

export type FiltroFrete = SituacaoFrete | 'fixo_15' | 'outros'
export type FiltroPagamento = 'em_aberto' | StatusPagamento
/** Nota do Grupo VIP: liberados (nota emitida) ou VIP pagos ainda sem nota. */
export type FiltroNota = 'liberados' | 'sem_nota'

function statusDoFiltro(filtro?: FiltroPagamento): StatusPagamento[] | null {
  if (!filtro) return null
  return filtro === 'em_aberto' ? ['pendente', 'cobrado'] : [filtro]
}

export async function listarPedidos({
  busca,
  canal,
  pagamento,
  status,
  nota,
  pagina = 1,
}: {
  busca?: string
  canal?: CanalVenda
  pagamento?: FiltroPagamento
  status?: StatusPedido
  nota?: FiltroNota
  pagina?: number
}) {
  const { supabase } = await exigirEquipe()
  const inicio = (pagina - 1) * PEDIDOS_POR_PAGINA

  let consulta = supabase
    .from('vw_pedidos')
    .select('*', { count: 'exact' })
    .order('criado_em', { ascending: false })
    .range(inicio, inicio + PEDIDOS_POR_PAGINA - 1)

  if (canal) consulta = consulta.eq('canal', canal)
  if (status) consulta = consulta.eq('status', status)
  if (nota) {
    const { data: comNota, error } = await supabase.from('notas_vip_olist').select('pedido_id').eq('situacao', 'nota_gerada')
    if (error) throw error
    const ids = comNota.map((n) => n.pedido_id)
    if (nota === 'liberados') consulta = consulta.in('id', ids)
    else {
      consulta = consulta.eq('canal', 'grupo_vip').eq('status_pagamento', 'pago').neq('status', 'cancelado')
      if (ids.length) consulta = consulta.not('id', 'in', `(${ids.join(',')})`)
    }
  }
  const statusPagamento = statusDoFiltro(pagamento)
  if (statusPagamento) consulta = consulta.in('status_pagamento', statusPagamento).neq('status', 'cancelado')
  if (busca) {
    const numero = busca.replace(/\D/g, '')
    consulta = numero.length >= 4 && numero.length <= 9
      ? consulta.or(`numero.eq.${numero},cliente_nome.ilike.%${termoBusca(busca)}%`)
      : consulta.ilike('cliente_nome', `%${termoBusca(busca)}%`)
  }

  const { data, count, error } = await consulta
  if (error) throw error
  return { pedidos: data, total: count ?? 0 }
}

export async function obterPedido(id: string) {
  const { supabase } = await exigirEquipe()
  const { data } = await supabase
    .from('pedidos')
    .select('*, clientes(*), pre_vendas(id, titulo, slug), pedido_itens(*, pre_vendas(id, titulo, previsao_entrega))')
    .eq('id', id)
    .maybeSingle()
  return data
}

export async function atividadesDoPedido(id: string) {
  const { supabase } = await exigirEquipe()
  const { data } = await supabase
    .from('atividades')
    .select('*')
    .eq('pedido_id', id)
    .order('criado_em', { ascending: false })
  return data ?? []
}

/**
 * Cervejas que a equipe pode acrescentar a uma Caixa VIP: as das pré-vendas abertas e as das
 * pré-vendas que já estão na caixa (mesmo encerradas), com o preço e o que ainda sobra.
 */
export async function cervejasParaCaixa(preVendasDaCaixa: string[]) {
  const { supabase } = await exigirEquipe()
  const daCaixa = preVendasDaCaixa.length > 0 ? `,id.in.(${preVendasDaCaixa.join(',')})` : ''
  const { data: preVendas } = await supabase
    .from('vw_pre_vendas')
    .select('id, titulo, status_efetivo')
    .or(`status_efetivo.eq.ativa${daCaixa}`)
    .order('criado_em', { ascending: false })
  const ids = (preVendas ?? []).flatMap((p) => (p.id ? [p.id] : []))
  if (ids.length === 0) return []

  const { data: itens } = await supabase
    .from('vw_pre_venda_itens')
    .select('pre_venda_id, produto_id, nome, volume_ml, preco, restante')
    .in('pre_venda_id', ids)
    .order('ordem')

  return (preVendas ?? []).flatMap((pv) => {
    if (!pv.id) return []
    const cervejas = (itens ?? []).flatMap((i) =>
      i.pre_venda_id === pv.id && i.produto_id
        ? [{ produtoId: i.produto_id, nome: `${i.nome ?? 'Cerveja'}${i.volume_ml ? ` · ${i.volume_ml} ml` : ''}`, preco: Number(i.preco ?? 0), restante: i.restante }]
        : [],
    )
    return [{ id: pv.id, titulo: pv.titulo ?? 'Pré-venda', aberta: pv.status_efetivo === 'ativa', cervejas }]
  })
}

export type PreVendaParaCaixa = Awaited<ReturnType<typeof cervejasParaCaixa>>[number]

/** Pedidos com cliente e itens (Grupo VIP, impressão, cobranças). */
export async function pedidosComItens(filtros: {
  canal?: CanalVenda
  preVendaId?: string
  inicio?: string
  fim?: string
  pagamento?: FiltroPagamento
  frete?: FiltroFrete
  /** Só as Caixas VIP abertas (clientes ainda montando). */
  caixaAberta?: boolean
}) {
  const { supabase } = await exigirEquipe()

  let consulta = supabase
    .from('pedidos')
    .select(
      'id, numero, criado_em, pago_em, status, status_pagamento, total, subtotal, taxa_entrega, desconto, frete, caixa, cobrancas_enviadas, ultima_cobranca_em, endereco_entrega, observacoes, clientes(id, nome, whatsapp, tags), pre_vendas(titulo), pedido_itens(produto_id, pre_venda_id, descricao, quantidade, total, pre_vendas(titulo)), da_pre_venda:pedido_itens!inner(pre_venda_id), cobrancas_pix(mp_pagamento_id, link_mp, valor_pago, valor, pago_em)',
    )
    .neq('status', 'cancelado')
    // Filtra só as cobranças relacionadas, mantendo pedidos sem pagamento pelo Mercado Pago.
    .eq('cobrancas_pix.status', 'pago')
    .order('pago_em', { referencedTable: 'cobrancas_pix', ascending: false })
    .order('criado_em', { ascending: true })

  if (filtros.canal) consulta = consulta.eq('canal', filtros.canal)
  // Pré-venda: pedidos com pelo menos um item dela (uma Caixa VIP junta várias pré-vendas).
  if (filtros.preVendaId) consulta = consulta.eq('da_pre_venda.pre_venda_id', filtros.preVendaId)
  if (filtros.caixaAberta) consulta = consulta.eq('caixa', 'aberta')
  if (filtros.inicio) consulta = consulta.gte('criado_em', filtros.inicio)
  if (filtros.fim) consulta = consulta.lt('criado_em', filtros.fim)
  // Uma cotação também pode custar R$ 15. O valor e a modalidade são os do pedido.
  if (filtros.frete === 'fixo_15') {
    consulta = consulta.eq('frete', 'vip').eq('taxa_entrega', 15)
  } else if (filtros.frete === 'outros') {
    // Pedidos manuais podem não ter modalidade de frete.
    consulta = consulta.or('frete.is.null,frete.neq.vip,taxa_entrega.neq.15')
  } else if (filtros.frete) {
    consulta = consulta.eq('frete', filtros.frete)
  }
  const statusPagamento = statusDoFiltro(filtros.pagamento)
  if (statusPagamento) consulta = consulta.in('status_pagamento', statusPagamento)

  const { data, error } = await consulta
  if (error) throw error
  const ids = data.map((pedido) => pedido.id)
  const { data: atividades, error: erroAtividades } = ids.length
    ? await supabase.from('atividades').select('pedido_id, dados').in('pedido_id', ids).eq('tipo', TIPO_ACOMPANHAMENTO).order('criado_em', { ascending: false }).order('id', { ascending: false })
    : { data: [], error: null }
  if (erroAtividades) throw erroAtividades
  const statusPorPedido = new Map<string, ReturnType<typeof statusDaAtividade>>()
  for (const atividade of atividades ?? []) {
    if (atividade.pedido_id && !statusPorPedido.has(atividade.pedido_id)) statusPorPedido.set(atividade.pedido_id, statusDaAtividade(atividade.dados))
  }
  return data.map(({ cobrancas_pix, ...pedido }) => ({
    ...pedido,
    status_acompanhamento: statusPorPedido.get(pedido.id) ?? null,
    comprovantes: comprovantesMercadoPago(cobrancas_pix),
  }))
}

export type PedidoComItens = Awaited<ReturnType<typeof pedidosComItens>>[number]
