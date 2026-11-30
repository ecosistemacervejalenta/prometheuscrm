import 'server-only'

import { acessoMercadoLivre } from '@/features/marketplaces/rotina'
import type { createAdminClient } from '@/lib/supabase/admin'
import type { Database, Json } from '@/types/database.types'

import {
  buscarPedidos,
  obterCustosDoEnvio,
  obterEnvio,
  obterPagamento,
  obterPedido,
  pagamentosAprovadosDoEnvio,
  pedidosDoCarrinho,
  PEDIDOS_POR_PAGINA,
} from './api'
import { avisarPrejuizo, processarAvisosPendentes } from './avisos'
import {
  apurarVenda,
  fecharVenda,
  resolverCusto,
  TOLERANCIA_PADRAO_DO_AVISO,
  ultimaAtualizacao,
  type CatalogoDeCustos,
  type Cobranca,
  type CustoResolvido,
  type ItemApurado,
  type OrigemCusto,
  type PagamentoMp,
  type ParametrosDaConferencia,
  type PedidoMl,
  type StatusVenda,
  type VendaApurada,
  type VendaConferida,
} from './calculo'
import { atualizarCatalogoDeCustos, carregarCatalogo, completarKits, VALIDADE_DO_CATALOGO_MS } from './custos'

/**
 * Sincronização da conferência de vendas do Mercado Livre. Só LÊ o Mercado Livre e a Olist.
 *
 * Quatro frentes, na rotina de 10 minutos (/api/cron/mercado-livre-vendas):
 *   A. pedidos mexidos desde a última rodada (venda nova, pagamento, cancelamento);
 *   B. histórico: vendas criadas desde `importar_desde`, aos poucos, até alcançar hoje;
 *   C. reconferência das vendas que ainda não têm valores finais (o frete é descontado só depois
 *      da postagem e o dinheiro é liberado dias depois, sem o pedido "mudar");
 *   D. avisos de prejuízo que não saíram.
 * Além disso, cada notificação orders_v2 do Mercado Livre confere a venda na hora
 * (conferirPedidoNotificado) — é o que faz o aviso de prejuízo chegar em segundos.
 */

type Admin = ReturnType<typeof createAdminClient>
type LinhaVenda = Database['public']['Tables']['ml_vendas']['Row']
type LinhaItem = Database['public']['Tables']['ml_venda_itens']['Row']
type Config = Database['public']['Tables']['ml_conferencia']['Row']

export type Contexto = {
  supabase: Admin
  acesso: string
  contaId: string
  catalogo: CatalogoDeCustos
  parametros: ParametrosDaConferencia
  /** Endereço do CRM, para o link do aviso. */
  site: string
  /** O aviso no WhatsApp só sai quando o prejuízo passar deste valor. */
  toleranciaDoAviso: number
}

/** Venda a conferir: o carrinho (pack) ou o pedido solto. `pedidos`, quando já se sabe quais são. */
export type ReferenciaDaVenda = { id: number; carrinho: boolean; pedidos?: number[] }

const TRAVA_MS = 6 * 60_000
/** A busca por "atualizados desde" volta um pouco no tempo: o Mercado Livre indexa com atraso. */
const SOBREPOSICAO_MS = 15 * 60_000
const VENDAS_EM_PARALELO = 4
/** Venda recente (pagamento, envio e cobranças ainda mudam): confere a cada 2 horas. */
const RECONFERIR_RECENTE_MS = 2 * 3600_000
const VENDA_RECENTE_MS = 4 * 86_400_000
/** Depois disso só falta o dinheiro ser liberado: confere 1 vez por dia. */
const RECONFERIR_LIBERACAO_MS = 24 * 3600_000
/** Depois disso a venda não é mais reconferida sozinha (a liberação leva até 28 dias). */
const JANELA_RECONFERENCIA_MS = 75 * 86_400_000
const STATUS_COM_DINHEIRO = new Set(['approved', 'refunded', 'charged_back'])

const mensagemDe = (erro: unknown) => (erro instanceof Error ? erro.message : 'Erro inesperado.')

