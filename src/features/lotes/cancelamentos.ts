import 'server-only'

import { entregarEventoAgora, processarFilaDeEventos } from '@/features/integracoes/eventos'
import {
  ErroApiOlist,
  EscritaBloqueadaOlist,
  estornarEstoqueDoPedidoOlist,
  listarPedidos,
  obterEstoqueOlist,
  obterItensDoPedidoOlist,
  paraPedidoErp,
} from '@/features/olist/api'
import { dataHoraBrasilia } from '@/features/olist/sincronizacao'
import { obterTokenOlist } from '@/features/olist/token'
import { createAdminClient } from '@/lib/supabase/admin'
import type { Json } from '@/types'

import { HORARIO_AVISOS, horaDeBrasilia } from './avisos'
import {
  destinosDaDevolucao,
  eventoDaDecisao,
  eventoDoCancelamento,
  itensDoCancelamento,
  produtosDoEstoque,
  type DadosDoCancelamento,
  type ItemDoCancelamento,
} from './cancelamentos-texto'
import { itensParaGravar, kitsDoPedido, type Componente } from './vendas-das-baixas'

/**
 * Pedidos cancelados na Olist (Lotes e validades › Cancelamentos). A Olist NÃO devolve mais o
 * estoque sozinha quando um pedido é cancelado (opção desligada lá em 2026-12-04): o CRM avisa o
 * grupo e a equipe decide se o produto está na empresa (devolve agora), em trânsito (aguarda) ou
 * não volta. Usa a chave secreta e os tokens da Olist, então só roda na rota /api/cron/olist-estoque.
 *
 * Rotina (a cada 5 min, conferirCancelamentos) — tudo SÓ LEITURA na Olist:
 *   1. lista os pedidos alterados na Olist desde a última conferência e grava em pedidos_erp; o
 *      banco abre o caso de todo pedido que passou a cancelado (gatilho);
 *   2. lê os itens dos casos novos (kit vira as cervejas de dentro);
 *   3. das 8h às 20h, manda ao grupo o aviso de cada caso novo, com o link para aprovar.
 *
 * Devolução aprovada (devolverEstoqueDoCancelamento) — a ÚNICA escrita deste arquivo na Olist:
 * estorna o estoque do pedido (o mesmo "estornar estoque" da tela do pedido de lá), confere o
 * saldo e devolve as unidades ao lote escolhido de cada cerveja.
 */

type Admin = ReturnType<typeof createAdminClient>

/** Folga ao listar os pedidos alterados (a Olist às vezes registra a alteração com atraso). */
const MARGEM_MINUTOS = 15
const LOTE = 500
/** Casos com os itens lidos por rodada (1 chamada cada, mais 1 por kit ainda desconhecido). */
const ITENS_POR_RODADA = 10
const PAUSA_ENTRE_CHAMADAS_MS = 400
/** Produtos lidos antes e depois do estorno (conferência): o resto do pedido não é conferido. */
const MAX_PRODUTOS_CONFERIDOS = 8
/** A aprovação nasce segundos antes do envio: mais velha que isto não é enviada. */
const VALIDADE_DA_APROVACAO_MS = 2 * 60_000

const CAMPOS_DO_CASO = 'id, pedido_id, numero, numero_ecommerce, canal, ecommerce, valor, data_pedido, itens, status, teste'

const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms))
const mensagemDoErro = (erro: unknown) => (erro instanceof Error ? erro.message : 'Erro desconhecido ao falar com a Olist.').slice(0, 300)
const ehLimite = (erro: unknown) => erro instanceof ErroApiOlist && erro.status === 429

export type ResultadoCancelamentos = {
  /** Pedidos alterados na Olist relidos nesta rodada. */
  pedidos: number
  /** Casos que tiveram os itens lidos agora. */
  itensLidos: number
  /** Avisos de cancelamento postos na fila do grupo agora. */
  avisos: number
  /** Por que a rodada parou antes do fim (continua na próxima). */
  motivo?: string
}

/** Pedidos alterados desde a última conferência → pedidos_erp (o banco abre os casos). */
async function relerPedidosAlterados(supabase: Admin, token: string): Promise<number> {
  const { data: conexao, error } = await supabase.from('integracao_olist').select('cancelamentos_conferidos_ate').eq('id', 1).maybeSingle()
  if (error) throw error
  const inicio = new Date()
  const desde = conexao?.cancelamentos_conferidos_ate
  let lidos = 0
  // Primeira rodada: só marca o ponto de partida (o que veio antes já foi tratado à mão).
  if (desde) {
    const pedidos = await listarPedidos(
      token,
      { dataAtualizacao: dataHoraBrasilia(new Date(new Date(desde).getTime() - MARGEM_MINUTOS * 60_000)) },
      { esperarLimite: false },
    )
    const linhas = pedidos.flatMap((p) => paraPedidoErp(p, inicio.toISOString()) ?? [])
    for (let i = 0; i < linhas.length; i += LOTE) {
      // Só as colunas da listagem: itens_lidos_em e numero_ecommerce de quem já foi lido ficam como estão.
      const { error: erroUpsert } = await supabase.from('pedidos_erp').upsert(linhas.slice(i, i + LOTE))
      if (erroUpsert) throw erroUpsert
    }
    lidos = linhas.length
  }
  const { error: erroCursor } = await supabase.from('integracao_olist').update({ cancelamentos_conferidos_ate: inicio.toISOString() }).eq('id', 1)
  if (erroCursor) throw erroCursor
  return lidos
}

