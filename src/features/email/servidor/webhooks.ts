import 'server-only'

import type { Json } from '@/types/database.types'

import type { ClienteAdmin } from '../servico'
import { lerCredenciais, remetenteDoEmail } from './credenciais'
import { assinaturaSvixValida, hmacShopifyValido, lerConsentimentoDoWebhook, lerEventoResend, mascararEmail, mascararEmailsNoTexto } from './regras'
import { resumoDoErro } from './resend'
import { registrarConsentimentos, segredosDoWebhookShopify } from './shopify'

/**
 * Webhooks recebidos (rotas finas em src/app/api/webhooks/*):
 *   • Resend (Svix): eventos dos e-mails → registrar_evento_email (idempotente pelo svix-id);
 *   • Shopify: consentimento de e-mail marketing → registrar_consentimento_shopify.
 * Resposta 200 para o que foi tratado ou ignorado de propósito; 500 em erro do banco (quem
 * enviou repete depois); 503 servidor sem configuração (repete depois); 401 assinatura inválida;
 * 413 corpo grande demais.
 */

export type RespostaWebhook = { status: number; corpo: Record<string, unknown> }

/** Teto do corpo dos webhooks (os eventos do Resend e da Shopify têm poucos KB). */
export const LIMITE_CORPO_WEBHOOK = 256 * 1024

/**
 * Lê o corpo CRU (a assinatura é do texto exato) sem passar de `limite` bytes: recusa pelo
 * Content-Length e, sem ele, para de ler assim que passar. null = grande demais.
 */
export async function lerCorpoLimitado(request: Request, limite = LIMITE_CORPO_WEBHOOK): Promise<string | null> {
  const declarado = Number(request.headers.get('content-length'))
  if (Number.isFinite(declarado) && declarado > limite) return null
  if (!request.body) return ''
  const leitor = request.body.getReader()
  const partes: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await leitor.read()
    if (done) break
    total += value.byteLength
    if (total > limite) {
      await leitor.cancel().catch((e: unknown) => console.error('[email] cancelar leitura do webhook', resumoDoErro(e)))
      return null
    }
    partes.push(value)
  }
  return new TextDecoder().decode(Buffer.concat(partes))
}

export const CORPO_GRANDE_DEMAIS: RespostaWebhook = { status: 413, corpo: { erro: 'Corpo grande demais.' } }

/** O Broadcast é de uma campanha do CRM? (Evento sem domínio nem tags do CRM.) */
async function broadcastDoCrm(admin: ClienteAdmin, broadcastId: string): Promise<boolean> {
  const { data, error } = await admin.from('email_campanhas').select('id').eq('resend_broadcast_id', broadcastId).limit(1)
  if (error) throw new Error(`email_campanhas: ${error.message}`)
  return Boolean(data?.length)
}

/** O contato do contact.updated é do CRM? (A conta do Resend é dividida com outra marca.) */
async function contatoDoCrm(admin: ClienteAdmin, contatoId: string | null, email: string | null): Promise<boolean> {
  if (contatoId) {
    const [contatos, destinatarios] = await Promise.all([
      admin.from('email_contatos').select('cliente_id').eq('resend_contato_id', contatoId).limit(1),
      admin.from('email_campanha_destinatarios').select('campanha_id').eq('resend_contato_id', contatoId).limit(1),
    ])
    if (contatos.error || destinatarios.error) throw new Error(`contato do Resend: ${(contatos.error ?? destinatarios.error)?.message}`)
    if (contatos.data?.length || destinatarios.data?.length) return true
  }
  if (email) {
    const { data, error } = await admin.from('email_contatos').select('cliente_id').eq('resend_email', email).not('resend_contato_id', 'is', null).limit(1)
    if (error) throw new Error(`email_contatos: ${error.message}`)
    if (data?.length) return true
  }
  return false
}