export function parametrosDe(config: Pick<Config, 'imposto_percentual' | 'custo_extra_venda' | 'custo_flex'>): ParametrosDaConferencia {
  return {
    impostoPercentual: Number(config.imposto_percentual) || 0,
    custoExtraVenda: Number(config.custo_extra_venda) || 0,
    custoFlex: Number(config.custo_flex) || 0,
  }
}

async function lerConfig(supabase: Admin): Promise<Config> {
  const { data, error } = await supabase.from('ml_conferencia').select('*').eq('id', 1).maybeSingle()
  if (error) throw error
  if (!data) throw new Error('A conferência do Mercado Livre ainda não foi criada no banco (rode a migration).')
  return data
}

/**
 * Tudo o que a conferência precisa: acesso ao Mercado Livre, parâmetros e o catálogo de custos
 * (relido da Olist se estiver vazio ou vencido). Nulo quando o Mercado Livre não está conectado.
 */
export async function montarContexto(supabase: Admin, site: string, opcoes: { relerCustos?: 'se_vencido' | 'se_vazio' } = {}): Promise<Contexto | null> {
  const conta = await acessoMercadoLivre(supabase)
  if (!conta?.contaId) return null
  const config = await lerConfig(supabase)
  let catalogo = await carregarCatalogo(supabase)
  const vencido = !config.custos_lidos_em || Date.now() - Date.parse(config.custos_lidos_em) > VALIDADE_DO_CATALOGO_MS
  if (catalogo.porId.size === 0 || (opcoes.relerCustos === 'se_vencido' && vencido)) {
    // Sem a Olist a conferência segue com o catálogo que tem (itens ficam "sem custo" até voltar).
    const releu = await atualizarCatalogoDeCustos(supabase).then(
      () => true,
      () => false,
    )
    if (releu) catalogo = await carregarCatalogo(supabase)
  }
  // Sem a coluna (migration da tolerância por aplicar) vale o padrão.
  const tolerancia = Number((config as Partial<Config>).aviso_tolerancia ?? TOLERANCIA_PADRAO_DO_AVISO)
  return {
    supabase,
    acesso: conta.acesso,
    contaId: conta.contaId,
    catalogo,
    parametros: parametrosDe(config),
    site,
    toleranciaDoAviso: Number.isFinite(tolerancia) && tolerancia >= 0 ? tolerancia : TOLERANCIA_PADRAO_DO_AVISO,
  }
}

// ---------------------------------------------------------------------------------------------
// Uma venda

/** Custo de cada item: o que já estava congelado na venda, ou o do catálogo de hoje. */
function custoCongelado(itensGravados: Array<Pick<LinhaItem, 'pedido_id' | 'linha' | 'olist_id' | 'custo_unitario' | 'custo_origem'>>, ctx: Contexto, reler: boolean) {
  const gravados = new Map(itensGravados.map((i) => [`${i.pedido_id}:${i.linha}`, i]))
  return (item: ItemApurado): CustoResolvido => {
    const antes = gravados.get(`${item.pedido_id}:${item.linha}`)
    if (!reler && antes && antes.custo_unitario !== null) {
      return { olist_id: antes.olist_id, custo_unitario: Number(antes.custo_unitario), custo_origem: (antes.custo_origem as OrigemCusto | null) ?? null }
    }
    return resolverCusto(item.sku, ctx.catalogo)
  }
}

async function gravar(supabase: Admin, venda: VendaConferida) {
  const { itens, ...cabecalho } = venda
  const { error } = await supabase.rpc('gravar_venda_ml', { p_venda: cabecalho as unknown as Json, p_itens: itens as unknown as Json })
  if (error) throw error
}

/**
 * Lê a venda inteira (pedidos do carrinho, pagamentos no Mercado Pago e o envio), faz a conta,
 * grava e — se deu prejuízo — avisa. `conhecidos`: pedidos que quem chamou já tem em mãos.
 */
