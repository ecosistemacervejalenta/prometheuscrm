import type { Tom } from '@/lib/rotulos'
import type { EtapaProspeccao } from '@/types'

/**
 * Textos e tons da prospecção de influenciadores.
 * (Sem `server-only`: os formulários de cliente também importam daqui.)
 */

export const ETAPAS: Record<EtapaProspeccao, { rotulo: string; tom: Tom; ajuda: string }> = {
  a_contatar: { rotulo: 'A contatar', tom: 'neutro', ajuda: 'Ninguém falou com este perfil ainda.' },
  aguardando: { rotulo: 'Aguardando resposta', tom: 'alerta', ajuda: 'Já foi procurado e ainda não respondeu.' },
  em_conversa: { rotulo: 'Em conversa', tom: 'shopify', ajuda: 'Respondeu: a conversa está andando.' },
  fechado: { rotulo: 'Parceria fechada', tom: 'sucesso', ajuda: 'Topou a parceria. Cadastre como influenciador para ganhar o cupom.' },
  recusou: { rotulo: 'Recusou', tom: 'perigo', ajuda: 'Não quis a parceria.' },
  arquivado: { rotulo: 'Arquivado', tom: 'neutro', ajuda: 'A equipe desistiu (sem retorno, perfil não combina…).' },
}

export const ETAPAS_LISTA = Object.keys(ETAPAS) as EtapaProspeccao[]

/** Etapas em que ainda há trabalho a fazer. */
export const ETAPAS_ABERTAS: EtapaProspeccao[] = ['a_contatar', 'aguardando', 'em_conversa']

export const RESPOSTAS = {
  sem_resposta: { rotulo: 'Sem resposta', tom: 'neutro', retorno: 3 },
  interessado: { rotulo: 'Interessado', tom: 'volt', retorno: 2 },
  pediu_proposta: { rotulo: 'Pediu proposta', tom: 'volt', retorno: 2 },
  vai_pensar: { rotulo: 'Vai pensar', tom: 'alerta', retorno: 7 },
  so_publi_paga: { rotulo: 'Só faz publi paga', tom: 'alerta', retorno: 7 },
  fechou: { rotulo: 'Fechou', tom: 'sucesso', retorno: null },
  recusou: { rotulo: 'Recusou', tom: 'perigo', retorno: null },
} as const satisfies Record<string, { rotulo: string; tom: Tom; retorno: number | null }>

export type Resposta = keyof typeof RESPOSTAS
export const RESPOSTAS_LISTA = Object.keys(RESPOSTAS) as Resposta[]

export const CANAIS = {
  instagram: 'Direct do Instagram',
  whatsapp: 'WhatsApp',
  email: 'E-mail',
  telefone: 'Ligação',
  presencial: 'Pessoalmente',
  outro: 'Outro',
} as const

export type Canal = keyof typeof CANAIS
export const CANAIS_LISTA = Object.keys(CANAIS) as Canal[]

/** Atalhos de "retornar em" no registro do contato (0 = sem retorno). */
export const PRAZOS_DE_RETORNO = [0, 1, 2, 3, 7, 15, 30] as const

export function rotuloDoPrazo(dias: number): string {
  if (dias === 0) return 'Não precisa'
  if (dias === 1) return 'Amanhã'
  return `${dias} dias`
}

export function resposta(valor: string | null | undefined) {
  return valor && valor in RESPOSTAS ? RESPOSTAS[valor as Resposta] : null
}

export function canal(valor: string | null | undefined): string | null {
  return valor && valor in CANAIS ? CANAIS[valor as Canal] : null
}

/** Como o perfil aparece nas listas: o nome, se houver; senão o @ do Instagram. */
export function nomeDoPerfil(p: { nome: string | null; instagram: string | null }): string {
  return p.nome?.trim() || (p.instagram ? `@${p.instagram}` : 'Sem nome')
}

/** Dias entre hoje e a data (negativo = já passou). Datas "YYYY-MM-DD". */
export function diasAte(dataISO: string, hojeISO: string): number {
  return Math.round((Date.parse(`${dataISO}T12:00:00Z`) - Date.parse(`${hojeISO}T12:00:00Z`)) / 86_400_000)
}

/** "Hoje" · "Amanhã" · "Em 5 dias" · "Atrasado 2 dias" — com o tom da urgência. */
export function situacaoDoRetorno(dataISO: string, hojeISO: string): { texto: string; tom: Tom } {
  const dias = diasAte(dataISO, hojeISO)
  if (dias < 0) return { texto: dias === -1 ? 'Atrasado 1 dia' : `Atrasado ${-dias} dias`, tom: 'perigo' }
  if (dias === 0) return { texto: 'Hoje', tom: 'volt' }
  if (dias === 1) return { texto: 'Amanhã', tom: 'alerta' }
  return { texto: `Em ${dias} dias`, tom: 'neutro' }
}

/** "12400" → "12,4 mil" · "1250000" → "1,3 mi" */
export function formatarSeguidores(valor: number | null | undefined): string | null {
  if (valor === null || valor === undefined) return null
  if (valor >= 1_000_000) return `${(valor / 1_000_000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mi`
  if (valor >= 1_000) return `${(valor / 1_000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mil`
  return valor.toLocaleString('pt-BR')
}
