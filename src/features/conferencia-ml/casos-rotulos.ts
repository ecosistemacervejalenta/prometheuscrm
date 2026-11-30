import { formatarData, formatarDataHora } from '@/lib/format'
import type { Tom } from '@/lib/rotulos'

import { brl } from './calculo'
import type { DesfechoDoCaso, DinheiroDoCaso, OrigemDoCaso, PendenciaDoCaso, ProdutoDoCaso, TipoDeCaso } from './casos'

/** Textos e cores de Mercado Livre › Devoluções e estornos. */

export const TIPO_DE_CASO: Record<TipoDeCaso, { rotulo: string; tom: Tom }> = {
  mediacao: { rotulo: 'Reclamação', tom: 'alerta' },
  devolucao: { rotulo: 'Devolução', tom: 'vip' },
  cancelamento: { rotulo: 'Cancelamento', tom: 'neutro' },
  avaria: { rotulo: 'Avaria no transporte', tom: 'perigo' },
  extravio: { rotulo: 'Extravio', tom: 'perigo' },
  roubo: { rotulo: 'Roubo', tom: 'perigo' },
  retorno: { rotulo: 'Voltou sem entregar', tom: 'app' },
  outro: { rotulo: 'Outro', tom: 'neutro' },
}

export const TIPOS_DE_CASO = Object.entries(TIPO_DE_CASO).map(([valor, t]) => ({ valor: valor as TipoDeCaso, rotulo: t.rotulo }))

export function tipoDeCasoValido(valor: string | undefined): TipoDeCaso | undefined {
  return valor && valor in TIPO_DE_CASO ? (valor as TipoDeCaso) : undefined
}

export const DESFECHO_DO_CASO: Record<DesfechoDoCaso, { rotulo: string; tom: Tom; ajuda: string }> = {
  em_andamento: { rotulo: 'Em andamento', tom: 'alerta', ajuda: 'O caso ainda não terminou no Mercado Livre.' },
  ml_cobriu: { rotulo: 'Mercado Livre cobriu', tom: 'sucesso', ajuda: 'O comprador foi reembolsado pelo Mercado Livre e a loja ficou com o dinheiro da venda.' },
  venda_mantida: { rotulo: 'Venda mantida', tom: 'sucesso', ajuda: 'O caso foi encerrado e a venda continuou valendo.' },
  venda_desfeita: { rotulo: 'Venda desfeita', tom: 'neutro', ajuda: 'O dinheiro voltou para o comprador e o produto não saiu ou voltou para a loja.' },
  perda: { rotulo: 'Perda', tom: 'perigo', ajuda: 'O dinheiro voltou para o comprador e o produto não voltou para a loja.' },
  reembolso_parcial: { rotulo: 'Reembolso parcial', tom: 'alerta', ajuda: 'Uma parte do dinheiro voltou para o comprador.' },
}

/** Filtros da lista ("ver"). */
export const VISOES_DE_CASOS = [
  { valor: 'acompanhar', rotulo: 'Para acompanhar' },
  { valor: 'perdas', rotulo: 'Perdas' },
  { valor: 'cobertos', rotulo: 'Cobertos pelo Mercado Livre' },
  { valor: 'conferidos', rotulo: 'Conferidos' },
  { valor: 'todos', rotulo: 'Todos' },
] as const

export type VisaoDeCasos = (typeof VISOES_DE_CASOS)[number]['valor']

export function visaoDeCasosValida(valor: string | undefined): VisaoDeCasos {
  return VISOES_DE_CASOS.some((v) => v.valor === valor) ? (valor as VisaoDeCasos) : 'acompanhar'
}

/** O mínimo de um caso para escrever os textos. */
export type CasoParaTexto = {
  origem: string
  dinheiro: string
  produto: string
  cobertura: boolean
  valor: number | string
  valor_loja: number | string
  valor_devolvido: number | string
  liberado: boolean
  liberacao_em: string | null
  prazo: string | null
  devolucao_destino: string | null
}

const n = (v: number | string | null | undefined) => Number(v ?? 0)
const noFull = (c: CasoParaTexto) => c.devolucao_destino === 'warehouse'

