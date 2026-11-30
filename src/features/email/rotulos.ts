import { formatarNumero } from '@/lib/format'
import type { Tom } from '@/lib/rotulos'

import type { FiltroEmail, GatilhoEmail, StatusCampanhaEmail, StatusFilaEmail, TipoEventoEmail } from './schema'
import { DIAS_DA_SEMANA, GATILHOS } from './schema'

/**
 * E-mail marketing — cores dos selos, textos curtos e pequenos cálculos das telas.
 * Arquivo puro (sem 'server-only'): usado pelas páginas e pelos componentes de cliente.
 */

export const TOM_STATUS_CAMPANHA: Record<StatusCampanhaEmail, Tom> = {
  rascunho: 'neutro',
  agendada: 'shopify',
  enviando: 'volt',
  enviada: 'sucesso',
  falhou: 'perigo',
  cancelada: 'neutro',
}

export const TOM_FILA: Record<StatusFilaEmail, Tom> = {
  pendente: 'shopify',
  em_campanha: 'volt',
  enviado: 'sucesso',
  pulado: 'neutro',
  falhou: 'perigo',
}

export const TOM_EVENTO: Record<TipoEventoEmail, Tom> = {
  enviado: 'neutro',
  entregue: 'sucesso',
  atrasado: 'alerta',
  aberto: 'shopify',
  clicado: 'volt',
  bounce: 'perigo',
  spam: 'perigo',
  descadastro: 'alerta',
  falhou: 'perigo',
  suprimido: 'perigo',
}

/** Campanhas que podem ser excluídas (nada saiu nem vai sair). Mesma regra do banco: rascunho, ou cancelada sem destinatários preparados (o que saiu fica no histórico). */
export function campanhaExcluivel(c: { status: StatusCampanhaEmail; total_destinatarios: number | null }): boolean {
  return c.status === 'rascunho' || (c.status === 'cancelada' && !c.total_destinatarios)
}

/** Situações em que a página da campanha se atualiza sozinha. */
/**
 * Texto estável do filtro (chaves em ordem alfabética): o mesmo público dá sempre o mesmo texto,
 * venha da tela ou do banco (o jsonb devolve as chaves em outra ordem). JSON.parse devolve o filtro.
 */
export function chaveDoFiltro(filtro: FiltroEmail): string {
  return JSON.stringify(Object.fromEntries(Object.entries(filtro).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))))
}

export const STATUS_EM_ANDAMENTO_EMAIL: StatusCampanhaEmail[] = ['agendada', 'enviando']

export const UFS = 'AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO'.split(' ')

/** "ana.souza@gmail.com" → "a***@gmail.com" (eventos e prévias sem expor o endereço inteiro). */
export function mascararEmail(email: string | null | undefined): string {
  if (!email) return '—'
  const [usuario, dominio] = email.split('@')
  if (!dominio) return `${email.slice(0, 1)}***`
  return `${usuario.slice(0, 1)}***@${dominio}`
}

/** "37%" sobre uma base (ou "—" sem base). */
export function percentualSobre(parte: number | null | undefined, base: number | null | undefined): string {
  if (!base) return '—'
  const fracao = (parte ?? 0) / base
  if (fracao > 0 && fracao < 0.01) return '<1%'
  return `${Math.round(fracao * 100)}%`
}

/** Motivo de bloqueio (email_bloqueio) → texto curto com a quantidade ("12 sem e-mail"). */
const BLOQUEIO_CURTO: Record<string, [string, string]> = {
  'Sem e-mail': ['sem e-mail', 'sem e-mail'],
  'E-mail inválido': ['com e-mail inválido', 'com e-mail inválido'],
  Descadastrou: ['descadastrou', 'descadastraram'],
  'Marcou como spam': ['marcou como spam', 'marcaram como spam'],
  'E-mail não existe (bounce)': ['com e-mail que não existe', 'com e-mail que não existe'],
  'Recusou e-mail na Shopify': ['recusou', 'recusaram'],
  'Não aceitou receber e-mail': ['não aceitou receber', 'não aceitaram receber'],
  'E-mail repetido em outro cliente': ['com e-mail repetido', 'com e-mail repetido'],
  'Cliente anonimizado (LGPD)': ['anonimizado (LGPD)', 'anonimizados (LGPD)'],
}

