/**
 * Vendas da campanha de e-mail — regras puras (sem imports: o teste roda no Node puro).
 *
 * Conta os pedidos da loja (Shopify) feitos por quem RECEBEU a campanha, em até
 * JANELA_CONVERSAO_DIAS dias depois da 1ª entrega, e diz quanto o e-mail pesou em cada pedido:
 *   • link    — a Shopify registrou a campanha no pedido (o cliente chegou à loja pelo link do e-mail);
 *   • clicou  — clicou no e-mail antes de comprar, mas o pedido não guardou a campanha;
 *   • abriu   — só abriu antes de comprar (abertura engana: o Apple Mail "abre" sozinho);
 *   • recebeu — recebeu e comprou, sem abrir nem clicar antes.
 * Quem teve o e-mail devolvido (bounce, suprimido, falhou) não recebeu: fica de fora.
 */

export const JANELA_CONVERSAO_DIAS = 7
const DIA_MS = 86_400_000
/**
 * O Resend confirma a entrega em segundos ou minutos. Passadas estas horas da 1ª entrega da
 * campanha sem o evento "entregue" para o cliente, ele provavelmente não recebeu: o pedido sai da
 * conta (e aparece à parte).
 */
export const PRAZO_CONFIRMAR_ENTREGA_H = 24

export type OrigemDaVenda = 'link' | 'clicou' | 'abriu' | 'recebeu'

/** Da mais forte para a mais fraca. */
export const ORIGENS_DA_VENDA: OrigemDaVenda[] = ['link', 'clicou', 'abriu', 'recebeu']

export const ROTULO_ORIGEM_VENDA: Record<OrigemDaVenda, string> = {
  link: 'Pelo link do e-mail',
  clicou: 'Clicou antes',
  abriu: 'Abriu antes',
  recebeu: 'Só recebeu',
}

/** Eventos que dizem que o e-mail NÃO chegou a quem estava na lista. */
const NAO_CHEGOU = new Set(['bounce', 'suprimido', 'falhou'])
/** Os tipos que a montagem usa (o resto é ignorado). */
export const EVENTOS_DAS_VENDAS = ['entregue', 'aberto', 'clicado', 'bounce', 'suprimido', 'falhou'] as const

const tempo = (iso: string) => new Date(iso).getTime()

// Quando o quadro aparece e de quando a quando conta ------------------------------------------

/**
 * Só campanha que saiu de verdade para clientes: tem Broadcast no Resend, não é de teste e está
 * enviando, enviada ou falhou depois de sair (prazo da conferência estourou com o Broadcast já
 * enviado). Quem diz se alguém já recebeu é a 1ª entrega (inicioDaJanela).
 */
export function campanhaTemVendas(c: { status: string; modo_teste: boolean | null; resend_broadcast_id: string | null }): boolean {
  if (c.modo_teste === true || !c.resend_broadcast_id) return false
  return c.status === 'enviando' || c.status === 'enviada' || c.status === 'falhou'
}

/**
 * Início da contagem: a 1ª entrega/envio registrado pelo Resend, ou a hora em que o Resend diz que
 * o Broadcast saiu — o que vier antes. Nunca a hora em que a campanha virou "enviando" (ela pode
 * esperar horas pela conferência de preço sem ninguém ter recebido). null = ninguém recebeu ainda.
 */
export function inicioDaJanela(primeiroEnvio: string | null | undefined, enviadaEm: string | null | undefined): string | null {
  return maisAntigo([primeiroEnvio, enviadaEm])
}

/** De quando a quando os pedidos contam: do início até JANELA_CONVERSAO_DIAS dias depois. */
export function janelaDaConversao(inicio: string, agora: number = Date.now()): { de: string; ate: string; aberta: boolean } {
  const de = tempo(inicio)
  const ate = de + JANELA_CONVERSAO_DIAS * DIA_MS
  return { de: new Date(de).toISOString(), ate: new Date(ate).toISOString(), aberta: agora < ate }
}

// UTM: o pedido veio pelo link? --------------------------------------------------------------------

/** UTM como a Shopify e o link guardam: sem %xx, sem espaços nas pontas, minúsculas. */
export function normalizarUtm(valor: string | null | undefined): string {
  if (!valor) return ''
  let texto = valor.replace(/\+/g, ' ')
  try {
    texto = decodeURIComponent(texto)
  } catch {
    // %xx quebrado: compara como veio.
  }
  return texto.trim().toLowerCase()
}

/**
 * Valores de utm_campaign que SAÍRAM nos links do e-mail (lidos do HTML congelado no envio: o nome
 * da campanha pode mudar depois e o slug de agora não bateria com o do pedido).
 */