export async function conferirVenda(
  ctx: Contexto,
  ref: ReferenciaDaVenda,
  conhecidos: PedidoMl[] = [],
  opcoes: { relerCusto?: boolean } = {},
): Promise<{ venda: VendaConferida; avisos: number } | null> {
  const { supabase, acesso } = ctx
  let ids = ref.pedidos
  if (!ids?.length) {
    const doCarrinho = ref.carrinho ? await pedidosDoCarrinho(acesso, ref.id) : [ref.id]
    ids = doCarrinho?.length ? doCarrinho : conhecidos.map((p) => p.id)
  }
  const pedidos = (
    await Promise.all(ids.map((id) => conhecidos.find((p) => p.id === id) ?? obterPedido(acesso, id)))
  ).filter((p): p is PedidoMl => p !== null)
  if (pedidos.length === 0) return null

  const idsDePagamento = pedidos.flatMap((p) => (p.payments ?? []).filter((pg) => STATUS_COM_DINHEIRO.has(pg.status ?? '')).map((pg) => pg.id))
  const envioId = pedidos.find((p) => p.shipping?.id)?.shipping?.id ?? null
  const [lidos, custosDoEnvio, envio, idsDoEnvio, gravados] = await Promise.all([
    Promise.all(idsDePagamento.map((id) => obterPagamento(acesso, id))),
    envioId ? obterCustosDoEnvio(acesso, envioId) : null,
    envioId ? obterEnvio(acesso, envioId) : null,
    envioId ? pagamentosAprovadosDoEnvio(acesso, envioId) : [],
    supabase.from('ml_venda_itens').select('pedido_id, linha, olist_id, custo_unitario, custo_origem').eq('venda_id', ref.id),
  ])
  if (gravados.error) throw gravados.error
  const pagamentos = new Map<number, PagamentoMp>()
  lidos.forEach((pg) => pg && pagamentos.set(pg.id, pg))
  // Frete pago pelo comprador num pagamento à parte (carrinho).
  const pagamentosDoEnvio = (
    await Promise.all(idsDoEnvio.filter((id) => !pagamentos.has(id)).map((id) => obterPagamento(acesso, id)))
  ).filter((pg): pg is PagamentoMp => pg !== null)

  const apurada = apurarVenda({ id: ref.id, pedidos, pagamentos, pagamentosDoEnvio, custosDoEnvio, envio })
  await completarKits(supabase, ctx.catalogo, apurada.itens.map((i) => i.sku))
  const venda = fecharVenda(apurada, custoCongelado(gravados.data ?? [], ctx, opcoes.relerCusto === true), ctx.parametros)
  await gravar(supabase, venda)
  const avisos = await avisarPrejuizo(supabase, venda, ctx.site, ctx.toleranciaDoAviso)
  return { venda, avisos }
}

/**
 * Notificação orders_v2 do Mercado Livre: confere a venda desse pedido na hora. Pula se o banco
 * já tem esta versão do pedido (o Mercado Livre manda várias notificações seguidas).
 */
export async function conferirPedidoNotificado(supabase: Admin, pedidoId: number, site: string): Promise<void> {
  const conta = await acessoMercadoLivre(supabase)
  if (!conta?.contaId) return
  const pedido = await obterPedido(conta.acesso, pedidoId)
  if (!pedido) return
  const id = pedido.pack_id ?? pedido.id
  const versao = ultimaAtualizacao(pedido)
  const { data: atual } = await supabase.from('ml_vendas').select('atualizada_ml_em').eq('id', id).maybeSingle()
  if (atual?.atualizada_ml_em && versao && Date.parse(atual.atualizada_ml_em) >= Date.parse(versao)) return
  const ctx = await montarContexto(supabase, site, { relerCustos: 'se_vazio' })
  if (!ctx) return
  await conferirVenda(ctx, { id, carrinho: Boolean(pedido.pack_id) }, [pedido])
}

// ---------------------------------------------------------------------------------------------
// Refazer a conta só com o que está no banco (custos e parâmetros novos, sem ir ao Mercado Livre)

