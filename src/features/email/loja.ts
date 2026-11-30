/**
 * Produtos da loja (Shopify) dentro do e-mail — regras puras, usadas pelo editor, pelo servidor e
 * pelos testes (arquivo sem imports: o teste carrega direto).
 *
 * Os blocos "Produto", "Vitrine" e "Coleção" do editor põem cada preço num <span> marcado:
 *   <span data-cl-produto="ID" data-cl-preco="45.90" data-cl-de="59.90"><s>R$ 59,90</s> R$ 45,90</span>
 * O e-mail é HTML fixo: o preço é o do momento em que entrou. Por isso, ao salvar o rascunho da
 * campanha o servidor troca esses preços pelos de agora, e a revisão confere de novo (preço mudou,
 * esgotou, saiu da loja, link mudou). Os links levam utm_source=email (as visitas que vieram do
 * e-mail aparecem no Google Analytics do site da loja).
 */

export type ProdutoDaLoja = {
  /** ID do produto na Shopify (legacyResourceId). */
  id: string
  titulo: string
  /** Página do produto na loja (sem UTM). */
  url: string
  imagem: string | null
  preco: number
  /** Preço "de" (riscado) quando há promoção. */
  de: number | null
  /** À venda agora (tem estoque ou vende sem estoque). */
  disponivel: boolean
}

/** Coleção (estilo ou cervejaria). Os produtos dela vêm à parte, ao escolher (consulta leve). */
export type ColecaoDaLoja = {
  id: string
  titulo: string
  /** Página da coleção no site da loja (sem UTM). */
  url: string
}

/**
 * O site da loja é o cervejalentamarket.com.br (feito no Lovable, lendo os produtos da Shopify), com
 * as páginas /produto/<handle> e /estilos/<handle> (estilo ou cervejaria = collection da Shopify).
 * A loja online da Shopify (myshopify.com) só redireciona para o site — e perde a página do produto
 * no caminho (cai na página inicial). Por isso os links do e-mail apontam direto para o site.
 */
export const SITE_DA_LOJA = 'https://cervejalentamarket.com.br'
export const LOJA_SHOPIFY = 'https://cervejalentamarket.myshopify.com'

export const urlDoProduto = (handle: string) => `${SITE_DA_LOJA}/produto/${encodeURIComponent(handle)}`
export const urlDaColecao = (handle: string) => `${SITE_DA_LOJA}/estilos/${encodeURIComponent(handle)}`

/**
 * Links antigos para a loja online da Shopify → o site da loja (produto, coleção e página inicial),
 * mantendo os parâmetros (?utm_…). Outros caminhos do myshopify ficam como estão.
 */
