import 'server-only'

import type { SupabaseClient } from '@supabase/supabase-js'

import { temEscopo } from '@/features/influenciadores/shopify'
import { ErroShopify, graphql, type AcessoShopify } from '@/features/shopify/api'
import { acessoShopify } from '@/features/shopify/frete'
import type { Database, Json } from '@/types/database.types'

import {
  CAMPOS_DO_CARRINHO,
  CAMPOS_DO_PEDIDO,
  carrinhoDaLeitura,
  estoqueDoNo,
  pedidoDaLeitura,
  type EstoqueDaVariante,
  type RegistroCarrinho,
  type RegistroPedido,
} from '../regras'

/**
 * Carrinho abandonado ↔ Shopify.
 *   • Tempo real: o app cria os webhooks checkouts/create, checkouts/update e orders/create
 *     apontando para /api/webhooks/shopify-carrinhos (HMAC com o Client secret do app);
 *   • Conferência: a rodada lê abandonedCheckouts e orders alterados desde a última leitura —
 *     cobre aviso perdido e traz a foto dos produtos, que o webhook não manda;
 *   • Estoque: antes de cada mensagem, o estoque das variantes do carrinho (read_products) — a
 *     mensagem nunca oferece o que esgotou;
 *   • Tudo só LEITURA na Shopify (read_orders e read_products, que o app já tem). Nada é alterado na loja.
 * Docs: https://shopify.dev/docs/api/admin-graphql/2026-10/queries/abandonedCheckouts
 *       https://shopify.dev/docs/api/admin-graphql/2026-10/mutations/webhookSubscriptionCreate
 */

export type ClienteAdmin = SupabaseClient<Database>
export type Resultado = { ok: true; mensagem?: string } | { ok: false; mensagem: string }

const ESCOPO = 'read_orders'
export const SEM_PERMISSAO = `O app da Shopify não tem a permissão de pedidos (${ESCOPO}), que dá acesso aos carrinhos abandonados.`
export const SEM_CONEXAO = 'A Shopify não está conectada. Conecte em Configurações › Shopify.'
export const CAMINHO_DO_WEBHOOK = '/api/webhooks/shopify-carrinhos'
/** Tópicos do webhook como chegam no cabeçalho X-Shopify-Topic. */
export const TOPICOS_DE_CARRINHO = ['checkouts/create', 'checkouts/update'] as const
export const TOPICO_DE_PEDIDO = 'orders/create'

const TOPICOS = ['CHECKOUTS_CREATE', 'CHECKOUTS_UPDATE', 'ORDERS_CREATE'] as const
const ESPERA_MS = 20_000
/** Cada leitura volta este tanto antes do ponto onde parou (relógios, índice de busca atrasado). Reler não duplica nada. */
const SOBREPOSICAO_MS = 60 * 60_000
/** Primeira leitura (e releitura completa): os carrinhos e pedidos dos últimos 90 dias — o período do resumo da tela. */
const HISTORICO_MS = 90 * 24 * 3_600_000

const resumo = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 300)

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

export async function temPermissaoDeCarrinhos(admin: ClienteAdmin): Promise<boolean> {
  const { data } = await admin.from('integracao_shopify').select('escopos').eq('id', 1).maybeSingle()
  return temEscopo(data?.escopos, ESCOPO)
}

// ---------------------------------------------------------------------------------------------
// Tempo real (webhooks)
// ---------------------------------------------------------------------------------------------

const LISTAR = `query WebhooksDoCarrinho($uri: String!) {
  webhookSubscriptions(first: 20, topics: [${TOPICOS.join(', ')}], uri: $uri) { nodes { id topic } }
}`

const CRIAR = `mutation LigarCarrinhos($topic: WebhookSubscriptionTopic!, $webhookSubscription: WebhookSubscriptionInput!) {
  webhookSubscriptionCreate(topic: $topic, webhookSubscription: $webhookSubscription) {
    webhookSubscription { id }
    userErrors { field message }
  }
}`

const APAGAR = `mutation DesligarCarrinhos($id: ID!) {
  webhookSubscriptionDelete(id: $id) { deletedWebhookSubscriptionId userErrors { field message } }
}`

/**
 * Liga os avisos em tempo real: um webhook por tópico apontando para
 * `${base}/api/webhooks/shopify-carrinhos`. Reaproveita os que já existem nesse endereço e apaga
 * os de um endereço antigo (o CRM mudou de domínio).
 */
