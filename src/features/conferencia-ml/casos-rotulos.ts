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

/**
 * A lista tem duas visões: o que está em aberto (`acompanhar`, a tela inicial) e todos os casos,
 * que dá para filtrar pelo que aconteceu.
 */
export type VisaoDeCasos = 'acompanhar' | 'todos'

export const RESULTADOS_DE_CASOS = [
  { valor: 'cobertos', rotulo: 'Mercado Livre cobriu' },
  { valor: 'perdas', rotulo: 'Perdas' },
  { valor: 'conferidos', rotulo: 'Conferidos pela equipe' },
] as const

export type ResultadoDeCasos = (typeof RESULTADOS_DE_CASOS)[number]['valor']

const resultadoValido = (valor: string | undefined): ResultadoDeCasos | undefined =>
  RESULTADOS_DE_CASOS.some((r) => r.valor === valor) ? (valor as ResultadoDeCasos) : undefined

/** Lê `?ver=` e `?resultado=`. Os endereços antigos (`?ver=perdas`) continuam valendo. */
export function visaoDeCasosValida(ver: string | undefined, resultado?: string): { ver: VisaoDeCasos; resultado?: ResultadoDeCasos } {
  const antigo = resultadoValido(ver)
  if (antigo) return { ver: 'todos', resultado: antigo }
  return ver === 'todos' ? { ver: 'todos', resultado: resultadoValido(resultado) } : { ver: 'acompanhar' }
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

/** Pendências em que a equipe tem o que fazer: responder, conferir ou cobrar. */
export const PENDENCIAS_DA_EQUIPE: PendenciaDoCaso[] = ['responder', 'sem_cobertura', 'conferir_credito', 'analise_ml', 'conferir_produto']

/** De quem é a vez: da equipe, ou do Mercado Livre (aí é só esperar: o caso sai da lista sozinho). */
export type VezDoCaso = 'equipe' | 'mercado_livre'
export const vezDoCaso = (pendencias: string[]): VezDoCaso => (pendencias.some((p) => PENDENCIAS_DA_EQUIPE.includes(p as PendenciaDoCaso)) ? 'equipe' : 'mercado_livre')

const PRIORIDADE: PendenciaDoCaso[] = ['responder', 'sem_cobertura', 'conferir_credito', 'analise_ml', 'conferir_produto', 'dinheiro_retido', 'produto_voltando', 'dinheiro_a_liberar']
const posicao = (p: string) => {
  const i = PRIORIDADE.indexOf(p as PendenciaDoCaso)
  return i < 0 ? PRIORIDADE.length : i
}
/** Quanto menor, mais urgente (para ordenar a lista "em aberto"). */
export function urgenciaDoCaso(pendencias: string[]): number {
  return pendencias.length ? Math.min(...pendencias.map(posicao)) : PRIORIDADE.length
}
/** A mais urgente primeiro: é ela que vira a chamada do caso. */
export const ordenarPendencias = (pendencias: string[]) => [...pendencias].sort((a, b) => posicao(a) - posicao(b))

/**
 * O que falta acontecer ou conferir, como a equipe lê na tela. O que depende da equipe começa
 * pela ação; o valor em dinheiro não entra no texto (aparece ao lado, em `valorEmJogo`).
 */
export function pendenciaEmTexto(p: string, c: CasoParaTexto): { texto: string; tom: Tom } {
  switch (p as PendenciaDoCaso) {
    case 'responder':
      return { texto: `Responder a reclamação no Mercado Livre${c.prazo ? ` até ${formatarDataHora(c.prazo)}` : ''}`, tom: 'perigo' }
    case 'dinheiro_retido':
      return { texto: 'Dinheiro retido até o Mercado Livre decidir', tom: 'neutro' }
    case 'dinheiro_a_liberar':
      return { texto: `Dinheiro a liberar${c.liberacao_em ? ` em ${formatarData(c.liberacao_em)}` : ''}`, tom: 'neutro' }
    case 'produto_voltando':
      return {
        texto: c.produto === 'aguardando_postagem' ? 'Devolução autorizada: aguardando o comprador postar' : noFull(c) ? 'Produto voltando para o centro do Full' : 'Produto voltando para a loja',
        tom: 'neutro',
      }
    case 'conferir_produto':
      return { texto: 'Conferir se o produto chegou na loja, e em que estado', tom: 'alerta' }
    case 'conferir_credito':
      return (c.origem as OrigemDoCaso) === 'manual'
        ? { texto: `Conferir se ${n(c.valor_loja) > 0.004 ? `os ${brl(n(c.valor_loja))} prometidos caíram` : 'o estorno prometido caiu'}${c.prazo ? ` (prometido para ${formatarData(c.prazo)})` : ''}`, tom: 'alerta' }
        : { texto: 'Conferir no Mercado Pago se o crédito prometido caiu', tom: 'alerta' }
    case 'analise_ml':
      return { texto: 'Cobrar o Mercado Livre: ficou de analisar a devolução e não respondeu', tom: 'alerta' }
    case 'sem_cobertura':
      return { texto: 'Cobrar o Mercado Livre: o pacote se perdeu e o dinheiro voltou ao comprador', tom: 'perigo' }
    default:
      return { texto: p.replace(/_/g, ' '), tom: 'neutro' }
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

type CasoNaLista = CasoParaTexto & { pendencias: string[]; conferido_em: string | null; desfecho: string }

/** Em aberto = alguém ainda não marcou como conferido e falta alguma coisa. */
export const casoEmAberto = (c: Pick<CasoNaLista, 'pendencias' | 'conferido_em'>) => !c.conferido_em && c.pendencias.length > 0

/**
 * A linha principal do caso. Em aberto: o que falta (a pendência mais urgente; as outras vão em
 * `outras`). Resolvido: como terminou. `simbolo` escolhe o ícone.
 */
export function chamadaDoCaso(c: CasoNaLista): { texto: string; tom: Tom; simbolo: string; outras: string[] } {
  if (casoEmAberto(c)) {
    const [primeira, ...resto] = ordenarPendencias(c.pendencias)
    return { ...pendenciaEmTexto(primeira, c), simbolo: primeira, outras: resto.map((p) => pendenciaEmTexto(p, c).texto) }
  }
  // Anotado à mão não tem desfecho lido no Mercado Livre: termina quando alguém confere.
  if ((c.origem as OrigemDoCaso) === 'manual') {
    return c.conferido_em ? { texto: 'Conferido', tom: 'sucesso', simbolo: 'conferido', outras: [] } : { texto: 'Anotado à mão', tom: 'neutro', simbolo: 'em_andamento', outras: [] }
  }
  const d = DESFECHO_DO_CASO[c.desfecho as DesfechoDoCaso] ?? DESFECHO_DO_CASO.em_andamento
  return { texto: d.rotulo, tom: d.tom === 'alerta' ? 'neutro' : d.tom, simbolo: c.desfecho, outras: [] }
}

/** O valor que aparece à direita do caso: o que a loja espera receber ou, sem isso, o valor dos produtos. */
export function valorEmJogo(c: CasoNaLista): { valor: number; rotulo: string } | null {
  const falta = (p: PendenciaDoCaso) => casoEmAberto(c) && c.pendencias.includes(p)
  if (falta('dinheiro_retido')) return { valor: n(c.valor_loja), rotulo: 'retidos' }
  if (falta('dinheiro_a_liberar')) return { valor: n(c.valor_loja), rotulo: 'a liberar' }
  if ((c.origem as OrigemDoCaso) === 'manual') return n(c.valor_loja) > 0.004 ? { valor: n(c.valor_loja), rotulo: 'prometidos' } : null
  if (!casoEmAberto(c) && c.desfecho === 'ml_cobriu' && n(c.valor_loja) > 0.004) return { valor: n(c.valor_loja), rotulo: 'ficaram com a loja' }
  return n(c.valor) > 0.004 ? { valor: n(c.valor), rotulo: 'em produtos' } : null
}
