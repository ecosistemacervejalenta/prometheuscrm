import 'server-only'

import { entregarEventoAgora } from '@/features/integracoes/eventos'
import { acessoMercadoLivre } from '@/features/marketplaces/rotina'
import { FUSO, hojeISO } from '@/lib/datas'
import type { createAdminClient } from '@/lib/supabase/admin'
import type { Json } from '@/types/database.types'

import {
  buscarReclamacoes,
  obterDetalheDaReclamacao,
  obterDevolucao,
  obterEnvio,
  obterMotivoDaReclamacao,
  obterPagamento,
  obterPedido,
  obterReclamacao,
  pedidosDoEnvio,
  RECLAMACOES_POR_PAGINA,
} from './api'
import type { PagamentoMp, PedidoMl } from './calculo'
import {
  mensagemDoAlertaDeEnvio,
  mensagemDoResumoDeCasos,
  montarCaso,
  TIPOS_DE_ENVIO_NAO_ENTREGUE,
  tituloDoAlertaDeEnvio,
  type CasoDoEnvio,
  type CasoMl,
  type CasoNoResumo,
  type DetalheDaReclamacao,
  type DinheiroDoCaso,
  type PendenciaDoCaso,
  type ProdutoDoCaso,
  type ReclamacaoMl,
  type TipoDeCaso,
} from './casos'

/**
 * Leitura das devoluções e estornos do Mercado Livre (só LÊ). Roda na rotina
 * /api/cron/mercado-livre-vendas?modo=casos (a cada 30 min) e na hora, quando o Mercado Livre
 * avisa de uma reclamação. Três frentes:
 *   1. reclamações mexidas desde a última rodada (na primeira, o histórico de 120 dias);
 *   2. casos que ainda têm pendência (o dinheiro foi liberado? a devolução chegou?);
 *   3. vendas da conferência com envio não entregue (avaria, extravio, roubo, retorno) — não
 *      viram reclamação, então só aparecem aqui (e o alerta no grupo também sai daqui).
 * As chamadas são uma de cada vez: as rotas de reclamação do Mercado Livre limitam por minuto.
 */

type Admin = ReturnType<typeof createAdminClient>

const DIAS_DE_HISTORICO = 120
const DIAS_DE_ENVIOS = 100
const SOBREPOSICAO_MS = 2 * 3600_000
const STATUS_COM_DINHEIRO = new Set(['approved', 'refunded', 'in_mediation', 'charged_back'])
/** O resumo diário sai neste horário (Brasília). */
const HORA_DO_RESUMO = { inicio: 9, fim: 19 }

const mensagemDe = (erro: unknown) => (erro instanceof Error ? erro.message : 'Erro inesperado.')

export const linkDosCasos = (site: string) => `${site}/mercado-livre/casos`

async function pedidosEPagamentos(acesso: string, ids: number[]): Promise<{ pedidos: PedidoMl[]; pagamentos: PagamentoMp[] }> {
  const pedidos: PedidoMl[] = []
  const pagamentos: PagamentoMp[] = []
  for (const id of ids) {
    const pedido = await obterPedido(acesso, id)
    if (!pedido) continue
    pedidos.push(pedido)
    for (const ref of pedido.payments ?? []) {
      if (!STATUS_COM_DINHEIRO.has(ref.status ?? '')) continue
      const pagamento = await obterPagamento(acesso, ref.id)
      if (pagamento) pagamentos.push(pagamento)
    }
  }
  return { pedidos, pagamentos }
}

const pausa = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * As rotas de reclamação do Mercado Livre limitam as chamadas por minuto (429): um respiro antes
 * de cada uma e, se mesmo assim recusar, uma nova tentativa depois de esperar mais.
 */
async function comCalma<T>(chamada: () => Promise<T>): Promise<T> {
  await pausa(250)
  try {
    return await chamada()
  } catch (erro) {
    if (!(erro instanceof Error) || !/\b429\b/.test(erro.message)) throw erro
    await pausa(8000)
    return chamada()
  }
}

/** O que o Mercado Livre dizia do caso na última leitura (título e texto gravados). */
type TextoAnterior = { titulo_ml: string | null; texto_ml: string | null }