/** Itens do pedido como o caso guarda: kit com as cervejas de dentro (já multiplicadas). */
function itensDoCaso(itens: Array<{ id: number; sku: string | null; nome: string; quantidade: number }>, kits: Map<number, Componente[]>): ItemDoCancelamento[] {
  return itens.map((i) => {
    const componentes = kits.get(i.id) ?? []
    return {
      olist_id: i.id,
      sku: i.sku,
      nome: i.nome.slice(0, 200),
      quantidade: i.quantidade,
      ...(componentes.length
        ? { componentes: componentes.map((c) => ({ olist_id: c.id, sku: c.sku, nome: c.nome?.slice(0, 200) ?? null, quantidade: i.quantidade * c.quantidade })) }
        : {}),
    }
  })
}

/** Lê na Olist os itens dos casos novos. Devolve quantos foram lidos e, se parou antes, o motivo. */
async function lerItensDosCasos(supabase: Admin, token: string): Promise<{ lidos: number; motivo?: string }> {
  const { data: casos, error } = await supabase
    .from('lotes_cancelamentos')
    .select('id, pedido_id')
    .is('itens', null)
    .in('status', ['pendente', 'em_transito', 'conferir'])
    .order('detectado_em')
    .limit(ITENS_POR_RODADA)
  if (error) throw error

  const kits = new Map<number, Componente[]>()
  let lidos = 0
  for (const caso of casos ?? []) {
    await esperar(PAUSA_ENTRE_CHAMADAS_MS)
    let numero: string | null = null
    let itens: ItemDoCancelamento[] = []
    let paraOsPedidos: ReturnType<typeof itensParaGravar> | null = null
    try {
      const pedido = await obterItensDoPedidoOlist(token, caso.pedido_id)
      await kitsDoPedido(supabase, token, [...new Set(pedido.itens.map((i) => i.id))], kits)
      numero = pedido.numeroEcommerce
      itens = itensDoCaso(pedido.itens, kits)
      paraOsPedidos = itensParaGravar(pedido.itens, kits)
    } catch (erro) {
      if (ehLimite(erro)) return { lidos, motivo: 'limite de chamadas da Olist' }
      // Pedido que a Olist não entrega mais (apagado): o caso fica com a lista vazia e não trava os outros.
      const semPedido = erro instanceof ErroApiOlist && erro.status >= 400 && erro.status < 500 && erro.status !== 401 && erro.status !== 403
      if (!semPedido) return { lidos, motivo: mensagemDoErro(erro) }
      console.error('[lotes] cancelamento: pedido sem itens na Olist', caso.pedido_id, mensagemDoErro(erro))
    }
    const { error: erroGravar } = await supabase.rpc('gravar_itens_do_cancelamento', { p_id: caso.id, p_numero_ecommerce: numero, p_itens: itens as unknown as Json })
    if (erroGravar) throw erroGravar
    // Os mesmos itens servem ao canal das baixas (se o pedido ainda não tinha sido lido): economiza uma chamada.
    if (paraOsPedidos) {
      const { error: erroPedido } = await supabase.rpc('gravar_itens_do_pedido_erp', { p_pedido_id: caso.pedido_id, p_numero_ecommerce: numero, p_itens: paraOsPedidos })
      if (erroPedido) console.error('[lotes] cancelamento: itens do pedido para o canal das baixas', caso.pedido_id, erroPedido.message)
    }
    lidos++
  }
  return { lidos }
}

/** Das 8h às 20h: o aviso de cada caso novo (com os itens já lidos) vai para a fila do grupo. */
async function avisarCasosNovos(supabase: Admin, site: string): Promise<number> {
  const hora = horaDeBrasilia()
  if (hora < HORARIO_AVISOS.inicio || hora >= HORARIO_AVISOS.fim) return 0
  const { data: casos, error } = await supabase
    .from('lotes_cancelamentos')
    .select(CAMPOS_DO_CASO)
    .is('aviso_evento_id', null)
    .eq('status', 'pendente')
    .not('itens', 'is', null)
    .order('detectado_em')
    .limit(20)
  if (error) throw error
  let avisos = 0
  for (const caso of casos ?? []) {
    const { data: eventoId, error: erroFila } = await supabase.rpc('enfileirar_aviso_cancelamento', {
      p_id: caso.id,
      p_tipo: 'lote.pedido_cancelado',
      p_payload: eventoDoCancelamento(caso, site),
    })
    if (erroFila) console.error('[lotes] aviso de cancelamento para a fila', erroFila.message)
    else if (eventoId) avisos++
  }
  if (avisos) await processarFilaDeEventos(25)
  return avisos
}

