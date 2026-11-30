import { NextResponse, type NextRequest } from 'next/server'

import { processarEmail } from '@/features/email/servico'
import { mascararEmailsNoTexto } from '@/features/email/servidor/regras'
import { verificarChave } from '@/features/integracoes/api-auth'
import { envServidor } from '@/lib/env.server'
import { createAdminClient } from '@/lib/supabase/admin'

export const maxDuration = 300

/**
 * Rotina do e-mail marketing (Resend), chamada pela Vercel Cron (vercel.ts, a cada 5 min) com
 * "Authorization: Bearer $CRON_SECRET". Uma rodada: consentimento da Shopify, fila das rotinas,
 * campanhas (Broadcast) e limpeza de contatos — por até ~4 min. Nada automático sai sem a chave
 * geral E a rotina ligadas (o banco garante).
 */
export async function GET(request: NextRequest) {
  const negado = verificarChave(request, envServidor.cronSecret, 'CRON_SECRET')
  if (negado) return negado
  try {
    return NextResponse.json(await processarEmail(createAdminClient()))
  } catch (e) {
    // Só a mensagem (mascarada): o objeto do erro pode levar o texto original do Resend com e-mail de cliente.
    const mensagem = mascararEmailsNoTexto(e instanceof Error ? e.message : 'erro').slice(0, 300)
    console.error('[email] rodada falhou', mensagem)
    return NextResponse.json({ ok: false, mensagem }, { status: 502 })
  }
}
