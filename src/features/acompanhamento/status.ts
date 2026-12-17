/**
 * Etapas que o cliente acompanha na Caixa VIP. `titulo` e `descricao` são o que ele lê;
 * `curto` é o nome que cabe nos selos e filtros do CRM.
 */
export const ETAPAS = [
  { id: 'aguardando_produtos', titulo: 'Aguardando chegada dos produtos', curto: 'Aguardando produtos', descricao: 'Estamos aguardando a chegada das suas cervejas.' },
  { id: 'preparando_envio', titulo: 'Preparando envio', curto: 'Preparando envio', descricao: 'Estamos preparando sua caixa com carinho.' },
  { id: 'enviado', titulo: 'Enviado', curto: 'Enviado', descricao: 'Sua caixa está a caminho.' },
  { id: 'recebido', titulo: 'Recebido', curto: 'Recebido', descricao: 'Sua caixa foi entregue. Aproveite!' },
] as const
export type StatusAcompanhamento = (typeof ETAPAS)[number]['id']

export const TIPO_ACOMPANHAMENTO = 'acompanhamento_caixa'

/**
 * O acompanhamento já vale para o pedido: é uma Caixa VIP paga, ou a equipe já escolheu uma etapa.
 * Antes disso (caixa aberta, aguardando pagamento) não há o que acompanhar.
 */
export function temAcompanhamento(pedido: { caixa: string | null; status_pagamento: string | null; status_acompanhamento: string | null }) {
  return Boolean(pedido.caixa) && (pedido.status_pagamento === 'pago' || Boolean(pedido.status_acompanhamento))
}

export function statusDaAtividade(dados: unknown): StatusAcompanhamento | null {
  if (!dados || typeof dados !== 'object' || Array.isArray(dados) || !('status' in dados)) return null
  const status = dados.status
  return ETAPAS.find((etapa) => etapa.id === status)?.id ?? null
}