/** Onde está o dinheiro, em uma frase. */
export function dinheiroEmTexto(c: CasoParaTexto): { titulo: string; detalhe: string | null; tom: Tom } {
  switch (c.dinheiro as DinheiroDoCaso) {
    case 'retido':
      return { titulo: `${brl(n(c.valor_loja))} retidos`, detalhe: 'O Mercado Livre segura o dinheiro até decidir a reclamação.', tom: 'alerta' }
    case 'com_a_loja':
      return {
        titulo: `${brl(n(c.valor_loja))} com a loja`,
        detalhe:
          (c.cobertura ? 'O Mercado Livre cobriu o reembolso ao comprador. ' : '') +
          (c.liberado ? `Liberado${c.liberacao_em ? ` em ${formatarData(c.liberacao_em)}` : ''}.` : `A liberar${c.liberacao_em ? ` em ${formatarData(c.liberacao_em)}` : ''}.`),
        tom: 'sucesso',
      }
    case 'devolvido':
      return { titulo: `${brl(n(c.valor_devolvido))} devolvidos ao comprador`, detalhe: 'O dinheiro da venda saiu da loja.', tom: 'perigo' }
    case 'parcial':
      return {
        titulo: `${brl(n(c.valor_devolvido))} devolvidos · ${brl(n(c.valor_loja))} com a loja`,
        detalhe: `Reembolso parcial.${c.liberado ? '' : ` A parte da loja ainda vai ser liberada${c.liberacao_em ? ` em ${formatarData(c.liberacao_em)}` : ''}.`}`,
        tom: 'alerta',
      }
    default:
      return (c.origem as OrigemDoCaso) === 'manual'
        ? { titulo: n(c.valor_loja) > 0.004 ? `${brl(n(c.valor_loja))} prometidos` : 'Valor não informado', detalhe: c.prazo ? `Prometido para ${formatarData(c.prazo)}.` : null, tom: 'alerta' }
        : { titulo: 'Sem pagamento aprovado', detalhe: 'Não há dinheiro desta venda em jogo.', tom: 'neutro' }
  }
}

/** Onde está o produto, em uma frase. */
export function produtoEmTexto(c: CasoParaTexto): { titulo: string; detalhe: string | null; tom: Tom } {
  switch (c.produto as ProdutoDoCaso) {
    case 'com_o_comprador':
      return { titulo: 'Com o comprador', detalhe: 'Foi entregue e não há devolução em andamento.', tom: 'neutro' }
    case 'aguardando_postagem':
      return { titulo: 'Devolução autorizada', detalhe: 'O comprador ainda não postou o produto.', tom: 'alerta' }
    case 'voltando':
      return { titulo: noFull(c) ? 'Voltando para o centro do Full' : 'Voltando para a loja', detalhe: 'Está no transporte.', tom: 'alerta' }
    case 'voltou':
      return noFull(c)
        ? { titulo: 'Devolvido ao centro do Full', detalhe: 'O Mercado Livre recebeu o produto de volta.', tom: 'neutro' }
        : { titulo: 'Devolvido à loja', detalhe: 'O Mercado Livre dá como entregue de volta na loja.', tom: 'sucesso' }
    case 'devolucao_cancelada':
      return { titulo: 'Ficou com o comprador', detalhe: 'A devolução foi cancelada ou venceu sem postagem.', tom: 'neutro' }
    case 'nao_enviado':
      return { titulo: 'Não chegou a sair', detalhe: 'A venda foi cancelada antes do envio.', tom: 'neutro' }
    case 'avariado':
      return { titulo: 'Avariado no transporte', detalhe: 'O pacote não foi entregue e não volta.', tom: 'perigo' }
    case 'extraviado':
      return { titulo: 'Extraviado no transporte', detalhe: 'O pacote se perdeu e não volta.', tom: 'perigo' }
    case 'roubado':
      return { titulo: 'Roubado no transporte', detalhe: 'O pacote foi roubado e não volta.', tom: 'perigo' }
    default:
      return { titulo: '—', detalhe: null, tom: 'neutro' }
  }
}

/** Pendências que saem sozinhas quando o Mercado Livre anda (as outras pedem alguém da equipe). */
const AUTOMATICAS = new Set<PendenciaDoCaso>(['responder', 'dinheiro_retido', 'dinheiro_a_liberar', 'produto_voltando'])
export const pedeConferencia = (pendencias: string[]) => pendencias.some((p) => !AUTOMATICAS.has(p as PendenciaDoCaso))

