'use server'

import { z } from 'zod'

import { createAdminClient } from '@/lib/supabase/admin'
import { urlDaRequisicao } from '@/lib/url'

import {
  conferirPagamentoDoPedido,
  obterCartaoDoPedido,
  obterParcelasDoCartao,
  obterPixDoPedido,
  pagarPedidoNoCartao,
  type OpcoesDoCartao,
  type ResultadoCartao,
  type SituacaoCartao,
  type SituacaoConferida,
  type SituacaoPix,
} from './cobranca'

/**
 * Ações de pagamento no link PÚBLICO (sem login): o pedido é identificado pelo id (UUID),
 * que só o cliente recebe — o número #PRM é sequencial e não serve de chave.
 */

const idPedido = z.uuid()

export async function pixDoPedido(pedidoId: string): Promise<SituacaoPix> {
  const id = idPedido.safeParse(pedidoId)
  if (!id.success) return { situacao: 'erro', mensagem: 'Pedido inválido.' }
  return obterPixDoPedido(createAdminClient(), id.data, await urlDaRequisicao())
}

export async function conferirPagamentoPix(pedidoId: string): Promise<SituacaoConferida> {
  const id = idPedido.safeParse(pedidoId)
  if (!id.success) return 'expirado'
  return conferirPagamentoDoPedido(createAdminClient(), id.data, 'pix')
}

/** Quanto passa no cartão e o que o formulário do Mercado Pago precisa para aparecer. */
export async function cartaoDoPedido(pedidoId: string): Promise<SituacaoCartao> {
  const id = idPedido.safeParse(pedidoId)
  if (!id.success) return { situacao: 'indisponivel' }
  return obterCartaoDoPedido(createAdminClient(), id.data, await urlDaRequisicao())
}

/** Primeiros dígitos do cartão (identificam bandeira e banco; não são o número do cartão). */
const bin = z.string().regex(/^\d{6,8}$/)

/** Parcelas para o cartão digitado: com a regra da loja (cliente paga os juros, loja recebe o valor integral). */
export async function parcelasDoCartao(pedidoId: string, primeirosDigitos: string): Promise<OpcoesDoCartao> {
  const id = idPedido.safeParse(pedidoId)
  const digitos = bin.safeParse(primeirosDigitos)
  if (!id.success || !digitos.success) return { situacao: 'desconhecido', mensagem: 'Confira o número do cartão.' }
  return obterParcelasDoCartao(createAdminClient(), id.data, digitos.data)
}

/** O que o formulário do cartão manda: o token de uso único, nunca o número do cartão. */
const esquemaCartao = z.object({
  valor: z.number().positive().max(100_000),
  token: z.string().regex(/^[A-Za-z0-9_-]{16,80}$/),
  bin,
  parcelas: z.number().int().min(1).max(18),
  email: z.email().max(120).nullable().catch(null),
  documento: z
    .object({ tipo: z.enum(['CPF', 'CNPJ']), numero: z.string().regex(/^\d{11,14}$/) })
    .nullable()
    .catch(null),
  finalCartao: z
    .string()
    .regex(/^\d{4}$/)
    .nullable()
    .catch(null),
  aparelho: z
    .string()
    // O security.js gera algo como "armor.<hex longo>" (~230 caracteres).
    .regex(/^[\w:.-]{8,512}$/)
    .nullable()
    .catch(null),
})

export async function pagarComCartao(pedidoId: string, dados: unknown): Promise<ResultadoCartao> {
  const id = idPedido.safeParse(pedidoId)
  const cartao = esquemaCartao.safeParse(dados)
  if (!id.success || !cartao.success) {
    return { situacao: 'erro', mensagem: 'Não foi possível ler os dados do cartão. Confira o formulário e tente de novo.' }
  }
  return pagarPedidoNoCartao(createAdminClient(), id.data, cartao.data, await urlDaRequisicao())
}

/** Cartão em análise no Mercado Pago: a tela pergunta de tempos em tempos se já saiu o resultado. */
export async function conferirPagamentoCartao(pedidoId: string): Promise<SituacaoConferida> {
  const id = idPedido.safeParse(pedidoId)
  if (!id.success) return 'expirado'
  return conferirPagamentoDoPedido(createAdminClient(), id.data, 'cartao')
}
