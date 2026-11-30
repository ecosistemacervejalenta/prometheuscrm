import 'server-only'

import { temEscopo } from '@/features/influenciadores/shopify'
import { ErroShopify, graphql, type AcessoShopify } from '@/features/shopify/api'
import { acessoShopify } from '@/features/shopify/frete'
import type { Json } from '@/types/database.types'

import type { ClienteAdmin, Resultado } from '../servico'
import { lerCredenciais } from './credenciais'
import type { ItemConsentimentoShopify } from './regras'
import { resumoDoErro } from './resend'

/**
 * Consentimento de e-mail marketing que o cliente marcou na loja da Shopify.
 *   • Webhook customers_email_marketing_consent/update → /api/webhooks/shopify-consentimento
 *     (criado pelo app: webhookSubscriptionCreate; o HMAC usa o Client secret do app);
 *   • conferência incremental na rotina (no máximo a cada 30 min) ou completa (botão da tela):
 *     customers(query: "updated_at:>'…'") → defaultEmailAddress { marketingState marketingUpdatedAt }.
 * Quem aplica as regras (data mais nova, registro manual, descadastro) é
 * registrar_consentimento_shopify() no banco. Precisa da permissão read_customers no app.
 * Docs: https://shopify.dev/docs/api/admin-graphql/2026-10/mutations/webhookSubscriptionCreate
 */

const ESCOPO_CLIENTES = 'read_customers'
const SEM_PERMISSAO = `O app da Shopify ainda não tem a permissão de clientes (${ESCOPO_CLIENTES}).`
const SEM_CONEXAO = 'A Shopify não está conectada. Conecte em Configurações › Shopify.'
const TOPICO = 'CUSTOMERS_EMAIL_MARKETING_CONSENT_UPDATE'
const ESPERA_MS = 20_000
const SOBREPOSICAO_MS = 5 * 60_000

/** Token recusado no meio do caminho (trocado ou revogado): pede outro e tenta uma vez. */
async function comAcesso<T>(admin: ClienteAdmin, tarefa: (acesso: AcessoShopify) => Promise<T>): Promise<T | null> {
  const acesso = await acessoShopify(admin)
  if (!acesso) return null
  try {
    return await tarefa(acesso)
  } catch (e) {
    if (!(e instanceof ErroShopify) || e.tipo !== 'credenciais') throw e
    const novo = await acessoShopify(admin, { renovar: true })
    if (!novo) throw e
    return tarefa(novo)
  }
}

async function temPermissao(admin: ClienteAdmin): Promise<boolean> {
  const { data } = await admin.from('integracao_shopify').select('escopos').eq('id', 1).maybeSingle()
  return temEscopo(data?.escopos, ESCOPO_CLIENTES)
}

const LISTAR = `query WebhooksDeConsentimento($uri: String!) {
  webhookSubscriptions(first: 5, topics: [${TOPICO}], uri: $uri) { nodes { id } }
}`

const CRIAR = `mutation LigarConsentimento($topic: WebhookSubscriptionTopic!, $webhookSubscription: WebhookSubscriptionInput!) {
  webhookSubscriptionCreate(topic: $topic, webhookSubscription: $webhookSubscription) {
    webhookSubscription { id }
    userErrors { field message }
  }
}`

const APAGAR = `mutation DesligarConsentimento($id: ID!) {
  webhookSubscriptionDelete(id: $id) { deletedWebhookSubscriptionId userErrors { field message } }
}`

