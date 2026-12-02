import { NextResponse, type NextRequest } from 'next/server'

import { processarCarrinhos } from '@/features/carrinhos/servidor/rodada'
import { verificarChave } from '@/features/integracoes/api-auth'
import { envServidor } from '@/lib/env.server'
import { createAdminClient } from '@/lib/supabase/admin'

export const maxDuration = 300

/**
 * Rotina do carrinho abandonado, chamada pela Vercel Cron (vercel.ts, a cada 5 min) com
 * "Authorization: Bearer $CRON_SECRET". Uma rodada: conferência na Shopify (carrinhos e pedidos),
 * aviso às integrações e a régua (WhatsApp da loja e e-mail). Nada automático sai sem a chave
 * geral E a rotina ligadas — o banco garante.
 */
export async function GET(request: NextRequest) {
  const negado = verificarChave(request, envServidor.cronSecret, 'CRON_SECRET')
  if (negado) return negado
  try {
    return NextResponse.json(await processarCarrinhos(createAdminClient()))
  } catch (e) {
    const mensagem = (e instanceof Error ? e.message : 'erro').slice(0, 300)
    console.error('[carrinhos] rodada falhou', mensagem)
    return NextResponse.json({ ok: false, mensagem }, { status: 502 })
  }
}
