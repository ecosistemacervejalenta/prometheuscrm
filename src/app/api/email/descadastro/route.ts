import { NextResponse, type NextRequest } from 'next/server'

import { descadastrarPeloToken } from '@/features/email/servidor'
import { mascararEmailsNoTexto } from '@/features/email/servidor/regras'
import { createAdminClient } from '@/lib/supabase/admin'

/**
 * Descadastro em um clique (RFC 8058): o programa de e-mail do cliente (Gmail, Apple Mail…)
 * faz POST neste endereço, que vai no cabeçalho List-Unsubscribe dos e-mails transacionais.
 * Pública: a autorização é o token cifrado (?t=…), que só vale para o e-mail dentro dele.
 * GET (alguém abriu o link no navegador) → página de confirmação, que NÃO descadastra sozinha.
 */
export async function POST(request: NextRequest) {
  const token = request.nextUrl.searchParams.get('t')
  try {
    const ok = await descadastrarPeloToken(createAdminClient(), token)
    // Token inválido também responde 200 com corpo genérico: não revela nada a quem testa links.
    return NextResponse.json({ ok }, { status: 200 })
  } catch (e) {
    console.error('[email] descadastro em um clique falhou', mascararEmailsNoTexto(e instanceof Error ? e.message.slice(0, 300) : String(e).slice(0, 300)))
    return NextResponse.json({ ok: false }, { status: 500 })
  }
}

export async function GET(request: NextRequest) {
  const destino = new URL('/descadastro', request.nextUrl.origin)
  const token = request.nextUrl.searchParams.get('t')
  if (token) destino.searchParams.set('t', token)
  return NextResponse.redirect(destino, 303)
}
