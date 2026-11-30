import { NextResponse, type NextRequest } from 'next/server'

import { CORPO_GRANDE_DEMAIS, lerCorpoLimitado, receberWebhookResend } from '@/features/email/servidor'
import { mascararEmailsNoTexto } from '@/features/email/servidor/regras'
import { createAdminClient } from '@/lib/supabase/admin'

/**
 * Webhook do Resend (assinado pelo Svix): entregue, aberto, clicado, bounce, spam, descadastro…
 * Ligado em Configurações › E-mail (ligarWebhookResend). O corpo é lido CRU (a assinatura é do
 * texto exato), até 256 KB (mais que isso → 413). Entrega "pelo menos uma vez" e fora de ordem: o
 * svix-id torna tudo idempotente. 200 = tratado ou ignorado (outro remetente, evento sem uso);
 * 500 = erro do banco e 503 = servidor sem configuração (o Resend repete).
 */
export async function POST(request: NextRequest) {
  const corpo = await lerCorpoLimitado(request)
  if (corpo === null) return NextResponse.json(CORPO_GRANDE_DEMAIS.corpo, { status: CORPO_GRANDE_DEMAIS.status })
  try {
    const resposta = await receberWebhookResend(createAdminClient(), corpo, request.headers)
    return NextResponse.json(resposta.corpo, { status: resposta.status })
  } catch (e) {
    console.error('[email] webhook do Resend falhou', mascararEmailsNoTexto(e instanceof Error ? e.message : String(e)))
    return NextResponse.json({ erro: 'Falha ao processar o webhook.' }, { status: 500 })
  }
}