function vendaDoBanco(linha: LinhaVenda, itens: LinhaItem[]): VendaApurada {
  return {
    id: linha.id,
    pack_id: linha.pack_id,
    pedidos: linha.pedidos,
    vendida_em: linha.vendida_em,
    comprador: linha.comprador,
    status: linha.status as StatusVenda,
    unidades: linha.unidades,
    valor_produtos: Number(linha.valor_produtos),
    frete_comprador: Number(linha.frete_comprador),
    pago_comprador: Number(linha.pago_comprador),
    tarifas: Number(linha.tarifas),
    frete_total: Number(linha.frete_total),
    frete_loja: Number(linha.frete_loja),
    frete_descontado: linha.frete_descontado,
    outros_ajustes: Number(linha.outros_ajustes),
    reembolsado: Number(linha.reembolsado),
    liquido_ml: Number(linha.liquido_ml),
    liquido: Number(linha.liquido),
    liberacao_em: linha.liberacao_em,
    liberado: linha.liberado,
    valores_finais: linha.valores_finais,
    logistica: linha.logistica,
    envio_id: linha.envio_id,
    envio_status: linha.envio_status,
    cobrancas: (linha.cobrancas ?? []) as unknown as Cobranca[],
    revisar: linha.revisar,
    atualizada_ml_em: linha.atualizada_ml_em,
    itens: [...itens]
      .sort((a, b) => a.pedido_id - b.pedido_id || a.linha - b.linha)
      .map((i) => ({
        pedido_id: i.pedido_id,
        linha: i.linha,
        item_id: i.item_id,
        titulo: i.titulo,
        sku: i.sku,
        tipo_anuncio: i.tipo_anuncio,
        quantidade: i.quantidade,
        preco_unitario: Number(i.preco_unitario),
        valor: Number(i.valor),
        tarifa: Number(i.tarifa),
        cancelado: i.cancelado,
      })),
  }
}

/**
 * Refaz o lado da loja (custo, imposto, custo extra) das vendas pagas, com os números do Mercado
 * Livre que já estão no banco. `filtro`: só as "sem custo" (depois de reler a Olist) ou todas
 * desde uma data (parâmetros novos). `relerCusto`: troca o custo congelado pelo de hoje.
 */
export async function refazerContas(
  ctx: Contexto,
  filtro: { semCusto: true } | { desde: string } | { id: number },
  opcoes: { relerCusto?: boolean } = {},
): Promise<{ vendas: number; mudaram: number; avisos: number }> {
  const { supabase } = ctx
  let vendas = 0
  let mudaram = 0
  let avisos = 0
  for (let inicio = 0; ; inicio += 200) {
    let consulta = supabase.from('ml_vendas').select('*, ml_venda_itens(*)').eq('status', 'paga')
    if ('id' in filtro) consulta = consulta.eq('id', filtro.id)
    else if ('semCusto' in filtro) consulta = consulta.eq('situacao', 'sem_custo').gte('vendida_em', new Date(Date.now() - JANELA_RECONFERENCIA_MS).toISOString())
    else consulta = consulta.gte('vendida_em', filtro.desde)
    const { data, error } = await consulta.order('id').range(inicio, inicio + 199)
    if (error) throw error
    for (const { ml_venda_itens: itens, ...linha } of data ?? []) {
      vendas++
      const venda = fecharVenda(vendaDoBanco(linha, itens), custoCongelado(itens, ctx, opcoes.relerCusto === true), ctx.parametros)
      const igual =
        venda.situacao === linha.situacao &&
        venda.resultado === (linha.resultado === null ? null : Number(linha.resultado)) &&
        venda.custo_produtos === (linha.custo_produtos === null ? null : Number(linha.custo_produtos)) &&
        venda.itens_com_prejuizo === linha.itens_com_prejuizo
      if (igual) continue
      await completarKits(supabase, ctx.catalogo, venda.itens.filter((i) => i.custo === null).map((i) => i.sku))
      const refeita = fecharVenda(vendaDoBanco(linha, itens), custoCongelado(itens, ctx, opcoes.relerCusto === true), ctx.parametros)
      await gravar(supabase, refeita)
      mudaram++
      avisos += await avisarPrejuizo(supabase, refeita, ctx.site, ctx.toleranciaDoAviso)
    }
    if ((data ?? []).length < 200) break
  }
  return { vendas, mudaram, avisos }
}