export async function ligarTempoReal(admin: ClienteAdmin, base: string): Promise<Resultado> {
  const uri = `${base.replace(/\/+$/, '')}${CAMINHO_DO_WEBHOOK}`
  if (!uri.startsWith('https://')) {
    return { ok: false, mensagem: 'Os avisos da Shopify precisam de um endereço público com HTTPS (abra o CRM pelo domínio de produção).' }
  }
  try {
    if (!(await temPermissaoDeCarrinhos(admin))) return { ok: false, mensagem: SEM_PERMISSAO }
    const ids = await comAcesso(admin, async (acesso) => {
      const lista = await graphql<{ webhookSubscriptions: { nodes: Array<{ id: string; topic: string }> } }>(acesso, LISTAR, { uri }, ESPERA_MS, SEM_PERMISSAO)
      const porTopico: Record<string, string> = {}
      for (const no of lista.webhookSubscriptions.nodes) porTopico[no.topic] ??= no.id
      for (const topico of TOPICOS) {
        if (porTopico[topico]) continue
        const criado = await graphql<{
          webhookSubscriptionCreate: { webhookSubscription: { id: string } | null; userErrors: Array<{ message: string }> } | null
        }>(acesso, CRIAR, { topic: topico, webhookSubscription: { uri, format: 'JSON' } }, ESPERA_MS, SEM_PERMISSAO)
        const recusa = criado.webhookSubscriptionCreate?.userErrors?.[0]
        const id = criado.webhookSubscriptionCreate?.webhookSubscription?.id
        if (recusa || !id) throw new ErroShopify(`A Shopify não criou o aviso ${topico}: ${recusa?.message ?? 'sem resposta'}`.slice(0, 300), 'recusou')
        porTopico[topico] = id
      }
      return porTopico
    })
    if (!ids) return { ok: false, mensagem: SEM_CONEXAO }

    // Avisos antigos (outro endereço): desliga.
    const { data: config } = await admin.from('carrinho_config').select('shopify_webhooks').eq('id', 1).maybeSingle()
    const antigos = Object.values((config?.shopify_webhooks ?? {}) as Record<string, unknown>).filter((v): v is string => typeof v === 'string')
    const atuais = new Set(Object.values(ids))
    for (const id of antigos) {
      if (atuais.has(id)) continue
      await comAcesso(admin, (acesso) => graphql(acesso, APAGAR, { id }, ESPERA_MS, SEM_PERMISSAO)).catch((e) => console.error('[carrinhos] apagar aviso antigo da Shopify', resumo(e)))
    }

    const { error } = await admin
      .from('carrinho_config')
      .update({ shopify_webhooks: ids as Json, shopify_webhook_url: uri, shopify_webhooks_em: new Date().toISOString(), shopify_webhook_erro: null })
      .eq('id', 1)
    if (error) throw new Error(`carrinho_config: ${error.message}`)
    return { ok: true, mensagem: 'Avisos em tempo real ligados: a Shopify avisa o CRM a cada checkout e a cada pedido.' }
  } catch (e) {
    console.error('[carrinhos] ligar avisos da Shopify', resumo(e))
    const mensagem = e instanceof ErroShopify ? e.message : 'Não foi possível ligar os avisos da Shopify.'
    await admin.from('carrinho_config').update({ shopify_webhook_erro: mensagem }).eq('id', 1)
    return { ok: false, mensagem }
  }
}

// ---------------------------------------------------------------------------------------------
// Gravação
// ---------------------------------------------------------------------------------------------

export async function gravarCarrinho(admin: ClienteAdmin, registro: RegistroCarrinho): Promise<{ id: string | null; situacao: string }> {
  const { data, error } = await admin.rpc('registrar_carrinho', { p: registro as unknown as Json })
  if (error) throw new Error(`registrar_carrinho: ${error.message}`)
  const r = (data ?? {}) as { id?: string | null; situacao?: string }
  return { id: r.id ?? null, situacao: r.situacao ?? '' }
}

export async function gravarPedido(admin: ClienteAdmin, registro: RegistroPedido): Promise<string | null> {
  const { data, error } = await admin.rpc('registrar_pedido_carrinho', { p: registro as unknown as Json })
  if (error) throw new Error(`registrar_pedido_carrinho: ${error.message}`)
  return (data as string | null) ?? null
}

// ---------------------------------------------------------------------------------------------
// Leitura de conferência
// ---------------------------------------------------------------------------------------------

