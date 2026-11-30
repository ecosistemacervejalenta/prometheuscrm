import type { Tom } from '@/lib/rotulos'

import type { Cobranca, OrigemCusto, SituacaoVenda } from './calculo'

/** Textos e cores da conferência de vendas do Mercado Livre. */

export const SITUACAO_ML: Record<SituacaoVenda, { rotulo: string; tom: Tom; ajuda: string }> = {
  lucro: { rotulo: 'No azul', tom: 'sucesso', ajuda: 'O que o Mercado Livre paga cobre o custo dos produtos.' },
  prejuizo: { rotulo: 'Prejuízo', tom: 'perigo', ajuda: 'O que o Mercado Livre paga não cobre o custo dos produtos.' },
  sem_custo: { rotulo: 'Sem custo', tom: 'alerta', ajuda: 'Falta o preço de custo de algum produto na Olist: não dá para fechar a conta.' },
  pendente: { rotulo: 'Aguardando pagamento', tom: 'neutro', ajuda: 'O comprador ainda não pagou.' },
  cancelada: { rotulo: 'Cancelada', tom: 'neutro', ajuda: 'Venda cancelada ou devolvida ao comprador.' },
}

/** Filtros da lista. "prejuizo" pega também a venda no azul com um produto no vermelho. */
export const FILTROS_SITUACAO = [
  { valor: 'prejuizo', rotulo: 'Com prejuízo' },
  { valor: 'lucro', rotulo: 'No azul' },
  { valor: 'sem_custo', rotulo: 'Sem custo na Olist' },
  { valor: 'revisar', rotulo: 'Para conferir à mão' },
  { valor: 'pendente', rotulo: 'Aguardando pagamento' },
  { valor: 'cancelada', rotulo: 'Canceladas' },
] as const

export type FiltroSituacao = (typeof FILTROS_SITUACAO)[number]['valor']

export function filtroSituacaoValido(valor: string | undefined): FiltroSituacao | undefined {
  return FILTROS_SITUACAO.some((f) => f.valor === valor) ? (valor as FiltroSituacao) : undefined
}

const LOGISTICAS: Record<string, string> = {
  fulfillment: 'Full',
  self_service: 'Flex',
  xd_drop_off: 'Agência',
  cross_docking: 'Coleta',
  drop_off: 'Correios',
  turbo: 'Turbo',
}

export function rotuloDaLogistica(tipo: string | null | undefined): string | null {
  if (!tipo) return null
  return LOGISTICAS[tipo] ?? null
}

const ORIGENS: Record<OrigemCusto, string> = {
  preco_custo: 'preço de custo',
  custo_medio: 'custo médio',
  kit: 'soma das cervejas do kit',
}

export const rotuloDaOrigem = (origem: string | null | undefined) => (origem ? (ORIGENS[origem as OrigemCusto] ?? null) : null)

const COBRANCAS: Record<string, string> = {
  ml_sale_fee: 'Tarifa de venda do Mercado Livre',
  mp_processing_fee: 'Custo por cobrar no Mercado Pago',
  mp_financing_1x_fee: 'Taxa de recebimento',
  financing_fee: 'Taxa de parcelamento',
  financing_transfer: 'Acréscimo do parcelamento (pago pelo comprador)',
}

/** Nome de uma cobrança do Mercado Pago como aparece no extrato do Mercado Livre. */
export function rotuloDaCobranca(c: Pick<Cobranca, 'nome' | 'tipo'>): string {
  if (COBRANCAS[c.nome]) return COBRANCAS[c.nome]
  if (c.tipo === 'shipping') return 'Frete (Mercado Envios)'
  if (c.tipo === 'tax') return 'Imposto retido'
  return c.nome.replace(/_/g, ' ')
}

/** Página da venda no site do Mercado Livre. */
export const linkDaVendaNoMl = (id: number | string) => `https://www.mercadolivre.com.br/vendas/${id}/detalhe`

/** Por que um item está sem custo — e o que fazer. */
export function motivoSemCusto(item: { sku: string | null; olist_id: number | null }): string {
  if (!item.sku) return 'O anúncio está sem SKU no Mercado Livre: preencha o SKU com o código do produto na Olist.'
  if (!item.olist_id) return `Nenhum produto da Olist tem o SKU ${item.sku}.`
  return `O produto (SKU ${item.sku}) está na Olist sem preço de custo.`
}