/**
 * Relê no Mercado Livre as vendas já gravadas desde `desde` (as lidas há mais tempo primeiro),
 * enquanto houver tempo. Para refazer tudo depois de uma mudança na conta: chame até `faltam`
 * chegar a zero. Mantém o custo congelado de cada venda.
 */
export async function relerVendas(
  supabase: Admin,
  site: string,
  opcoes: { desde: string; lidasAntesDe: string; orcamentoMs?: number },
): Promise<{ ok: boolean; relidas: number; erros: number; faltam: number; avisos: number; mensagem?: string }> {
  const inicio = Date.now()
  const orcamento = opcoes.orcamentoMs ?? 120_000
  const ctx = await montarContexto(supabase, site, { relerCustos: 'se_vazio' })
  if (!ctx) return { ok: false, relidas: 0, erros: 0, faltam: 0, avisos: 0, mensagem: 'O Mercado Livre não está conectado.' }
  const fila = () => supabase.from('ml_vendas').select('id, pack_id, pedidos', { count: 'exact' }).gte('vendida_em', opcoes.desde).lt('sincronizada_em', opcoes.lidasAntesDe)
  let relidas = 0
  let erros = 0
  let avisos = 0
  const falharam = new Set<number>()
  while (Date.now() - inicio < orcamento - 15_000) {
    const { data, error } = await fila().order('sincronizada_em').limit(40)
    if (error) throw error
    const lote = (data ?? []).filter((v) => !falharam.has(v.id))
    if (lote.length === 0) break
    await emParalelo(
      lote,
      async (v) => {
        try {
          const r = await conferirVenda(ctx, { id: v.id, carrinho: v.pack_id !== null, pedidos: v.pedidos })
          relidas++
          avisos += r?.avisos ?? 0
        } catch (erro) {
          erros++
          falharam.add(v.id)
          console.error('[conferencia-ml] reler venda', v.id, erro)
        }
      },
      () => Date.now() - inicio < orcamento - 10_000,
    )
  }
  const { count } = await fila().limit(1)
  return { ok: true, relidas, erros, faltam: count ?? 0, avisos }
}

// ---------------------------------------------------------------------------------------------
// A rotina

export type ResumoDaSincronizacao = {
  ok: boolean
  conectado: boolean
  /** Outra rodada está em andamento: esta não fez nada. */
  ocupado: boolean
  conferidas: number
  historico: number
  reconferidas: number
  avisos: number
  erros: number
  historicoConcluido: boolean
  mensagem?: string
}

function agrupar(pedidos: PedidoMl[]): Map<number, PedidoMl[]> {
  const grupos = new Map<number, PedidoMl[]>()
  for (const p of pedidos) {
    const id = p.pack_id ?? p.id
    const lista = grupos.get(id)
    if (lista) {
      if (!lista.some((x) => x.id === p.id)) lista.push(p)
    } else grupos.set(id, [p])
  }
  return grupos
}

/** Roda `tarefa` em cada item, alguns por vez, enquanto houver tempo. Devolve se chegou ao fim. */
async function emParalelo<T>(itens: T[], tarefa: (item: T) => Promise<void>, temTempo: () => boolean): Promise<boolean> {
  for (let i = 0; i < itens.length; i += VENDAS_EM_PARALELO) {
    if (!temTempo()) return false
    await Promise.all(itens.slice(i, i + VENDAS_EM_PARALELO).map(tarefa))
  }
  return true
}

/** Início do dia (Brasília) de uma data "AAAA-MM-DD", em ISO. */
const inicioDoDiaBrasilia = (dia: string) => new Date(`${dia}T00:00:00-03:00`).toISOString()

/**
 * Uma rodada da conferência, dentro do orçamento de tempo. Seguro para chamar a qualquer hora:
 * uma trava impede duas rodadas juntas e cada frente retoma de onde parou.
 */
