import 'server-only'

import { exigirAdmin, exigirEquipe } from '@/lib/auth'
import { inicioDoDia } from '@/lib/datas'
import { termoBusca } from '@/lib/utils'
import type { EtapaProspeccao, ProspectoResumo } from '@/types'

import { ETAPAS_ABERTAS, ETAPAS_LISTA } from './rotulos'
import { lerInstagram } from './schema'

/** Consultas da prospecção de influenciadores para a equipe (RLS da sessão). */

/** Atalhos da lista: as etapas, mais "em aberto", "retornar hoje" e "todos". */
export type VisaoProspeccao = 'abertos' | 'retornos' | 'todos' | EtapaProspeccao

export function visaoValida(valor: string | undefined): VisaoProspeccao {
  if (valor === 'retornos' || valor === 'todos') return valor
  if (valor && (ETAPAS_LISTA as string[]).includes(valor)) return valor as EtapaProspeccao
  return 'abertos'
}

export type FiltrosProspeccao = {
  visao: VisaoProspeccao
  busca?: string
  /** uuid de um membro, "eu" ou "ninguem". */
  responsavel?: string
  lista?: string
}

export type ContagensProspeccao = Record<VisaoProspeccao, number>

const LIMITE = 2000

/**
 * Perfis da prospecção na ordem de trabalho (retornos vencidos primeiro) e quantos há em cada atalho.
 * A busca, o responsável e a lista valem para as contagens; o atalho escolhido só filtra a lista.
 */
export async function listarProspeccao(filtros: FiltrosProspeccao): Promise<{ itens: ProspectoResumo[]; contagens: ContagensProspeccao }> {
  const { supabase, perfil } = await exigirEquipe()
  let consulta = supabase.from('vw_influenciador_prospectos').select('*')

  // No @ o "_" e o "." fazem parte do nome (lu_cervejeira, malte.na.caneca): a busca do Instagram não passa pelo
  // termoBusca, que troca "_" por espaço. Aceita também o link do perfil colado.
  const digitado = filtros.busca?.trim() ?? ''
  const arroba = lerInstagram(digitado) ?? ''
  // Link colado: só o @ interessa (o endereço inteiro não é nome nem nicho de ninguém).
  const termo = /instagram\.com\//i.test(digitado) ? '' : termoBusca(digitado.replace(/^@+/, ''))
  const partes: string[] = []
  if (arroba) partes.push(`instagram.ilike.%${arroba}%`)
  if (termo) partes.push(`instagram.ilike.%${termo}%`, `nome.ilike.%${termo}%`, `nicho.ilike.%${termo}%`, `potencial.ilike.%${termo}%`)
  if (partes.length > 0) consulta = consulta.or(partes.join(','))
  if (filtros.responsavel === 'eu') consulta = consulta.eq('responsavel_id', perfil.id)
  else if (filtros.responsavel === 'ninguem') consulta = consulta.is('responsavel_id', null)
  else if (filtros.responsavel && /^[0-9a-f-]{36}$/i.test(filtros.responsavel)) consulta = consulta.eq('responsavel_id', filtros.responsavel)
  if (filtros.lista) consulta = consulta.eq('lista', filtros.lista)

  const { data, error } = await consulta
    .order('prioridade')
    .order('retornar_em', { ascending: true, nullsFirst: false })
    .order('criado_em')
    .limit(LIMITE)
  if (error) throw error

  const contagens = { abertos: 0, retornos: 0, todos: data.length } as ContagensProspeccao
  for (const etapa of ETAPAS_LISTA) contagens[etapa] = 0
  for (const p of data) {
    if (!p.etapa) continue
    contagens[p.etapa]++
    if (ETAPAS_ABERTAS.includes(p.etapa)) contagens.abertos++
    if (p.retorno_pendente) contagens.retornos++
  }

  const itens = data.filter((p) => {
    if (filtros.visao === 'todos') return true
    if (filtros.visao === 'abertos') return p.etapa !== null && ETAPAS_ABERTAS.includes(p.etapa)
    if (filtros.visao === 'retornos') return Boolean(p.retorno_pendente)
    return p.etapa === filtros.visao
  })

  return { itens, contagens }
}

/**
 * Quantos perfis em aberto têm retorno vencido ou para hoje: o número da aba "Prospecção",
 * igual em todas as telas de Influenciadores. Se a contagem falhar, a aba só fica sem o número.
 */
export async function retornosPendentes(): Promise<number> {
  const { supabase } = await exigirEquipe()
  const { count, error } = await supabase.from('vw_influenciador_prospectos').select('id', { count: 'exact', head: true }).eq('retorno_pendente', true)
  if (error) {
    console.error('Prospecção: não foi possível contar os retornos pendentes.', error.message)
    return 0
  }
  return count ?? 0
}

export async function obterProspecto(id: string): Promise<ProspectoResumo | null> {
  const { supabase } = await exigirEquipe()
  const { data, error } = await supabase.from('vw_influenciador_prospectos').select('*').eq('id', id).maybeSingle()
  if (error) throw error
  return data
}

