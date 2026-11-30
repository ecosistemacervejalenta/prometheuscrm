import { NextResponse, type NextRequest } from 'next/server'

import { sincronizarCasos } from '@/features/conferencia-ml/casos-sincronizacao'
import { relerVendas, sincronizarConferencia } from '@/features/conferencia-ml/sincronizacao'
import { verificarChave } from '@/features/integracoes/api-auth'
import { envServidor } from '@/lib/env.server'
import { createAdminClient } from '@/lib/supabase/admin'
import { urlDoSite } from '@/lib/url'

export const maxDuration = 300

/**
 * Conferência de vendas do Mercado Livre: lê as vendas novas e mexidas, importa o histórico aos
 * poucos, reconfere as que ainda não têm valores finais (frete por descontar, dinheiro por
 * liberar) e reenvia avisos de prejuízo que não saíram. Vercel Cron a cada 10 min (vercel.ts).
 * Sem o Mercado Livre conectado, não faz nada.
 *   GET ?modo=casos → devoluções e estornos: lê reclamações e envios não entregues, reconfere os
 *        casos com pendência e manda o resumo diário no grupo. Vercel Cron a cada 30 min.
 *   POST { acao: 'reler', dias, lidasAntesDe } → relê no Mercado Livre as vendas já gravadas dos
 *        últimos `dias` (manutenção: depois de uma mudança na conta). Repita até `faltam` = 0.
 */
export async function GET(request: NextRequest) {
  const negado = verificarChave(request, envServidor.cronSecret, 'CRON_SECRET')
  if (negado) return negado
  try {
    if (request.nextUrl.searchParams.get('modo') === 'casos') {
      const casos = await sincronizarCasos(createAdminClient(), await urlDoSite(), 240_000)
      return NextResponse.json(casos, { status: casos.ok ? 200 : 502 })
    }
    const resumo = await sincronizarConferencia(createAdminClient(), await urlDoSite())
    return NextResponse.json(resumo, { status: resumo.ok ? 200 : 502 })
  } catch (erro) {
    console.error('[conferencia-ml] rotina falhou', erro)
    return NextResponse.json({ ok: false, mensagem: erro instanceof Error ? erro.message : 'erro' }, { status: 502 })
  }
}

export async function POST(request: NextRequest) {
  const negado = verificarChave(request, envServidor.cronSecret, 'CRON_SECRET')
  if (negado) return negado
  const pedido = (await request.json().catch(() => null)) as { acao?: string; dias?: number; lidasAntesDe?: string } | null
  if (pedido?.acao !== 'reler') return NextResponse.json({ ok: false, mensagem: 'Pedido inválido.' }, { status: 400 })
  const dias = Math.min(Math.max(Math.round(Number(pedido.dias) || 60), 1), 400)
  const lidasAntesDe = pedido.lidasAntesDe && Number.isFinite(Date.parse(pedido.lidasAntesDe)) ? new Date(pedido.lidasAntesDe).toISOString() : new Date().toISOString()
  try {
    const resultado = await relerVendas(createAdminClient(), await urlDoSite(), {
      desde: new Date(Date.now() - dias * 86_400_000).toISOString(),
      lidasAntesDe,
      orcamentoMs: 240_000,
    })
    return NextResponse.json(resultado, { status: resultado.ok ? 200 : 409 })
  } catch (erro) {
    console.error('[conferencia-ml] reler falhou', erro)
    return NextResponse.json({ ok: false, mensagem: erro instanceof Error ? erro.message : 'erro' }, { status: 502 })
  }
}
