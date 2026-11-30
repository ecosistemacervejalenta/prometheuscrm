import { NextResponse, type NextRequest } from 'next/server'

import { CORPO_GRANDE_DEMAIS, lerCorpoLimitado, receberConsentimentoShopify } from '@/features/email/servidor'
import { mascararEmailsNoTexto } from '@/features/email/servidor/regras'
import { envServidor } from '@/lib/env.server'
import { createAdminClient } from '@/lib/supabase/admin'

/**
 * Webhook da Shopify customers_email_marketing_consent/update (o cliente marcou ou desmarcou
 * "aceito receber e-mails" na loja). Criado pelo app (ligarConsentimentoShopify): o
 * X-Shopify-Hmac-Sha256 é conferido com o Client secret do app sobre o corpo CRU (até 256 KB).
 * A rota antiga /api/webhooks/shopify (pedidos e clientes) continua separada.
 */
export async function POST(request: NextRequest) {
  const corpo = await lerCorpoLimitado(request)
  if (corpo === null) return NextResponse.json(CORPO_GRANDE_DEMAIS.corpo, { status: CORPO_GRANDE_DEMAIS.status })
  try {
    const resposta = await receberConsentimentoShopify(createAdminClient(), corpo, request.headers, envServidor.shopifyWebhookSecret)
    return NextResponse.json(resposta.corpo, { status: resposta.status })
  } catch (e) {
    console.error('[email] webhook de consentimento falhou', mascararEmailsNoTexto(e instanceof Error ? e.message : String(e)))
    return NextResponse.json({ erro: 'Falha ao processar o webhook.' }, { status: 500 })
  }
}