/**
 * Lê tudo de uma reclamação e monta o caso (nulo: cancelamento feito pela própria loja).
 * `anterior`: o texto já gravado — vale quando o Mercado Livre não devolve o detalhe desta vez.
 */
export async function casoDaReclamacao(acesso: string, reclamacao: ReclamacaoMl, motivos: Map<string, string | null>, anterior?: TextoAnterior | null): Promise<CasoMl | null> {
  if (reclamacao.type === 'cancel_sale' || !reclamacao.resource_id) return null
  const peloEnvio = reclamacao.resource === 'shipment'
  const ids = peloEnvio ? await pedidosDoEnvio(acesso, reclamacao.resource_id) : reclamacao.resource === 'order' ? [reclamacao.resource_id] : []
  const { pedidos, pagamentos } = await pedidosEPagamentos(acesso, ids)
  const envioId = peloEnvio ? reclamacao.resource_id : (pedidos.find((p) => p.shipping?.id)?.shipping?.id ?? null)
  const envio = envioId ? await obterEnvio(acesso, envioId) : null
  // O detalhe é só o texto do caso, e o Mercado Livre responde 500 nele em alguns cancelamentos
  // já encerrados: a falha não segura o caso, que fica com o texto da leitura anterior.
  const detalhe: DetalheDaReclamacao | null = await comCalma(() => obterDetalheDaReclamacao(acesso, reclamacao.id)).catch(() =>
    anterior && (anterior.titulo_ml || anterior.texto_ml) ? { title: anterior.titulo_ml, description: anterior.texto_ml } : null,
  )
  const devolucao = await comCalma(() => obterDevolucao(acesso, reclamacao.id))
  let motivo: string | null = null
  if (reclamacao.reason_id) {
    if (!motivos.has(reclamacao.reason_id)) motivos.set(reclamacao.reason_id, await comCalma(() => obterMotivoDaReclamacao(acesso, reclamacao.reason_id as string)).catch(() => null))
    motivo = motivos.get(reclamacao.reason_id) ?? null
  }
  return montarCaso({ reclamacao, detalhe, motivo, pedidos, pagamentos, envio: envio ? { ...envio, id: envio.id ?? envioId } : null, devolucao })
}

async function gravar(supabase: Admin, caso: CasoMl, historico: boolean) {
  const { error } = await supabase.rpc('gravar_caso_ml', { p_caso: caso as unknown as Json, p_historico: historico })
  if (error) throw error
}

/** Notificação de reclamação do Mercado Livre: atualiza (ou cria) o caso na hora. */
export async function sincronizarCasoDaReclamacao(supabase: Admin, reclamacaoId: number): Promise<void> {
  const conta = await acessoMercadoLivre(supabase)
  if (!conta?.contaId) return
  const reclamacao = await obterReclamacao(conta.acesso, reclamacaoId)
  if (!reclamacao) return
  const { data: anterior } = await supabase.from('ml_casos').select('titulo_ml, texto_ml').eq('chave', `reclamacao:${reclamacao.id}`).maybeSingle()
  const caso = await casoDaReclamacao(conta.acesso, reclamacao, new Map(), anterior)
  if (caso) await gravar(supabase, caso, false)
}

export type ResumoDosCasos = { ok: boolean; conectado: boolean; lidos: number; erros: number; historico: boolean; resumoEnviado: boolean; mensagem?: string }

