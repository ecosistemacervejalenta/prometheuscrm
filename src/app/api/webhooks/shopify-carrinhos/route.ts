import { NextResponse, type NextRequest } from 'next/server'

import { LIMITE_CORPO, receberWebhookDoCarrinho } from '@/features/carrinhos/servidor/webhook'
import { lerCorpoLimitado } from '@/features/email/servidor'
import { envServidor } from '@/lib/env.server'
import { createAdminClient } from '@/lib/supabase/admin'

export const maxDuration = 30

/**
 * Webhooks da Shopify do carrinho abandonado: checkouts/create, checkouts/update e orders/create.
 * Criados pelo app (Carrinhos › Rotinas › "Ligar tempo real"); o X-Shopify-Hmac-Sha256 é conferido
 * com o Client secret do app sobre o corpo CRU. A rota antiga /api/webhooks/shopify continua separada.
 */
export async function POST(request: NextRequest) {
  // Sem assinatura não é da Shopify: recusa antes de ler o corpo.
  if (!request.headers.get('x-shopify-hmac-sha256')) return NextResponse.json({ erro: 'Assinatura inválida.' }, { status: 401 })
  const corpo = await lerCorpoLimitado(request, LIMITE_CORPO)
  if (corpo === null) return NextResponse.json({ erro: 'Corpo grande demais.' }, { status: 413 })
  try {
    const resposta = await receberWebhookDoCarrinho(createAdminClient(), corpo, request.headers, envServidor.shopifyWebhookSecret)
    return NextResponse.json(resposta.corpo, { status: resposta.status })
  } catch (e) {
    console.error('[carrinhos] webhook falhou', e instanceof Error ? e.message : e)
    return NextResponse.json({ erro: 'Falha ao processar o webhook.' }, { status: 500 })
  }
}