export function bloqueioCurto(motivo: string, quantidade: number): string {
  const formas = BLOQUEIO_CURTO[motivo]
  const n = quantidade.toLocaleString('pt-BR')
  if (!formas) return `${n} · ${motivo.toLowerCase()}`
  return `${n} ${quantidade === 1 ? formas[0] : formas[1]}`
}

/** "09:00:00" → "09:00" */
export function horaCurta(hora: string | null | undefined): string {
  return hora ? hora.slice(0, 5) : ''
}

/** Atraso em minutos → { dias, horas } (o que sobra de minutos é descartado na tela). */
export function separarAtraso(minutos: number | null | undefined): { dias: number; horas: number } {
  const total = Math.max(0, Math.round(minutos ?? 0))
  return { dias: Math.floor(total / 1440), horas: Math.floor((total % 1440) / 60) }
}

/** 0 → "na hora"; 2880 → "2 dias depois"; 90 → "1 h depois". */
export function rotuloAtraso(minutos: number | null | undefined): string {
  const { dias, horas } = separarAtraso(minutos)
  if (dias === 0 && horas === 0) return 'na hora'
  const partes = [dias ? `${dias} ${dias === 1 ? 'dia' : 'dias'}` : null, horas ? `${horas} h` : null].filter(Boolean)
  return `${partes.join(' e ')} depois`
}

/** [1, 3, 5] + "10:00" → "Segunda, Quarta e Sexta às 10:00". */
export function descreverAgenda(dias: number[] | null | undefined, hora: string | null | undefined): string {
  const nomes = [...(dias ?? [])].sort((a, b) => a - b).map((d) => DIAS_DA_SEMANA[d] ?? '?')
  if (nomes.length === 0) return 'Sem dias marcados'
  const lista = nomes.length === 1 ? nomes[0] : `${nomes.slice(0, -1).join(', ')} e ${nomes.at(-1)}`
  return hora ? `${lista} às ${horaCurta(hora)}` : lista
}

/** Uma linha sobre o que dispara a rotina ("Sem comprar há 60 dias", "Compra concluída de 2 collections"). */
export function descreverGatilho(
  gatilho: GatilhoEmail | null | undefined,
  condicoes: { dias_sem_comprar?: number | null; colecoes?: string[] } | null | undefined,
  agenda?: { dias: number[] | null | undefined; hora: string | null | undefined },
): string {
  if (!gatilho) return '—'
  if (gatilho === 'sem_comprar') return `Sem comprar há ${condicoes?.dias_sem_comprar ?? 60} dias`
  if (gatilho === 'agenda') return descreverAgenda(agenda?.dias, agenda?.hora)
  if (gatilho === 'compra_concluida' && condicoes?.colecoes?.length) {
    const n = condicoes.colecoes.length
    return `Compra concluída com ${n} ${n === 1 ? 'collection escolhida' : 'collections escolhidas'}`
  }
  return GATILHOS[gatilho].rotulo
}

/**
 * Texto da confirmação de DESLIGAR (uma rotina ou a chave geral): o banco tira da fila o que ainda
 * espera a hora (fica “pulado”) e para a campanha da rotina que ainda não saiu para o Resend.
 */
export function avisoAoDesligarEmail(pendentes: number, alcance: 'rotina' | 'todas'): string {
  const inicio = alcance === 'todas' ? 'Nenhuma rotina roda sozinha até ligar a chave de novo.' : 'Nada novo entra na fila desta rotina.'
  const fila =
    pendentes > 0
      ? `${pendentes === 1 ? 'O e-mail que espera a hora' : `Os ${formatarNumero(pendentes)} e-mails que esperam a hora`}${alcance === 'todas' ? ', de todas as rotinas,' : ''} ${pendentes === 1 ? 'fica como “pulado” e não sai' : 'ficam como “pulado” e não saem'} — ligar de novo não traz de volta.`
      : 'Nenhum e-mail espera a hora na fila agora.'
  return `${inicio} ${fila} Campanha de rotina que ainda não saiu para o Resend também para (fica como “falhou”).`
}
