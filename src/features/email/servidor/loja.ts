import 'server-only'

import { ErroShopify, graphql, type AcessoShopify } from '@/features/shopify/api'
import { acessoShopify } from '@/features/shopify/frete'

import {
  atualizarPrecosNoHtml,
  comUtmCampanha,
  corrigirLinksDaLoja,
  marcasNaoReconhecidas,
  produtosNoHtml,
  situacaoDoProduto,
  temLink,
  urlDaColecao,
  urlDoProduto,
  type ColecaoDaLoja,
  type ConferidoNaLoja,
  type ProdutoDaLoja,
} from '../loja'
import type { ClienteAdmin } from '../servico'

/**
 * Produtos e coleções da Shopify para os blocos de loja do editor e a conferência de preço da
 * campanha. Só leitura (escopo read_products). A loja é a da conexão em Configurações › Shopify.
 * Os links apontam para o site da loja (SITE_DA_LOJA em loja.ts), não para o myshopify.
 */

/** Busca na janela do editor (a pessoa espera olhando). */
const ESPERA_BUSCA_MS = 10_000
/** Ao salvar o rascunho: curto — se a Shopify demorar, salva assim mesmo e a revisão confere. */
const ESPERA_SALVAR_MS = 5_000
/** Conferência da revisão, da confirmação e da rodada do envio. */
const ESPERA_CONFERIR_MS = 8_000

const SEM_PERMISSAO = 'O app da Shopify não tem a permissão de produtos (read_products).'
export const SEM_CONEXAO_LOJA = 'A Shopify não está conectada. Conecte em Configurações › Shopify.'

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

// Até 5 variantes: produto com mais de uma (lata e pack) usa a primeira que está à venda.
const CAMPOS_PRODUTO = `
  legacyResourceId title handle status onlineStoreUrl
  featuredMedia { preview { image { url(transform: { maxWidth: 600 }) } } }
  variants(first: 5) { nodes { price compareAtPrice availableForSale } }
`

type ProdutoShopify = {
  legacyResourceId: string
  title: string
  handle: string
  status: string
  onlineStoreUrl: string | null
  featuredMedia: { preview: { image: { url: string } | null } | null } | null
  variants: { nodes: Array<{ price: string; compareAtPrice: string | null; availableForSale: boolean }> }
}

