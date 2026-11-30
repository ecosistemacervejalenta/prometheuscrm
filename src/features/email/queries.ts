import 'server-only'

import { cache } from 'react'

import { rankingDeColecoes } from '@/features/estilos/queries'
import { exigirEquipe } from '@/lib/auth'
import type { Tables } from '@/types/database.types'

import type { CondicoesRotina, FiltroEmail, StatusFilaEmail } from './schema'
import type { ColecaoParaEmail, ResumoSairDoTeste } from './tipos'

/**
 * E-mail marketing — leituras das telas (sempre com o usuário logado: o RLS deixa a equipe ler
 * tudo; as travas e os segredos ficam com as funções do banco e com o servidor).
 */

export type ConfigEmail = Tables<'email_config'>
export type SegredosEmail = { tem_chave: boolean; tem_webhook: boolean; tem_shopify_webhook: boolean }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export const ehUuid = (id: string | null | undefined): id is string => Boolean(id && UUID.test(id))

/** Configuração do e-mail (linha única). Memoizada por requisição: o banner e a página leem juntos. */
export const configEmail = cache(async (): Promise<ConfigEmail> => {
  const { supabase } = await exigirEquipe()
  const { data, error } = await supabase.from('email_config').select('*').eq('id', 1).maybeSingle()
  if (error) throw error
  if (!data) throw new Error('A configuração de e-mail não existe. Aplique a migration do e-mail marketing.')
  return data
})

/** O que está guardado no Vault (sem abrir os segredos). */
export const segredosEmail = cache(async (): Promise<SegredosEmail> => {
  const { supabase } = await exigirEquipe()
  const { data, error } = await supabase.rpc('estado_segredos_email')
  if (error) throw error
  const s = (data ?? {}) as Partial<SegredosEmail>
  return { tem_chave: Boolean(s.tem_chave), tem_webhook: Boolean(s.tem_webhook), tem_shopify_webhook: Boolean(s.tem_shopify_webhook) }
})

/** Endereço do remetente (variável EMAIL_REMETENTE do servidor), para a revisão da campanha. */
export function remetenteEmail(): string | null {
  return process.env.EMAIL_REMETENTE?.trim() || null
}

/** Nomes da equipe por id (autor da campanha, quem confirmou, quem ligou a rotina). */
async function nomesDaEquipe(ids: Array<string | null | undefined>): Promise<Map<string, string>> {
  const lista = [...new Set(ids.filter((i): i is string => Boolean(i)))]
  if (lista.length === 0) return new Map()
  const { supabase } = await exigirEquipe()
  const { data, error } = await supabase.from('perfis').select('id, nome').in('id', lista)
  if (error) console.error('[email] nomes da equipe', error)
  return new Map((data ?? []).map((p) => [p.id, p.nome]))
}

// Campanhas ----------------------------------------------------------------------------

export async function listarCampanhasEmail() {
  const { supabase } = await exigirEquipe()
  const [lista, saindo] = await Promise.all([
    supabase.from('vw_email_campanhas').select('*').order('criado_em', { ascending: false }).limit(200),
    // "Enviando" com Broadcast já criado está saindo (o erro, se houver, é da conferência depois).
    supabase.from('email_campanhas').select('id').eq('status', 'enviando').not('resend_broadcast_id', 'is', null),
  ])
  if (lista.error) throw lista.error
  if (saindo.error) throw saindo.error
  const comBroadcast = new Set((saindo.data ?? []).map((c) => c.id))
  return (lista.data ?? []).map((c) => ({
    ...c,
    /** Ainda não saiu: "enviando", com erro e sem Broadcast (o Resend recusou ou falta conferir os preços). */
    ainda_nao_saiu: c.status === 'enviando' && Boolean(c.erro) && !(c.id && comBroadcast.has(c.id)),
  }))
}

export type CampanhaEmailNaLista = Awaited<ReturnType<typeof listarCampanhasEmail>>[number]

/** Campanha com as métricas, o layout e quem criou/confirmou. */
export async function obterCampanhaEmail(id: string) {
  if (!ehUuid(id)) return null
  const { supabase } = await exigirEquipe()
  const [campanha, metricas] = await Promise.all([
    supabase.from('email_campanhas').select('*, email_templates(id, nome)').eq('id', id).maybeSingle(),
    supabase
      .from('vw_email_campanhas')
      .select('entregues, aberturas, cliques, bounces, spam, descadastros')
      .eq('id', id)
      .maybeSingle(),
  ])
  if (campanha.error) throw campanha.error
  if (!campanha.data) return null
  const nomes = await nomesDaEquipe([campanha.data.criado_por, campanha.data.confirmada_por])
  const m = metricas.data
  return {
    ...campanha.data,
    filtro: (campanha.data.filtro ?? {}) as FiltroEmail,
    layout: campanha.data.email_templates,
    autor: campanha.data.criado_por ? (nomes.get(campanha.data.criado_por) ?? null) : null,
    confirmadaPor: campanha.data.confirmada_por ? (nomes.get(campanha.data.confirmada_por) ?? null) : null,
    metricas: {
      entregues: m?.entregues ?? 0,
      aberturas: m?.aberturas ?? 0,
      cliques: m?.cliques ?? 0,
      bounces: m?.bounces ?? 0,
      spam: m?.spam ?? 0,
      descadastros: m?.descadastros ?? 0,
    },
  }
}

