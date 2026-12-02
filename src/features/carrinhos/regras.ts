/**
 * Carrinho abandonado — regras puras (sem banco, sem rede e sem imports): o que chega da Shopify
 * vira o registro do CRM, o texto das mensagens, o HTML do e-mail e o link que devolve o cliente
 * ao checkout. Usadas pelo servidor, pelas telas (prévia) e por `npm run test:carrinhos`.
 */

// ---------------------------------------------------------------------------------------------
// Tipos
// ---------------------------------------------------------------------------------------------

/** Item como o CRM guarda em carrinhos.itens. */
export type ItemDoCarrinho = {
  titulo: string
  variante: string | null
  quantidade: number
  /** Preço de uma unidade. */
  preco: number
  /** Total da linha (já com desconto do item, quando a Shopify informa). */
  total: number
  produto_id: string | null
  variante_id: string | null
  sku: string | null
  /** Conferido o estoque: a loja tem menos do que o cliente separou (só o que resta é oferecido). */
  restam?: number
}

/** Entrada de registrar_carrinho() no banco. */
export type RegistroCarrinho = {
  shopify_checkout_id: string
  token: string | null
  cart_token: string | null
  nome: string | null
  link: string | null
  email: string | null
  telefone: string | null
  nome_cliente: string | null
  shopify_customer_id: string | null
  aceita_marketing: boolean | null
  cidade: string | null
  uf: string | null
  itens: ItemDoCarrinho[]
  /** produto_id → URL da foto (só a leitura traz; o webhook não). */
  imagens: Record<string, string>
  quantidade_itens: number
  subtotal: number
  total: number
  cupons: string[]
  criado_em: string | null
  atualizado_em: string | null
  concluido_em: string | null
  origem: 'webhook' | 'leitura'
}

/** Entrada de registrar_pedido_carrinho() no banco. */
export type RegistroPedido = {
  pedido_id: string
  numero: string | null
  criado_em: string | null
  valor: number | null
  checkout_token: string | null
  cart_token: string | null
  shopify_customer_id: string | null
  email: string | null
  telefone: string | null
  cancelado: boolean
  teste: boolean
  origem: 'webhook' | 'leitura'
}

export type CanalDoCarrinho = 'whatsapp' | 'email'

// ---------------------------------------------------------------------------------------------
// Leitura segura do que vem de fora
// ---------------------------------------------------------------------------------------------

type Objeto = Record<string, unknown>
const objeto = (v: unknown): Objeto | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Objeto) : null)
const lista = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
/**
 * Tira o que o banco (jsonb/text) recusa: o caractere nulo e metade solta de um par UTF-16 (um
 * emoji cortado ao meio). Um checkout com isso travaria a gravação e a leitura dos seguintes.
 */
export function limparTexto(t: string): string {
  return t.replace(/\u0000/g, '').replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '')
}
const texto = (v: unknown, max = 300): string | null => {
  const t = limparTexto(typeof v === 'string' ? v : typeof v === 'number' && Number.isFinite(v) ? String(v) : '').trim()
  return t ? limparTexto(t.slice(0, max)).trim() || null : null
}
/** Valor em reais dentro do que numeric(12, 2) aceita. */
const numero = (v: unknown): number => {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN
  return Number.isFinite(n) ? Math.round(Math.max(-9_999_999_999.99, Math.min(9_999_999_999.99, n)) * 100) / 100 : 0
}
/** Quantidade positiva (com teto: um número absurdo estouraria a coluna integer). */
const inteiro = (v: unknown, padrao = 1): number => {
  const n = Math.trunc(Number(v))
  return Number.isFinite(n) && n > 0 ? Math.min(n, 100_000) : padrao
}
/** Link do checkout: só https (vai para <a href> na tela e para o redirecionamento do link curto). */
const linkSeguro = (v: unknown): string | null => {
  const t = texto(v, 2000)
  if (!t) return null
  try {
    return new URL(t).protocol === 'https:' ? t : null
  } catch {
    return null
  }
}
const data = (v: unknown): string | null => {
  const t = texto(v, 40)
  if (!t) return null
  const ms = Date.parse(t)
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null
}
/** "gid://shopify/AbandonedCheckout/123" → "123" (ou o próprio número). */
export function idNumerico(v: unknown): string | null {
  const t = texto(v, 120)
  if (!t) return null
  const achado = t.match(/(\d+)(?:\?.*)?$/)
  return achado ? achado[1] : null
}
const nomeCompleto = (primeiro: unknown, ultimo: unknown): string | null => [texto(primeiro, 80), texto(ultimo, 80)].filter(Boolean).join(' ') || null