export async function sincronizarConferencia(supabase: Admin, site: string, orcamentoMs = 150_000): Promise<ResumoDaSincronizacao> {
  const inicio = Date.now()
  const temTempo = (folga = 20_000) => Date.now() - inicio < orcamentoMs - folga
  const resumo: ResumoDaSincronizacao = { ok: true, conectado: true, ocupado: false, conferidas: 0, historico: 0, reconferidas: 0, avisos: 0, erros: 0, historicoConcluido: false }

  const agora = new Date(inicio).toISOString()
  const { data: config, error: erroTrava } = await supabase
    .from('ml_conferencia')
    .update({ sincronizando_desde: agora })
    .eq('id', 1)
    .or(`sincronizando_desde.is.null,sincronizando_desde.lt."${new Date(inicio - TRAVA_MS).toISOString()}"`)
    .select()
    .maybeSingle()
  if (erroTrava) throw erroTrava
  if (!config) return { ...resumo, ocupado: true }
  resumo.historicoConcluido = Boolean(config.historico_concluido_em)

  const falhas: string[] = []
  const campos: Database['public']['Tables']['ml_conferencia']['Update'] = {}
  try {
    const ctx = await montarContexto(supabase, site, { relerCustos: 'se_vencido' })
    if (!ctx) {
      resumo.conectado = false
      return resumo
    }

    type Alvo = { ref: ReferenciaDaVenda; pedidos?: PedidoMl[] }
    /** `segundaChance`: guarda quem falhou para tentar de novo em vez de já contar como erro. */
    const conferir = (contador: 'conferidas' | 'historico' | 'reconferidas', segundaChance?: Alvo[]) => async (alvo: Alvo) => {
      try {
        const r = await conferirVenda(ctx, alvo.ref, alvo.pedidos)
        if (r) {
          resumo[contador]++
          resumo.avisos += r.avisos
        }
      } catch (erro) {
        if (segundaChance) return void segundaChance.push(alvo)
        resumo.erros++
        falhas.push(`venda ${alvo.ref.id}: ${mensagemDe(erro)}`)
        console.error('[conferencia-ml] venda', alvo.ref.id, erro)
      }
    }
    const jaLidas = async (ids: number[]) => {
      const mapa = new Map<number, string | null>()
      for (let i = 0; i < ids.length; i += 200) {
        const { data } = await supabase.from('ml_vendas').select('id, atualizada_ml_em').in('id', ids.slice(i, i + 200))
        for (const v of data ?? []) mapa.set(v.id, v.atualizada_ml_em)
      }
      return mapa
    }

    // Custos relidos agora: as vendas "sem custo" ganham a conta se o custo apareceu na Olist.
    const custosRelidos = !config.custos_lidos_em || Date.now() - Date.parse(config.custos_lidos_em) > VALIDADE_DO_CATALOGO_MS
    if (custosRelidos) resumo.avisos += (await refazerContas(ctx, { semCusto: true })).avisos

    // A. Pedidos mexidos desde a última rodada.
    const desde = new Date(config.atualizadas_ate ? Date.parse(config.atualizadas_ate) - SOBREPOSICAO_MS : inicio - 3600_000).toISOString()
    const mexidos: PedidoMl[] = []
    for (let offset = 0; offset < 2000; offset += PEDIDOS_POR_PAGINA) {
      const { pedidos } = await buscarPedidos(ctx.acesso, ctx.contaId, { atualizadosDesde: desde, offset })
      mexidos.push(...pedidos)
      if (pedidos.length < PEDIDOS_POR_PAGINA) break
    }
    const grupos = agrupar(mexidos)
    const lidas = await jaLidas([...grupos.keys()])
    const novidades = [...grupos].filter(([id, lista]) => {
      const gravada = lidas.get(id)
      const versao = lista.map(ultimaAtualizacao).filter((d): d is string => d !== null).sort().at(-1)
      return !gravada || !versao || Date.parse(gravada) < Date.parse(versao)
    })
    const fezTudo = await emParalelo(
      novidades.map(([id, pedidos]) => ({ ref: { id, carrinho: pedidos.some((p) => p.pack_id === id) }, pedidos })),
      conferir('conferidas'),
      temTempo,
    )
    if (fezTudo) campos.atualizadas_ate = agora

    // B. Histórico, do mais antigo para o mais novo, até alcançar o começo desta rodada.
    let cursor = config.historico_ate ?? inicioDoDiaBrasilia(config.importar_desde)
    while (!resumo.historicoConcluido && temTempo(40_000)) {
      const { pedidos } = await buscarPedidos(ctx.acesso, ctx.contaId, { criadosDesde: cursor, criadosAte: agora })
      const pagina = agrupar(pedidos)
      const existentes = await jaLidas([...pagina.keys()])
      const faltam = [...pagina].filter(([id]) => !existentes.has(id))
      // O histórico não volta atrás: quem falhar ganha uma segunda tentativa antes de a página fechar.
      const repetir: Alvo[] = []
      const terminou = await emParalelo(
        faltam.map(([id, lista]) => ({ ref: { id, carrinho: lista.some((p) => p.pack_id === id) }, pedidos: lista })),
        conferir('historico', repetir),
        () => temTempo(25_000),
      )
      if (!terminou) break
      for (const alvo of repetir) await conferir('historico')(alvo)
      const ultimo = pedidos.map((p) => p.date_created).filter((d): d is string => Boolean(d)).sort((a, b) => Date.parse(a) - Date.parse(b)).at(-1)
      if (pedidos.length < PEDIDOS_POR_PAGINA || !ultimo || new Date(ultimo).toISOString() === cursor) {
        resumo.historicoConcluido = true
        campos.historico_concluido_em = new Date().toISOString()
        campos.historico_ate = agora
        break
      }
      cursor = new Date(ultimo).toISOString()
      campos.historico_ate = cursor
      await supabase.from('ml_conferencia').update({ historico_ate: cursor }).eq('id', 1)
    }

    // C. Vendas ainda sem valores finais: as dos últimos 4 dias a cada 2 h; as que só esperam a
    // liberação do dinheiro (e canceladas com custo sem estorno), 1 vez por dia.
    if (temTempo(30_000)) {
      const limite = new Date(inicio - JANELA_RECONFERENCIA_MS).toISOString()
      const base = () => supabase.from('ml_vendas').select('id, pack_id, pedidos').eq('valores_finais', false).gte('vendida_em', limite).order('sincronizada_em')
      const recente = new Date(inicio - VENDA_RECENTE_MS).toISOString()
      const [rapidas, lentas] = await Promise.all([
        base().gte('vendida_em', recente).lt('sincronizada_em', new Date(inicio - RECONFERIR_RECENTE_MS).toISOString()).limit(30),
        base().lt('sincronizada_em', new Date(inicio - RECONFERIR_LIBERACAO_MS).toISOString()).limit(20),
      ])
      const vistas = new Set<number>()
      const fila = [...(rapidas.data ?? []), ...(lentas.data ?? [])]
        .filter((v) => !vistas.has(v.id) && Boolean(vistas.add(v.id)))
        .map((v) => ({ ref: { id: v.id, carrinho: v.pack_id !== null, pedidos: v.pedidos } }))
      await emParalelo(fila, conferir('reconferidas'), temTempo)
    }

    // D. Avisos de prejuízo que não saíram.
    await processarAvisosPendentes(supabase)
  } catch (erro) {
    resumo.ok = false
    resumo.mensagem = mensagemDe(erro)
    falhas.unshift(resumo.mensagem)
    console.error('[conferencia-ml] rodada', erro)
  } finally {
    await supabase
      .from('ml_conferencia')
      .update({
        ...campos,
        sincronizando_desde: null,
        ...(resumo.conectado ? { sincronizado_em: new Date().toISOString(), erro: falhas.length ? falhas.slice(0, 5).join(' · ').slice(0, 1000) : null } : {}),
      })
      .eq('id', 1)
  }
  return resumo
}