// Custo da consulta na Shopify (teto de 1.000 pontos): 25 carrinhos × até 20 itens fica perto de 300.
const LER_CARRINHOS = `query CarrinhosAbandonados($query: String, $after: String) {
  abandonedCheckouts(first: 25, after: $after, query: $query, sortKey: CREATED_AT) {
    nodes { ${CAMPOS_DO_CARRINHO.replace('lineItems(first: 50)', 'lineItems(first: 20)')} }
    pageInfo { hasNextPage endCursor }
  }
}`

const LER_PEDIDOS = `query PedidosRecentes($query: String, $after: String) {
  orders(first: 50, after: $after, query: $query, sortKey: CREATED_AT) {
    nodes { ${CAMPOS_DO_PEDIDO} }
    pageInfo { hasNextPage endCursor }
  }
}`

type Pagina<T> = { nodes: T[]; pageInfo: { hasNextPage: boolean; endCursor: string | null } }

export type Leitura =
  | { ok: true; carrinhos: number; novos: number; pedidos: number; recuperados: number; recusados: number; incompleta: boolean }
  | { ok: false; motivo: 'sem_conexao' | 'sem_permissao' | 'erro'; mensagem: string }

/** Onde a leitura dos carrinhos parou (o filtro e a página), para continuar de lá na próxima. */
type CursorDosCarrinhos = { filtro: string; after: string; ultimo: string | null }

const lerCursor = (v: unknown): CursorDosCarrinhos | null => {
  const c = v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null
  return c && typeof c.filtro === 'string' && typeof c.after === 'string' ? { filtro: c.filtro, after: c.after, ultimo: typeof c.ultimo === 'string' ? c.ultimo : null } : null
}

const maisNovo = (a: string | null, b: string | null) => (a && b ? (a > b ? a : b) : (a ?? b))

/**
 * Lê na Shopify os pedidos e os carrinhos abandonados alterados desde a última leitura e grava no
 * CRM (as funções do banco são idempotentes: reler não duplica nada). `completo` relê 90 dias.
 *   • Pedidos PRIMEIRO (quem comprou sai da régua antes de tudo). Filtro e ordem são a data de
 *     criação: dá para avançar o ponto de leitura a cada página.
 *   • Carrinhos: o filtro é a data de atualização, mas a Shopify só ordena por criação — então,
 *     se o tempo acabar no meio, guarda a página (carrinhos_cursor) e continua dela na próxima.
 *   • Um registro que o banco recusa é contado e pulado: não trava os outros.
 * Nunca lança: o problema volta em { ok: false } e fica em conferencia_erro.
 */