/**
 * Rotina (a cada 5 min, depois das pré-vendas e da leitura dos lotes): pedidos cancelados na
 * Olist viram casos, com os itens lidos, e o grupo é avisado. Só consulta a Olist.
 */
export async function conferirCancelamentos(site: string): Promise<ResultadoCancelamentos> {
  const supabase = createAdminClient()
  const resultado: ResultadoCancelamentos = { pedidos: 0, itensLidos: 0, avisos: 0 }
  const token = await obterTokenOlist(supabase)
  try {
    resultado.pedidos = await relerPedidosAlterados(supabase, token)
  } catch (erro) {
    // Sem a lista nova, os casos que já existem ainda podem ter os itens lidos e ser avisados.
    resultado.motivo = ehLimite(erro) ? 'limite de chamadas da Olist' : mensagemDoErro(erro)
    if (!ehLimite(erro)) console.error('[lotes] cancelamentos: pedidos alterados', erro)
  }
  if (!resultado.motivo) {
    const itens = await lerItensDosCasos(supabase, token)
    resultado.itensLidos = itens.lidos
    resultado.motivo = itens.motivo
  }
  resultado.avisos = await avisarCasosNovos(supabase, site)
  return resultado
}

// -----------------------------------------------------------------------------
// Devolução aprovada — a ÚNICA escrita deste arquivo na Olist
// -----------------------------------------------------------------------------

export type ResultadoDaDevolucao =
  /** A Olist estornou o estoque do pedido e as unidades voltaram aos lotes do CRM. */
  | { situacao: 'devolvido' }
  /** recusado = nada mudou na Olist. conferir = sem confirmação (os lotes do CRM não mudaram). */
  | { situacao: 'recusado' | 'conferir'; mensagem: string }

type SaldoLido = { olist_id: number; antes: number | null; depois: number | null }

async function nomeDoPerfil(supabase: Admin, id: string | null): Promise<string> {
  if (!id) return 'equipe'
  const { data } = await supabase.from('perfis').select('nome').eq('id', id).maybeSingle()
  return data?.nome?.trim() || 'equipe'
}

/** Confirmação "estoque devolvido" no grupo (a fila garante uma vez só). Falha aqui não desfaz nada. */
async function confirmarDevolucaoNoGrupo(supabase: Admin, id: string, site: string) {
  const { data: caso } = await supabase.from('lotes_cancelamentos').select(`${CAMPOS_DO_CASO}, destinos, devolucao_por, devolvido_em`).eq('id', id).maybeSingle()
  if (!caso || caso.status !== 'devolvido') return
  const payload = eventoDaDecisao(
    caso as DadosDoCancelamento,
    { status: 'devolvido', autor: await nomeDoPerfil(supabase, caso.devolucao_por), quando: caso.devolvido_em ?? new Date().toISOString(), destinos: destinosDaDevolucao(caso.destinos) },
    site,
  )
  const { data: eventoId, error } = await supabase.rpc('enfileirar_aviso_cancelamento', { p_id: id, p_tipo: 'lote.cancelamento_tratado', p_payload: payload })
  if (error) throw error
  if (eventoId) await entregarEventoAgora(eventoId)
}

/**
 * Estorna na Olist o estoque de um pedido cancelado, a partir do caso que a equipe aprovou
 * (iniciar_devolucao_do_cancelamento) — nunca de um pedido avulso. Cada aprovação é enviada uma
 * vez só: lê o saldo antes, estorna, confere e devolve as unidades aos lotes do CRM.
 */