const PRIORIDADE: PendenciaDoCaso[] = ['responder', 'sem_cobertura', 'conferir_credito', 'analise_ml', 'conferir_produto', 'dinheiro_retido', 'produto_voltando', 'dinheiro_a_liberar']
/** Quanto menor, mais urgente (para ordenar a lista "para acompanhar"). */
export function urgenciaDoCaso(pendencias: string[]): number {
  const posicoes = pendencias.map((p) => PRIORIDADE.indexOf(p as PendenciaDoCaso)).filter((i) => i >= 0)
  return posicoes.length ? Math.min(...posicoes) : PRIORIDADE.length
}

/** O que falta acontecer ou conferir, como a equipe lê na tela. */
export function pendenciaEmTexto(p: string, c: CasoParaTexto): { texto: string; tom: Tom; sozinho: boolean } {
  switch (p as PendenciaDoCaso) {
    case 'responder':
      return { texto: `Responder a reclamação no Mercado Livre${c.prazo ? ` até ${formatarDataHora(c.prazo)}` : ''}`, tom: 'perigo', sozinho: true }
    case 'dinheiro_retido':
      return { texto: `${brl(n(c.valor_loja))} retidos até o Mercado Livre decidir`, tom: 'alerta', sozinho: true }
    case 'dinheiro_a_liberar':
      return { texto: `${brl(n(c.valor_loja))} a liberar${c.liberacao_em ? ` em ${formatarData(c.liberacao_em)}` : ''}`, tom: 'app', sozinho: true }
    case 'produto_voltando':
      return {
        texto: c.produto === 'aguardando_postagem' ? 'Devolução autorizada: aguardando o comprador postar' : noFull(c) ? 'Produto voltando para o centro do Full' : 'Produto voltando para a loja',
        tom: 'app',
        sozinho: true,
      }
    case 'conferir_produto':
      return { texto: 'Conferir se o produto chegou na loja, e em que estado', tom: 'alerta', sozinho: false }
    case 'conferir_credito':
      return (c.origem as OrigemDoCaso) === 'manual'
        ? {
            texto: `${n(c.valor_loja) > 0.004 ? `${brl(n(c.valor_loja))} prometidos` : 'Estorno prometido'}${c.prazo ? ` para ${formatarData(c.prazo)}` : ''}: conferir se caiu`,
            tom: 'alerta',
            sozinho: false,
          }
        : { texto: 'O Mercado Livre prometeu um crédito à parte: conferir no Mercado Pago se caiu', tom: 'alerta', sozinho: false }
    case 'analise_ml':
      return { texto: 'O Mercado Livre ficou de analisar esta devolução e ainda não respondeu: cobrar a resposta', tom: 'alerta', sozinho: false }
    case 'sem_cobertura':
      return { texto: 'Sem cobertura até agora: o dinheiro voltou ao comprador e o pacote se perdeu. Cobrar o Mercado Livre', tom: 'perigo', sozinho: false }
    default:
      return { texto: p.replace(/_/g, ' '), tom: 'neutro', sozinho: false }
  }
}

/** Quanto a loja ainda espera receber neste caso (retido, a liberar ou prometido). */
export function aReceberDoCaso(c: { pendencias: string[]; valor_loja: number | string; valor: number | string; origem: string }): { retido: number; aLiberar: number; prometido: number } {
  const tem = (p: PendenciaDoCaso) => c.pendencias.includes(p)
  if (tem('dinheiro_retido')) return { retido: n(c.valor_loja), aLiberar: 0, prometido: 0 }
  if (tem('dinheiro_a_liberar')) return { retido: 0, aLiberar: n(c.valor_loja), prometido: 0 }
  // Crédito prometido por fora da venda: vale o valor anotado; sem ele, o valor dos produtos.
  if (tem('conferir_credito')) return { retido: 0, aLiberar: 0, prometido: n(c.valor_loja) > 0.004 ? n(c.valor_loja) : c.origem === 'manual' ? 0 : n(c.valor) }
  return { retido: 0, aLiberar: 0, prometido: 0 }
}
