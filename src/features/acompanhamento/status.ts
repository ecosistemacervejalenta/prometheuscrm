export const ETAPAS = [
  { id: 'aguardando_produtos', titulo: 'Aguardando chegada dos produtos', descricao: 'Estamos aguardando a chegada das suas cervejas.' },
  { id: 'preparando_envio', titulo: 'Preparando envio', descricao: 'Estamos preparando sua caixa com carinho.' },
  { id: 'enviado', titulo: 'Enviado', descricao: 'Sua caixa está a caminho.' },
  { id: 'recebido', titulo: 'Recebido', descricao: 'Sua caixa foi entregue. Aproveite!' },
] as const
export type StatusAcompanhamento = (typeof ETAPAS)[number]['id']

export const TIPO_ACOMPANHAMENTO = 'acompanhamento_caixa'

export function statusDaAtividade(dados: unknown): StatusAcompanhamento | null {
  if (!dados || typeof dados !== 'object' || Array.isArray(dados) || !('status' in dados)) return null
  const status = dados.status
  return ETAPAS.find((etapa) => etapa.id === status)?.id ?? null
}
