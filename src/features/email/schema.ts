import { z } from 'zod'

import type { Enums } from '@/types/database.types'

/**
 * E-mail marketing — filtros do público, rótulos e validações compartilhados entre as telas e o
 * servidor. O público é calculado no banco por email_publico(filtro) (reaproveita
 * publico_por_colecoes, da tela Clientes › Por estilo).
 */

export type StatusCampanhaEmail = Enums<'email_campanha_status'>
export type TipoEventoEmail = Enums<'email_evento_tipo'>
export type GatilhoEmail = Enums<'email_gatilho'>
export type StatusFilaEmail = Enums<'email_fila_status'>
export type ConsentimentoEmail = Enums<'email_consentimento'>

/** Filtros do público (todos opcionais; vazio = todos os clientes que podem receber). */
export type FiltroEmail = {
  /** IDs das collections da Shopify (estilos/cervejarias): comprou alguma delas. */
  colecoes?: string[]
  /** … nos últimos N dias (vale para as collections). */
  periodo_dias?: number | null
  /** Não compra nada na loja há N dias (já comprou antes). */
  sem_compra_dias?: number | null
  /** 1ª compra nos últimos N dias ("clientes novos"). */
  novos_dias?: number | null
  /** Frequência e valor: compras pagas (loja + pedidos do CRM). */
  min_pedidos?: number | null
  min_gasto?: number | null
  vip?: boolean | null
  ufs?: string[]
  /** Lista fechada de clientes (rotinas, testes). */
  clientes?: string[]
}

/** Condições de uma rotina: os mesmos filtros + parâmetros do gatilho. */
export type CondicoesRotina = FiltroEmail & {
  /** Sem comprar: quantos dias sem compra disparam o e-mail (padrão 60). */
  dias_sem_comprar?: number | null
  /** "Executar agora" de gatilho de evento: considerar eventos dos últimos N dias (padrão 30). */
  janela_dias?: number | null
}

const dias = z.coerce.number().int().min(1, 'Use ao menos 1 dia.').max(3650, 'Use no máximo 3.650 dias.').nullish()

export const esquemaFiltro = z.object({
  colecoes: z.array(z.string().regex(/^\d{1,20}$/)).max(50).optional(),
  periodo_dias: dias,
  sem_compra_dias: dias,
  novos_dias: dias,
  min_pedidos: z.coerce.number().int().min(1).max(1000).nullish(),
  min_gasto: z.coerce.number().min(0).max(1_000_000).nullish(),
  vip: z.boolean().nullish(),
  ufs: z.array(z.string().regex(/^[A-Za-z]{2}$/).transform((u) => u.toUpperCase())).max(27).optional(),
  clientes: z.array(z.string().uuid()).max(5000).optional(),
})

export const esquemaCondicoesRotina = esquemaFiltro.extend({
  dias_sem_comprar: dias,
  janela_dias: z.coerce.number().int().min(1).max(365).nullish(),
})

/** Tira os campos vazios (o banco trata ausente = sem filtro). */
export function limparFiltro<T extends FiltroEmail>(filtro: T): T {
  const limpo: Record<string, unknown> = {}
  for (const [chave, valor] of Object.entries(filtro) as Array<[string, unknown]>) {
    if (valor === null || valor === undefined || valor === '') continue
    if (Array.isArray(valor) && valor.length === 0) continue
    limpo[chave] = valor
  }
  return limpo as T
}

/** Descrição curta do público para a tela ("Comprou IPA nos últimos 90 dias · SP"). */
export function descreverFiltro(filtro: FiltroEmail, titulos: Record<string, string> = {}): string {
  const partes: string[] = []
  if (filtro.colecoes?.length) {
    const nomes = filtro.colecoes.map((id) => titulos[id] ?? `collection ${id}`)
    const quem = nomes.length <= 3 ? nomes.join(' + ') : `${nomes.slice(0, 3).join(' + ')} e mais ${nomes.length - 3}`
    partes.push(`Comprou ${quem}${filtro.periodo_dias ? ` nos últimos ${filtro.periodo_dias} dias` : ''}`)
  }
  if (filtro.novos_dias) partes.push(`1ª compra nos últimos ${filtro.novos_dias} dias`)
  if (filtro.sem_compra_dias) partes.push(`sem comprar há ${filtro.sem_compra_dias}+ dias`)
  if (filtro.min_pedidos) partes.push(`${filtro.min_pedidos}+ pedidos`)
  if (filtro.min_gasto) partes.push(`gastou R$ ${filtro.min_gasto}+`)
  if (filtro.vip === true) partes.push('só VIP')
  if (filtro.vip === false) partes.push('sem os VIP')
  if (filtro.ufs?.length) partes.push(filtro.ufs.join(', '))
  if (filtro.clientes?.length) partes.push(`${filtro.clientes.length} cliente(s) escolhido(s)`)
  return partes.length ? partes.join(' · ') : 'Todos os clientes que podem receber'
}

