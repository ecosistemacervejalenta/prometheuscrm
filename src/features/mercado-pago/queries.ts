import 'server-only'

import { cache } from 'react'

import { exigirEquipe } from '@/lib/auth'
import { urlDoSite } from '@/lib/url'

export type StatusMercadoPago = {
  conectado: boolean
  conta_id: string | null
  conta_nome: string | null
  conta_email: string | null
  conectado_em: string | null
  verificado_em: string | null
  notificacao_recebida_em: string | null
  ultimo_erro: string | null
  assinatura_webhook: boolean
  pix_recebidos: number
  /** Cartão de crédito no link: Public Key da aplicação (não é segredo), liga/desliga e regras. */
  public_key: string | null
  cartao_ativo: boolean
  cartao_parcelas_max: number
  /** Acréscimo (%) de quem paga no cartão. */
  cartao_acrescimo: number
  cartoes_recebidos: number
}

const SEM_CONEXAO: StatusMercadoPago = {
  conectado: false,
  conta_id: null,
  conta_nome: null,
  conta_email: null,
  conectado_em: null,
  verificado_em: null,
  notificacao_recebida_em: null,
  ultimo_erro: null,
  assinatura_webhook: false,
  pix_recebidos: 0,
  public_key: null,
  cartao_ativo: false,
  cartao_parcelas_max: 12,
  cartao_acrescimo: 0,
  cartoes_recebidos: 0,
}

/** Status da conexão (sem token nem assinatura), com a sessão do usuário. Uma consulta por página. */
export const statusMercadoPago = cache(async (): Promise<StatusMercadoPago> => {
  const { supabase } = await exigirEquipe()
  const { data, error } = await supabase.rpc('status_mercado_pago')
  // Sem a migration aplicada o CRM continua funcionando (como "desconectado").
  if (error) {
    console.error('[mercado-pago] status', error.message)
    return SEM_CONEXAO
  }
  const status = { ...SEM_CONEXAO, ...((data ?? {}) as Partial<StatusMercadoPago>) }
  return { ...status, cartao_acrescimo: Number(status.cartao_acrescimo) || 0 }
})

/** O link de pagamento aceita cartão de crédito (as mensagens de cobrança avisam o cliente). */
export async function cartaoNoLink(): Promise<boolean> {
  const status = await statusMercadoPago()
  return status.conectado && status.cartao_ativo && Boolean(status.public_key)
}

/**
 * Início do link de pagamento (`https://.../pagar/`) para as mensagens de cobrança,
 * ou null quando o Mercado Pago não está conectado (as mensagens levam a chave PIX).
 */
export async function basePagamentoPix(): Promise<string | null> {
  const status = await statusMercadoPago()
  return status.conectado ? `${await urlDoSite()}/pagar/` : null
}

export type CobrancaPix = {
  id: string
  /** 'pix' ou 'cartao' (cada tentativa no cartão é uma linha). */
  meio: string
  valor: number
  status: string
  valor_pago: number | null
  /** Cartão: quanto passou no cartão (valor + acréscimo). */
  valor_cobrado: number | null
  parcelas: number | null
  bandeira: string | null
  final_cartao: string | null
  pago_em: string | null
  expira_em: string | null
  criado_em: string
  mp_pagamento_id: string | null
  detalhe: string | null
}

const COLUNAS_PIX = 'id, valor, status, valor_pago, pago_em, expira_em, criado_em, mp_pagamento_id, detalhe'
const numeroOuNulo = (v: number | null) => (v === null ? null : Number(v))

/** PIX e cartões de um pedido no Mercado Pago (mais recentes primeiro). */
export async function cobrancasPixDoPedido(pedidoId: string): Promise<CobrancaPix[]> {
  const { supabase } = await exigirEquipe()
  const completa = await supabase
    .from('cobrancas_pix')
    .select(`${COLUNAS_PIX}, meio, valor_cobrado, parcelas, bandeira, final_cartao`)
    .eq('pedido_id', pedidoId)
    .order('criado_em', { ascending: false })
  if (!completa.error) {
    return completa.data.map((c) => ({ ...c, valor: Number(c.valor), valor_pago: numeroOuNulo(c.valor_pago), valor_cobrado: numeroOuNulo(c.valor_cobrado) }))
  }
  // Banco ainda sem as colunas do cartão (migration não aplicada): só existe PIX.
  const { data, error } = await supabase.from('cobrancas_pix').select(COLUNAS_PIX).eq('pedido_id', pedidoId).order('criado_em', { ascending: false })
  if (error) return []
  return data.map((c) => ({
    ...c,
    meio: 'pix',
    valor: Number(c.valor),
    valor_pago: numeroOuNulo(c.valor_pago),
    valor_cobrado: null,
    parcelas: null,
    bandeira: null,
    final_cartao: null,
  }))
}