export function campanhasNosLinks(html: string | null | undefined): string[] {
  const achadas = new Set<string>()
  for (const m of (html ?? '').matchAll(/[?&](?:amp;)?utm_campaign=([^&"'#\s<>]+)/gi)) {
    const valor = normalizarUtm(m[1])
    if (valor) achadas.add(valor)
  }
  return [...achadas]
}

/** Uma visita do resumo da jornada do pedido na Shopify (1ª ou última). null = sem UTM. */
export type UtmDaVisita = { source: string | null; campaign: string | null } | null

/**
 * O pedido veio pelo link deste e-mail: a 1ª ou a última visita guardou uma das campanhas dos
 * links, com origem "email" (ou sem origem). Outra origem com o mesmo nome (WhatsApp, Instagram)
 * não conta.
 */
export function pedidoVeioDoEmail(visitas: UtmDaVisita[], campanhasDoEmail: string[]): boolean {
  if (campanhasDoEmail.length === 0) return false
  return visitas.some((v) => {
    if (!v) return false
    const fonte = normalizarUtm(v.source)
    const campanha = normalizarUtm(v.campaign)
    return campanha !== '' && (fonte === '' || fonte === 'email') && campanhasDoEmail.includes(campanha)
  })
}

/**
 * Quanto o e-mail pesou no pedido. `veioDoEmail` = null quando não dá para saber pela Shopify (ela
 * não respondeu ou os links não levam a campanha): fica só com os cliques e as aberturas. Clique ou
 * abertura DEPOIS da compra não contam (na mesma hora, contam).
 */
export function origemDaVenda(p: {
  veioDoEmail: boolean | null
  primeiroCliqueEm: string | null
  primeiraAberturaEm: string | null
  compradoEm: string
}): OrigemDaVenda {
  if (p.veioDoEmail) return 'link'
  const compra = tempo(p.compradoEm)
  const antes = (em: string | null) => em !== null && tempo(em) <= compra
  if (antes(p.primeiroCliqueEm)) return 'clicou'
  if (antes(p.primeiraAberturaEm)) return 'abriu'
  return 'recebeu'
}

// Eventos ------------------------------------------------------------------------------------------

export type MarcosDoEmail = { entregue: string | null; aberto: string | null; clicado: string | null; naoChegou: boolean }

/**
 * Por e-mail: 1ª entrega, 1ª abertura, 1º clique (ISO) e se o e-mail NÃO chegou. Devolução só vale
 * sem nenhum sinal de que chegou (entregue, aberto ou clicado): um bounce atrasado ou um "falhou" de
 * outra tentativa não apaga quem abriu e comprou.
 */
export function marcosPorEmail(eventos: Array<{ email: string | null; tipo: string; ocorrido_em: string }>): Map<string, MarcosDoEmail> {
  const mapa = new Map<string, MarcosDoEmail>()
  for (const e of eventos) {
    if (!e.email) continue
    const atual = mapa.get(e.email) ?? { entregue: null, aberto: null, clicado: null, naoChegou: false }
    if (NAO_CHEGOU.has(e.tipo)) atual.naoChegou = true
    else if (e.tipo === 'entregue' || e.tipo === 'aberto' || e.tipo === 'clicado') atual[e.tipo] = maisAntigo([atual[e.tipo], e.ocorrido_em])
    mapa.set(e.email, atual)
  }
  for (const m of mapa.values()) if (m.entregue || m.aberto || m.clicado) m.naoChegou = false
  return mapa
}

/** O mais antigo de vários ISO (ou null). */
export function maisAntigo(datas: Array<string | null | undefined>): string | null {
  let menor: string | null = null
  for (const d of datas) {
    if (!d) continue
    if (menor === null || tempo(d) < tempo(menor)) menor = d
  }
  return menor
}

// Montagem -----------------------------------------------------------------------------------------

export type VendaDaCampanha = {
  pedidoId: string
  numero: string | null
  clienteId: string
  cliente: string | null
  compradoEm: string
  valor: number
  origem: OrigemDaVenda
  /** Recebeu: o Resend confirmou a entrega, ou o cliente abriu/clicou (o aviso de entrega pode se perder). */
  entregue: boolean
  cupons: string[]
  itens: Array<{ titulo: string; quantidade: number; doEmail: boolean }>
}

export type DadosDasVendas = {
  /** Pedidos válidos da janela (de qualquer cliente). */
  pedidos: Array<{ id: string; numero: string | null; clienteId: string; compradoEm: string; valor: number }>
  /** Quem estava na lista da campanha: cliente → e-mails. */
  emailsDoCliente: Map<string, string[]>
  /** Eventos (sem os de teste) dos e-mails dos compradores. */
  eventos: Array<{ email: string | null; tipo: string; ocorrido_em: string }>
  itens: Array<{ compraId: string; titulo: string; quantidade: number; produtoId: string | null }>
  nomes: Map<string, string>
  produtosDoEmail: string[]
  campanhasDoEmail: string[]
  /** Origem e cupons por pedido, da Shopify. null = a Shopify não respondeu. */
  origens: Map<string, { visitas: UtmDaVisita[]; cupons: string[] }> | null
}

/** Os pedidos de quem recebeu, com a origem de cada um (mais novos primeiro). */
export function montarVendas(d: DadosDasVendas): VendaDaCampanha[] {
  const marcos = marcosPorEmail(d.eventos)
  const produtosDoEmail = new Set(d.produtosDoEmail)
  const mediuPeloLink = d.origens !== null && d.campanhasDoEmail.length > 0
  const itensPorPedido = new Map<string, VendaDaCampanha['itens']>()
  for (const i of d.itens) {
    const lista = itensPorPedido.get(i.compraId) ?? []
    lista.push({ titulo: i.titulo, quantidade: i.quantidade, doEmail: Boolean(i.produtoId && produtosDoEmail.has(i.produtoId)) })
    itensPorPedido.set(i.compraId, lista)
  }

  const vendas: VendaDaCampanha[] = []
  for (const p of d.pedidos) {
    const emails = d.emailsDoCliente.get(p.clienteId) ?? []
    // Não estava na lista, ou todos os e-mails dele voltaram: não recebeu.
    if (!emails.some((e) => !marcos.get(e)?.naoChegou)) continue
    const doCliente = emails.map((e) => marcos.get(e))
    const naLoja = d.origens?.get(p.id)
    vendas.push({
      pedidoId: p.id,
      numero: p.numero,
      clienteId: p.clienteId,
      cliente: d.nomes.get(p.clienteId) ?? null,
      compradoEm: p.compradoEm,
      valor: Number.isFinite(p.valor) ? p.valor : 0,
      origem: origemDaVenda({
        veioDoEmail: mediuPeloLink ? pedidoVeioDoEmail(naLoja?.visitas ?? [], d.campanhasDoEmail) : null,
        primeiroCliqueEm: maisAntigo(doCliente.map((m) => m?.clicado)),
        primeiraAberturaEm: maisAntigo(doCliente.map((m) => m?.aberto)),
        compradoEm: p.compradoEm,
      }),
      entregue: doCliente.some((m) => Boolean(m?.entregue || m?.aberto || m?.clicado)),
      cupons: naLoja?.cupons ?? [],
      itens: itensPorPedido.get(p.id) ?? [],
    })
  }
  return vendas.sort((a, b) => tempo(b.compradoEm) - tempo(a.compradoEm))
}

/**
 * Pedidos que contam × pedidos de quem não teve a entrega confirmada. Até PRAZO_CONFIRMAR_ENTREGA_H
 * depois do início, todos contam (a confirmação pode estar chegando); depois, só os confirmados.
 */
export function separarSemEntrega<T extends { entregue: boolean }>(
  vendas: T[],
  inicio: string,
  agora: number = Date.now(),
): { contam: T[]; semEntrega: T[]; confirmarAte: string } {
  const limite = tempo(inicio) + PRAZO_CONFIRMAR_ENTREGA_H * 3_600_000
  const confirmarAte = new Date(limite).toISOString()
  if (agora < limite) return { contam: vendas, semEntrega: [], confirmarAte }
  return { contam: vendas.filter((v) => v.entregue), semEntrega: vendas.filter((v) => !v.entregue), confirmarAte }
}

// Resumo -------------------------------------------------------------------------------------------

export type ResumoDasVendas = {
  receita: number
  pedidos: number
  compradores: number
  /** Compradores com a entrega confirmada (numerador da conversão: o denominador são os entregues). */
  compradoresEntregues: number
  receitaPeloLink: number
  pedidosPeloLink: number
  porOrigem: Record<OrigemDaVenda, { pedidos: number; receita: number }>
}

const centavos = (valor: number) => Math.round(valor * 100) / 100

export function resumoDasVendas(vendas: Array<{ valor: number; clienteId: string; origem: OrigemDaVenda; entregue: boolean }>): ResumoDasVendas {
  const porOrigem = Object.fromEntries(ORIGENS_DA_VENDA.map((o) => [o, { pedidos: 0, receita: 0 }])) as ResumoDasVendas['porOrigem']
  let receita = 0
  for (const v of vendas) {
    const valor = Number.isFinite(v.valor) ? v.valor : 0
    receita += valor
    porOrigem[v.origem].pedidos++
    porOrigem[v.origem].receita += valor
  }
  for (const o of ORIGENS_DA_VENDA) porOrigem[o].receita = centavos(porOrigem[o].receita)
  return {
    receita: centavos(receita),
    pedidos: vendas.length,
    compradores: new Set(vendas.map((v) => v.clienteId)).size,
    compradoresEntregues: new Set(vendas.filter((v) => v.entregue).map((v) => v.clienteId)).size,
    receitaPeloLink: porOrigem.link.receita,
    pedidosPeloLink: porOrigem.link.pedidos,
    porOrigem,
  }
}
