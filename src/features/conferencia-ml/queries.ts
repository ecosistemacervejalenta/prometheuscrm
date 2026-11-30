import 'server-only'

import { statusMarketplaces } from '@/features/marketplaces/queries'
import { exigirEquipe } from '@/lib/auth'
import { inicioDoDia, somarDias } from '@/lib/datas'
import { termoBusca } from '@/lib/utils'
import type { Database } from '@/types/database.types'

import { aReceberDoCaso, PENDENCIAS_DA_EQUIPE, urgenciaDoCaso, vezDoCaso, type ResultadoDeCasos, type VisaoDeCasos } from './casos-rotulos'
import type { TipoDeCaso } from './casos'
import type { FiltroSituacao } from './rotulos'

type Supabase = Awaited<ReturnType<typeof exigirEquipe>>['supabase']

export type VendaMl = Database['public']['Tables']['ml_vendas']['Row']
export type ItemVendaMl = Database['public']['Tables']['ml_venda_itens']['Row']
export type AvisoDePrejuizo = Database['public']['Tables']['ml_avisos_prejuizo']['Row']
export type ConfigDaConferencia = Database['public']['Tables']['ml_conferencia']['Row']
export type VendaMlComItens = VendaMl & { ml_venda_itens: ItemVendaMl[] }

export type FiltrosVendasMl = {
  /** Datas inclusivas "AAAA-MM-DD" (Brasília). */
  inicio: string
  fim: string
  situacao?: FiltroSituacao
  busca?: string
}

export const VENDAS_ML_POR_PAGINA = 30

/** Janela [início do dia, início do dia seguinte ao fim) em instantes. */
export function janela(inicio: string, fim: string) {
  return { de: inicioDoDia(inicio), ate: inicioDoDia(somarDias(fim, 1)) }
}

/** Estado da conferência: conexão com o Mercado Livre, parâmetros e sincronização. */
export async function estadoDaConferencia() {
  const { supabase, perfil } = await exigirEquipe()
  const [status, config] = await Promise.all([statusMarketplaces(), supabase.from('ml_conferencia').select('*').eq('id', 1).maybeSingle()])
  // Tabela ainda não criada (migration por aplicar): a tela avisa em vez de quebrar.
  const semTabela = config.error?.code === 'PGRST205' || config.error?.code === '42P01'
  if (config.error && !semTabela) throw config.error
  // Casos que dependem da equipe (contagem da aba). Nulo enquanto a tabela dos casos não existe.
  const casos = semTabela ? null : await supabase.from('ml_casos').select('id', { count: 'exact', head: true }).is('conferido_em', null).overlaps('pendencias', PENDENCIAS_DA_EQUIPE)
  return {
    conectado: status.mercado_livre.conectado,
    config: semTabela ? null : config.data,
    admin: perfil.papel === 'admin',
    casosDaEquipe: casos && !casos.error ? (casos.count ?? 0) : null,
  }
}

type SomaDaVenda = Pick<VendaMl, 'status' | 'situacao' | 'valor_produtos' | 'tarifas' | 'frete_loja' | 'liquido' | 'custo_produtos' | 'resultado' | 'itens_com_prejuizo' | 'imposto' | 'custo_extra' | 'revisar'>

export type ResumoDoPeriodo = {
  /** Vendas pagas (com ou sem custo). */
  vendas: number
  vendido: number
  tarifas: number
  frete: number
  liquido: number
  /** Só das vendas com custo completo: é com elas que o resultado fecha. */
  conferidas: number
  vendidoConferido: number
  custo: number
  imposto: number
  custoExtra: number
  resultado: number
  comPrejuizo: number
  perda: number
  semCusto: number
  canceladas: number
  paraConferir: number
}