export async function receberWebhookResend(admin: ClienteAdmin, corpo: string, cabecalhos: Headers): Promise<RespostaWebhook> {
  const id = cabecalhos.get('svix-id')
  const timestamp = cabecalhos.get('svix-timestamp')
  const assinaturas = cabecalhos.get('svix-signature')
  if (!id || !timestamp || !assinaturas) return { status: 400, corpo: { erro: 'Cabeçalhos do webhook ausentes.' } }

  const { webhookSecret } = await lerCredenciais(admin)
  if (!webhookSecret) return { status: 503, corpo: { erro: 'Webhook do Resend não configurado.' } }
  if (!assinaturaSvixValida({ id, timestamp, assinaturas, corpo, segredo: webhookSecret })) {
    return { status: 401, corpo: { erro: 'Assinatura inválida.' } }
  }
  // Sem o remetente não dá para separar os e-mails do CRM dos da outra marca: o Resend repete depois.
  const remetente = remetenteDoEmail()
  if (!remetente) return { status: 503, corpo: { erro: 'EMAIL_REMETENTE não configurado no servidor.' } }

  let json: unknown
  try {
    json = JSON.parse(corpo)
  } catch {
    return { status: 400, corpo: { erro: 'Corpo inválido.' } }
  }

  const leitura = lerEventoResend(json, id, remetente.dominio)
  if (!leitura.registrar) return { status: 200, corpo: { ok: true, ignorado: leitura.motivo } }
  if (leitura.conferirBroadcast && !(leitura.evento.broadcast_id && (await broadcastDoCrm(admin, leitura.evento.broadcast_id)))) {
    return { status: 200, corpo: { ok: true, ignorado: 'e-mail de outro remetente' } }
  }

  if (leitura.evento.tipo === 'descadastro' && !(await contatoDoCrm(admin, leitura.contatoId, leitura.evento.email))) {
    return { status: 200, corpo: { ok: true, ignorado: 'contato não é do CRM' } }
  }

  const { data, error } = await admin.rpc('registrar_evento_email', { p: leitura.evento as unknown as Json })
  if (error) {
    console.error('[email] webhook do Resend', leitura.evento.tipo, mascararEmail(leitura.evento.email), mascararEmailsNoTexto(error.message))
    return { status: 500, corpo: { erro: 'Falha ao registrar o evento.' } }
  }
  return { status: 200, corpo: { ok: true, novo: Boolean(data) } }
}

export const TOPICO_CONSENTIMENTO = 'customers_email_marketing_consent/update'

export async function receberConsentimentoShopify(admin: ClienteAdmin, corpo: string, cabecalhos: Headers, segredoReserva?: string): Promise<RespostaWebhook> {
  let segredos: string[]
  try {
    segredos = await segredosDoWebhookShopify(admin, segredoReserva)
  } catch (e) {
    // Erro do banco ao ler o segredo não é "assinatura inválida": 500, a Shopify repete depois.
    console.error('[email] segredo do webhook de consentimento', resumoDoErro(e))
    return { status: 500, corpo: { erro: 'Falha ao ler a configuração da Shopify.' } }
  }
  if (segredos.length === 0) return { status: 503, corpo: { erro: 'Shopify não conectada.' } }
  if (!hmacShopifyValido(corpo, cabecalhos.get('x-shopify-hmac-sha256'), segredos)) {
    return { status: 401, corpo: { erro: 'Assinatura inválida.' } }
  }
  const topico = cabecalhos.get('x-shopify-topic') ?? ''
  if (topico !== TOPICO_CONSENTIMENTO) return { status: 200, corpo: { ok: true, ignorado: topico } }

  const item = lerConsentimentoDoWebhook(corpo)
  if (!item) return { status: 200, corpo: { ok: true, ignorado: 'sem cliente ou estado' } }
  try {
    const atualizados = await registrarConsentimentos(admin, [item])
    return { status: 200, corpo: { ok: true, atualizados } }
  } catch (e) {
    console.error('[email] consentimento da Shopify (webhook)', resumoDoErro(e))
    return { status: 500, corpo: { erro: 'Falha ao registrar o consentimento.' } }
  }
}