/** Liga o webhook de consentimento da Shopify apontando para `${base}/api/webhooks/shopify-consentimento`. */
export async function ligarConsentimentoShopify(admin: ClienteAdmin, base: string): Promise<Resultado> {
  const uri = `${base.replace(/\/+$/, '')}/api/webhooks/shopify-consentimento`
  if (!uri.startsWith('https://')) {
    return { ok: false, mensagem: 'O webhook da Shopify precisa de um endereço público com HTTPS (abra o CRM pelo domínio de produção).' }
  }
  try {
    if (!(await temPermissao(admin))) return { ok: false, mensagem: SEM_PERMISSAO }
    const resultado = await comAcesso(admin, async (acesso) => {
      const lista = await graphql<{ webhookSubscriptions: { nodes: Array<{ id: string }> } }>(acesso, LISTAR, { uri }, ESPERA_MS, SEM_PERMISSAO)
      const existente = lista.webhookSubscriptions.nodes[0]?.id
      if (existente) return { id: existente, novo: false }
      const criado = await graphql<{
        webhookSubscriptionCreate: { webhookSubscription: { id: string } | null; userErrors: Array<{ message: string }> } | null
      }>(acesso, CRIAR, { topic: TOPICO, webhookSubscription: { uri, format: 'JSON' } }, ESPERA_MS, SEM_PERMISSAO)
      const recusa = criado.webhookSubscriptionCreate?.userErrors?.[0]
      const id = criado.webhookSubscriptionCreate?.webhookSubscription?.id
      if (recusa || !id) throw new ErroShopify(`A Shopify não criou o webhook: ${recusa?.message ?? 'sem resposta'}`.slice(0, 300), 'recusou')
      return { id, novo: true }
    })
    if (!resultado) return { ok: false, mensagem: SEM_CONEXAO }

    // Endereço antigo (o CRM mudou de domínio): desliga o webhook velho.
    const { data: config } = await admin.from('email_config').select('shopify_webhook_id').eq('id', 1).maybeSingle()
    if (config?.shopify_webhook_id && config.shopify_webhook_id !== resultado.id) {
      await comAcesso(admin, (acesso) => graphql(acesso, APAGAR, { id: config.shopify_webhook_id }, ESPERA_MS, SEM_PERMISSAO)).catch((e) =>
        console.error('[email] apagar webhook antigo da Shopify', resumoDoErro(e)),
      )
    }
    const { error } = await admin.from('email_config').update({ shopify_webhook_id: resultado.id, shopify_consentimento_erro: null }).eq('id', 1)
    if (error) throw new Error(`email_config: ${error.message}`)
    return { ok: true, mensagem: resultado.novo ? 'Consentimento da Shopify ligado.' : 'O consentimento da Shopify já estava ligado.' }
  } catch (e) {
    console.error('[email] ligar consentimento da Shopify', resumoDoErro(e))
    const mensagem = e instanceof ErroShopify ? e.message : 'Não foi possível ligar o consentimento da Shopify.'
    await admin.from('email_config').update({ shopify_consentimento_erro: mensagem }).eq('id', 1)
    return { ok: false, mensagem }
  }
}

const CONSULTA = `query ConsentimentoDosClientes($query: String, $after: String) {
  customers(first: 100, after: $after, query: $query, sortKey: UPDATED_AT) {
    nodes { legacyResourceId updatedAt defaultEmailAddress { marketingState marketingUpdatedAt } }
    pageInfo { hasNextPage endCursor }
  }
}`

type RespostaConsulta = {
  customers: {
    nodes: Array<{
      legacyResourceId: string
      updatedAt: string
      defaultEmailAddress: { marketingState: string | null; marketingUpdatedAt: string | null } | null
    }>
    pageInfo: { hasNextPage: boolean; endCursor: string | null }
  }
}

export type LeituraConsentimento =
  | { ok: true; atualizados: number; lidos: number; incompleta: boolean }
  | { ok: false; motivo: 'sem_conexao' | 'sem_permissao' | 'erro'; mensagem: string }

/** Registra uma lista de consentimentos (webhook ou conferência). Devolve quantos clientes mudaram. */
export async function registrarConsentimentos(admin: ClienteAdmin, itens: ItemConsentimentoShopify[]): Promise<number> {
  if (itens.length === 0) return 0
  const { data, error } = await admin.rpc('registrar_consentimento_shopify', { p_itens: itens as unknown as Json })
  if (error) throw new Error(`registrar_consentimento_shopify: ${error.message}`)
  return Number(data ?? 0)
}