function resumir(linhas: SomaDaVenda[]): ResumoDoPeriodo {
  const r: ResumoDoPeriodo = {
    vendas: 0, vendido: 0, tarifas: 0, frete: 0, liquido: 0, conferidas: 0, vendidoConferido: 0, custo: 0, imposto: 0, custoExtra: 0,
    resultado: 0, comPrejuizo: 0, perda: 0, semCusto: 0, canceladas: 0, paraConferir: 0,
  }
  for (const v of linhas) {
    if (v.status === 'cancelada') r.canceladas++
    if (v.status !== 'paga') continue
    r.vendas++
    r.vendido += Number(v.valor_produtos)
    r.tarifas += Number(v.tarifas)
    r.frete += Number(v.frete_loja)
    r.liquido += Number(v.liquido)
    if (v.revisar) r.paraConferir++
    if (v.situacao === 'sem_custo') r.semCusto++
    if (v.situacao === 'prejuizo' || v.itens_com_prejuizo > 0) r.comPrejuizo++
    if (v.resultado === null) continue
    r.conferidas++
    r.vendidoConferido += Number(v.valor_produtos)
    r.custo += Number(v.custo_produtos ?? 0)
    r.imposto += Number(v.imposto)
    r.custoExtra += Number(v.custo_extra)
    r.resultado += Number(v.resultado)
    if (Number(v.resultado) < 0) r.perda += Number(v.resultado)
  }
  return r
}

function noPeriodo<T extends { gte: (c: string, v: string) => T; lt: (c: string, v: string) => T }>(consulta: T, f: Pick<FiltrosVendasMl, 'inicio' | 'fim'>): T {
  const { de, ate } = janela(f.inicio, f.fim)
  return consulta.gte('vendida_em', de).lt('vendida_em', ate)
}

