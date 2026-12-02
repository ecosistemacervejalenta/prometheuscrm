import 'server-only'

import { hmacShopifyValido } from '@/features/email/servidor/regras'
import { segredosDoWebhookShopify } from '@/features/email/servidor/shopify'
import { agendarProcessamentoDeEventos } from '@/features/integracoes/eventos'

import { carrinhoDoWebhook, pedidoDoWebhook } from '../regras'
import { gravarCarrinho, gravarPedido, TOPICO_DE_PEDIDO, TOPICOS_DE_CARRINHO, type ClienteAdmin } from './shopify'

/**
 * Avisos em tempo real da Shopify para o carrinho abandonado (rota /api/webhooks/shopify-carrinhos):
 *   • checkouts/create e checkouts/update → registrar_carrinho (o cliente mexeu no checkout);
 *   • orders/create → registrar_pedido_carrinho (comprou: sai da régua na hora).
 * O X-Shopify-Hmac-Sha256 é conferido com o Client secret do app sobre o corpo CRU.
 * 200 = tratado ou ignorado de propósito · 401 = assinatura inválida · 500 = erro do banco (a
 * Shopify repete) · 503 = Shopify não conectada.
 */

export type RespostaWebhook = { status: number; corpo: Record<string, unknown> }

/** Checkout com muitos itens passa dos 256 KB dos outros webhooks. */
export const LIMITE_CORPO = 2 * 1024 * 1024

/** Os segredos do HMAC ficam 60 s em memória: aviso anônimo em massa não vira consulta ao Vault a cada um. */
let guardados: { segredos: string[]; ate: number } | null = null

async function segredos(admin: ClienteAdmin, reserva?: string): Promise<string[]> {
  if (guardados && guardados.ate > Date.now()) return guardados.segredos
  const lista = await segredosDoWebhookShopify(admin, reserva)
  guardados = { segredos: lista, ate: Date.now() + 60_000 }
  return lista
}

export async function receberWebhookDoCarrinho(admin: ClienteAdmin, corpo: string, cabecalhos: Headers, segredoReserva?: string): Promise<RespostaWebhook> {
  let segredosAceitos: string[]
  try {
    segredosAceitos = await segredos(admin, segredoReserva)
  } catch (e) {
    console.error('[carrinhos] segredo do webhook', e instanceof Error ? e.message : e)
    return { status: 500, corpo: { erro: 'Falha ao ler a configuração da Shopify.' } }
  }
  if (segredosAceitos.length === 0) return { status: 503, corpo: { erro: 'Shopify não conectada.' } }
  // Segredo trocado há pouco (app reconectado): confere com os de agora antes de recusar.
  if (!hmacShopifyValido(corpo, cabecalhos.get('x-shopify-hmac-sha256'), segredosAceitos)) {
    guardados = null
    const novos = await segredos(admin, segredoReserva).catch(() => [] as string[])
    if (!hmacShopifyValido(corpo, cabecalhos.get('x-shopify-hmac-sha256'), novos)) return { status: 401, corpo: { erro: 'Assinatura inválida.' } }
  }

  const topico = (cabecalhos.get('x-shopify-topic') ?? '').toLowerCase()
  let json: unknown
  try {
    json = JSON.parse(corpo)
  } catch {
    return { status: 200, corpo: { ok: true, ignorado: 'corpo inválido' } }
  }

  try {
    if ((TOPICOS_DE_CARRINHO as readonly string[]).includes(topico)) {
      const registro = carrinhoDoWebhook(json)
      if (!registro) return { status: 200, corpo: { ok: true, ignorado: 'checkout sem id' } }
      const gravado = await gravarCarrinho(admin, registro)
      // Checkout concluído pode ter gerado o evento carrinho.recuperado para as integrações.
      if (gravado.situacao === 'concluido') agendarProcessamentoDeEventos()
      return { status: 200, corpo: { ok: true, situacao: gravado.situacao } }
    }
    if (topico === TOPICO_DE_PEDIDO) {
      const registro = pedidoDoWebhook(json)
      if (!registro) return { status: 200, corpo: { ok: true, ignorado: 'pedido sem id' } }
      const carrinhoId = await gravarPedido(admin, registro)
      if (carrinhoId) agendarProcessamentoDeEventos()
      return { status: 200, corpo: { ok: true, recuperado: Boolean(carrinhoId) } }
    }
  } catch (e) {
    console.error('[carrinhos] webhook', topico, e instanceof Error ? e.message : e)
    return { status: 500, corpo: { erro: 'Falha ao registrar o aviso.' } }
  }
  return { status: 200, corpo: { ok: true, ignorado: topico } }
}
