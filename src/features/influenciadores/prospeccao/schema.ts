import { z } from 'zod'

import { dataOpcional, emailOpcional, whatsappOpcional } from '@/lib/validacao'

import type { EtapaProspeccao } from '@/types'

import { CANAIS_LISTA, ETAPAS_LISTA, RESPOSTAS_LISTA, type Canal, type Resposta } from './rotulos'

/** Validação (zod) dos formulários da prospecção de influenciadores. */

const vazio = (v: unknown) => v === undefined || v === null || (typeof v === 'string' && v.trim() === '')

const RE_INSTAGRAM = /^[a-z0-9._]{1,30}$/

/** "@Nome", "nome" ou o link do perfil → "nome" (null se não der para entender). */
export function lerInstagram(valor: string): string | null {
  const bruto = valor.trim().toLowerCase()
  const doLink = /instagram\.com\/([a-z0-9._]+)/.exec(bruto)?.[1]
  const nome = (doLink ?? bruto).replace(/^@+/, '').replace(/[/?#].*$/, '')
  return RE_INSTAGRAM.test(nome) ? nome : null
}

const instagramOpcional = z.preprocess(
  (v) => (vazio(v) ? null : (lerInstagram(String(v)) ?? String(v))),
  z.string().regex(RE_INSTAGRAM, 'Use o @ ou o link do perfil (ex.: @lucervejeira).').nullable(),
)

/** "12.400", "12,4 mil", "12k", "1,2 mi" → número de seguidores. */
export function lerSeguidores(valor: string): number | null {
  const t = valor.trim().toLowerCase().replace(/\s+/g, '')
  const m = /^([\d.,]+)(k|mil|mi|m|milh[õo]es)?$/.exec(t)
  if (!m) return null
  const [, numero, sufixo] = m
  if (!sufixo) return Number(numero.replace(/[.,]/g, '')) || 0
  const base = Number(numero.replace(/\./g, '').replace(',', '.'))
  if (!Number.isFinite(base)) return null
  return Math.round(base * (sufixo === 'k' || sufixo === 'mil' ? 1_000 : 1_000_000))
}

const seguidoresOpcional = z.preprocess(
  (v) => (vazio(v) ? null : (lerSeguidores(String(v)) ?? -1)),
  z.number().int().min(0, 'Use só o número (ex.: 12400 ou 12,4 mil).').max(2_000_000_000, 'Número grande demais.').nullable(),
)

const curto = (rotulo: string, max = 80) =>
  z.preprocess((v) => (vazio(v) ? null : String(v).trim()), z.string().max(max, `${rotulo}: no máximo ${max} caracteres.`).nullable())

const uuidOpcional = z.preprocess((v) => (vazio(v) ? null : String(v)), z.uuid('Escolha alguém da lista.').nullable())

export const esquemaProspecto = z
  .object({
    instagram: instagramOpcional,
    nome: curto('Nome', 120),
    whatsapp: whatsappOpcional,
    email: emailOpcional,
    seguidores: seguidoresOpcional,
    nicho: curto('Nicho'),
    audiencia: curto('Público'),
    potencial: curto('Potencial'),
    lista: curto('Lista'),
    responsavel_id: uuidOpcional,
    observacoes: curto('Anotações', 4000),
  })
  .superRefine((d, ctx) => {
    if (!d.instagram && !d.nome) ctx.addIssue({ code: 'custom', path: ['instagram'], message: 'Informe o Instagram ou o nome.' })
  })

export type DadosProspecto = z.output<typeof esquemaProspecto>

/** Vários perfis colados de uma vez: as escolhas de baixo valem para todos. */
export const esquemaVariosProspectos = z.object({
  perfis: z.string({ error: 'Cole pelo menos um perfil.' }).trim().min(1, 'Cole pelo menos um perfil.').max(50_000, 'Lista grande demais: cole em partes.'),
  lista: curto('Lista'),
  responsavel_id: uuidOpcional,
})

export type LinhaDeProspecto = { instagram: string; nicho: string | null; audiencia: string | null; potencial: string | null }

/**
 * Uma linha por perfil: "@usuario", "usuario" ou o link do Instagram.
 * Colado de planilha (tab ou ";"), as colunas seguintes viram nicho, público e potencial.
 */
export function lerLinhasDeProspectos(texto: string): { validos: LinhaDeProspecto[]; invalidas: string[] } {
  const validos = new Map<string, LinhaDeProspecto>()
  const invalidas: string[] = []
  for (const linha of texto.split(/\r?\n/)) {
    if (!linha.trim()) continue
    const [primeira, ...resto] = linha.split(/\t|;/).map((c) => c.trim())
    const instagram = lerInstagram(primeira ?? '')
    if (!instagram) {
      invalidas.push(linha.trim().slice(0, 60))
      continue
    }
    const coluna = (i: number) => (resto[i] ? resto[i].slice(0, 80) : null)
    if (!validos.has(instagram)) validos.set(instagram, { instagram, nicho: coluna(0), audiencia: coluna(1), potencial: coluna(2) })
  }
  return { validos: [...validos.values()], invalidas }
}

export const esquemaContato = z.object({
  canal: z.enum(CANAIS_LISTA as [Canal, ...Canal[]], 'Escolha por onde foi o contato.'),
  resposta: z.enum(RESPOSTAS_LISTA as [Resposta, ...Resposta[]], 'Escolha a resposta.'),
  nota: curto('Nota', 4000),
  retornar_em: dataOpcional,
  feito_em: dataOpcional,
})

export const esquemaSituacao = z.object({
  etapa: z.enum(ETAPAS_LISTA as [EtapaProspeccao, ...EtapaProspeccao[]], 'Escolha a etapa.'),
  responsavel_id: uuidOpcional,
  retornar_em: dataOpcional,
})