/** Uma rodada da leitura dos casos, dentro do orçamento de tempo. */
export async function sincronizarCasos(supabase: Admin, site: string, orcamentoMs = 200_000): Promise<ResumoDosCasos> {
  const inicio = Date.now()
  const temTempo = () => Date.now() - inicio < orcamentoMs - 20_000
  const resumo: ResumoDosCasos = { ok: true, conectado: true, lidos: 0, erros: 0, historico: false, resumoEnviado: false }
  const falhas: string[] = []
  let completo = true

  const conta = await acessoMercadoLivre(supabase)
  if (!conta?.contaId) return { ...resumo, conectado: false }
  const { acesso, contaId } = conta
  const { data: config, error: erroConfig } = await supabase.from('ml_conferencia').select('casos_lidos_ate, casos_resumo_diario').eq('id', 1).maybeSingle()
  // Banco ainda sem a migration 20261130120000: a rotina espera, sem acusar erro a cada rodada.
  if (erroConfig && ['42703', 'PGRST204', 'PGRST205', '42P01'].includes(erroConfig.code ?? '')) {
    return { ...resumo, mensagem: 'O banco ainda não tem as devoluções e estornos (migration 20261130120000).' }
  }
  if (erroConfig) throw erroConfig
  if (!config) return { ...resumo, ok: false, mensagem: 'A conferência do Mercado Livre ainda não foi criada no banco.' }
  const historico = !config.casos_lidos_ate
  resumo.historico = historico

  try {
    const motivos = new Map<string, string | null>()
    // O que já está gravado: no histórico, a rodada continua de onde a anterior parou; depois,
    // o texto gravado vale quando o Mercado Livre não devolve o detalhe do caso.
    const gravados = new Map<string, TextoAnterior>()
    const { data: jaNoBanco } = await supabase.from('ml_casos').select('chave, titulo_ml, texto_ml').eq('origem', 'reclamacao').order('aberto_em', { ascending: false }).limit(5000)
    for (const c of jaNoBanco ?? []) gravados.set(c.chave, c)

    // 1. Reclamações mexidas (ou, na primeira vez, criadas nos últimos 120 dias).
    const desde = historico
      ? new Date(inicio - DIAS_DE_HISTORICO * 86_400_000).toISOString()
      : new Date(Date.parse(config.casos_lidos_ate as string) - SOBREPOSICAO_MS).toISOString()
    const reclamacoes = new Map<number, ReclamacaoMl>()
    for (const status of ['opened', 'closed'] as const) {
      for (let offset = 0; offset < 2000; offset += RECLAMACOES_POR_PAGINA) {
        const pagina = await buscarReclamacoes(acesso, contaId, { status, campo: historico ? 'date_created' : 'last_updated', desde, offset })
        for (const r of pagina) reclamacoes.set(r.id, r)
        if (pagina.length < RECLAMACOES_POR_PAGINA) break
      }
    }

    // 2. Casos com pendência: reler para ver se o dinheiro saiu, a devolução chegou, a reclamação fechou.
    const { data: pendentes } = await supabase
      .from('ml_casos')
      .select('claim_id')
      .eq('origem', 'reclamacao')
      .is('conferido_em', null)
      .or('aberto.eq.true,pendencias.neq.{}')
      .order('sincronizado_em')
      .limit(60)
    for (const p of pendentes ?? []) {
      if (!p.claim_id || reclamacoes.has(p.claim_id) || !temTempo()) continue
      const r = await obterReclamacao(acesso, p.claim_id).catch(() => null)
      if (r) reclamacoes.set(r.id, r)
    }

    for (const reclamacao of reclamacoes.values()) {
      if (historico && gravados.has(`reclamacao:${reclamacao.id}`)) continue
      if (!temTempo()) {
        completo = false
        break
      }
      try {
        const caso = await casoDaReclamacao(acesso, reclamacao, motivos, gravados.get(`reclamacao:${reclamacao.id}`))
        if (caso) {
          await gravar(supabase, caso, historico)
          resumo.lidos++
        }
      } catch (erro) {
        resumo.erros++
        completo = false
        falhas.push(`reclamação ${reclamacao.id}: ${mensagemDe(erro)}`)
        console.error('[casos-ml] reclamação', reclamacao.id, erro)
      }
    }

    // 3. Envios não entregues das vendas conferidas (avaria, extravio, roubo, retorno à loja).
    const { data: vendas } = await supabase
      .from('ml_vendas')
      .select('id, pedidos, envio_id')
      .eq('envio_status', 'not_delivered')
      .not('envio_id', 'is', null)
      .gte('vendida_em', new Date(inicio - DIAS_DE_ENVIOS * 86_400_000).toISOString())
      .order('vendida_em', { ascending: false })
      .limit(200)
    const idsDasVendas = (vendas ?? []).map((v) => v.id)
    const { data: existentes } = idsDasVendas.length
      ? await supabase.from('ml_casos').select('chave, origem, venda_id, pendencias, conferido_em').in('venda_id', idsDasVendas)
      : { data: [] }
    for (const venda of vendas ?? []) {
      const daVenda = (existentes ?? []).filter((c) => c.venda_id === venda.id)
      // Venda que já tem reclamação é acompanhada por ela; envio já resolvido não precisa reler.
      if (daVenda.some((c) => c.origem === 'reclamacao')) continue
      const doEnvio = daVenda.find((c) => c.chave === `envio:${venda.envio_id}`)
      if (doEnvio && (doEnvio.conferido_em || doEnvio.pendencias.length === 0)) continue
      if (!temTempo()) {
        completo = false
        break
      }
      try {
        const envio = await obterEnvio(acesso, venda.envio_id as number)
        const { pedidos, pagamentos } = await pedidosEPagamentos(acesso, venda.pedidos)
        const caso = montarCaso({ reclamacao: null, pedidos, pagamentos, envio: envio ? { ...envio, id: envio.id ?? venda.envio_id } : null })
        if (caso) {
          await gravar(supabase, { ...caso, venda_id: venda.id }, historico)
          resumo.lidos++
        }
      } catch (erro) {
        resumo.erros++
        falhas.push(`envio ${venda.envio_id}: ${mensagemDe(erro)}`)
        console.error('[casos-ml] envio', venda.envio_id, erro)
      }
    }

    // Envio não entregue não vira reclamação: o alerta no grupo sai daqui (uma vez por envio).
    if (!historico) {
      await avisarEnviosNaoEntregues(supabase, site).catch((erro) => {
        falhas.push(`alerta de envio: ${mensagemDe(erro)}`)
        console.error('[casos-ml] alerta de envio não entregue', erro)
      })
    }

    if (config.casos_resumo_diario) resumo.resumoEnviado = await enviarResumoDiario(supabase, site)
  } catch (erro) {
    resumo.ok = false
    resumo.mensagem = mensagemDe(erro)
    falhas.unshift(resumo.mensagem)
    console.error('[casos-ml] rodada', erro)
  }

  await supabase
    .from('ml_conferencia')
    .update({
      // A marca só anda quando tudo foi lido: senão a próxima rodada retoma.
      ...(resumo.ok && completo ? { casos_lidos_ate: new Date(inicio).toISOString() } : {}),
      casos_sincronizado_em: new Date().toISOString(),
      casos_erro: falhas.length ? falhas.slice(0, 5).join(' · ').slice(0, 1000) : null,
    })
    .eq('id', 1)
  return resumo
}