const numero = (v: string | null | undefined): number | null => {
  if (v === null || v === undefined || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

/**
 * Só produto ativo, publicado (onlineStoreUrl) e com preço. O link é o do site da loja
 * (/produto/<handle>), não o da Shopify — ver SITE_DA_LOJA em loja.ts.
 */
function produtoDaLoja(p: ProdutoShopify | null | undefined): ProdutoDaLoja | null {
  if (!p || p.status !== 'ACTIVE' || !p.onlineStoreUrl) return null
  const variantes = p.variants.nodes
  const variante = variantes.find((v) => v.availableForSale) ?? variantes[0]
  const preco = numero(variante?.price)
  if (!variante || preco === null) return null
  const de = numero(variante.compareAtPrice)
  return {
    id: p.legacyResourceId,
    titulo: p.title,
    url: urlDoProduto(p.handle),
    imagem: p.featuredMedia?.preview?.image?.url ?? null,
    preco,
    de: de !== null && de > preco ? de : null,
    disponivel: variantes.some((v) => v.availableForSale),
  }
}

const daLoja = (nos: Array<ProdutoShopify | null>) => nos.map(produtoDaLoja).filter((p): p is ProdutoDaLoja => p !== null)

/** Palavras da busca (só letras, números e hífen; no máximo 5). */
function palavrasDaBusca(termo: string): string[] {
  return termo
    .normalize('NFC')
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
    .split(/\s+/)
    .filter((p) => p.length >= 2)
    .slice(0, 5)
}

export type ResultadoLoja<T> = { ok: true; itens: T[] } | { ok: false; mensagem: string }

function mensagemDaFalha(e: unknown): string {
  if (e instanceof ErroShopify) return e.tipo === 'permissao' ? SEM_PERMISSAO : e.message
  return 'Não foi possível falar com a Shopify agora. Tente de novo.'
}

const BUSCA_PRODUTOS = `query BuscarProdutos($q: String!, $ordem: ProductSortKeys!, $inverter: Boolean!) {
  products(first: 20, query: $q, sortKey: $ordem, reverse: $inverter) { nodes { ${CAMPOS_PRODUTO} } }
}`

/** Busca de produtos para os blocos "Produto" e "Vitrine" (sem termo: os atualizados por último). */
export async function buscarProdutos(admin: ClienteAdmin, termo: string): Promise<ResultadoLoja<ProdutoDaLoja>> {
  const busca = palavrasDaBusca(termo)
    .map((p) => `(title:*${p}* OR vendor:*${p}*)`)
    .join(' ')
  try {
    const dados = await comAcesso(admin, (acesso) =>
      graphql<{ products: { nodes: ProdutoShopify[] } }>(
        acesso,
        BUSCA_PRODUTOS,
        { q: `status:active published_status:published ${busca}`.trim(), ordem: busca ? 'RELEVANCE' : 'UPDATED_AT', inverter: !busca },
        ESPERA_BUSCA_MS,
        SEM_PERMISSAO,
      ),
    )
    if (!dados) return { ok: false, mensagem: SEM_CONEXAO_LOJA }
    return { ok: true, itens: daLoja(dados.products.nodes) }
  } catch (e) {
    console.error('[email] buscar produtos na Shopify', e instanceof Error ? e.message : e)
    return { ok: false, mensagem: mensagemDaFalha(e) }
  }
}

// Só a lista (leve): os produtos vêm depois, da coleção escolhida (produtosDaColecao).
const BUSCA_COLECOES = `query BuscarColecoes($q: String!) {
  collections(first: 12, query: $q, sortKey: TITLE) { nodes { legacyResourceId title handle } }
}`

/** Busca de coleções publicadas (estilos, cervejarias) para o bloco "Coleção". */
export async function buscarColecoes(admin: ClienteAdmin, termo: string): Promise<ResultadoLoja<ColecaoDaLoja>> {
  const busca = palavrasDaBusca(termo)
    .map((p) => `(title:*${p}*)`)
    .join(' ')
  try {
    const dados = await comAcesso(admin, (acesso) =>
      graphql<{ collections: { nodes: Array<{ legacyResourceId: string; title: string; handle: string }> } }>(
        acesso,
        BUSCA_COLECOES,
        { q: `published_status:published ${busca}`.trim() },
        ESPERA_BUSCA_MS,
        SEM_PERMISSAO,
      ),
    )
    if (!dados) return { ok: false, mensagem: SEM_CONEXAO_LOJA }
    return { ok: true, itens: dados.collections.nodes.map((c) => ({ id: c.legacyResourceId, titulo: c.title, url: urlDaColecao(c.handle) })) }
  } catch (e) {
    console.error('[email] buscar coleções na Shopify', e instanceof Error ? e.message : e)
    return { ok: false, mensagem: mensagemDaFalha(e) }
  }
}

const PRODUTOS_DA_COLECAO = `query ProdutosDaColecao($id: ID!) {
  collection(id: $id) { products(first: 8, sortKey: BEST_SELLING) { nodes { ${CAMPOS_PRODUTO} } } }
}`

/** Os mais vendidos da coleção escolhida (os que estão na loja). */
export async function produtosDaColecao(admin: ClienteAdmin, colecaoId: string): Promise<ResultadoLoja<ProdutoDaLoja>> {
  if (!/^\d{1,20}$/.test(colecaoId)) return { ok: false, mensagem: 'Coleção inválida.' }
  try {
    const dados = await comAcesso(admin, (acesso) =>
      graphql<{ collection: { products: { nodes: ProdutoShopify[] } } | null }>(
        acesso,
        PRODUTOS_DA_COLECAO,
        { id: `gid://shopify/Collection/${colecaoId}` },
        ESPERA_BUSCA_MS,
        SEM_PERMISSAO,
      ),
    )
    if (!dados) return { ok: false, mensagem: SEM_CONEXAO_LOJA }
    if (!dados.collection) return { ok: false, mensagem: 'Esta coleção não existe mais na loja.' }
    return { ok: true, itens: daLoja(dados.collection.products.nodes) }
  } catch (e) {
    console.error('[email] produtos da coleção na Shopify', e instanceof Error ? e.message : e)
    return { ok: false, mensagem: mensagemDaFalha(e) }
  }
}

const POR_ID = `query ProdutosPorId($ids: [ID!]!) { nodes(ids: $ids) { ... on Product { ${CAMPOS_PRODUTO} } } }`

/**
 * Situação de agora dos produtos (por ID): `produtos` com null = não está mais à venda na loja
 * (apagado, arquivado ou fora da loja online); `titulos` = o nome que a Shopify ainda tiver.
 * Devolve null quando a Shopify não está conectada; lança quando ela falha.
 */
export async function consultarProdutos(
  admin: ClienteAdmin,
  ids: string[],
  esperaMs: number = ESPERA_CONFERIR_MS,
): Promise<{ produtos: Map<string, ProdutoDaLoja | null>; titulos: Map<string, string> } | null> {
  const unicos = [...new Set(ids.filter((id) => /^\d{1,20}$/.test(id)))].slice(0, 100)
  if (unicos.length === 0) return { produtos: new Map(), titulos: new Map() }
  const dados = await comAcesso(admin, (acesso) =>
    graphql<{ nodes: Array<ProdutoShopify | null> }>(acesso, POR_ID, { ids: unicos.map((id) => `gid://shopify/Product/${id}`) }, esperaMs, SEM_PERMISSAO),
  )
  if (!dados) return null
  const produtos = new Map<string, ProdutoDaLoja | null>(unicos.map((id) => [id, null]))
  const titulos = new Map<string, string>()
  for (const no of dados.nodes) {
    if (no?.legacyResourceId && no.title) titulos.set(no.legacyResourceId, no.title)
    const p = produtoDaLoja(no)
    if (p) produtos.set(p.id, p)
  }
  return { produtos, titulos }
}

/**
 * HTML do layout → HTML da campanha: preços pelos de agora (quando a Shopify responde a tempo),
 * links da loja apontando para o site (não para o myshopify) e o nome da campanha nos links.
 * Shopify lenta ou fora do ar não impede salvar: a revisão confere e bloqueia o envio até conferir.
 */
export async function prepararProdutosDaCampanha(admin: ClienteAdmin, html: string, nomeCampanha: string): Promise<string> {
  let resultado = html
  const marcados = produtosNoHtml(html)
  if (marcados.length > 0) {
    try {
      const agora = await consultarProdutos(
        admin,
        marcados.map((m) => m.id),
        ESPERA_SALVAR_MS,
      )
      if (agora) {
        const precos = new Map<string, { preco: number; de: number | null }>()
        for (const [id, p] of agora.produtos) if (p) precos.set(id, { preco: p.preco, de: p.de })
        resultado = atualizarPrecosNoHtml(resultado, precos)
      }
    } catch (e) {
      console.error('[email] preços da loja ao salvar a campanha', e instanceof Error ? e.message : e)
    }
  }
  return comUtmCampanha(corrigirLinksDaLoja(resultado), nomeCampanha)
}

// Vendas da campanha ------------------------------------------------------------------------------

const SEM_PERMISSAO_PEDIDOS = 'O app da Shopify não tem a permissão de pedidos (read_orders).'

const ORIGEM_DOS_PEDIDOS = `query OrigemDosPedidos($ids: [ID!]!) {
  nodes(ids: $ids) {
    ... on Order {
      legacyResourceId
      discountCodes
      customerJourneySummary {
        firstVisit { utmParameters { source campaign } }
        lastVisit { utmParameters { source campaign } }
      }
    }
  }
}`

type UtmShopify = { source: string | null; campaign: string | null } | null
type OrigemShopify = {
  legacyResourceId?: string
  discountCodes?: string[]
  customerJourneySummary?: { firstVisit: { utmParameters: UtmShopify } | null; lastVisit: { utmParameters: UtmShopify } | null } | null
} | null

export type OrigemDoPedido = { visitas: UtmShopify[]; cupons: string[] }

/**
 * Para as vendas da campanha: a campanha (UTM) que a Shopify guardou na 1ª e na última visita de
 * cada pedido e os cupons usados. Só leitura (read_orders). Pedido que sumiu da Shopify fica de fora.
 */
export async function origemDosPedidos(admin: ClienteAdmin, ids: string[]): Promise<ResultadoLoja<[string, OrigemDoPedido]>> {
  const unicos = [...new Set(ids.filter((id) => /^\d{1,20}$/.test(id)))]
  if (unicos.length === 0) return { ok: true, itens: [] }
  try {
    const itens: Array<[string, OrigemDoPedido]> = []
    for (let i = 0; i < unicos.length; i += 100) {
      const lote = unicos.slice(i, i + 100)
      const dados = await comAcesso(admin, (acesso) =>
        graphql<{ nodes: OrigemShopify[] }>(acesso, ORIGEM_DOS_PEDIDOS, { ids: lote.map((id) => `gid://shopify/Order/${id}`) }, ESPERA_CONFERIR_MS, SEM_PERMISSAO_PEDIDOS),
      )
      if (!dados) return { ok: false, mensagem: SEM_CONEXAO_LOJA }
      for (const no of dados.nodes) {
        if (!no?.legacyResourceId) continue
        const jornada = no.customerJourneySummary
        itens.push([
          no.legacyResourceId,
          {
            visitas: [jornada?.firstVisit?.utmParameters ?? null, jornada?.lastVisit?.utmParameters ?? null],
            cupons: (no.discountCodes ?? []).filter((c) => typeof c === 'string' && c.trim() !== ''),
          },
        ])
      }
    }
    return { ok: true, itens }
  } catch (e) {
    console.error('[email] origem dos pedidos na Shopify', e instanceof Error ? e.message : e)
    if (e instanceof ErroShopify && e.tipo === 'permissao') return { ok: false, mensagem: SEM_PERMISSAO_PEDIDOS }
    return { ok: false, mensagem: mensagemDaFalha(e) }
  }
}

export type ConferenciaDaLoja =
  | { ok: true; produtos: ConferidoNaLoja[]; /** Marcas de preço editadas à mão (não dá para conferir). */ quebrados: number }
  | { ok: false; mensagem: string }

/** Conferência: cada produto do e-mail × a loja agora. */
export async function conferirProdutos(admin: ClienteAdmin, html: string | null | undefined): Promise<ConferenciaDaLoja> {
  const marcados = produtosNoHtml(html)
  const quebrados = marcasNaoReconhecidas(html)
  if (marcados.length === 0) return { ok: true, produtos: [], quebrados }
  try {
    const agora = await consultarProdutos(
      admin,
      marcados.map((m) => m.id),
    )
    if (!agora) return { ok: false, mensagem: SEM_CONEXAO_LOJA }
    return {
      ok: true,
      quebrados,
      produtos: marcados.map((m) => {
        const p = agora.produtos.get(m.id) ?? null
        return {
          id: m.id,
          titulo: p?.titulo ?? agora.titulos.get(m.id) ?? null,
          precoNoEmail: m.preco,
          deNoEmail: m.de,
          // O handle pode ter mudado na Shopify: o link antigo cai em "não encontrado" no site.
          agora: p ? { preco: p.preco, de: p.de, disponivel: p.disponivel, url: p.url, linkNoEmail: temLink(html, p.url) } : null,
        }
      }),
    }
  } catch (e) {
    console.error('[email] conferir produtos na Shopify', e instanceof Error ? e.message : e)
    return { ok: false, mensagem: mensagemDaFalha(e) }
  }
}

/**
 * Trava do servidor (confirmação e rodada do envio): o e-mail só sai com os preços da loja.
 * `falhou` = não deu para conferir agora (tentar de novo); `bloqueia` = preço mudou, produto saiu
 * da loja ou preço editado à mão.
 */
export async function conferirPrecosParaEnvio(
  admin: ClienteAdmin,
  html: string | null | undefined,
): Promise<{ tipo: 'ok' } | { tipo: 'falhou'; mensagem: string } | { tipo: 'bloqueia'; mensagem: string }> {
  if (!html?.includes('data-cl-produto')) return { tipo: 'ok' }
  const conferencia = await conferirProdutos(admin, html)
  if (!conferencia.ok) return { tipo: 'falhou', mensagem: `Não deu para conferir os preços na Shopify: ${conferencia.mensagem}` }
  if (conferencia.quebrados > 0) {
    return { tipo: 'bloqueia', mensagem: 'Há preço de produto editado à mão no layout: não dá para conferir. Insira o produto de novo pelo bloco da loja.' }
  }
  const mudou = conferencia.produtos.filter((p) => {
    const s = situacaoDoProduto(p)
    return s === 'preco_mudou' || s === 'fora_da_loja' || s === 'link_mudou'
  })
  if (mudou.length === 0) return { tipo: 'ok' }
  const nomes = mudou
    .map((p) => p.titulo ?? `produto ${p.id}`)
    .slice(0, 3)
    .join(', ')
  return {
    tipo: 'bloqueia',
    mensagem: `O preço mudou, o produto saiu da loja ou o link dele mudou (${nomes}${mudou.length > 3 ? '…' : ''}). Nada foi enviado: confira na revisão da campanha e confirme de novo.`,
  }
}