/** Listas já usadas (para o filtro e para sugerir no cadastro). */
export async function listasDaProspeccao(): Promise<string[]> {
  const { supabase } = await exigirEquipe()
  const { data, error } = await supabase.from('influenciador_prospectos').select('lista').not('lista', 'is', null).limit(LIMITE)
  if (error) throw error
  return [...new Set(data.map((d) => d.lista as string))].sort((a, b) => a.localeCompare(b, 'pt-BR'))
}

export type Pessoa = { id: string; nome: string }

/** Membros ativos da equipe (quem pode ser responsável). */
export async function equipeDaProspeccao(): Promise<Pessoa[]> {
  const { supabase } = await exigirEquipe()
  const { data, error } = await supabase.from('perfis').select('id, nome, email').eq('ativo', true).order('nome')
  if (error) throw error
  return data.map((p) => ({ id: p.id, nome: p.nome || p.email || 'Sem nome' }))
}

export type ContatoFeito = {
  id: string
  prospecto_id: string
  canal: string
  resposta: string
  nota: string | null
  retornar_em: string | null
  etapa: EtapaProspeccao
  feito_em: string
  autor_id: string | null
  autor_nome: string | null
  /** Só no histórico da equipe. */
  perfil?: { nome: string | null; instagram: string | null; etapa: EtapaProspeccao } | null
}

/** Contatos de um perfil, do mais recente para o mais antigo. */
export async function contatosDoProspecto(prospectoId: string): Promise<ContatoFeito[]> {
  const { supabase } = await exigirEquipe()
  const { data, error } = await supabase
    .from('influenciador_contatos')
    .select('id, prospecto_id, canal, resposta, nota, retornar_em, etapa, feito_em, autor_id, autor:perfis!influenciador_contatos_autor_id_fkey(nome)')
    .eq('prospecto_id', prospectoId)
    .order('feito_em', { ascending: false })
    .order('criado_em', { ascending: false })
  if (error) throw error
  return data.map(({ autor, ...c }) => ({ ...c, autor_nome: autor?.nome ?? null }))
}

export type ResumoDaPessoa = {
  autor_id: string | null
  autor_nome: string
  contatos: number
  perfis: number
  positivas: number
  fechados: number
  ultimo: string
}

const POSITIVAS = new Set(['interessado', 'pediu_proposta', 'vai_pensar', 'fechou'])

/**
 * Histórico da equipe: todos os contatos do período (mais recentes primeiro) e o resumo por pessoa.
 * É a visão do administrador para saber quem falou com quem e o que ouviu — só ele abre.
 */
export async function historicoDaEquipe({ desde, autor }: { desde: string | null; autor?: string }): Promise<{ contatos: ContatoFeito[]; pessoas: ResumoDaPessoa[]; limitado: boolean }> {
  const { supabase } = await exigirAdmin()
  const LIMITE_HISTORICO = 1000
  let consulta = supabase
    .from('influenciador_contatos')
    .select(
      'id, prospecto_id, canal, resposta, nota, retornar_em, etapa, feito_em, autor_id, autor:perfis!influenciador_contatos_autor_id_fkey(nome), perfil:influenciador_prospectos(nome, instagram, etapa)',
    )
  if (desde) consulta = consulta.gte('feito_em', inicioDoDia(desde))
  if (autor && /^[0-9a-f-]{36}$/i.test(autor)) consulta = consulta.eq('autor_id', autor)
  const { data, error } = await consulta.order('feito_em', { ascending: false }).order('criado_em', { ascending: false }).limit(LIMITE_HISTORICO)
  if (error) throw error

  const contatos: ContatoFeito[] = data.map(({ autor: a, ...c }) => ({ ...c, autor_nome: a?.nome ?? null }))

  const porPessoa = new Map<string, ResumoDaPessoa & { _perfis: Set<string>; _fechados: Set<string> }>()
  for (const c of contatos) {
    const chave = c.autor_id ?? 'sem-autor'
    let p = porPessoa.get(chave)
    if (!p) {
      p = { autor_id: c.autor_id, autor_nome: c.autor_nome ?? 'Ex-membro da equipe', contatos: 0, perfis: 0, positivas: 0, fechados: 0, ultimo: c.feito_em, _perfis: new Set(), _fechados: new Set() }
      porPessoa.set(chave, p)
    }
    p.contatos++
    p._perfis.add(c.prospecto_id)
    if (POSITIVAS.has(c.resposta)) p.positivas++
    if (c.resposta === 'fechou') p._fechados.add(c.prospecto_id)
  }
  const pessoas = [...porPessoa.values()]
    .map(({ _perfis, _fechados, ...p }) => ({ ...p, perfis: _perfis.size, fechados: _fechados.size }))
    .sort((a, b) => b.contatos - a.contatos)

  return { contatos, pessoas, limitado: data.length >= LIMITE_HISTORICO }
}