export function corrigirLinksDaLoja(html: string): string {
  const dominio = LOJA_SHOPIFY.replace(/^https?:\/\//, '').replace(/[.]/g, '\\.')
  // http ou https; /products/<p>, /collections/<c>/products/<p>, /collections/<c> ou só o domínio.
  const re = new RegExp(`href="https?://${dominio}(?:(/collections/[^"?#/]+)?(/products/[^"?#/]+)|(/collections/[^"?#/]+))?/?((?:[?#][^"]*)?)"`, 'gi')
  return html.replace(re, (_inteiro, _colecaoDoProduto: string | undefined, produto: string | undefined, colecao: string | undefined, resto: string) => {
    if (produto) return `href="${SITE_DA_LOJA}/produto/${produto.split('/')[2]}${resto}"`
    if (colecao) {
      const handle = colecao.split('/')[2]
      return `href="${handle.toLowerCase() === 'all' ? `${SITE_DA_LOJA}/cervejas` : `${SITE_DA_LOJA}/estilos/${handle}`}${resto}"`
    }
    return `href="${SITE_DA_LOJA}/${resto}"`
  })
}

/** Preço como o cliente lê: "R$ 1.234,50". */
export function formatarPreco(valor: number): string {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(valor).replace(/ /g, ' ')
}

const dinheiro = (valor: number) => (Math.round(valor * 100) / 100).toFixed(2)

/** O preço marcado (o servidor acha e troca pelo de agora). `de` só entra quando é maior que o preço. */
export function htmlDoPreco(p: { id: string; preco: number; de: number | null }): string {
  const temDe = p.de !== null && p.de > p.preco
  const marca = `data-cl-produto="${p.id.replace(/\D/g, '')}" data-cl-preco="${dinheiro(p.preco)}"${temDe ? ` data-cl-de="${dinheiro(p.de as number)}"` : ''}`
  return `<span ${marca}>${temDe ? `<s>${formatarPreco(p.de as number)}</s> ` : ''}${formatarPreco(p.preco)}</span>`
}

// O conteúdo não pode ter outro <span> dentro (preço editado à mão com formatação): aí a marca não é
// reconhecida e a revisão pede para inserir o produto de novo (marcasNaoReconhecidas).
const RE_PRECO = /<span\b([^>]*\bdata-cl-produto="(\d+)"[^>]*)>((?:(?!<\/?span\b)[\s\S])*?)<\/span>/gi

function atributo(atributos: string, nome: string): string | null {
  const m = new RegExp(`\\b${nome}="([^"]*)"`, 'i').exec(atributos)
  return m ? m[1] : null
}

const lerNumero = (v: string | null): number | null => {
  if (v === null || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

export type PrecoNoEmail = { id: string; preco: number | null; de: number | null }

/** Produtos marcados no HTML (um por ID, na ordem em que aparecem). */
export function produtosNoHtml(html: string | null | undefined): PrecoNoEmail[] {
  if (!html) return []
  const vistos = new Map<string, PrecoNoEmail>()
  for (const m of html.matchAll(RE_PRECO)) {
    const id = m[2]
    if (vistos.has(id)) continue
    vistos.set(id, { id, preco: lerNumero(atributo(m[1], 'data-cl-preco')), de: lerNumero(atributo(m[1], 'data-cl-de')) })
  }
  return [...vistos.values()]
}

/**
 * Marcas de preço que existem no HTML mas não estão no formato que o CRM gera (editadas à mão no
 * texto ou no código): não dá para conferir nem atualizar — a revisão bloqueia o envio.
 */
export function marcasNaoReconhecidas(html: string | null | undefined): number {
  if (!html) return 0
  const todas = html.match(/data-cl-produto\s*=/gi)?.length ?? 0
  const reconhecidas = html.match(RE_PRECO)?.length ?? 0
  return Math.max(todas - reconhecidas, 0)
}

/** Troca os preços marcados pelos de agora (produto ausente do mapa fica como está). */
export function atualizarPrecosNoHtml(html: string, agora: Map<string, { preco: number; de: number | null }>): string {
  return html.replace(RE_PRECO, (inteiro, _atributos: string, id: string) => {
    const atual = agora.get(id)
    return atual ? htmlDoPreco({ id, preco: atual.preco, de: atual.de }) : inteiro
  })
}

export const UTM_EMAIL = 'utm_source=email&utm_medium=email'

/** Link da loja com a marcação do e-mail (e, quando há, o nome da campanha). */
export function comUtm(url: string, campanha?: string | null): string {
  if (/[?&]utm_source=/i.test(url)) return url
  // A marcação vai antes da âncora (#…): depois dela o navegador não manda para o site.
  const [semAncora, ...ancora] = url.split('#')
  const sep = semAncora.includes('?') ? '&' : '?'
  const nome = campanha ? `&utm_campaign=${encodeURIComponent(slugDaCampanha(campanha))}` : ''
  return `${semAncora}${sep}${UTM_EMAIL}${nome}${ancora.length ? `#${ancora.join('#')}` : ''}`
}

/** "Lançamento das Sours de dezembro!" → "lancamento-das-sours-de-dezembro". */
export function slugDaCampanha(nome: string): string {
  return (
    nome
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'campanha'
  )
}

/** Na campanha: os links do e-mail (utm_source=email sem utm_campaign) ganham o nome dela. */
export function comUtmCampanha(html: string, campanha: string): string {
  const slug = encodeURIComponent(slugDaCampanha(campanha))
  // O "&" do link pode estar puro ou como "&amp;" (o parâmetro vem depois de ";"): segue o que o link usa.
  return html.replace(/(href="[^"]*?[?&;]utm_source=email[^"#]*?)(#[^"]*)?"/gi, (inteiro, base: string, ancora: string | undefined) =>
    /[?&;]utm_campaign=/i.test(base) ? inteiro : `${base}${base.includes('&amp;') ? '&amp;' : '&'}utm_campaign=${slug}${ancora ?? ''}"`,
  )
}

/**
 * O HTML sem o que a campanha muda sozinha (preços, links antigos da loja, utm_campaign): serve para
 * saber se o LAYOUT mudou depois que o rascunho foi salvo, sem acusar a atualização de preço.
 */
export function htmlComparavel(html: string): string {
  return corrigirLinksDaLoja(html)
    .replace(/(?:&amp;|&|\?)utm_campaign=[^"&#]*/gi, '')
    .replace(RE_PRECO, (_inteiro, _atributos: string, id: string) => `<span data-cl-produto="${id}"></span>`)
}

/**
 * O e-mail tem este link (inteiro)? Confere onde o endereço termina: "/produto/ipa" não pode
 * "achar" "/produto/ipa-dupla" (handle antigo com o mesmo começo).
 */
export function temLink(html: string | null | undefined, url: string): boolean {
  if (!html) return false
  const escapado = url.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`${escapado}(?=["'?#/&]|$)`).test(html)
}

/** Situação de um produto do e-mail comparado com a loja agora. */
export type ConferidoNaLoja = {
  id: string
  titulo: string | null
  precoNoEmail: number | null
  deNoEmail: number | null
  /**
   * null = não está mais à venda na loja (apagado, arquivado ou fora da loja online).
   * `linkNoEmail` = o link de agora do produto (o handle pode mudar na Shopify) está no e-mail.
   */
  agora: { preco: number; de: number | null; disponivel: boolean; url: string; linkNoEmail: boolean } | null
}

export type SituacaoDoProduto = 'ok' | 'preco_mudou' | 'esgotado' | 'fora_da_loja' | 'link_mudou'

const mesmoValor = (a: number | null, b: number | null) => (a === null || b === null ? a === b : Math.abs(a - b) < 0.005)

/** Preço do e-mail bate com o de agora? (o "de" só conta quando é promoção de verdade) */
export function situacaoDoProduto(p: ConferidoNaLoja): SituacaoDoProduto {
  if (!p.agora) return 'fora_da_loja'
  if (!p.agora.linkNoEmail) return 'link_mudou'
  const deAgora = p.agora.de !== null && p.agora.de > p.agora.preco ? p.agora.de : null
  if (!mesmoValor(p.precoNoEmail, p.agora.preco) || !mesmoValor(p.deNoEmail, deAgora)) return 'preco_mudou'
  if (!p.agora.disponivel) return 'esgotado'
  return 'ok'
}