export async function lerShopify(admin: ClienteAdmin, opcoes: { completo?: boolean; prazoMs?: number } = {}): Promise<Leitura> {
  const inicio = Date.now()
  const prazo = opcoes.prazoMs ?? 60_000
  const semTempo = () => Date.now() - inicio > prazo
  try {
    if (!(await acessoShopify(admin))) return { ok: false, motivo: 'sem_conexao', mensagem: SEM_CONEXAO }
    if (!(await temPermissaoDeCarrinhos(admin))) {
      await admin.from('carrinho_config').update({ conferencia_erro: SEM_PERMISSAO }).eq('id', 1)
      return { ok: false, motivo: 'sem_permissao', mensagem: SEM_PERMISSAO }
    }
    const { data: config, error: erroConfig } = await admin.from('carrinho_config').select('carrinhos_lidos_ate, pedidos_lidos_ate, carrinhos_cursor').eq('id', 1).single()
    if (erroConfig) throw new Error(`carrinho_config: ${erroConfig.message}`)

    const desde = (ponto: string | null) => {
      const ms = !opcoes.completo && ponto ? Date.parse(ponto) - SOBREPOSICAO_MS : Date.now() - HISTORICO_MS
      return new Date(Number.isFinite(ms) ? ms : Date.now() - HISTORICO_MS).toISOString()
    }
    let recusados = 0

    // 1. Pedidos.
    let pedidos = 0
    let recuperados = 0
    let pontoDosPedidos = opcoes.completo ? null : config.pedidos_lidos_ate
    let pedidosCompletos = true
    let cursor: string | null = null
    const filtroPedidos = `created_at:>'${desde(config.pedidos_lidos_ate)}'`
    do {
      if (semTempo()) {
        pedidosCompletos = false
        break
      }
      const pagina: { orders: Pagina<unknown> } | null = await comAcesso(admin, (acesso) =>
        graphql<{ orders: Pagina<unknown> }>(acesso, LER_PEDIDOS, { query: filtroPedidos, after: cursor }, ESPERA_MS, SEM_PERMISSAO),
      )
      if (!pagina) return { ok: false, motivo: 'sem_conexao', mensagem: SEM_CONEXAO }
      for (const no of pagina.orders.nodes) {
        const registro = pedidoDaLeitura(no)
        if (!registro) continue
        try {
          if (await gravarPedido(admin, registro)) recuperados++
          pedidos++
        } catch (e) {
          recusados++
          console.error('[carrinhos] pedido recusado pelo banco', registro.pedido_id, resumo(e))
        }
        pontoDosPedidos = maisNovo(registro.criado_em, pontoDosPedidos)
      }
      cursor = pagina.orders.pageInfo.hasNextPage ? pagina.orders.pageInfo.endCursor : null
    } while (cursor)
    // Lidos em ordem de criação: o ponto avança até onde foi, mesmo sem terminar. "Conferido" =
    // pedidos em dia e todos gravados (é o que a régua exige para não lembrar quem já comprou) —
    // gravado já aqui, para um problema na leitura dos carrinhos não parar a régua.
    const pedidosEmDia = pedidosCompletos && recusados === 0
    if (pontoDosPedidos || pedidosEmDia) {
      const { error } = await admin
        .from('carrinho_config')
        .update({ ...(pontoDosPedidos ? { pedidos_lidos_ate: pontoDosPedidos } : {}), ...(pedidosEmDia ? { conferido_em: new Date().toISOString() } : {}) })
        .eq('id', 1)
      if (error) throw new Error(`carrinho_config: ${error.message}`)
    }

    // 2. Carrinhos (continua da página onde parou, quando há).
    const guardado = opcoes.completo ? null : lerCursor(config.carrinhos_cursor)
    const filtroCarrinhos = guardado?.filtro ?? `updated_at:>'${desde(config.carrinhos_lidos_ate)}'`
    let carrinhos = 0
    let novos = 0
    let carrinhosCompletos = pedidosCompletos
    let ultimoCarrinho: string | null = guardado?.ultimo ?? null
    cursor = guardado?.after ?? null
    try {
      if (pedidosCompletos) {
        do {
          if (semTempo()) {
            carrinhosCompletos = false
            break
          }
          const pagina: { abandonedCheckouts: Pagina<unknown> } | null = await comAcesso(admin, (acesso) =>
            graphql<{ abandonedCheckouts: Pagina<unknown> }>(acesso, LER_CARRINHOS, { query: filtroCarrinhos, after: cursor }, ESPERA_MS, SEM_PERMISSAO),
          )
          if (!pagina) return { ok: false, motivo: 'sem_conexao', mensagem: SEM_CONEXAO }
          for (const no of pagina.abandonedCheckouts.nodes) {
            const registro = carrinhoDaLeitura(no)
            if (!registro) continue
            try {
              const gravado = await gravarCarrinho(admin, registro)
              carrinhos++
              if (gravado.situacao === 'novo') novos++
            } catch (e) {
              recusados++
              console.error('[carrinhos] carrinho recusado pelo banco', registro.shopify_checkout_id, resumo(e))
            }
            ultimoCarrinho = maisNovo(registro.atualizado_em, ultimoCarrinho)
          }
          cursor = pagina.abandonedCheckouts.pageInfo.hasNextPage ? pagina.abandonedCheckouts.pageInfo.endCursor : null
        } while (cursor)
      }
    } catch (e) {
      // A página guardada pode ser o problema (a Shopify recusou o "after"): recomeça do ponto de leitura.
      console.error('[carrinhos] leitura dos carrinhos', resumo(e))
      const mensagem = e instanceof ErroShopify ? e.message : 'Não foi possível ler os carrinhos na Shopify.'
      await admin.from('carrinho_config').update({ carrinhos_cursor: null, conferencia_erro: `Carrinhos: ${mensagem}` }).eq('id', 1)
      return { ok: false, motivo: e instanceof ErroShopify && e.tipo === 'permissao' ? 'sem_permissao' : 'erro', mensagem }
    }

    const { error } = await admin
      .from('carrinho_config')
      .update({
        ...(carrinhosCompletos
          ? { carrinhos_cursor: null, ...(ultimoCarrinho ? { carrinhos_lidos_ate: maisNovo(ultimoCarrinho, opcoes.completo ? null : config.carrinhos_lidos_ate) } : {}) }
          : pedidosCompletos && cursor
            ? { carrinhos_cursor: { filtro: filtroCarrinhos, after: cursor, ultimo: ultimoCarrinho } as Json }
            : {}),
        conferencia_erro: recusados > 0 ? `${recusados} registro(s) da Shopify não puderam ser gravados (os outros entraram normalmente).` : null,
      })
      .eq('id', 1)
    if (error) throw new Error(`carrinho_config: ${error.message}`)
    return { ok: true, carrinhos, novos, pedidos, recuperados, recusados, incompleta: !carrinhosCompletos }
  } catch (e) {
    console.error('[carrinhos] leitura da Shopify', resumo(e))
    const mensagem = e instanceof ErroShopify ? e.message : 'Não foi possível ler os carrinhos na Shopify.'
    await admin.from('carrinho_config').update({ conferencia_erro: mensagem }).eq('id', 1)
    return { ok: false, motivo: e instanceof ErroShopify && e.tipo === 'permissao' ? 'sem_permissao' : 'erro', mensagem }
  }
}

