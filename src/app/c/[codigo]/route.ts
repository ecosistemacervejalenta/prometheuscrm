import { NextResponse, type NextRequest } from 'next/server'

import { destinoDoLink, ehRobo, type CanalDoCarrinho } from '@/features/carrinhos/regras'
import { LOJA_SHOPIFY, SITE_DA_LOJA } from '@/features/email/loja'
import { createAdminClient } from '@/lib/supabase/admin'

/** Para onde o link pode levar: o checkout da Shopify e o domínio da loja. Nunca outro site. */
const HOSTS_DA_LOJA = ['myshopify.com', new URL(SITE_DA_LOJA).hostname, new URL(LOJA_SHOPIFY).hostname]
/** Lembrete de carrinho que saiu da régua (perdido, ignorado) deixa de abrir o checkout depois disto. */
const VALIDADE_DO_LINK_MS = 30 * 24 * 3_600_000

const CABECALHOS = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex', 'Referrer-Policy': 'no-referrer' }

/**
 * Link curto das mensagens do carrinho abandonado: /c/<código>. Conta o clique do cliente e leva
 * ao checkout da Shopify com o carrinho pronto (link de recuperação), já com o cupom da rotina.
 * Código desconhecido, carrinho sem link, já comprado ou link vencido → vai para a loja. Robôs
 * (prévia do link no WhatsApp, leitores de e-mail) são levados ao destino, mas não contam clique.
 */
async function abrir(request: NextRequest, codigo: string, contar: boolean) {
  const paraALoja = () => NextResponse.redirect(SITE_DA_LOJA, { status: 302, headers: CABECALHOS })
  if (!/^[0-9a-f]{32}$/.test(codigo)) return paraALoja()

  try {
    const { data, error } = await createAdminClient().rpc('registrar_clique_carrinho', { p_codigo: codigo, p_contar: contar && !ehRobo(request.headers.get('user-agent')) })
    if (error) throw new Error(error.message)
    const r = data as { link?: string | null; cupom?: string | null; status?: string; canal?: CanalDoCarrinho | null; enviado_em?: string | null } | null
    // Quem já comprou não precisa voltar ao checkout antigo.
    if (!r?.link || r.status === 'recuperado' || r.status === 'concluido') return paraALoja()
    if (r.status !== 'aberto' && r.enviado_em && Date.now() - Date.parse(r.enviado_em) > VALIDADE_DO_LINK_MS) return paraALoja()
    const destino = destinoDoLink(r.link, { cupom: r.cupom, canal: r.canal ?? null, hosts: HOSTS_DA_LOJA })
    if (!destino) return paraALoja()
    return NextResponse.redirect(destino, { status: 302, headers: CABECALHOS })
  } catch (e) {
    console.error('[carrinhos] link curto', e instanceof Error ? e.message : e)
    return paraALoja()
  }
}

export async function GET(request: NextRequest, { params }: RouteContext<'/c/[codigo]'>) {
  return abrir(request, (await params).codigo, true)
}

/** HEAD (alguns apps conferem o link antes de abrir): leva ao mesmo lugar, sem contar clique. */
export async function HEAD(request: NextRequest, { params }: RouteContext<'/c/[codigo]'>) {
  return abrir(request, (await params).codigo, false)
}