/** Envio não entregue mais antigo que isto não avisa mais (o grupo só recebe o que é novo). */
const JANELA_DO_ALERTA_DE_ENVIO_MS = 2 * 86_400_000

/**
 * Avaria, extravio, roubo ou retorno à loja: alerta no grupo da equipe (pelo n8n, como os outros
 * alertas do Mercado Livre), uma vez por envio — a chave do alerta é a do caso (envio:{id}).
 * Vai na lista de alertas como "reclamação": é o mesmo tipo de problema e evita mudar o banco.
 */
async function avisarEnviosNaoEntregues(supabase: Admin, site: string): Promise<number> {
  const { data: casos, error } = await supabase
    .from('ml_casos')
    .select('chave, tipo, envio_id, venda_id, comprador, produtos, valor, dinheiro, valor_loja, valor_devolvido, cobertura, liberado, produto, pendencias')
    .eq('origem', 'envio')
    .in('tipo', TIPOS_DE_ENVIO_NAO_ENTREGUE)
    .gte('aberto_em', new Date(Date.now() - JANELA_DO_ALERTA_DE_ENVIO_MS).toISOString())
    .order('aberto_em')
  if (error) throw error
  if (!casos?.length) return 0
  const { data: avisados, error: erroAvisados } = await supabase.from('ml_alertas').select('chave').in('chave', casos.map((c) => c.chave))
  if (erroAvisados) throw erroAvisados
  const jaAvisados = new Set((avisados ?? []).map((a) => a.chave))

  const link = linkDosCasos(site)
  let enviados = 0
  for (const c of casos) {
    if (jaAvisados.has(c.chave)) continue
    const caso: CasoDoEnvio = {
      tipo: c.tipo as TipoDeCaso,
      venda_id: c.venda_id,
      comprador: c.comprador,
      produtos: c.produtos,
      valor: Number(c.valor),
      dinheiro: c.dinheiro as DinheiroDoCaso,
      valor_loja: Number(c.valor_loja),
      valor_devolvido: Number(c.valor_devolvido),
      cobertura: c.cobertura,
      liberado: c.liberado,
      produto: c.produto as ProdutoDoCaso,
      pendencias: c.pendencias as PendenciaDoCaso[],
    }
    const { data: eventoId, error: erroAlerta } = await supabase.rpc('registrar_alerta_ml', {
      p_tipo: 'reclamacao',
      p_chave: c.chave,
      p_recurso: c.envio_id ? `/shipments/${c.envio_id}` : null,
      p_titulo: tituloDoAlertaDeEnvio(caso),
      p_link: link,
      p_payload: {
        mensagem: mensagemDoAlertaDeEnvio(caso, link),
        botao: { texto: 'Abrir no CRM', url: link },
        rodape: 'Prometheus CRM · Mercado Livre',
        tipo: 'reclamacao',
        titulo: tituloDoAlertaDeEnvio(caso),
        link,
      },
    })
    if (erroAlerta) throw erroAlerta
    if (!eventoId) continue
    const entrega = await entregarEventoAgora(eventoId)
    if (entrega.status === 'falhou') console.error('[casos-ml] alerta de envio não chegou ao n8n (fica na fila)', c.chave, entrega.erro)
    enviados++
  }
  return enviados
}