/** Lê o consentimento na Shopify (completo = todos; senão só os clientes alterados desde a última). */
export async function lerConsentimentoDaShopify(admin: ClienteAdmin, opcoes: { completo?: boolean; prazoMs?: number } = {}): Promise<LeituraConsentimento> {
  const inicio = Date.now()
  const prazo = opcoes.prazoMs ?? 60_000
  try {
    if (!(await acessoShopify(admin))) return { ok: false, motivo: 'sem_conexao', mensagem: SEM_CONEXAO }
    if (!(await temPermissao(admin))) {
      await admin.from('email_config').update({ shopify_consentimento_erro: SEM_PERMISSAO }).eq('id', 1)
      return { ok: false, motivo: 'sem_permissao', mensagem: SEM_PERMISSAO }
    }
    const { data: config } = await admin.from('email_config').select('shopify_consentimento_ate').eq('id', 1).maybeSingle()
    const desde = !opcoes.completo && config?.shopify_consentimento_ate ? Date.parse(config.shopify_consentimento_ate) - SOBREPOSICAO_MS : null
    const query = desde && Number.isFinite(desde) ? `updated_at:>'${new Date(desde).toISOString()}'` : null

    let atualizados = 0
    let lidos = 0
    let incompleta = false
    let ultimo: string | null = null
    let cursor: string | null = null
    do {
      if (Date.now() - inicio > prazo) {
        incompleta = true
        break
      }
      const pagina: RespostaConsulta | null = await comAcesso(admin, (acesso) =>
        graphql<RespostaConsulta>(acesso, CONSULTA, { query, after: cursor }, ESPERA_MS, SEM_PERMISSAO),
      )
      if (!pagina) return { ok: false, motivo: 'sem_conexao', mensagem: SEM_CONEXAO }
      const nos = pagina.customers.nodes
      lidos += nos.length
      atualizados += await registrarConsentimentos(
        admin,
        nos
          .filter((n) => n.defaultEmailAddress)
          .map((n) => ({
            shopify_customer_id: String(n.legacyResourceId),
            estado: (n.defaultEmailAddress?.marketingState ?? 'NOT_SUBSCRIBED').toUpperCase(),
            atualizado_em: n.defaultEmailAddress?.marketingUpdatedAt ?? null,
          })),
      )
      for (const n of nos) if (n.updatedAt && (!ultimo || n.updatedAt > ultimo)) ultimo = n.updatedAt
      cursor = pagina.customers.pageInfo.hasNextPage ? pagina.customers.pageInfo.endCursor : null
    } while (cursor)

    // Cursor (lido em ordem de atualização: dá para continuar de onde parou) e a hora da conferência.
    const { error } = await admin
      .from('email_config')
      .update({
        ...(ultimo ? { shopify_consentimento_ate: new Date(ultimo).toISOString() } : {}),
        shopify_conferido_em: new Date().toISOString(),
        shopify_consentimento_erro: null,
      })
      .eq('id', 1)
    if (error) throw new Error(`email_config: ${error.message}`)
    return { ok: true, atualizados, lidos, incompleta }
  } catch (e) {
    console.error('[email] consentimento da Shopify', resumoDoErro(e))
    const mensagem = e instanceof ErroShopify ? e.message : 'Não foi possível ler o consentimento na Shopify.'
    await admin.from('email_config').update({ shopify_consentimento_erro: mensagem }).eq('id', 1)
    return { ok: false, motivo: e instanceof ErroShopify && e.tipo === 'permissao' ? 'sem_permissao' : 'erro', mensagem }
  }
}

/** Botão da tela: lê agora o consentimento (completo = todos os clientes da loja). */
export async function sincronizarConsentimentoShopify(admin: ClienteAdmin, opcoes?: { completo?: boolean }): Promise<Resultado & { atualizados?: number }> {
  const leitura = await lerConsentimentoDaShopify(admin, { completo: opcoes?.completo, prazoMs: 120_000 })
  if (!leitura.ok) return { ok: false, mensagem: leitura.mensagem }
  return {
    ok: true,
    atualizados: leitura.atualizados,
    mensagem:
      `${leitura.lidos} cliente(s) conferido(s) na Shopify, ${leitura.atualizados} atualizado(s).` +
      (leitura.incompleta ? ' Ainda falta uma parte: a rotina continua sozinha.' : ''),
  }
}

/** Segredos aceitos no HMAC do webhook de consentimento (Client secret do app e os de reserva). */
export async function segredosDoWebhookShopify(admin: ClienteAdmin, reserva: string | undefined): Promise<string[]> {
  const [{ data, error }, credenciais] = await Promise.all([admin.rpc('credenciais_shopify'), lerCredenciais(admin)])
  if (error) throw new Error(`credenciais_shopify: ${error.message}`)
  const clientSecret = (Array.isArray(data) ? data[0]?.client_secret : null) ?? null
  return [clientSecret, credenciais.shopifyWebhookSecret, reserva].filter((s): s is string => Boolean(s))
}