export async function devolverEstoqueDoCancelamento(id: string, site: string): Promise<ResultadoDaDevolucao> {
  const supabase = createAdminClient()
  const { data: caso, error } = await supabase
    .from('lotes_cancelamentos')
    .update({ devolucao_iniciada_em: new Date().toISOString() })
    .eq('id', id)
    .eq('status', 'devolvendo')
    .is('devolucao_iniciada_em', null)
    .gte('devolucao_pedida_em', new Date(Date.now() - VALIDADE_DA_APROVACAO_MS).toISOString())
    .select('id, pedido_id, itens')
    .maybeSingle()
  if (error) throw error

  const falhar = async (situacao: 'recusado' | 'conferir', mensagem: string, estoques: SaldoLido[] | null = null): Promise<ResultadoDaDevolucao> => {
    const { error: erroAoRegistrar } = await supabase.rpc('falhar_devolucao_do_cancelamento', {
      p_id: id,
      p_status: situacao,
      p_erro: mensagem,
      p_estoques: estoques as unknown as Json,
    })
    if (erroAoRegistrar) console.error('[lotes] devolução: a falha não foi registrada', id, erroAoRegistrar.message)
    return { situacao, mensagem }
  }

  if (!caso) {
    // Aprovação que ninguém pegou a tempo: nada foi enviado; volta a esperar a decisão.
    const { data: parada } = await supabase.from('lotes_cancelamentos').select('status, devolucao_iniciada_em').eq('id', id).maybeSingle()
    if (parada?.status === 'devolvendo' && !parada.devolucao_iniciada_em) {
      return falhar('recusado', 'A aprovação expirou antes de ir para a Olist. Nada mudou lá: aprove de novo.')
    }
    return { situacao: 'recusado', mensagem: 'Esta devolução já foi enviada ou expirou. Nada foi alterado agora: recarregue a página.' }
  }

  const produtos = produtosDoEstoque(itensDoCancelamento(caso.itens) ?? []).slice(0, MAX_PRODUTOS_CONFERIDOS)

  // 1) Saldo antes. Nada foi enviado ainda: qualquer erro aqui deixa a Olist como estava.
  let token: string
  const antes = new Map<number, number>()
  try {
    token = await obterTokenOlist(supabase)
    for (const p of produtos) antes.set(p.olist_id, (await obterEstoqueOlist(token, p.olist_id, { esperarLimite: false })).saldo)
  } catch (erro) {
    return falhar('recusado', `Não foi possível ler a Olist antes do estorno (${mensagemDoErro(erro)}). Nada foi alterado: tente de novo em instantes.`)
  }

  // 2) O estorno. Não é repetido às cegas.
  let semResposta: string | null = null
  try {
    await estornarEstoqueDoPedidoOlist(token, caso.pedido_id)
  } catch (erro) {
    const recusou = erro instanceof EscritaBloqueadaOlist || (erro instanceof ErroApiOlist && erro.status >= 400 && erro.status < 500)
    const lidos = produtos.map((p) => ({ olist_id: p.olist_id, antes: antes.get(p.olist_id) ?? null, depois: null }))
    if (recusou) return falhar('recusado', `A Olist não estornou o estoque do pedido (${mensagemDoErro(erro)}). Nada mudou na Olist.`, lidos)
    semResposta = mensagemDoErro(erro)
  }

  // 3) Conferência: o saldo de cada produto depois do estorno.
  const depois = new Map<number, number>()
  for (const p of produtos) {
    try {
      depois.set(p.olist_id, (await obterEstoqueOlist(token, p.olist_id, { esperarLimite: false })).saldo)
    } catch {
      break
    }
  }
  const estoques: SaldoLido[] = produtos.map((p) => ({ olist_id: p.olist_id, antes: antes.get(p.olist_id) ?? null, depois: depois.get(p.olist_id) ?? null }))
  const subiu = (p: (typeof produtos)[number]) => {
    const a = antes.get(p.olist_id)
    const d = depois.get(p.olist_id)
    return a !== undefined && d !== undefined && d > a
  }
  const todosLidos = produtos.length > 0 && produtos.every((p) => depois.has(p.olist_id))
  if (semResposta !== null && !(todosLidos && produtos.every(subiu))) {
    return falhar(
      'conferir',
      `A Olist não confirmou o estorno (${semResposta}). Abra o pedido na Olist e veja se o estoque voltou: os lotes do CRM não foram alterados.`,
      estoques,
    )
  }
  if (semResposta === null && todosLidos && !produtos.some(subiu)) {
    return falhar(
      'conferir',
      'A Olist aceitou o estorno, mas o estoque não subiu (talvez já tivesse sido estornado lá). Os lotes do CRM não foram alterados: confira o pedido e o estoque na Olist.',
      estoques,
    )
  }

  // 4) Lotes do CRM + histórico (uma transação no banco).
  const { error: erroAoConcluir } = await supabase.rpc('concluir_devolucao_do_cancelamento', { p_id: id, p_estoques: estoques as unknown as Json })
  if (erroAoConcluir) {
    console.error('[lotes] estoque estornado na Olist, mas a devolução não foi gravada no CRM', id, erroAoConcluir.message)
    return falhar(
      'conferir',
      `O estoque voltou na Olist, mas os lotes do CRM não foram gravados (${erroAoConcluir.message}). Não aprove de novo: acerte à mão o lote de cada cerveja.`,
      estoques,
    )
  }

  await confirmarDevolucaoNoGrupo(supabase, id, site).catch((e) => console.error('[lotes] confirmação da devolução no grupo', e))
  return { situacao: 'devolvido' }
}
