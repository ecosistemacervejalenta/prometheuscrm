import 'server-only'

import { exigirEquipe } from '@/lib/auth'

import { caixaVipDoProduto, type CervejaComLotes } from './queries'
import {
  diaEmBrasilia,
  montarRastreio,
  type CancelamentoParaRastreio,
  type EventoParaRastreio,
  type ItemDePedidoOlist,
  type LancamentoVipParaRastreio,
  type PartidaDoRastreio,
  type PedidoOlistDaVendaMl,
  type ResultadoDoRastreio,
  type VendaMlParaRastreio,
} from './rastreio-conta'

/**
 * Rastrear estoque: junta o que o CRM já gravou sobre esta cerveja desde o último balanço e monta
 * a conta (rastreio-conta.ts). SÓ LÊ o banco do CRM — não consulta a Olist nem o Mercado Livre
 * (o número da Olist é o da última leitura; "Atualizar da Olist" lê de novo).
 */

/** Ids por consulta (vão no endereço do pedido ao banco). */
const POR_CONSULTA = 100
const EVENTOS_NO_MAXIMO = 2000

const numeroOuNull = (v: unknown) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v))
const objeto = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})
const emPartes = <T,>(lista: T[]) => Array.from({ length: Math.ceil(lista.length / POR_CONSULTA) }, (_, i) => lista.slice(i * POR_CONSULTA, (i + 1) * POR_CONSULTA))
const diaAnterior = (dia: string) => {
  const d = new Date(`${dia}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() - 1)
  return d.toISOString().slice(0, 10)
}

export async function rastrearEstoque(cerveja: CervejaComLotes): Promise<ResultadoDoRastreio> {
  const { supabase } = await exigirEquipe()
  const olistId = cerveja.olist_id
  try {
    // 1) De onde a conta parte: o último balanço (ou, sem balanço, quando a cerveja entrou no controle).
    const { data: inicio, error: erroInicio } = await supabase
      .from('lote_movimentos')
      .select('id, tipo, estoque_depois, detalhes, criado_em, perfis(nome)')
      .eq('olist_id', olistId)
      .in('tipo', ['balanco', 'cerveja_cadastrada'])
      .order('criado_em', { ascending: false })
      .order('id', { ascending: false })
      .limit(1)
      .maybeSingle()
    if (erroInicio) throw erroInicio
    const quantidade = numeroOuNull(inicio?.estoque_depois)
    if (!inicio || quantidade === null) return { tipo: 'sem_partida' }
    const detalhesInicio = objeto(inicio.detalhes)
    const partida: PartidaDoRastreio = {
      tipo: inicio.tipo === 'balanco' ? 'balanco' : 'cadastro',
      eventoId: inicio.id,
      em: inicio.criado_em,
      quantidade,
      olistDepois: inicio.tipo === 'balanco' ? numeroOuNull(detalhesInicio.conferido_na_olist) : null,
      autor: inicio.perfis?.nome ?? null,
    }
    const desde = diaAnterior(diaEmBrasilia(partida.em))

    // 2) O que aconteceu depois, em paralelo.
    const [eventos, itens, kits, mlSemItens, listagem, vipAbertos, vipEnviados, caixaVip] = await Promise.all([
      supabase
        .from('lote_movimentos')
        .select('id, tipo, quantidade, estoque_antes, estoque_depois, origem, detalhes, criado_em')
        .eq('olist_id', olistId)
        .eq('tipo', 'leitura_olist')
        .gt('criado_em', partida.em)
        .order('criado_em')
        .order('id')
        .limit(EVENTOS_NO_MAXIMO),
      supabase
        .from('pedidos_erp_itens')
        .select('quantidade, kit_sku, kit_nome, movimento_id, pedidos_erp!inner(id, numero, canal, ecommerce, situacao, data_pedido, numero_ecommerce, itens_lidos_em)')
        .eq('olist_produto_id', olistId)
        .gte('pedidos_erp.data_pedido', desde)
        .limit(EVENTOS_NO_MAXIMO),
      // Kits da Olist com esta cerveja dentro (para achar as vendas do ML feitas em kit).
      // jsonb @> : o valor vai como texto JSON (um array JS viraria array do Postgres).
      supabase.from('olist_custos').select('sku, componentes').eq('tipo', 'K').contains('componentes', JSON.stringify([{ olist_id: olistId }])),
      supabase.from('pedidos_erp').select('data_pedido').eq('canal', 'mercado_livre').is('itens_lidos_em', null).gte('data_pedido', desde),
      supabase.from('pedidos_erp').select('sincronizado_em').order('sincronizado_em', { ascending: false }).limit(1).maybeSingle(),
      supabase
        .from('movimentos_estoque_olist')
        .select('id, tipo, quantidade, status, pedido_numero, criado_em, enviado_em')
        .eq('olist_produto_id', olistId)
        .in('status', ['pendente', 'enviando', 'erro', 'conferir']),
      supabase
        .from('movimentos_estoque_olist')
        .select('id, tipo, quantidade, status, pedido_numero, criado_em, enviado_em')
        .eq('olist_produto_id', olistId)
        .eq('status', 'enviado')
        .gt('enviado_em', partida.em),
      caixaVipDoProduto(olistId),
    ])
    for (const r of [eventos, itens, mlSemItens, listagem, vipAbertos, vipEnviados]) if (r.error) throw r.error

    const eventosDoRastreio: EventoParaRastreio[] = (eventos.data ?? []).map((m) => ({
      id: m.id,
      tipo: m.tipo,
      quantidade: numeroOuNull(m.quantidade),
      estoqueAntes: numeroOuNull(m.estoque_antes),
      estoqueDepois: numeroOuNull(m.estoque_depois),
      origem: m.origem,
      detalhes: objeto(m.detalhes),
      criadoEm: m.criado_em,
    }))

    const itensDePedidos: ItemDePedidoOlist[] = (itens.data ?? []).map((i) => ({
      pedidoId: i.pedidos_erp.id,
      numero: i.pedidos_erp.numero,
      canal: i.pedidos_erp.canal,
      ecommerce: i.pedidos_erp.ecommerce,
      situacao: i.pedidos_erp.situacao,
      data: i.pedidos_erp.data_pedido,
      numeroEcommerce: i.pedidos_erp.numero_ecommerce,
      itensLidosEm: i.pedidos_erp.itens_lidos_em,
      quantidade: Number(i.quantidade),
      kitSku: i.kit_sku,
      kitNome: i.kit_nome,
      movimentoId: i.movimento_id,
    }))

    const lancamentosVip: LancamentoVipParaRastreio[] = [...(vipAbertos.data ?? []), ...(vipEnviados.data ?? [])].map((l) => ({
      id: l.id,
      tipo: l.tipo === 'E' ? 'E' : 'S',
      quantidade: l.quantidade,
      status: l.status,
      caixa: l.pedido_numero === null ? null : Number(l.pedido_numero),
      criadoEm: l.criado_em,
      enviadoEm: l.enviado_em,
    }))

    // 3) Pedidos cancelados que baixaram depois da partida: a decisão da equipe sobre o estoque.
    const cancelados = [
      ...new Set(
        eventosDoRastreio.flatMap((ev) =>
          (Array.isArray(ev.detalhes.vendas) ? (ev.detalhes.vendas as Array<Record<string, unknown>>) : []).flatMap((v) =>
            v.cancelado === true && numeroOuNull(v.pedido_id) !== null ? [Number(v.pedido_id)] : [],
          ),
        ),
      ),
    ]

    // 4) Mercado Livre: vendas desta cerveja (sozinha ou em kit) depois da partida.
    const porKit = new Map<string, number>()
    if (!kits.error) {
      for (const k of kits.data ?? []) {
        const dentro = (Array.isArray(k.componentes) ? k.componentes : []).find((c) => objeto(c).olist_id === olistId)
        const qtd = numeroOuNull(objeto(dentro).quantidade)
        if (k.sku && qtd) porKit.set(k.sku, qtd)
      }
    }
    const skus = [cerveja.sku, ...porKit.keys()].filter(Boolean)
    const [vendasMlBrutas, cancelamentos] = await Promise.all([
      skus.length
        ? supabase
            .from('ml_venda_itens')
            .select('sku, quantidade, cancelado, ml_vendas!inner(id, vendida_em, status, logistica)')
            .in('sku', skus)
            .eq('cancelado', false)
            .gt('ml_vendas.vendida_em', partida.em)
            .limit(EVENTOS_NO_MAXIMO)
        : null,
      cancelados.length ? supabase.from('lotes_cancelamentos').select('id, pedido_id, status').in('pedido_id', cancelados) : null,
    ])
    // Sem as vendas do ML (ex.: módulo desligado), a conta segue só com a Olist e avisa.
    if (vendasMlBrutas?.error) console.error('[lotes] rastreio: vendas do ML', vendasMlBrutas.error.message)
    if (cancelamentos?.error) console.error('[lotes] rastreio: cancelamentos', cancelamentos.error.message)
    if (kits.error) console.error('[lotes] rastreio: kits', kits.error.message)

    const vendasMl: VendaMlParaRastreio[] | null =
      vendasMlBrutas?.error || kits.error
        ? null
        : (vendasMlBrutas?.data ?? []).map((i) => ({
            id: String(i.ml_vendas.id),
            vendidaEm: i.ml_vendas.vendida_em,
            status: i.ml_vendas.status,
            logistica: i.ml_vendas.logistica,
            unidades: i.quantidade * (i.sku === cerveja.sku ? 1 : (porKit.get(i.sku ?? '') ?? 1)),
            kitSku: i.sku === cerveja.sku ? null : i.sku,
          }))

    // 5) O pedido da Olist de cada venda do ML (o número da venda é o numero_ecommerce de lá).
    const idsMl = [...new Set((vendasMl ?? []).map((v) => v.id))]
    const pedidosDasVendasMl: PedidoOlistDaVendaMl[] = []
    for (const parte of emPartes(idsMl)) {
      const { data, error } = await supabase
        .from('pedidos_erp')
        .select('id, numero, situacao, numero_ecommerce, itens_lidos_em, pedidos_erp_itens(olist_produto_id)')
        .in('numero_ecommerce', parte)
      if (error) throw error
      for (const p of data) {
        if (!p.numero_ecommerce) continue
        pedidosDasVendasMl.push({
          numeroEcommerce: p.numero_ecommerce,
          pedidoId: p.id,
          numero: p.numero,
          situacao: p.situacao,
          itensLidos: Boolean(p.itens_lidos_em),
          temEstaCerveja: p.pedidos_erp_itens.some((i) => i.olist_produto_id === olistId),
        })
      }
    }

    const rastreio = montarRastreio({
      agora: new Date().toISOString(),
      cerveja: { estoqueOlist: cerveja.estoque_olist, estoqueLidoEm: cerveja.estoque_lido_em, leituraErro: cerveja.leitura_erro },
      partida,
      eventos: eventosDoRastreio,
      itensDePedidos,
      vendasMl,
      pedidosDasVendasMl,
      diasComPedidosMlSemItens: [...new Set((mlSemItens.data ?? []).map((p) => p.data_pedido))],
      pedidosListadosEm: listagem.data?.sincronizado_em ?? null,
      lancamentosVip,
      cancelamentos: (cancelamentos?.data ?? []).map((c): CancelamentoParaRastreio => ({ id: c.id, pedidoId: c.pedido_id, status: c.status })),
      caixaVip,
    })
    return rastreio ? { tipo: 'ok', rastreio } : { tipo: 'sem_partida' }
  } catch (erro) {
    console.error('[lotes] rastreio', erro)
    return { tipo: 'erro', mensagem: 'Não foi possível montar o rastreio agora. Tente de novo em instantes.' }
  }
}
