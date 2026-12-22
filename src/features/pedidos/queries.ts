import { TIPO_ACOMPANHAMENTO, statusDaAtividade } from '@/features/acompanhamento/status'
import 'server-only'

import { comprovantesMercadoPago } from '@/features/mercado-pago/comprovantes'
import { lerKit } from '@/features/produtos/kit'
import { exigirEquipe } from '@/lib/auth'
import type { Endereco } from '@/lib/format'
import { termoBusca } from '@/lib/utils'
import type { CanalVenda, SituacaoFrete, StatusPagamento, StatusPedido } from '@/types'

import { linhasDeSeparacao, unidadesDaSeparacao, type LinhaDeSeparacao } from './separacao'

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
  limite = PEDIDOS_POR_PAGINA,
}: {
  busca?: string
  canal?: CanalVenda
  pagamento?: FiltroPagamento
  status?: StatusPedido
  nota?: FiltroNota
  pagina?: number
  /** Pedidos por página (a lista de separação pede mais de uma vez). */
  limite?: number
}) {
  const { supabase } = await exigirEquipe()
  const inicio = (pagina - 1) * limite

  let consulta = supabase
    .from('vw_pedidos')
    .select('*', { count: 'exact' })
    .order('criado_em', { ascending: false })
    .range(inicio, inicio + limite - 1)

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
      'id, numero, canal, criado_em, pago_em, status, status_pagamento, total, subtotal, taxa_entrega, desconto, frete, caixa, cobrancas_enviadas, ultima_cobranca_em, endereco_entrega, observacoes, clientes(id, nome, whatsapp, tags), pre_vendas(titulo), pedido_itens(produto_id, pre_venda_id, descricao, quantidade, total, pre_vendas(titulo)), da_pre_venda:pedido_itens!inner(pre_venda_id), cobrancas_pix(mp_pagamento_id, link_mp, valor_pago, valor, pago_em)',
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

/** Até quantos pedidos a lista de separação mostra de uma vez (os mais recentes do filtro). */
export const LIMITE_SEPARACAO = 100

export type PedidoParaSeparar = {
  id: string
  numero: number
  canal: CanalVenda
  frete: SituacaoFrete | null
  observacoes: string | null
  cliente: string
  cidade: string | null
  uf: string | null
  notaFiscal: string | null
  linhas: LinhaDeSeparacao[]
  unidades: number
}

/** O que embalar em cada pedido (lista de separação), em ordem de número. Cancelados ficam de fora. */
export async function pedidosParaSeparar(ids: string[]): Promise<PedidoParaSeparar[]> {
  if (!ids.length) return []
  const { supabase } = await exigirEquipe()
  const { data, error } = await supabase
    .from('pedidos')
    .select(
      'id, numero, canal, frete, observacoes, endereco_entrega, clientes(nome), notas_vip_olist(situacao, olist_nota_numero), ' +
        'pedido_itens(quantidade, descricao, produto_id, produtos(nome, imagem_url, fotos, volume_ml, cervejaria, cervejas_do_kit))',
    )
    .in('id', ids)
    .neq('status', 'cancelado')
    .order('numero')
  if (error) throw error

  return (data as unknown as LinhaSeparacaoDoBanco[]).map((p) => {
    const linhas = linhasDeSeparacao(
      p.pedido_itens.map((i) => ({
        produto_id: i.produto_id,
        nome: i.produtos?.nome ?? null,
        descricao: i.descricao,
        quantidade: Number(i.quantidade),
        foto: i.produtos?.imagem_url || i.produtos?.fotos?.[0] || null,
        cervejaria: i.produtos?.cervejaria ?? null,
        volume_ml: i.produtos?.volume_ml ?? null,
        kit: lerKit(i.produtos?.cervejas_do_kit).map((c) => ({ nome: c.nome, quantidade: c.quantidade })),
      })),
    )
    const nota = Array.isArray(p.notas_vip_olist) ? p.notas_vip_olist[0] : p.notas_vip_olist
    const endereco = (p.endereco_entrega ?? {}) as { cidade?: string | null; uf?: string | null }
    return {
      id: p.id,
      numero: p.numero,
      canal: p.canal,
      frete: p.frete,
      observacoes: p.observacoes?.trim() || null,
      cliente: p.clientes?.nome ?? 'Cliente sem nome',
      cidade: endereco.cidade?.trim() || null,
      uf: endereco.uf?.trim() || null,
      notaFiscal: nota?.situacao === 'nota_gerada' ? (nota.olist_nota_numero ?? 'emitida') : null,
      linhas,
      unidades: unidadesDaSeparacao(linhas),
    }
  })
}

type LinhaSeparacaoDoBanco = {
  id: string
  numero: number
  canal: CanalVenda
  frete: SituacaoFrete | null
  observacoes: string | null
  endereco_entrega: unknown
  clientes: { nome: string } | null
  notas_vip_olist: { situacao: string; olist_nota_numero: string | null } | { situacao: string; olist_nota_numero: string | null }[] | null
  pedido_itens: {
    quantidade: number
    descricao: string | null
    produto_id: string | null
    produtos: {
      nome: string
      imagem_url: string | null
      fotos: string[] | null
      volume_ml: number | null
      cervejaria: string | null
      cervejas_do_kit: unknown
    } | null
  }[]
}

/** Até quantas etiquetas de envio saem de uma vez (os pedidos mais antigos do filtro primeiro). */
export const LIMITE_ETIQUETAS = 100

export type PedidoParaEtiqueta = {
  id: string
  numero: number
  cliente: string
  whatsapp: string | null
  endereco: Endereco | null
  unidades: number
  notaFiscal: string | null
  caixaAberta: boolean
}

/** Dados da etiqueta de envio (cliente, endereço completo, unidades), em ordem de número. Cancelados ficam de fora. */
export async function pedidosParaEtiqueta(ids: string[]): Promise<PedidoParaEtiqueta[]> {
  if (!ids.length) return []
  const { supabase } = await exigirEquipe()
  const { data, error } = await supabase
    .from('pedidos')
    .select('id, numero, caixa, endereco_entrega, clientes(nome, whatsapp), notas_vip_olist(situacao, olist_nota_numero), pedido_itens(quantidade)')
    .in('id', ids.slice(0, LIMITE_ETIQUETAS))
    .neq('status', 'cancelado')
    .order('numero')
  if (error) throw error

  return data.map((p) => {
    const nota = Array.isArray(p.notas_vip_olist) ? p.notas_vip_olist[0] : p.notas_vip_olist
    return {
      id: p.id,
      numero: p.numero,
      cliente: p.clientes?.nome?.trim() || 'Cliente sem nome',
      whatsapp: p.clientes?.whatsapp ?? null,
      endereco: (p.endereco_entrega ?? null) as Endereco | null,
      unidades: p.pedido_itens.reduce((s, i) => s + Number(i.quantidade), 0),
      notaFiscal: nota?.situacao === 'nota_gerada' ? (nota.olist_nota_numero ?? 'emitida') : null,
      caixaAberta: p.caixa === 'aberta',
    }
  })
}