// ---------------------------------------------------------------------------------------------
// Fotos dos produtos (o webhook não manda; o e-mail precisa)
// ---------------------------------------------------------------------------------------------

const ESTOQUE = `query EstoqueDoCarrinho($ids: [ID!]!) {
  nodes(ids: $ids) { ... on ProductVariant { legacyResourceId availableForSale inventoryQuantity inventoryItem { tracked } product { status } } }
}`

/**
 * Estoque agora, na Shopify, das variantes pedidas (id numérico → estoque). Variante apagada
 * volta esgotada. Devolve null quando não deu para conferir (Shopify fora, sem conexão): quem
 * chama não manda mensagem sem conferir — a regra é nunca oferecer o que esgotou.
 * Lê só produtos (read_products, que o app já tem).
 */
export async function estoqueDasVariantes(admin: ClienteAdmin, varianteIds: string[]): Promise<Record<string, EstoqueDaVariante> | null> {
  const ids = [...new Set(varianteIds.filter((id) => /^\d+$/.test(id)))]
  if (ids.length === 0) return {}
  try {
    const estoque: Record<string, EstoqueDaVariante> = {}
    // 100 por consulta (carrinho grande cabe em uma ou duas).
    for (let i = 0; i < ids.length; i += 100) {
      const lote = ids.slice(i, i + 100)
      const dados = await comAcesso(admin, (acesso) =>
        graphql<{ nodes: Array<unknown> }>(acesso, ESTOQUE, { ids: lote.map((id) => `gid://shopify/ProductVariant/${id}`) }, ESPERA_MS, 'O app da Shopify não tem a permissão de produtos (read_products).'),
      )
      if (!dados) return null
      lote.forEach((id, n) => {
        estoque[id] = estoqueDoNo(dados.nodes?.[n] ?? null)
      })
    }
    return estoque
  } catch (e) {
    console.error('[carrinhos] estoque das variantes', resumo(e))
    return null
  }
}

const FOTOS = `query FotosDosProdutos($ids: [ID!]!) {
  nodes(ids: $ids) { ... on Product { legacyResourceId featuredMedia { preview { image { url(transform: { maxWidth: 240, maxHeight: 240 }) } } } } }
}`

/** Fotos (produto_id → URL) dos produtos pedidos. Falha da Shopify devolve o que já havia: o e-mail sai sem foto. */
export async function fotosDosProdutos(admin: ClienteAdmin, produtoIds: string[]): Promise<Record<string, string>> {
  const ids = [...new Set(produtoIds.filter((id) => /^\d+$/.test(id)))].slice(0, 50)
  if (ids.length === 0) return {}
  try {
    const dados = await comAcesso(admin, (acesso) =>
      graphql<{ nodes: Array<{ legacyResourceId?: string; featuredMedia?: { preview?: { image?: { url?: string } | null } | null } | null } | null> }>(
        acesso,
        FOTOS,
        { ids: ids.map((id) => `gid://shopify/Product/${id}`) },
        ESPERA_MS,
        'O app da Shopify não tem a permissão de produtos (read_products).',
      ),
    )
    const fotos: Record<string, string> = {}
    for (const no of dados?.nodes ?? []) {
      const url = no?.featuredMedia?.preview?.image?.url
      if (no?.legacyResourceId && url?.startsWith('https://')) fotos[String(no.legacyResourceId)] = url
    }
    return fotos
  } catch (e) {
    console.error('[carrinhos] fotos dos produtos', resumo(e))
    return {}
  }
}