export const ROTULO_STATUS_CAMPANHA: Record<StatusCampanhaEmail, string> = {
  rascunho: 'Rascunho',
  agendada: 'Agendada',
  enviando: 'Enviando',
  enviada: 'Enviada',
  falhou: 'Falhou',
  cancelada: 'Cancelada',
}

export const ROTULO_EVENTO: Record<TipoEventoEmail, string> = {
  enviado: 'Enviado',
  entregue: 'Entregue',
  atrasado: 'Entrega atrasada',
  aberto: 'Abriu',
  clicado: 'Clicou',
  bounce: 'Voltou (bounce)',
  spam: 'Marcou como spam',
  descadastro: 'Descadastrou',
  falhou: 'Falhou',
  suprimido: 'Bloqueado pelo Resend',
}

export const ROTULO_FILA: Record<StatusFilaEmail, string> = {
  pendente: 'Na fila',
  em_campanha: 'Saindo numa campanha',
  enviado: 'Enviado',
  pulado: 'Pulado',
  falhou: 'Falhou',
}

export const ROTULO_CONSENTIMENTO: Record<ConsentimentoEmail, string> = {
  inscrito: 'Aceitou receber',
  nao_inscrito: 'Não marcou',
  pendente: 'Confirmação pendente',
  recusou: 'Recusou',
}

export const GATILHOS: Record<GatilhoEmail, { rotulo: string; descricao: string; evento: boolean }> = {
  novo_cliente: { rotulo: 'Cliente novo', descricao: 'Quando um cliente entra no CRM (boas-vindas).', evento: true },
  primeira_compra: { rotulo: 'Primeira compra', descricao: 'Depois da 1ª compra paga na loja.', evento: true },
  compra_concluida: { rotulo: 'Compra concluída', descricao: 'Depois de cada compra paga (pode filtrar por estilo/cervejaria).', evento: true },
  sem_comprar: { rotulo: 'Sem comprar há X dias', descricao: 'Quem não compra há X dias (reativação). Uma vez por "sumiço".', evento: false },
  agenda: { rotulo: 'Agenda (dia e hora)', descricao: 'Nos dias e na hora marcados, para um público (sai como campanha).', evento: false },
}

export const DIAS_DA_SEMANA = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'] as const

const emailValido = z.string().trim().toLowerCase().email('E-mail inválido.')

export const esquemaTesteEmail = z.object({ para: emailValido })

export const esquemaCampanhaEmail = z.object({
  nome: z.string().trim().min(1, 'Dê um nome para a campanha.').max(120),
  assunto: z.string().trim().max(200).optional().default(''),
  preview_texto: z.string().trim().max(200).optional().default(''),
  template_id: z.string().uuid().nullish(),
  filtro: esquemaFiltro.default({}),
})

export const esquemaRotinaEmail = z.object({
  nome: z.string().trim().min(1, 'Dê um nome para a rotina.').max(120),
  gatilho: z.enum(['novo_cliente', 'primeira_compra', 'compra_concluida', 'sem_comprar', 'agenda']),
  template_id: z.string().uuid('Escolha o layout.'),
  assunto: z.string().trim().min(1, 'Escreva o assunto.').max(200),
  preview_texto: z.string().trim().max(200).optional().default(''),
  atraso_minutos: z.coerce.number().int().min(0).max(129_600),
  janela_inicio: z.string().regex(/^\d{2}:\d{2}$/),
  janela_fim: z.string().regex(/^\d{2}:\d{2}$/),
  agenda_dias: z.array(z.coerce.number().int().min(0).max(6)).max(7).default([]),
  agenda_hora: z.string().regex(/^\d{2}:\d{2}$/).nullish(),
  condicoes: esquemaCondicoesRotina.default({}),
})

export const esquemaConfigEmail = z.object({
  emails_teste: z.array(emailValido).max(10, 'Use no máximo 10 e-mails de teste.'),
  quem_recebe: z.enum(['inscritos', 'nao_recusaram']),
  limite_frequencia_dias: z.coerce.number().int().min(0).max(90),
  reserva_testes: z.coerce.number().int().min(0).max(100),
  responder_para: z.union([emailValido, z.literal('')]).optional(),
  rodape_empresa: z.string().trim().max(400).optional(),
})