export type CampanhaEmail = NonNullable<Awaited<ReturnType<typeof obterCampanhaEmail>>>

/** versao_campanha_email (md5 do conteúdo que o envio confirma). null = não deu para ler. */
export async function versaoCampanhaEmail(id: string): Promise<string | null> {
  if (!ehUuid(id)) return null
  const { supabase } = await exigirEquipe()
  const { data, error } = await supabase.rpc('versao_campanha_email', { p_campanha_id: id })
  if (error) {
    console.error('[email] versão da campanha', error)
    return null
  }
  return data ?? null
}

/** Últimos eventos da campanha (o que o Resend contou), do mais novo ao mais antigo. */
export async function eventosDaCampanhaEmail(id: string, limite = 50) {
  if (!ehUuid(id)) return []
  const { supabase } = await exigirEquipe()
  const { data, error } = await supabase
    .from('email_eventos')
    .select('id, tipo, email, link, teste, ocorrido_em')
    .eq('campanha_id', id)
    .order('ocorrido_em', { ascending: false })
    .limit(limite)
  if (error) throw error
  return data ?? []
}

// Rotinas ------------------------------------------------------------------------------

/** Nome dos layouts por id (a view das rotinas não traz o layout). */
async function nomesDosLayouts(ids: Array<string | null | undefined>): Promise<Map<string, string>> {
  const lista = [...new Set(ids.filter((i): i is string => Boolean(i)))]
  if (lista.length === 0) return new Map()
  const { supabase } = await exigirEquipe()
  const { data, error } = await supabase.from('email_templates').select('id, nome').in('id', lista)
  if (error) console.error('[email] nomes dos layouts', error)
  return new Map((data ?? []).map((t) => [t.id, t.nome]))
}

export async function listarRotinasEmail() {
  const { supabase } = await exigirEquipe()
  const { data, error } = await supabase.from('vw_email_rotinas').select('*').order('criado_em', { ascending: true })
  if (error) throw error
  const rotinas = data ?? []
  const layouts = await nomesDosLayouts(rotinas.map((r) => r.template_id))
  return rotinas.map((r) => ({
    ...r,
    condicoes: (r.condicoes ?? {}) as CondicoesRotina,
    layout: r.template_id ? (layouts.get(r.template_id) ?? null) : null,
  }))
}

export type RotinaEmailNaLista = Awaited<ReturnType<typeof listarRotinasEmail>>[number]

/** Rotina com o resumo da fila, o layout (com o HTML, para a prévia) e quem ligou. */
export async function obterRotinaEmail(id: string) {
  if (!ehUuid(id)) return null
  const { supabase } = await exigirEquipe()
  const { data, error } = await supabase.from('vw_email_rotinas').select('*').eq('id', id).maybeSingle()
  if (error) throw error
  if (!data) return null
  const [layout, nomes] = await Promise.all([
    data.template_id
      ? supabase.from('email_templates').select('id, nome, html, assunto, atualizado_em').eq('id', data.template_id).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    nomesDaEquipe([data.ativada_por, data.criado_por]),
  ])
  if (layout.error) console.error('[email] layout da rotina', layout.error)
  return {
    ...data,
    condicoes: (data.condicoes ?? {}) as CondicoesRotina,
    layout: layout.data ?? null,
    ativadaPor: data.ativada_por ? (nomes.get(data.ativada_por) ?? null) : null,
  }
}

export type RotinaEmail = NonNullable<Awaited<ReturnType<typeof obterRotinaEmail>>>

/** "Quem receberia agora" (prévia do Executar agora) ou o que entra ao ligar. */
export async function candidatosRotinaEmail(id: string, modo: 'agora' | 'ao_ligar' = 'agora') {
  if (!ehUuid(id)) return []
  const { supabase } = await exigirEquipe()
  const { data, error } = await supabase.rpc('candidatos_rotina_email', { p_rotina_id: id, p_modo: modo })
  if (error) throw error
  return data ?? []
}

export type CandidatoRotina = Awaited<ReturnType<typeof candidatosRotinaEmail>>[number]

/**
 * Itens da fila que ainda não saíram: 'pendente' (esperando a hora; "Parar a fila" cancela) e
 * 'em_campanha' (já saindo numa campanha da rotina). Sem id = todas as rotinas.
 */