/** O trecho /checkouts/ac/<cart_token>/recover do link de recuperação é o cart_token do checkout. */
export function cartTokenDoLink(link: string | null | undefined): string | null {
  const achado = (link ?? '').match(/\/checkouts\/ac\/([^/?#]+)\//)
  return achado ? achado[1] : null
}

// ---------------------------------------------------------------------------------------------
// Shopify → CRM
// ---------------------------------------------------------------------------------------------

/**
 * Corpo dos webhooks checkouts/create e checkouts/update. O telefone quase nunca vem em `phone`:
 * o cliente o deixa no endereço de entrega. Sem id → null.
 */
export function carrinhoDoWebhook(corpo: unknown): RegistroCarrinho | null {
  const c = objeto(corpo)
  if (!c) return null
  const link = linkSeguro(c.abandoned_checkout_url)
  const cartToken = texto(c.cart_token, 100) ?? cartTokenDoLink(link)
  const token = texto(c.token, 100)
  // Na API atual o aviso não traz o id do checkout: a chave provisória é o cart_token (o banco
  // troca pelo id de verdade quando a conferência traz o mesmo checkout).
  const id = idNumerico(c.id) ?? (cartToken ? `ct:${cartToken}` : token ? `tk:${token}` : null)
  if (!id) return null
  const cliente = objeto(c.customer)
  const entrega = objeto(c.shipping_address)
  const cobranca = objeto(c.billing_address)
  const padrao = objeto(cliente?.default_address)

  const itens: ItemDoCarrinho[] = lista(c.line_items)
    .map((bruto) => {
      const i = objeto(bruto)
      const titulo = texto(i?.title, 300) ?? texto(i?.presentment_title, 300)
      if (!i || !titulo) return null
      const quantidade = inteiro(i.quantity)
      const preco = numero(i.price)
      return {
        titulo,
        variante: texto(i.variant_title, 200),
        quantidade,
        preco,
        total: i.line_price === undefined || i.line_price === null ? Math.round(preco * quantidade * 100) / 100 : numero(i.line_price),
        produto_id: idNumerico(i.product_id),
        variante_id: idNumerico(i.variant_id),
        sku: texto(i.sku, 80),
      }
    })
    .filter((i): i is ItemDoCarrinho => i !== null)

  return {
    shopify_checkout_id: id,
    token,
    cart_token: cartToken,
    nome: texto(c.name, 60),
    link,
    email: texto(c.email, 320) ?? texto(cliente?.email, 320),
    telefone: texto(c.phone, 40) ?? texto(entrega?.phone, 40) ?? texto(cobranca?.phone, 40) ?? texto(cliente?.phone, 40) ?? texto(padrao?.phone, 40),
    nome_cliente:
      nomeCompleto(entrega?.first_name, entrega?.last_name) ?? nomeCompleto(cliente?.first_name, cliente?.last_name) ?? nomeCompleto(cobranca?.first_name, cobranca?.last_name),
    shopify_customer_id: idNumerico(cliente?.id),
    aceita_marketing: typeof c.buyer_accepts_marketing === 'boolean' ? c.buyer_accepts_marketing : null,
    cidade: texto(entrega?.city, 120) ?? texto(cobranca?.city, 120),
    uf: texto(entrega?.province_code, 10) ?? texto(cobranca?.province_code, 10),
    itens,
    imagens: {},
    quantidade_itens: itens.reduce((soma, i) => soma + i.quantidade, 0),
    subtotal: numero(c.subtotal_price),
    total: numero(c.total_price),
    cupons: lista(c.discount_codes)
      .map((d) => texto(objeto(d)?.code, 60))
      .filter((d): d is string => Boolean(d)),
    criado_em: data(c.created_at),
    atualizado_em: data(c.updated_at),
    concluido_em: data(c.completed_at),
    origem: 'webhook',
  }
}

/** Campos pedidos na leitura de conferência (Admin GraphQL, abandonedCheckouts). */
export const CAMPOS_DO_CARRINHO = `
  id name createdAt updatedAt completedAt abandonedCheckoutUrl discountCodes
  totalPriceSet { shopMoney { amount } }
  subtotalPriceSet { shopMoney { amount } }
  customer { legacyResourceId firstName lastName defaultEmailAddress { emailAddress marketingState } defaultPhoneNumber { phoneNumber } }
  shippingAddress { firstName lastName phone city provinceCode }
  billingAddress { firstName lastName phone city provinceCode }
  lineItems(first: 50) { nodes {
    title variantTitle quantity sku
    image { url(transform: { maxWidth: 240, maxHeight: 240 }) }
    originalUnitPriceSet { shopMoney { amount } }
    discountedTotalPriceSet { shopMoney { amount } }
    product { legacyResourceId }
    variant { legacyResourceId }
  } }`

const valorDoConjunto = (v: unknown): number => numero(objeto(objeto(v)?.shopMoney)?.amount)

/** Um nó de abandonedCheckouts (CAMPOS_DO_CARRINHO). Sem id → null. */
export function carrinhoDaLeitura(no: unknown): RegistroCarrinho | null {
  const c = objeto(no)
  const id = idNumerico(c?.id)
  if (!c || !id) return null
  const cliente = objeto(c.customer)
  const emailDoCliente = objeto(cliente?.defaultEmailAddress)
  const entrega = objeto(c.shippingAddress)
  const cobranca = objeto(c.billingAddress)
  const link = linkSeguro(c.abandonedCheckoutUrl)

  const imagens: Record<string, string> = {}
  const itens: ItemDoCarrinho[] = lista(objeto(c.lineItems)?.nodes)
    .map((bruto) => {
      const i = objeto(bruto)
      const titulo = texto(i?.title, 300)
      if (!i || !titulo) return null
      const quantidade = inteiro(i.quantity)
      const preco = valorDoConjunto(i.originalUnitPriceSet)
      const produtoId = idNumerico(objeto(i.product)?.legacyResourceId)
      const imagem = texto(objeto(i.image)?.url, 2000)
      if (produtoId && imagem?.startsWith('https://')) imagens[produtoId] = imagem
      return {
        titulo,
        variante: texto(i.variantTitle, 200),
        quantidade,
        preco,
        total: i.discountedTotalPriceSet ? valorDoConjunto(i.discountedTotalPriceSet) : Math.round(preco * quantidade * 100) / 100,
        produto_id: produtoId,
        variante_id: idNumerico(objeto(i.variant)?.legacyResourceId),
        sku: texto(i.sku, 80),
      }
    })
    .filter((i): i is ItemDoCarrinho => i !== null)

  return {
    shopify_checkout_id: id,
    token: null,
    cart_token: cartTokenDoLink(link),
    nome: texto(c.name, 60),
    link,
    email: texto(emailDoCliente?.emailAddress, 320),
    telefone: texto(entrega?.phone, 40) ?? texto(objeto(cliente?.defaultPhoneNumber)?.phoneNumber, 40) ?? texto(cobranca?.phone, 40),
    nome_cliente:
      nomeCompleto(entrega?.firstName, entrega?.lastName) ?? nomeCompleto(cliente?.firstName, cliente?.lastName) ?? nomeCompleto(cobranca?.firstName, cobranca?.lastName),
    shopify_customer_id: idNumerico(cliente?.legacyResourceId),
    // A leitura só sabe do aceite quando o cliente está inscrito; "não" fica com o que o webhook disse.
    aceita_marketing: texto(emailDoCliente?.marketingState, 40)?.toUpperCase() === 'SUBSCRIBED' ? true : null,
    cidade: texto(entrega?.city, 120) ?? texto(cobranca?.city, 120),
    uf: texto(entrega?.provinceCode, 10) ?? texto(cobranca?.provinceCode, 10),
    itens,
    imagens,
    quantidade_itens: itens.reduce((soma, i) => soma + i.quantidade, 0),
    subtotal: valorDoConjunto(c.subtotalPriceSet),
    total: valorDoConjunto(c.totalPriceSet),
    cupons: lista(c.discountCodes)
      .map((d) => texto(d, 60))
      .filter((d): d is string => Boolean(d)),
    criado_em: data(c.createdAt),
    atualizado_em: data(c.updatedAt),
    concluido_em: data(c.completedAt),
    origem: 'leitura',
  }
}

/** Corpo do webhook orders/create. Sem id → null. */
export function pedidoDoWebhook(corpo: unknown): RegistroPedido | null {
  const p = objeto(corpo)
  const id = idNumerico(p?.id)
  if (!p || !id) return null
  const cliente = objeto(p.customer)
  const entrega = objeto(p.shipping_address)
  return {
    pedido_id: id,
    numero: texto(p.name, 40),
    criado_em: data(p.created_at),
    valor: p.total_price === undefined || p.total_price === null ? null : numero(p.total_price),
    checkout_token: texto(p.checkout_token, 100),
    cart_token: texto(p.cart_token, 100),
    shopify_customer_id: idNumerico(cliente?.id),
    email: texto(p.email, 320) ?? texto(p.contact_email, 320) ?? texto(cliente?.email, 320),
    telefone: texto(p.phone, 40) ?? texto(entrega?.phone, 40) ?? texto(cliente?.phone, 40),
    cancelado: Boolean(texto(p.cancelled_at, 40)),
    teste: p.test === true,
    origem: 'webhook',
  }
}

/** Campos pedidos na leitura dos pedidos (Admin GraphQL, orders). */
export const CAMPOS_DO_PEDIDO = `
  legacyResourceId name createdAt cancelledAt test checkoutToken cartToken email phone
  totalPriceSet { shopMoney { amount } }
  customer { legacyResourceId defaultPhoneNumber { phoneNumber } }
  shippingAddress { phone }`

/** Um nó de orders (CAMPOS_DO_PEDIDO). Sem id → null. */
export function pedidoDaLeitura(no: unknown): RegistroPedido | null {
  const p = objeto(no)
  const id = idNumerico(p?.legacyResourceId)
  if (!p || !id) return null
  const cliente = objeto(p.customer)
  return {
    pedido_id: id,
    numero: texto(p.name, 40),
    criado_em: data(p.createdAt),
    valor: p.totalPriceSet ? valorDoConjunto(p.totalPriceSet) : null,
    checkout_token: texto(p.checkoutToken, 100),
    cart_token: texto(p.cartToken, 100),
    shopify_customer_id: idNumerico(cliente?.legacyResourceId),
    email: texto(p.email, 320),
    telefone: texto(p.phone, 40) ?? texto(objeto(p.shippingAddress)?.phone, 40) ?? texto(objeto(cliente?.defaultPhoneNumber)?.phoneNumber, 40),
    cancelado: Boolean(texto(p.cancelledAt, 40)),
    teste: p.test === true,
    origem: 'leitura',
  }
}

/** carrinhos.itens (jsonb) → lista segura para a tela e para as mensagens. */
export function lerItens(bruto: unknown): ItemDoCarrinho[] {
  return lista(bruto)
    .map((b) => {
      const i = objeto(b)
      const titulo = texto(i?.titulo, 300)
      if (!i || !titulo) return null
      return {
        titulo,
        variante: texto(i.variante, 200),
        quantidade: inteiro(i.quantidade),
        preco: numero(i.preco),
        total: numero(i.total),
        produto_id: texto(i.produto_id, 40),
        variante_id: texto(i.variante_id, 40),
        sku: texto(i.sku, 80),
      }
    })
    .filter((i): i is ItemDoCarrinho => i !== null)
}

/** carrinhos.imagens (jsonb) → só URLs https. */
export function lerImagens(bruto: unknown): Record<string, string> {
  const saida: Record<string, string> = {}
  for (const [chave, valor] of Object.entries(objeto(bruto) ?? {})) {
    if (typeof valor === 'string' && valor.startsWith('https://')) saida[chave] = valor
  }
  return saida
}

// ---------------------------------------------------------------------------------------------
// Textos
// ---------------------------------------------------------------------------------------------

export function brl(valor: number | string | null | undefined): string {
  const n = Number(valor)
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number.isFinite(n) ? n : 0).replace(/ /g, ' ')
}

/** "JACQUELINE de souza" → "Jacqueline" (o checkout vem como o cliente digitou). */
export function primeiroNomeDoCliente(nome: string | null | undefined): string | null {
  const primeiro = (nome ?? '').trim().split(/\s+/)[0] ?? ''
  if (!/\p{L}{2,}/u.test(primeiro)) return null
  return primeiro.charAt(0).toLocaleUpperCase('pt-BR') + primeiro.slice(1).toLocaleLowerCase('pt-BR')
}

/** "2× IPA 473ml, 1× Stout" — para listas de uma linha. */
export function resumoDosItens(itens: ItemDoCarrinho[], maximo = 3): string {
  if (itens.length === 0) return 'Carrinho sem itens'
  const partes = itens.slice(0, maximo).map((i) => `${i.quantidade}× ${i.titulo}`)
  const resto = itens.length - maximo
  return partes.join(', ') + (resto > 0 ? ` e mais ${resto}` : '')
}

/** Lista para o WhatsApp: uma linha por item, no máximo 8 ("restam N" quando a loja tem menos). */
export function linhasDosItens(itens: ItemDoCarrinho[], maximo = 8): string {
  const linhas = itens
    .slice(0, maximo)
    .map((i) => `• ${i.quantidade}× ${i.titulo}${i.variante ? ` (${i.variante})` : ''}${i.restam !== undefined ? ` — ${i.restam === 1 ? 'resta 1' : `restam ${i.restam}`}` : ''}`)
  const resto = itens.length - maximo
  if (resto > 0) linhas.push(`• e mais ${resto} ${resto === 1 ? 'item' : 'itens'}`)
  return linhas.join('\n')
}

/** 30 → "30 min"; 90 → "1 h 30 min"; 1440 → "1 dia"; 4320 → "3 dias". */
export function tempoDeEspera(minutos: number): string {
  const m = Math.max(0, Math.round(minutos))
  if (m < 60) return `${m} min`
  if (m < 1440) {
    const horas = Math.floor(m / 60)
    const resto = m % 60
    return resto ? `${horas} h ${resto} min` : `${horas} h`
  }
  const dias = Math.floor(m / 1440)
  const horas = Math.round((m % 1440) / 60)
  return `${dias} ${dias === 1 ? 'dia' : 'dias'}${horas ? ` e ${horas} h` : ''}`
}

export const VARIAVEIS_DO_CARRINHO = [
  { chave: '{nome}', rotulo: 'Primeiro nome do cliente' },
  { chave: '{itens}', rotulo: 'Lista do que ficou no carrinho' },
  { chave: '{total}', rotulo: 'Valor do carrinho' },
  { chave: '{link}', rotulo: 'Link que abre o carrinho pronto' },
  { chave: '{cupom}', rotulo: 'Cupom da rotina' },
] as const

export type DadosDaMensagem = {
  nome: string | null | undefined
  /** O que a mensagem oferece (com o estoque conferido: só o que ainda tem). */
  itens: ItemDoCarrinho[]
  total: number | string
  link: string
  cupom?: string | null
  /** O que esgotou desde o carrinho: nunca é oferecido; vira um aviso com outras opções. */
  esgotados?: ItemDoCarrinho[]
}

/**
 * Troca as variáveis do texto. Sem nome, "Oi, {nome}!" vira "Oi!" (nunca "Oi, !"); linhas que
 * ficam vazias somem (ex.: a linha do cupom numa rotina sem cupom). Com itens esgotados, o aviso
 * entra logo depois da lista ({itens}) ou, se o texto não tem a lista, no fim — menos no e-mail
 * (itensEmLinha), que mostra o aviso no próprio HTML.
 */
export function montarMensagem(modelo: string, dados: DadosDaMensagem, opcoes: { itensEmLinha?: boolean } = {}): string {
  const nome = primeiroNomeDoCliente(dados.nome)
  // Sempre função no replace: um "$" no nome ou no título do produto não pode virar padrão.
  const comNome = nome ? modelo.replace(/\{nome\}/g, () => nome) : modelo.replace(/(?:[ \t]*,)?[ \t]*\{nome\}/g, '')
  const esgotados = dados.esgotados ?? []
  const aviso = !opcoes.itensEmLinha && esgotados.length > 0 && dados.itens.length > 0 ? avisoDeEsgotados(esgotados) : ''
  const lista = opcoes.itensEmLinha ? resumoDosItens(dados.itens, 6) : linhasDosItens(dados.itens)
  const itens = aviso ? `${lista}\n\n${aviso}` : lista
  const total = brl(dados.total)
  const cupom = (dados.cupom ?? '').trim()
  const comAviso = aviso && !/\{itens\}/.test(comNome) ? `${comNome}\n\n${aviso}` : comNome
  const pronto = comAviso
    .replace(/\{itens\}/g, () => itens)
    .replace(/\{esgotados\}/g, () => linhasDosItens(esgotados))
    .replace(/\{total\}/g, () => total)
    .replace(/\{link\}/g, () => dados.link)
    .replace(/\{cupom\}/g, () => cupom)
    .replace(/^[ \t,]+/, '')
    .replace(/[ \t]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  return pronto.charAt(0).toLocaleUpperCase('pt-BR') + pronto.slice(1)
}

/** O texto usa {cupom} mas a rotina não tem cupom (sairia um buraco na frase). */
export function faltaCupom(mensagem: string, cupom: string | null | undefined): boolean {
  return /\{cupom\}/.test(mensagem) && !(cupom ?? '').trim()
}

/** Variáveis escritas errado ({Nome}, {links}…): o cliente veria as chaves. */
export function variaveisDesconhecidas(...textos: Array<string | null | undefined>): string[] {
  const conhecidas = new Set<string>(VARIAVEIS_DO_CARRINHO.map((v) => v.chave))
  const achadas = new Set<string>()
  for (const t of textos) for (const m of (t ?? '').matchAll(/\{[^{}\s]{1,30}\}/g)) if (!conhecidas.has(m[0])) achadas.add(m[0])
  return [...achadas]
}

export const MODELOS = {
  whatsapp: 'Oi, {nome}! Aqui é do Cerveja Lenta 🍺\n\nVi que você separou umas cervejas e não finalizou a compra:\n{itens}\n\nSeu carrinho continua guardado. É só tocar no link para terminar:\n{link}\n\nSe ficou alguma dúvida (frete, prazo, pagamento), é só responder por aqui.',
  whatsappComCupom:
    'Oi, {nome}! Suas cervejas continuam separadas no Cerveja Lenta 🍺\n\nPara ajudar a fechar, o cupom *{cupom}* já entra aplicado por este link:\n{link}\n\nQualquer dúvida, é só responder por aqui.',
  emailAssunto: 'Suas cervejas estão esperando 🍺',
  emailTitulo: 'Você deixou cervejas no carrinho',
  emailMensagem: 'Oi, {nome}! Você separou estas cervejas e não finalizou a compra. Seu carrinho continua guardado: é só clicar no botão para terminar de onde parou.',
  emailBotao: 'Finalizar minha compra',
  // Tudo do carrinho esgotou: no lugar do lembrete, o aviso com outras opções (sem link de carrinho).
  emailEsgotadoAssunto: 'Esgotou, mas temos outras opções para você 🍺',
  emailEsgotadoTitulo: 'Esgotou, mas temos outras opções',
  emailEsgotadoMensagem:
    'Oi, {nome}! As cervejas que você separou na nossa loja esgotaram desde então — desculpa! Mas sempre chegam rótulos novos e parecidos: dá uma olhada nas novidades pelo botão abaixo ou responda este e-mail que a gente indica as melhores do momento.',
  emailEsgotadoBotao: 'Ver outras opções',
} as const

// ---------------------------------------------------------------------------------------------
// Estoque: a mensagem nunca oferece o que esgotou
// ---------------------------------------------------------------------------------------------

/** Estoque de uma variante na Shopify. quantidade nula = a loja não controla o estoque dela. */
export type EstoqueDaVariante = { disponivel: boolean; quantidade: number | null }

/**
 * Nó ProductVariant da Shopify → estoque. Só está disponível o que a Shopify vende agora
 * (availableForSale), com o produto ativo e — se a loja controla o estoque — com quantidade
 * acima de zero: estoque zerado ou negativo nunca é oferecido, mesmo com a venda sem estoque
 * liberada. Nó nulo (variante apagada) = esgotado.
 */
export function estoqueDoNo(no: unknown): EstoqueDaVariante {
  const n = objeto(no)
  if (!n) return { disponivel: false, quantidade: 0 }
  const status = texto(objeto(n.product)?.status, 20)
  const controlado = objeto(n.inventoryItem)?.tracked !== false
  const qtd = typeof n.inventoryQuantity === 'number' && Number.isFinite(n.inventoryQuantity) ? Math.trunc(n.inventoryQuantity) : null
  const quantidade = controlado ? qtd : null
  const disponivel = n.availableForSale === true && (status === null || status === 'ACTIVE') && (quantidade === null || quantidade > 0)
  return { disponivel, quantidade: disponivel ? quantidade : 0 }
}

/** Como o carrinho está no estoque agora: o que ainda dá para comprar e o que esgotou. */
export type EstoqueDoCarrinho = { disponiveis: ItemDoCarrinho[]; esgotados: ItemDoCarrinho[] }

/**
 * Separa os itens pelo estoque (chave = id numérico da variante). Variante que a consulta não
 * trouxe conta como esgotada; item sem variante (raro: item avulso) não tem como ser conferido e
 * segue oferecido. Quando a loja tem menos do que o cliente separou, o item leva `restam`.
 */
export function separarPorEstoque(itens: ItemDoCarrinho[], estoque: Record<string, EstoqueDaVariante>): EstoqueDoCarrinho {
  const disponiveis: ItemDoCarrinho[] = []
  const esgotados: ItemDoCarrinho[] = []
  for (const item of itens) {
    const id = idNumerico(item.variante_id)
    if (!id) {
      disponiveis.push(item)
      continue
    }
    const e = estoque[id]
    if (!e?.disponivel) {
      esgotados.push(item)
      continue
    }
    disponiveis.push(e.quantidade !== null && e.quantidade < item.quantidade ? { ...item, restam: e.quantidade } : item)
  }
  return { disponiveis, esgotados }
}

/** Ids numéricos das variantes do carrinho (para consultar o estoque). */
export function variantesDoCarrinho(itens: ItemDoCarrinho[]): string[] {
  return [...new Set(itens.map((i) => idNumerico(i.variante_id)).filter((id): id is string => Boolean(id)))]
}

/** Valor do que ainda dá para comprar (o que resta de cada item, pelo preço da unidade). */
export function totalDoQueTem(itens: ItemDoCarrinho[]): number {
  const soma = itens.reduce((t, i) => t + (i.restam !== undefined ? i.preco * i.restam : i.total), 0)
  return Math.round(soma * 100) / 100
}

/** Nomes para uma frase: "A", "A e B", "A, B e mais 2 itens". */
function listaDeNomes(itens: ItemDoCarrinho[], maximo = 3): string {
  const nomes = itens.slice(0, maximo).map((i) => i.titulo)
  const resto = itens.length - nomes.length
  if (resto > 0) return `${nomes.join(', ')} e mais ${resto} ${resto === 1 ? 'item' : 'itens'}`
  return nomes.length > 1 ? `${nomes.slice(0, -1).join(', ')} e ${nomes.at(-1)}` : (nomes[0] ?? '')
}

/** O aviso do que esgotou, com o convite para outras opções (o cliente responde e a equipe indica). */
export function avisoDeEsgotados(esgotados: ItemDoCarrinho[]): string {
  const verbo = esgotados.length === 1 ? 'esgotou' : 'esgotaram'
  return `Só um aviso: ${listaDeNomes(esgotados)} ${verbo} desde então, mas temos outras opções parecidas — é só responder que a gente indica.`
}

/** A loja (sem carrinho para abrir), com a origem marcada. */
export function linkDaLoja(urlDaLoja: string, canal: CanalDoCarrinho): string {
  try {
    const url = new URL(urlDaLoja)
    url.searchParams.set('utm_source', 'prometheus')
    url.searchParams.set('utm_medium', canal)
    url.searchParams.set('utm_campaign', 'carrinho-abandonado')
    return url.toString()
  } catch {
    return urlDaLoja
  }
}

/** WhatsApp quando tudo do carrinho esgotou: avisa, oferece outras opções e leva à loja. */
export function modeloDoWhatsappEsgotado(quantos: number, cupom: string | null | undefined): string {
  const abertura = quantos === 1 ? 'A cerveja que você separou na nossa loja esgotou desde então' : 'As cervejas que você separou na nossa loja esgotaram desde então'
  return (
    `Oi, {nome}! Aqui é do Cerveja Lenta 🍺\n\n${abertura} — desculpa!\n{esgotados}\n\n` +
    'Mas sempre chegam rótulos novos e parecidos. Dá uma olhada nas novidades:\n{link}' +
    ((cupom ?? '').trim() ? '\n\nO cupom *{cupom}* continua valendo: é só usar no fechamento da compra.' : '') +
    '\n\nSe quiser, é só responder por aqui que a gente indica as melhores do momento.'
  )
}

export type DadosParaEnvio = {
  nome: string | null | undefined
  /** Todos os itens do carrinho, como estão guardados. */
  itens: ItemDoCarrinho[]
  /** Total do carrinho na Shopify. */
  total: number | string
  /** Link curto do carrinho (/c/<código>). */
  link: string
  cupom?: string | null
  /** Estoque conferido agora. Sem ele (prévia, teste da rotina), o carrinho vai como está. */
  estoque?: EstoqueDoCarrinho | null
  urlDaLoja: string
}

/**
 * Texto do WhatsApp conferido com o estoque: oferece só o que tem (total recalculado) e avisa o
 * que esgotou. Se tudo esgotou, a mensagem que fala do carrinho ({itens}, {link} ou {total}) dá
 * lugar ao aviso com outras opções — um texto livre da equipe, sem nada disso, sai como foi escrito.
 */
export function whatsappComEstoque(modelo: string, d: DadosParaEnvio): { texto: string; tudoEsgotado: boolean } {
  const e = d.estoque
  if (!e) return { texto: montarMensagem(modelo, { nome: d.nome, itens: d.itens, total: d.total, link: d.link, cupom: d.cupom }), tudoEsgotado: false }
  if (e.disponiveis.length === 0 && e.esgotados.length > 0) {
    const usaCarrinho = /\{(itens|link|total)\}/.test(modelo)
    const texto = montarMensagem(usaCarrinho ? modeloDoWhatsappEsgotado(e.esgotados.length, d.cupom) : modelo, {
      nome: d.nome,
      itens: [],
      esgotados: e.esgotados,
      total: 0,
      link: linkDaLoja(d.urlDaLoja, 'whatsapp'),
      cupom: d.cupom,
    })
    return { texto, tudoEsgotado: true }
  }
  const mudou = e.esgotados.length > 0 || e.disponiveis.some((i) => i.restam !== undefined)
  return {
    texto: montarMensagem(modelo, { nome: d.nome, itens: e.disponiveis, esgotados: e.esgotados, total: mudou ? totalDoQueTem(e.disponiveis) : d.total, link: d.link, cupom: d.cupom }),
    tudoEsgotado: false,
  }
}

/** O que o e-mail usa depois de conferir o estoque (mesmas regras do WhatsApp). */
export type EmailComEstoque = {
  conteudo: { mensagem: string; assunto?: string | null; titulo?: string | null; textoBotao?: string | null; cupom?: string | null }
  link: string
  itens: ItemDoCarrinho[]
  esgotados: ItemDoCarrinho[]
  total: number | string
  tudoEsgotado: boolean
}

export function emailComEstoque(conteudo: EmailComEstoque['conteudo'], d: DadosParaEnvio): EmailComEstoque {
  const e = d.estoque
  if (!e) return { conteudo, link: d.link, itens: d.itens, esgotados: [], total: d.total, tudoEsgotado: false }
  if (e.disponiveis.length === 0 && e.esgotados.length > 0) {
    return {
      conteudo: { mensagem: MODELOS.emailEsgotadoMensagem, assunto: MODELOS.emailEsgotadoAssunto, titulo: MODELOS.emailEsgotadoTitulo, textoBotao: MODELOS.emailEsgotadoBotao, cupom: conteudo.cupom },
      link: linkDaLoja(d.urlDaLoja, 'email'),
      itens: [],
      esgotados: e.esgotados,
      total: 0,
      tudoEsgotado: true,
    }
  }
  const mudou = e.esgotados.length > 0 || e.disponiveis.some((i) => i.restam !== undefined)
  return { conteudo, link: d.link, itens: e.disponiveis, esgotados: e.esgotados, total: mudou ? totalDoQueTem(e.disponiveis) : d.total, tudoEsgotado: false }
}

// ---------------------------------------------------------------------------------------------
// Link de recuperação
// ---------------------------------------------------------------------------------------------

/** Link curto do CRM que conta o clique e leva ao checkout: {base}/c/{código}. */
export function linkCurto(base: string, codigo: string): string {
  return `${base.replace(/\/+$/, '')}/c/${codigo}`
}

/**
 * Para onde o link curto leva: o link de recuperação da Shopify, com o cupom da rotina já
 * aplicado (?discount=) e a origem marcada (utm). Só aceita https — nada de redirecionar para
 * outro esquema se o dado vier estragado.
 */
export function destinoDoLink(
  link: string | null | undefined,
  opcoes: { cupom?: string | null; canal?: CanalDoCarrinho | null; hosts?: string[] } = {},
): string | null {
  let url: URL
  try {
    url = new URL((link ?? '').trim())
  } catch {
    return null
  }
  if (url.protocol !== 'https:' || url.username || url.password) return null
  // Só leva para a loja (o checkout da Shopify ou o domínio da loja), nunca para outro site.
  if (opcoes.hosts && !opcoes.hosts.some((h) => url.hostname === h || url.hostname.endsWith(`.${h}`))) return null
  const cupom = (opcoes.cupom ?? '').trim()
  if (cupom && /^[A-Za-z0-9_-]{2,40}$/.test(cupom)) url.searchParams.set('discount', cupom)
  if (!url.searchParams.has('utm_source')) {
    url.searchParams.set('utm_source', 'prometheus')
    url.searchParams.set('utm_medium', opcoes.canal === 'email' ? 'email' : 'whatsapp')
    url.searchParams.set('utm_campaign', 'carrinho-abandonado')
  }
  return url.toString()
}

/**
 * Quem pede o link é um robô (prévia do link no WhatsApp, leitor de e-mail, buscador)? Robô é
 * levado ao destino mas não conta como clique do cliente.
 */
export function ehRobo(userAgent: string | null | undefined): boolean {
  const ua = (userAgent ?? '').trim()
  if (!ua || !/mozilla/i.test(ua)) return true
  return /bot\b|bot\/|crawl|spider|preview|scanner|facebookexternalhit|headless|lighthouse|monitor|python|curl|wget/i.test(ua)
}

// ---------------------------------------------------------------------------------------------
// E-mail
// ---------------------------------------------------------------------------------------------

export function escaparHtml(t: string): string {
  return t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')
}

export type MarcaDoEmail = {
  logo: string
  urlDaLoja: string
  cores: { verde: string; dourado: string; creme: string; branco: string; texto: string; textoSuave: string }
}

export type DadosDoEmail = {
  titulo: string
  /** Parágrafo já com as variáveis trocadas (texto puro). */
  mensagem: string
  textoBotao: string
  link: string
  itens: ItemDoCarrinho[]
  imagens: Record<string, string>
  total: number | string
  cupom?: string | null
  /** Esgotou desde o carrinho: aparece apagado, como "Esgotou", e nunca entra no total. */
  esgotados?: ItemDoCarrinho[]
}

/**
 * HTML do e-mail do carrinho (tabelas e estilo embutido, como e-mail pede). Tudo que vem do
 * cliente ou da equipe entra escapado. Leva as variáveis do módulo de e-mail
 * ({{rodape_empresa}} e {{link_descadastro}}): quem envia é o mesmo transacional das rotinas,
 * com o link de descadastro assinado e os cabeçalhos List-Unsubscribe.
 */
export function htmlDoEmailDoCarrinho(dados: DadosDoEmail, marca: MarcaDoEmail): string {
  const { verde, dourado, creme, branco, texto: corTexto, textoSuave } = marca.cores
  const fonte = 'Helvetica, Arial, sans-serif'
  const link = escaparHtml(dados.link)
  const paragrafos = dados.mensagem
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `<p style="margin:0 0 14px;font-family:${fonte};font-size:16px;line-height:26px;color:${corTexto}">${escaparHtml(p).replace(/\n/g, '<br>')}</p>`)
    .join('')

  const esgotados = dados.esgotados ?? []
  // Sem nada para comprar: o e-mail é o aviso de que esgotou (o botão leva à loja, não ao carrinho).
  const tudoEsgotado = dados.itens.length === 0 && esgotados.length > 0
  const parcial = esgotados.length > 0 || dados.itens.some((i) => i.restam !== undefined)
  const fotoDo = (i: ItemDoCarrinho, apagada: boolean) => {
    const imagem = i.produto_id ? dados.imagens[i.produto_id] : undefined
    const estilo = `display:block;width:64px;height:64px;border-radius:8px;object-fit:contain;background:${creme}${apagada ? ';opacity:0.45' : ''}`
    return imagem ? `<img src="${escaparHtml(imagem)}" width="64" height="64" alt="" style="${estilo}">` : `<div style="width:64px;height:64px;border-radius:8px;background:${creme}"></div>`
  }
  const celulaNome = (i: ItemDoCarrinho, cor: string, detalhe: string) =>
    `<td valign="top" style="padding:10px 12px;border-bottom:1px solid ${creme};font-family:${fonte};font-size:15px;line-height:22px;color:${cor}">` +
    `${escaparHtml(i.titulo)}${i.variante ? `<br><span style="color:${textoSuave};font-size:13px">${escaparHtml(i.variante)}</span>` : ''}` +
    `<br><span style="color:${textoSuave};font-size:13px">${detalhe}</span></td>`
  const visiveis = dados.itens.slice(0, 12)
  const linhas =
    visiveis
      .map((i) => {
        const quantos = i.restam ?? i.quantidade
        const detalhe = i.restam !== undefined ? `${quantos} × ${brl(i.preco)} · você separou ${i.quantidade}, restam ${i.restam}` : `${quantos} × ${brl(i.preco)}`
        return (
          `<tr>` +
          `<td width="64" valign="top" style="padding:10px 0;border-bottom:1px solid ${creme}">${fotoDo(i, false)}</td>` +
          celulaNome(i, corTexto, detalhe) +
          `<td valign="top" align="right" style="padding:10px 0;border-bottom:1px solid ${creme};font-family:${fonte};font-size:15px;line-height:22px;color:${corTexto};white-space:nowrap">${brl(i.restam !== undefined ? i.preco * i.restam : i.total)}</td>` +
          `</tr>`
        )
      })
      .join('') +
    esgotados
      .slice(0, Math.max(0, 12 - visiveis.length))
      .map(
        (i) =>
          `<tr>` +
          `<td width="64" valign="top" style="padding:10px 0;border-bottom:1px solid ${creme}">${fotoDo(i, true)}</td>` +
          celulaNome(i, textoSuave, `Você separou ${i.quantidade}`) +
          `<td valign="top" align="right" style="padding:10px 0;border-bottom:1px solid ${creme};font-family:${fonte};font-size:13px;line-height:22px;font-weight:700;color:${textoSuave};white-space:nowrap;text-transform:uppercase">Esgotou</td>` +
          `</tr>`,
      )
      .join('')
  const resto = dados.itens.length + esgotados.length - Math.min(12, dados.itens.length + esgotados.length)
  const avisoParcial =
    esgotados.length > 0 && !tudoEsgotado
      ? `<tr><td colspan="3" style="padding:14px 0 0;font-family:${fonte};font-size:14px;line-height:21px;color:${corTexto}">` +
        `${esgotados.length === 1 ? 'Uma cerveja esgotou' : 'Algumas cervejas esgotaram'} desde então e ficou de fora. Quer outras opções parecidas? É só responder este e-mail que a gente indica.</td></tr>`
      : ''
  const cupom = (dados.cupom ?? '').trim()

  return (
    `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escaparHtml(dados.titulo)}</title></head>` +
    `<body style="margin:0;padding:0;background:${creme}">` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${creme}"><tr><td align="center" style="padding:0 12px">` +
    `<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px">` +
    // Cabeçalho
    `<tr><td align="center" style="background:${verde};border-bottom:4px solid ${dourado};padding:24px 0 20px">` +
    `<a href="${escaparHtml(marca.urlDaLoja)}"><img src="${escaparHtml(marca.logo)}" width="112" alt="Cerveja Lenta" style="display:block;border:0;width:112px;height:auto"></a></td></tr>` +
    // Texto
    `<tr><td style="background:${branco};padding:32px 28px 8px">` +
    `<h1 style="margin:0 0 14px;font-family:${fonte};font-size:24px;line-height:32px;font-weight:700;color:${verde}">${escaparHtml(dados.titulo)}</h1>` +
    paragrafos +
    `</td></tr>` +
    // Itens
    `<tr><td style="background:${branco};padding:4px 28px 0">` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${linhas}` +
    (resto > 0 ? `<tr><td colspan="3" style="padding:10px 0;font-family:${fonte};font-size:13px;color:${textoSuave}">e mais ${resto} ${resto === 1 ? 'item' : 'itens'}</td></tr>` : '') +
    (tudoEsgotado
      ? ''
      : `<tr><td colspan="2" style="padding:14px 12px 0 0;font-family:${fonte};font-size:15px;font-weight:700;color:${corTexto}">${parcial ? 'Total do que ainda tem' : 'Total do carrinho'}</td>` +
        `<td align="right" style="padding:14px 0 0;font-family:${fonte};font-size:17px;font-weight:700;color:${verde};white-space:nowrap">${brl(dados.total)}</td></tr>`) +
    avisoParcial +
    `</table></td></tr>` +
    // Cupom
    (cupom
      ? `<tr><td style="background:${branco};padding:20px 28px 0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>` +
        `<td align="center" style="border:2px dashed ${dourado};border-radius:8px;padding:14px 12px;font-family:${fonte};font-size:15px;line-height:22px;color:${corTexto}">` +
        `Use o cupom <strong style="font-size:17px;letter-spacing:1px;color:${verde}">${escaparHtml(cupom)}</strong><br>` +
        `<span style="font-size:13px;color:${textoSuave}">${tudoEsgotado ? 'É só usar no fechamento da compra.' : 'Pelo botão abaixo ele já entra aplicado.'}</span></td></tr></table></td></tr>`
      : '') +
    // Botão
    `<tr><td align="center" style="background:${branco};padding:26px 28px 12px">` +
    `<a href="${link}" style="display:inline-block;background:${verde};color:${branco};font-family:${fonte};font-size:16px;font-weight:700;text-decoration:none;border-radius:6px;padding:15px 34px">${escaparHtml(dados.textoBotao)}</a>` +
    `</td></tr>` +
    `<tr><td align="center" style="background:${branco};padding:0 28px 34px;font-family:${fonte};font-size:13px;line-height:20px;color:${textoSuave}">` +
    `${tudoEsgotado ? 'O botão abre a nossa loja.' : parcial ? 'O botão abre o seu carrinho com o que ainda tem.' : 'O botão abre o seu carrinho do jeito que você deixou.'} Dúvidas? É só responder este e-mail.</td></tr>` +
    // Rodapé (mesmo do layout base do e-mail marketing)
    `<tr><td align="center" style="background:${verde};padding:28px 24px 32px;font-family:${fonte};font-size:12px;line-height:18px;color:${creme}">` +
    `<a href="${escaparHtml(marca.urlDaLoja)}"><img src="${escaparHtml(marca.logo)}" width="64" alt="Cerveja Lenta" style="display:block;border:0;width:64px;height:auto;margin:0 auto 14px"></a>` +
    `<p style="margin:0 0 10px">{{rodape_empresa}}</p>` +
    `<p style="margin:0 0 10px">Você recebeu este e-mail porque começou uma compra na <a href="${escaparHtml(marca.urlDaLoja)}" style="color:${dourado};text-decoration:underline">nossa loja</a>.</p>` +
    `<p style="margin:0 0 16px"><a href="{{link_descadastro}}" style="color:${dourado};text-decoration:underline">Não quero mais receber e-mails</a></p>` +
    `<p style="margin:0;font-weight:700;color:${dourado}">Beba com moderação.</p>` +
    `<p style="margin:4px 0 0">Venda proibida para menores de 18 anos.</p>` +
    `</td></tr>` +
    `</table></td></tr></table></body></html>`
  )
}

// ---------------------------------------------------------------------------------------------
// Régua na tela
// ---------------------------------------------------------------------------------------------

export type RotinaDaRegua = { id: string; nome: string; canal: CanalDoCarrinho; espera_minutos: number; ligada: boolean; valor_minimo: number | null; publico: string }

/**
 * Próximo lembrete automático de um carrinho em aberto: a rotina ligada, ainda não usada neste
 * carrinho, que vence primeiro e para a qual ele tem o contato. null = nada mais a sair.
 * (É só a previsão da tela; quem decide de verdade é reservar_envios_carrinho no banco.)
 */
export function proximoLembrete(
  carrinho: { atividade_em: string; total: number; email: string | null; whatsapp: string | null; whatsapp_invalido: boolean },
  rotinas: RotinaDaRegua[],
  rotinasUsadas: Array<string | null>,
  agora: Date = new Date(),
): { rotina: RotinaDaRegua; quando: Date } | null {
  const usadas = new Set(rotinasUsadas.filter(Boolean))
  const temWhatsapp = Boolean(carrinho.whatsapp) && !carrinho.whatsapp_invalido
  const base = Date.parse(carrinho.atividade_em)
  if (!Number.isFinite(base)) return null
  const candidatas = rotinas
    .filter((r) => r.ligada && !usadas.has(r.id))
    .filter((r) => (r.canal === 'whatsapp' ? temWhatsapp : Boolean(carrinho.email) && !(r.publico === 'sem_whatsapp' && temWhatsapp)))
    .filter((r) => r.valor_minimo === null || carrinho.total >= r.valor_minimo)
    .map((r) => ({ rotina: r, quando: new Date(base + r.espera_minutos * 60_000) }))
    // Vencida há mais de 18 h não sai mais (mesma regra do banco).
    .filter((c) => agora.getTime() - c.quando.getTime() < 18 * 3_600_000)
    .sort((a, b) => a.quando.getTime() - b.quando.getTime())
  return candidatas[0] ?? null
}

/** Dentro do horário de silêncio? (horas "HH:MM[:SS]" de Brasília; início = fim → sem silêncio) */
export function emSilencio(inicio: string, fim: string, agora: Date = new Date()): boolean {
  const minutos = (h: string) => {
    const [hh, mm] = h.split(':').map(Number)
    return (hh || 0) * 60 + (mm || 0)
  }
  const partes = new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(agora)
  const hora = Number(partes.find((p) => p.type === 'hour')?.value ?? 0) % 24
  const minuto = Number(partes.find((p) => p.type === 'minute')?.value ?? 0)
  const atual = hora * 60 + minuto
  const i = minutos(inicio)
  const f = minutos(fim)
  if (i === f) return false
  return i < f ? atual >= i && atual < f : atual >= i || atual < f
}

// ---------------------------------------------------------------------------------------------
// Aba E-mails: o que saiu (como saiu) e o que vai sair
// ---------------------------------------------------------------------------------------------

/**
 * O e-mail guardado, pronto para a equipe VER na tela: igual ao que o cliente recebeu, mas com
 * os links desativados (um clique da equipe não pode contar como clique do cliente nem
 * descadastrá-lo) e sem nada que rode código.
 */
export function htmlParaVer(html: string): string {
  const limpo = html
    .replace(/<script\b[\s\S]*?<\/script\s*>/gi, '')
    .replace(/<(iframe|object|embed|form)\b[\s\S]*?(<\/\1\s*>|\/?>)/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(<a\b[^>]*?)\shref\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '$1 href="#"')
    .replace(/(<a\b[^>]*?)\starget\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '$1')
  const estilo = '<style>a{pointer-events:none!important;cursor:default!important}</style>'
  return /<\/head>/i.test(limpo) ? limpo.replace(/<\/head>/i, `${estilo}</head>`) : `${estilo}${limpo}`
}

/** Hora "HH:MM[:SS]" → minutos do dia. */
const minutosDoDia = (h: string) => {
  const [hh, mm] = h.split(':').map(Number)
  return (hh || 0) * 60 + (mm || 0)
}

/**
 * Quando a rodada manda de verdade um lembrete que vence em `vence`: na hora, ou — se cair no
 * horário de silêncio (Brasília) — quando o silêncio acaba. (Brasília não tem horário de verão.)
 */
export function quandoSai(vence: Date, silencio: { inicio: string; fim: string }): { quando: Date; depoisDoSilencio: boolean } {
  if (!emSilencio(silencio.inicio, silencio.fim, vence)) return { quando: vence, depoisDoSilencio: false }
  const fim = minutosDoDia(silencio.fim)
  // O dia (em Brasília) em que o silêncio acaba: hoje, se ainda é madrugada; senão, amanhã.
  const emBrasilia = new Date(vence.getTime() - 3 * 3_600_000)
  const minutoAgora = emBrasilia.getUTCHours() * 60 + emBrasilia.getUTCMinutes()
  const dia = new Date(Date.UTC(emBrasilia.getUTCFullYear(), emBrasilia.getUTCMonth(), emBrasilia.getUTCDate() + (minutoAgora >= fim ? 1 : 0)))
  return { quando: new Date(dia.getTime() + fim * 60_000 + 3 * 3_600_000), depoisDoSilencio: true }
}

export type CarrinhoParaPrevisao = {
  id: string
  nome_cliente: string | null
  email: string | null
  whatsapp: string | null
  whatsapp_invalido: boolean
  atividade_em: string
  total: number
  status: string
  esgotado_avisado_em: string | null
}
export type RotinaParaPrevisao = RotinaDaRegua & { ligada_em: string | null }
export type ConfigParaPrevisao = {
  automacoes_ligadas: boolean
  automacoes_ligadas_em: string | null
  modo_teste: boolean
  modo_teste_alterado_em: string | null
  emails_teste: string[]
  validade_dias: number
  silencio_inicio: string
  silencio_fim: string
}
export type EmailPrevisto = { carrinhoId: string; nome: string | null; para: string; rotinaId: string; rotina: string; quando: string; depoisDoSilencio: boolean }

/**
 * Os e-mails que a régua ainda vai mandar, com a hora prevista — as mesmas regras de
 * reservar_envios_carrinho no banco: chave geral ligada, modo de teste (só os contatos de
 * teste), rotina ligada e ainda não usada no carrinho, quem recebe, valor mínimo, "não solta
 * represa" (só o que vence depois de ligar), antes da validade do carrinho, no máximo 18 h de
 * atraso e o horário de silêncio. É previsão: o banco decide na hora (e o estoque é conferido).
 */
export function emailsPrevistos(
  carrinhos: CarrinhoParaPrevisao[],
  rotinas: RotinaParaPrevisao[],
  usadas: Record<string, string[]>,
  config: ConfigParaPrevisao,
  agora: Date = new Date(),
): EmailPrevisto[] {
  if (!config.automacoes_ligadas) return []
  const ms = (iso: string | null) => (iso ? Date.parse(iso) : Number.NEGATIVE_INFINITY)
  const saida: EmailPrevisto[] = []
  for (const c of carrinhos) {
    if (c.status !== 'aberto' || !c.email || c.esgotado_avisado_em) continue
    if (config.modo_teste && !config.emails_teste.includes(c.email)) continue
    const atividade = Date.parse(c.atividade_em)
    if (!Number.isFinite(atividade)) continue
    const temWhatsapp = Boolean(c.whatsapp) && !c.whatsapp_invalido
    const jaUsadas = new Set(usadas[c.id] ?? [])
    for (const r of rotinas) {
      if (r.canal !== 'email' || !r.ligada || jaUsadas.has(r.id)) continue
      if (r.publico === 'sem_whatsapp' && temWhatsapp) continue
      if (r.valor_minimo !== null && c.total < r.valor_minimo) continue
      const vence = atividade + r.espera_minutos * 60_000
      const liberado = Math.max(ms(r.ligada_em), ms(config.automacoes_ligadas_em), config.modo_teste ? Number.NEGATIVE_INFINITY : ms(config.modo_teste_alterado_em))
      if (vence < liberado) continue
      if (vence >= atividade + config.validade_dias * 24 * 3_600_000) continue
      if (agora.getTime() - vence >= 18 * 3_600_000) continue
      const { quando, depoisDoSilencio } = quandoSai(new Date(Math.max(vence, agora.getTime())), { inicio: config.silencio_inicio, fim: config.silencio_fim })
      saida.push({ carrinhoId: c.id, nome: c.nome_cliente, para: c.email, rotinaId: r.id, rotina: r.nome, quando: quando.toISOString(), depoisDoSilencio })
    }
  }
  return saida.sort((a, b) => a.quando.localeCompare(b.quando))
}
