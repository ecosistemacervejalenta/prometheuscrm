import type { FiltroEmail } from './schema'

/**
 * E-mail marketing — tipos que as telas trocam com as Server Actions (sem 'server-only':
 * os componentes de cliente importam daqui).
 */

/** Resultado de contar_publico_email(filtro). */
export type ContagemPublico = {
  /** Todos os clientes que batem com o filtro. */
  total: number
  /** Quem pode receber (sem bloqueio). */
  elegiveis: number
  /** Quantos ficam de fora, por motivo ("Sem e-mail": 12, "Recusou e-mail na Shopify": 3…). */
  bloqueados: Record<string, number>
  /** Dos que podem receber, quantos aceitaram explicitamente. */
  inscritos: number
}

/**
 * Resposta de contarPublicoEmail: a contagem, ou por que não deu (filtro inválido ≠ falha do banco).
 * Vem junto o modo de teste e os e-mails de teste lidos AGORA (não os de quando a página abriu):
 * é o que a confirmação do envio mostra e o que o agendamento confere no banco.
 */
export type ResultadoContagem =
  | { ok: true; contagem: ContagemPublico; modoTeste: boolean; emailsTeste: string[] }
  | { ok: false; mensagem: string }

/**
 * O que o admin revisa antes de enviar: o conteúdo GRAVADO da campanha e a versão dele
 * (versao_campanha_email), devolvidos pela MESMA gravação (salvar_rascunho_campanha_email).
 * agendar_campanha_email recusa se o conteúdo mudou depois.
 */
export type RevisaoCampanha = {
  versao: string
  /** Nome gravado (entra na versão desde que o banco passou a incluí-lo): a confirmação mostra este. */
  nome: string
  html: string | null
  assunto: string | null
  preview_texto: string | null
  /** Público gravado (a contagem da revisão é deste filtro). */
  filtro: FiltroEmail
  template_id: string | null
  publico_descricao: string | null
}

/** Números para a confirmação de "Sair do modo de teste". */
export type ResumoSairDoTeste = {
  /** Agendadas confirmadas em teste: continuam em teste (só os e-mails de teste recebem). */
  agendadasEmTeste: number
  /** Agendadas confirmadas fora do teste: vão para clientes reais. */
  agendadasReais: number
  /** Itens esperando na fila das rotinas (status 'pendente'). */
  pendentesFila: number
}

/** Resposta simples das ações chamadas por botão (sem formulário). */
export type ResultadoAcao = { ok: boolean; mensagem: string }

/** Quantos entram de imediato ao ligar uma rotina (ou a chave geral), para a confirmação. */
export type EntradaImediata = {
  ok: boolean
  mensagem?: string
  /** Clientes que entram na fila agora (sem bloqueio e que ainda não receberam). */
  clientes: number
  /** Clientes da fila automática que saem quando a chave ligar (só na chave geral; sem repetir os de `clientes`). */
  naFila: number
  /** Itens de evento (cliente novo, compra) que esperavam na fila: são pulados, por serem de antes de ligar. */
  antigosNaFila?: number
  /** Modo de teste ligado: destes (novos + fila), quantos são e-mails de teste (os únicos que recebem de fato). */
  modoTeste: boolean
  deTeste: number
  emailsTeste: string[]
}

/** Uma campanha em edição no assistente (o que a tela precisa do rascunho). */
export type RascunhoCampanhaEmail = {
  id: string
  nome: string
  assunto: string | null
  preview_texto: string | null
  template_id: string | null
  html: string | null
  filtro: FiltroEmail
  publico_descricao: string | null
  teste_enviado_em: string | null
  teste_enviado_para: string | null
  /** versao_campanha_email do que foi lido (null = não deu para conferir: a revisão pede para salvar de novo). */
  versao: string | null
}

/** Layout para escolher (mesmo formato do seletor do editor). */
export type TemplateParaEscolher = { id: string; nome: string; html: string; assunto: string | null; atualizado_em: string }

/** Collection da Shopify para montar o público (estilos, cervejarias e temas). */
export type ColecaoParaEmail = { id: string; titulo: string; tipo: 'estilo' | 'cervejaria' | 'tema' | 'ignorar'; compradores: number }