export async function filaEsperandoEmail(rotinaId?: string): Promise<{ pendente: number; emCampanha: number }> {
  if (rotinaId !== undefined && !ehUuid(rotinaId)) return { pendente: 0, emCampanha: 0 }
  const { supabase } = await exigirEquipe()
  const contar = (status: StatusFilaEmail) => {
    let consulta = supabase.from('email_rotina_fila').select('id', { count: 'exact', head: true }).eq('status', status)
    if (rotinaId) consulta = consulta.eq('rotina_id', rotinaId)
    return consulta
  }
  const [pendente, emCampanha] = await Promise.all([contar('pendente'), contar('em_campanha')])
  if (pendente.error) throw pendente.error
  if (emCampanha.error) throw emCampanha.error
  return { pendente: pendente.count ?? 0, emCampanha: emCampanha.count ?? 0 }
}

/** Para a confirmação de "Sair do modo de teste": campanhas agendadas (por modo) e itens na fila. */
export async function resumoAoSairDoTeste(): Promise<ResumoSairDoTeste> {
  const { supabase } = await exigirEquipe()
  const agendadas = (emTeste: boolean) => {
    const consulta = supabase.from('email_campanhas').select('id', { count: 'exact', head: true }).eq('status', 'agendada')
    return emTeste ? consulta.eq('modo_teste', true) : consulta.or('modo_teste.is.null,modo_teste.eq.false')
  }
  const [emTeste, reais, fila] = await Promise.all([agendadas(true), agendadas(false), filaEsperandoEmail()])
  if (emTeste.error) throw emTeste.error
  if (reais.error) throw reais.error
  return { agendadasEmTeste: emTeste.count ?? 0, agendadasReais: reais.count ?? 0, pendentesFila: fila.pendente }
}

/** Histórico da fila da rotina (mais novos primeiro), com filtro opcional por status. */
export async function filaDaRotinaEmail(id: string, status?: StatusFilaEmail, limite = 200) {
  if (!ehUuid(id)) return []
  const { supabase } = await exigirEquipe()
  let consulta = supabase
    .from('email_rotina_fila')
    .select('id, status, motivo, referencia, manual, email, agendado_para, enviado_em, criado_em, clientes(id, nome)')
    .eq('rotina_id', id)
    .order('criado_em', { ascending: false })
    .limit(limite)
  if (status) consulta = consulta.eq('status', status)
  const { data, error } = await consulta
  if (error) throw error
  return data ?? []
}

// Público ------------------------------------------------------------------------------

/** Collections da loja com quantos clientes compraram cada uma (desde sempre). */
export async function colecoesParaEmail(): Promise<ColecaoParaEmail[]> {
  const ranking = await rankingDeColecoes('')
  return ranking.map((r) => ({ id: r.colecao_id, titulo: r.titulo, tipo: r.tipo, compradores: r.compradores }))
}

/** Títulos das collections (para descrever o público: "Comprou IPA + Stout"). */
export async function titulosDasColecoes(ids: string[]): Promise<Record<string, string>> {
  if (ids.length === 0) return {}
  const { supabase } = await exigirEquipe()
  const { data, error } = await supabase.from('shopify_colecoes').select('id, titulo').in('id', ids)
  // Sem os títulos a descrição mostra "collection <id>" — a tela não cai, mas fica registrado.
  if (error) console.error('[email] títulos das collections', error)
  return Object.fromEntries((data ?? []).map((c) => [c.id, c.titulo]))
}

// Perfil do cliente --------------------------------------------------------------------

/** Situação de e-mail do cliente, se ele pode receber agora e o que recebeu (eventos e fila). */
export async function emailsDoCliente(clienteId: string) {
  if (!ehUuid(clienteId)) return null
  const { supabase } = await exigirEquipe()
  const [contato, situacao, eventos, fila] = await Promise.all([
    supabase.from('email_contatos').select('*').eq('cliente_id', clienteId).maybeSingle(),
    supabase.rpc('email_publico', { p_filtro: { clientes: [clienteId] } }),
    supabase
      .from('email_eventos')
      .select('id, tipo, link, teste, ocorrido_em, campanha_id, rotina_id, email_campanhas(id, nome), email_rotinas(id, nome)')
      .eq('cliente_id', clienteId)
      .order('ocorrido_em', { ascending: false })
      .limit(30),
    supabase
      .from('email_rotina_fila')
      .select('id, status, motivo, manual, agendado_para, enviado_em, criado_em, email_rotinas(id, nome)')
      .eq('cliente_id', clienteId)
      .order('criado_em', { ascending: false })
      .limit(20),
  ])
  // O perfil do cliente não pode cair por causa do e-mail (ex.: migration ainda não aplicada): some o cartão.
  if (contato.error) {
    console.error('[email] situação do cliente', contato.error.message)
    return null
  }
  const linha = (situacao.data ?? [])[0]
  return {
    contato: contato.data ?? null,
    /** null = pode receber; texto = por que não recebe; undefined = não deu para calcular. */
    bloqueio: situacao.error ? undefined : linha ? linha.motivo : 'Cliente não encontrado',
    eventos: eventos.data ?? [],
    fila: fila.data ?? [],
  }
}

export type EmailsDoCliente = NonNullable<Awaited<ReturnType<typeof emailsDoCliente>>>