/** Vendas do período (paginadas, com os itens) + o resumo do período inteiro. */
export async function listarVendasMl(filtros: FiltrosVendasMl, pagina = 1) {
  const { supabase } = await exigirEquipe()
  const inicio = (pagina - 1) * VENDAS_ML_POR_PAGINA

  let lista = noPeriodo(supabase.from('ml_vendas').select('*, ml_venda_itens(*)', { count: 'exact' }), filtros)
  switch (filtros.situacao) {
    case 'prejuizo':
      lista = lista.eq('status', 'paga').or('situacao.eq.prejuizo,itens_com_prejuizo.gt.0')
      break
    case 'revisar':
      lista = lista.not('revisar', 'is', null)
      break
    case undefined:
      break
    default:
      lista = lista.eq('situacao', filtros.situacao)
  }
  const termo = filtros.busca ? termoBusca(filtros.busca).replace(/^#/, '').toLowerCase() : ''
  // "sku:440" (link da aba Por produto) acha o SKU exato; o resto procura em qualquer parte.
  if (/^sku:\S+$/.test(termo)) lista = lista.ilike('busca', `% ${termo} %`)
  else if (termo) lista = lista.ilike('busca', `%${termo}%`)

  const [pagina_, somas] = await Promise.all([
    lista.order('vendida_em', { ascending: false }).range(inicio, inicio + VENDAS_ML_POR_PAGINA - 1),
    noPeriodo(
      supabase.from('ml_vendas').select('status, situacao, valor_produtos, tarifas, frete_loja, liquido, custo_produtos, resultado, itens_com_prejuizo, imposto, custo_extra, revisar'),
      filtros,
    ).limit(10_000),
  ])
  if (pagina_.error) throw pagina_.error
  if (somas.error) throw somas.error
  return { vendas: (pagina_.data ?? []) as VendaMlComItens[], total: pagina_.count ?? 0, resumo: resumir(somas.data ?? []) }
}

/** Uma venda com os itens e os avisos de prejuízo dela. */
export async function obterVendaMl(id: number) {
  const { supabase, perfil } = await exigirEquipe()
  const [venda, avisos] = await Promise.all([
    supabase.from('ml_vendas').select('*, ml_venda_itens(*)').eq('id', id).maybeSingle(),
    supabase.from('ml_avisos_prejuizo').select('*').eq('venda_id', id).order('criado_em'),
  ])
  if (venda.error) throw venda.error
  if (!venda.data) return null
  const itens = [...venda.data.ml_venda_itens].sort((a, b) => a.pedido_id - b.pedido_id || a.linha - b.linha)
  return { venda: { ...venda.data, ml_venda_itens: itens } as VendaMlComItens, avisos: avisos.data ?? [], admin: perfil.papel === 'admin' }
}

export type ProdutoNoPeriodo = Database['public']['Functions']['ml_resultado_por_produto']['Returns'][number]

/** Resultado de cada produto (SKU) no período, do pior para o melhor; sem custo no fim. */
export async function resultadoPorProduto(inicio: string, fim: string): Promise<ProdutoNoPeriodo[]> {
  const { supabase } = await exigirEquipe()
  const { de, ate } = janela(inicio, fim)
  const { data, error } = await supabase.rpc('ml_resultado_por_produto', { p_inicio: de, p_fim: ate })
  if (error) throw error
  return (data ?? []).sort((a, b) => {
    if (a.sem_custo !== b.sem_custo) return a.sem_custo ? 1 : -1
    return Number(a.resultado ?? 0) / Math.max(Number(a.unidades), 1) - Number(b.resultado ?? 0) / Math.max(Number(b.unidades), 1)
  })
}

/** Últimos avisos de prejuízo (e testes) mandados por WhatsApp. */
export async function ultimosAvisosDePrejuizo(supabase: Supabase, limite = 12): Promise<AvisoDePrejuizo[]> {
  const { data, error } = await supabase.from('ml_avisos_prejuizo').select('*').order('criado_em', { ascending: false }).limit(limite)
  if (error) throw error
  return data ?? []
}

/** Números do catálogo de custos lido da Olist. */
export async function resumoDoCatalogo(supabase: Supabase) {
  const [total, semCusto] = await Promise.all([
    supabase.from('olist_custos').select('olist_id', { count: 'exact', head: true }).neq('situacao', 'E'),
    supabase.from('olist_custos').select('olist_id', { count: 'exact', head: true }).eq('situacao', 'A').lte('preco_custo', 0).lte('custo_medio', 0),
  ])
  return { produtos: total.count ?? 0, ativosSemCusto: semCusto.count ?? 0 }
}

// ---------------------------------------------------------------------------------------------
// Devoluções e estornos

export type CasoMlNaTela = Database['public']['Tables']['ml_casos']['Row'] & {
  conferente: { nome: string } | null
  autor: { nome: string } | null
  /** A venda está na conferência (dá para abrir a conta dela). */
  vendaConferida: boolean
}

export const CASOS_POR_PAGINA = 20
/** A lista "em aberto" vem inteira (é curta e aparece em dois grupos); acima disso, a tela avisa. */
export const LIMITE_DE_CASOS_EM_ABERTO = 200

export type FiltrosDeCasos = { ver: VisaoDeCasos; resultado?: ResultadoDeCasos; tipo?: TipoDeCaso; busca?: string }

export type ResumoDosCasosMl = {
  /** Em aberto: a equipe tem o que fazer (responder, conferir, cobrar). */
  daEquipe: number
  responder: number
  /** Em aberto: só esperando o Mercado Livre (saem da lista sozinhos). */
  doMercadoLivre: number
  /** Casos em aberto com dinheiro a receber, e quanto (retido + a liberar + prometido). */
  casosAReceber: number
  aReceber: number
  /** Últimos 90 dias. */
  cobertos: number
  valorCoberto: number
  perdas: number
  valorPerdido: number
}

const DIAS_DO_BALANCO = 90

/** Casos + os números do topo da tela. Nulo: a tabela dos casos ainda não existe. */
export async function listarCasosMl(filtros: FiltrosDeCasos, pagina = 1) {
  const { supabase } = await exigirEquipe()
  const emAberto = filtros.ver === 'acompanhar'
  const inicio = emAberto ? 0 : (pagina - 1) * CASOS_POR_PAGINA
  const fim = emAberto ? LIMITE_DE_CASOS_EM_ABERTO - 1 : inicio + CASOS_POR_PAGINA - 1

  let lista = supabase
    .from('ml_casos')
    .select('*, conferente:perfis!ml_casos_conferido_por_fkey(nome), autor:perfis!ml_casos_criado_por_fkey(nome)', { count: 'exact' })
  if (emAberto) lista = lista.is('conferido_em', null).filter('pendencias', 'neq', '{}')
  else if (filtros.resultado === 'perdas') lista = lista.eq('desfecho', 'perda')
  else if (filtros.resultado === 'cobertos') lista = lista.eq('desfecho', 'ml_cobriu')
  else if (filtros.resultado === 'conferidos') lista = lista.not('conferido_em', 'is', null)
  if (filtros.tipo) lista = lista.eq('tipo', filtros.tipo)
  const termo = filtros.busca ? termoBusca(filtros.busca).replace(/["\\:*]/g, ' ').replace(/^#/, '').trim() : ''
  if (/^\d{6,19}$/.test(termo)) lista = lista.or(`venda_id.eq.${termo},pedido_id.eq.${termo},claim_id.eq.${termo},envio_id.eq.${termo}`)
  else if (termo) lista = lista.or(`produtos.ilike.%${termo}%,comprador.ilike.%${termo}%`)

  const [pagina_, somas] = await Promise.all([
    lista.order('aberto_em', { ascending: false }).range(inicio, fim),
    supabase.from('ml_casos').select('origem, desfecho, pendencias, conferido_em, valor, valor_loja, aberto_em, encerrado_em').limit(10_000),
  ])
  const semTabela = (e: { code?: string } | null) => e?.code === 'PGRST205' || e?.code === '42P01'
  if (semTabela(pagina_.error) || semTabela(somas.error)) return null
  if (pagina_.error) throw pagina_.error
  if (somas.error) throw somas.error

  const linhas = pagina_.data ?? []
  const idsDasVendas = [...new Set(linhas.map((c) => c.venda_id).filter((v): v is number => v !== null))]
  const { data: vendas } = idsDasVendas.length ? await supabase.from('ml_vendas').select('id').in('id', idsDasVendas) : { data: [] }
  const conferidas = new Set((vendas ?? []).map((v) => v.id))
  const casos = linhas.map((c) => ({ ...c, vendaConferida: c.venda_id !== null && conferidas.has(c.venda_id) })) as CasoMlNaTela[]
  // Em aberto: o mais urgente primeiro (a consulta já vem do mais novo para o mais antigo).
  if (emAberto) casos.sort((a, b) => urgenciaDoCaso(a.pendencias) - urgenciaDoCaso(b.pendencias))

  const resumo: ResumoDosCasosMl = { daEquipe: 0, responder: 0, doMercadoLivre: 0, casosAReceber: 0, aReceber: 0, cobertos: 0, valorCoberto: 0, perdas: 0, valorPerdido: 0 }
  const corte = Date.now() - DIAS_DO_BALANCO * 86_400_000
  for (const c of somas.data ?? []) {
    if (Date.parse(c.encerrado_em ?? c.aberto_em) >= corte) {
      // Crédito prometido por fora da venda só conta como coberto depois de conferido.
      if (c.desfecho === 'ml_cobriu' && (c.conferido_em || !c.pendencias.includes('conferir_credito'))) {
        resumo.cobertos++
        resumo.valorCoberto += Number(c.valor_loja) > 0.004 ? Number(c.valor_loja) : Number(c.valor)
      } else if (c.desfecho === 'perda') {
        resumo.perdas++
        resumo.valorPerdido += Number(c.valor)
      }
    }
    if (c.conferido_em || c.pendencias.length === 0) continue
    if (vezDoCaso(c.pendencias) === 'equipe') resumo.daEquipe++
    else resumo.doMercadoLivre++
    if (c.pendencias.includes('responder')) resumo.responder++
    const receber = aReceberDoCaso(c)
    const total = receber.retido + receber.aLiberar + receber.prometido
    if (total > 0.004) resumo.casosAReceber++
    resumo.aReceber += total
  }
  return { casos, total: pagina_.count ?? 0, resumo, diasDoBalanco: DIAS_DO_BALANCO }
}