/** Hora cheia agora em Brasília (0–23). */
function horaDeBrasilia(): number {
  return Number(new Intl.DateTimeFormat('en-US', { timeZone: FUSO, hour: 'numeric', hourCycle: 'h23' }).format(new Date()))
}

/**
 * Resumo diário no grupo da equipe (pelo n8n, como os alertas do Mercado Livre): uma vez por
 * dia, em horário comercial, e só se houver caso para acompanhar.
 */
async function enviarResumoDiario(supabase: Admin, site: string): Promise<boolean> {
  const hora = horaDeBrasilia()
  if (hora < HORA_DO_RESUMO.inicio || hora >= HORA_DO_RESUMO.fim) return false
  const chave = `resumo-casos:${hojeISO()}`
  const { data: jaFoi } = await supabase.from('ml_alertas').select('id').eq('chave', chave).maybeSingle()
  if (jaFoi) return false

  const { data: casos } = await supabase
    .from('ml_casos')
    .select('tipo, produtos, pendencias, valor, valor_loja, prazo, venda_id')
    .is('conferido_em', null)
    .filter('pendencias', 'neq', '{}')
    .order('aberto_em', { ascending: false })
    .limit(50)
  if (!casos?.length) return false

  const lista: CasoNoResumo[] = casos.map((c) => ({
    tipo: c.tipo as TipoDeCaso,
    produtos: c.produtos,
    pendencias: c.pendencias as PendenciaDoCaso[],
    valor: Number(c.valor),
    valor_loja: Number(c.valor_loja),
    prazo: c.prazo,
    venda_id: c.venda_id,
  }))
  const link = linkDosCasos(site)
  const { data: eventoId, error } = await supabase.rpc('registrar_alerta_ml', {
    p_tipo: 'resumo_casos',
    p_chave: chave,
    p_recurso: null,
    p_titulo: `Devoluções e estornos: ${lista.length} para acompanhar`,
    p_link: link,
    p_payload: { mensagem: mensagemDoResumoDeCasos(lista, link), botao: { texto: 'Abrir no CRM', url: link }, rodape: 'Prometheus CRM · Mercado Livre', tipo: 'resumo_casos' },
  })
  if (error) {
    console.error('[casos-ml] resumo diário', error.message)
    return false
  }
  if (!eventoId) return false
  const entrega = await entregarEventoAgora(eventoId)
  return entrega.status === 'enviado'
}
