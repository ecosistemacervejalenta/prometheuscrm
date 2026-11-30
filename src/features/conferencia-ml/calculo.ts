/**
 * Conferência de vendas do Mercado Livre — as contas, sem rede nem banco (testável:
 * npm run test:conferencia, com respostas reais da API).
 *
 * Duas etapas:
 *   1. apurarVenda  → o lado do Mercado Livre: quanto vendeu, tarifas, frete e quanto o ML paga.
 *   2. fecharVenda  → o lado da loja: custo da Olist, imposto, custo extra e o resultado.
 *
 * Fontes (conferidas com vendas reais em 2026-11-29):
 *   • Pedido (/orders): itens, preço, SKU e a tarifa por unidade (sale_fee).
 *   • Pagamento no Mercado Pago (/v1/payments): o líquido (net_received_amount) e cada cobrança
 *     (charges_details): ml_sale_fee, mp_processing_fee, mp_financing_1x_fee e o frete (shp_*).
 *   • Envio (/shipments/{id}/costs): o frete que a loja paga (senders[0].cost).
 *   • Pagamentos do envio (/shipments/{id}/payments): em carrinho, o frete que o comprador paga
 *     entra num pagamento à parte, ligado ao envio (não aos pedidos).
 *
 * O FRETE DA LOJA É SEMPRE O CUSTO DO ENVIO. O Mercado Livre o cobra de dois jeitos: dentro do
 * pagamento da venda (cobrança shp_*, depois da postagem) ou debitado da conta à parte — comum
 * em carrinhos e quando o dinheiro já foi liberado; nesse caso o líquido do pagamento continua
 * "cheio" para sempre. Conferido no faturamento do Mercado Livre (2026-11-29): nos dois jeitos o
 * valor cobrado é exatamente o custo do envio. Por isso a conta tira o frete devido que não
 * apareceu dentro do pagamento, antes e depois da postagem. No Flex a entrega é da loja: o
 * Mercado Livre não cobra frete (o "custo" que o envio informa não é debitado).
 */

// ---------------------------------------------------------------------------------------------
// Respostas das APIs (só os campos usados)

export type PedidoMl = {
  id: number
  pack_id?: number | null
  status?: string | null
  date_created?: string | null
  date_closed?: string | null
  last_updated?: string | null
  date_last_updated?: string | null
  buyer?: { id?: number | null; nickname?: string | null } | null
  shipping?: { id?: number | null } | null
  tags?: string[] | null
  order_items?: Array<{
    item?: { id?: string | null; title?: string | null; seller_sku?: string | null; seller_custom_field?: string | null } | null
    quantity?: number | null
    unit_price?: number | null
    sale_fee?: number | null
    listing_type_id?: string | null
  }> | null
  payments?: Array<{
    id: number
    status?: string | null
    status_detail?: string | null
    transaction_amount?: number | null
    total_paid_amount?: number | null
    shipping_cost?: number | null
  }> | null
}

export type PagamentoMp = {
  id: number
  status?: string | null
  status_detail?: string | null
  transaction_amount?: number | null
  shipping_amount?: number | null
  transaction_amount_refunded?: number | null
  transaction_details?: { net_received_amount?: number | null; total_paid_amount?: number | null } | null
  charges_details?: Array<{
    name?: string | null
    type?: string | null
    accounts?: { from?: string | null; to?: string | null } | null
    amounts?: { original?: number | null; refunded?: number | null } | null
  }> | null
  money_release_date?: string | null
  money_release_status?: string | null
}

export type CustosDoEnvioMl = { senders?: Array<{ cost?: number | null }> | null; receiver?: { cost?: number | null } | null }

export type EnvioMl = {
  id?: number | null
  status?: string | null
  /** Detalhe do status: em "not_delivered", damaged / lost / stolen / returned... */
  substatus?: string | null
  last_updated?: string | null
  logistic?: { type?: string | null } | null
  logistic_type?: string | null
}

// ---------------------------------------------------------------------------------------------
// Resultado das contas (os mesmos nomes das colunas de ml_vendas / ml_venda_itens)

export type StatusVenda = 'paga' | 'pendente' | 'cancelada'
export type SituacaoVenda = 'lucro' | 'prejuizo' | 'sem_custo' | 'pendente' | 'cancelada'
export type OrigemCusto = 'preco_custo' | 'custo_medio' | 'kit'

/** Uma cobrança (ou crédito) do Mercado Pago num pagamento da venda. */
export type Cobranca = { pagamento: number; nome: string; tipo: string; valor: number; credito: boolean }

export type ItemApurado = {
  pedido_id: number
  linha: number
  item_id: string | null
  titulo: string
  sku: string | null
  tipo_anuncio: string | null
  quantidade: number
  preco_unitario: number
  valor: number
  tarifa: number
  cancelado: boolean
}

export type VendaApurada = {
  id: number
  pack_id: number | null
  pedidos: number[]
  vendida_em: string
  comprador: string | null
  status: StatusVenda
  unidades: number
  valor_produtos: number
  frete_comprador: number
  pago_comprador: number
  tarifas: number
  frete_total: number
  frete_loja: number
  frete_descontado: boolean
  outros_ajustes: number
  reembolsado: number
  liquido_ml: number
  liquido: number
  liberacao_em: string | null
  liberado: boolean
  valores_finais: boolean
  logistica: string | null
  envio_id: number | null
  envio_status: string | null
  cobrancas: Cobranca[]
  revisar: string | null
  atualizada_ml_em: string | null
  itens: ItemApurado[]
}

export type ItemConferido = ItemApurado & {
  frete: number
  outros: number
  imposto: number
  custo_extra: number
  olist_id: number | null
  custo_unitario: number | null
  custo_origem: OrigemCusto | null
  custo: number | null
  resultado: number | null
}

export type VendaConferida = Omit<VendaApurada, 'itens'> & {
  custo_produtos: number | null
  itens_sem_custo: number
  imposto: number
  custo_extra: number
  resultado: number | null
  margem: number | null
  situacao: SituacaoVenda
  itens_com_prejuizo: number
  busca: string
  itens: ItemConferido[]
}

export type ParametrosDaConferencia = {
  /** Imposto sobre o valor dos produtos, em % (0 = não entra). */
  impostoPercentual: number
  /** Custo fixo por venda — embalagem, etiqueta (0 = não entra). */
  custoExtraVenda: number
  /** Custo da entrega nas vendas Flex, em que o entregador é por conta da loja (0 = não entra). */
  custoFlex: number
}

// ---------------------------------------------------------------------------------------------
// Utilidades

/** Arredonda em centavos sem o erro do ponto flutuante (1.005 → 1.01; −4.805 → −4.81). */
export function centavos(valor: number): number {
  const absoluto = Math.round(Math.abs(valor) * 100 + 1e-7) / 100
  return valor < 0 && absoluto > 0 ? -absoluto : absoluto
}

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : Number(v) || 0)
/** Menos que meio centavo é zero (ruído de soma). */
const ZERO = 0.005
/** Logística em que a entrega é feita pela própria loja (Mercado Envios Flex). */
export const LOGISTICA_FLEX = 'self_service'

const PEDIDO_CANCELADO = new Set(['cancelled', 'invalid'])

/** O dinheiro deste pagamento fica (ou vai ficar) com a loja? */
function pagamentoVale(p: Pick<PagamentoMp, 'status' | 'status_detail'>): boolean {
  if (p.status === 'approved') return true
  // Reembolso ao comprador coberto pelo Mercado Livre (Compra Garantida): a loja não devolve.
  return p.status === 'refunded' && p.status_detail === 'bpp_covered'
}

/** Divide `total` entre as partes na proporção dos pesos; a última parte leva a sobra dos centavos. */
export function ratear(total: number, pesos: number[]): number[] {
  if (pesos.length === 0) return []
  const soma = pesos.reduce((s, p) => s + p, 0)
  const partes: number[] = []
  let usado = 0
  pesos.forEach((peso, i) => {
    if (i === pesos.length - 1) return partes.push(centavos(total - usado))
    const parte = centavos(soma > 0 ? (total * peso) / soma : total / pesos.length)
    usado += parte
    partes.push(parte)
  })
  return partes
}

/**
 * Última mexida no pedido (ISO, UTC). O Mercado Livre informa dois campos; a busca por
 * "atualizados desde" usa o mais recente deles.
 */
export function ultimaAtualizacao(pedido: Pick<PedidoMl, 'last_updated' | 'date_last_updated'>): string | null {
  const datas = [pedido.last_updated, pedido.date_last_updated]
    .map((d) => (d ? Date.parse(d) : NaN))
    .filter((n) => Number.isFinite(n))
  return datas.length ? new Date(Math.max(...datas)).toISOString() : null
}

// ---------------------------------------------------------------------------------------------
// 1. O lado do Mercado Livre

/**
 * Apura uma venda (todos os pedidos do carrinho) com os pagamentos do Mercado Pago e o envio.
 * `pagamentos` precisa ter todo pagamento aprovado/reembolsado dos pedidos — sem ele a conta não
 * fecha, então a função acusa (quem chama tenta de novo depois).
 */
export function apurarVenda(entrada: {
  id: number
  pedidos: PedidoMl[]
  pagamentos: Map<number, PagamentoMp>
  /** Pagamentos ligados ao envio (frete pago pelo comprador num carrinho), já lidos no Mercado Pago. */
  pagamentosDoEnvio?: PagamentoMp[]
  custosDoEnvio: CustosDoEnvioMl | null
  envio: EnvioMl | null
}): VendaApurada {
  const pedidos = [...entrada.pedidos].sort((a, b) => a.id - b.id)
  if (pedidos.length === 0) throw new Error(`Venda ${entrada.id} sem pedidos.`)

  const cobrancas: Cobranca[] = []
  const itens: ItemApurado[] = []
  let valorProdutos = 0
  let freteComprador = 0
  let pagoComprador = 0
  let tarifas = 0
  let freteCobrado = 0
  let liquidoMl = 0
  let reembolsado = 0
  let liberacao: string | null = null
  let pagamentosValidos = 0
  let pagamentosLiberados = 0
  let comCobrancas = 0
  let aguardandoPagamento = false
  let reembolsoCoberto = false
  let tarifaDeCancelados = 0
  let freteDeCancelados = 0
  let tarifaPendente = 0

  for (const pedido of pedidos) {
    const cancelado = PEDIDO_CANCELADO.has(pedido.status ?? '')
    const validos: PagamentoMp[] = []
    let estornado = false
    for (const ref of pedido.payments ?? []) {
      const mp = entrada.pagamentos.get(ref.id)
      const status = mp?.status ?? ref.status
      // Recusado, cancelado ou ainda em análise: não é dinheiro da loja.
      if (status !== 'approved' && status !== 'refunded' && status !== 'charged_back') continue
      if (!mp) throw new Error(`Pagamento ${ref.id} do pedido ${pedido.id} não foi lido no Mercado Pago.`)
      if (pagamentoVale(mp)) validos.push(mp)
      else {
        estornado = true
        // Devolvido ao comprador: o que o Mercado Livre NÃO estornou de tarifa e frete é custo da loja.
        for (const c of mp.charges_details ?? []) {
          if (c.accounts?.from !== 'collector' || c.name === 'financing_fee') continue
          const sobra = centavos(num(c.amounts?.original) - num(c.amounts?.refunded))
          if (sobra < ZERO) continue
          cobrancas.push({ pagamento: mp.id, nome: c.name ?? 'cobranca', tipo: c.type ?? 'outro', valor: sobra, credito: false })
          if (c.type === 'shipping') freteDeCancelados += sobra
          else tarifaDeCancelados += sobra
        }
      }
    }
    // Pedido que vale para a conta: tem dinheiro da loja. (Cancelado com reembolso coberto pelo
    // Mercado Livre entra: a loja recebeu.) Devolvido ao comprador = cancelado, não "aguardando".
    const vale = validos.length > 0
    if (!vale && !cancelado && !estornado) aguardandoPagamento = true

    let tarifaDoPedido = 0
    let tarifaLancada = false
    let comCobrancasNoPedido = 0
    let pedidoLiberado = validos.length > 0
    for (const mp of validos) {
      if (mp.money_release_status !== 'released') pedidoLiberado = false
      pagamentosValidos++
      if (mp.status === 'refunded') reembolsoCoberto = true
      else reembolsado += num(mp.transaction_amount_refunded)
      if (mp.money_release_status === 'released') pagamentosLiberados++
      if (mp.money_release_date && (!liberacao || mp.money_release_date > liberacao)) liberacao = mp.money_release_date
      freteComprador += num(mp.shipping_amount)
      pagoComprador += num(mp.transaction_details?.total_paid_amount)
      liquidoMl += num(mp.transaction_details?.net_received_amount)

      const lista = mp.charges_details ?? []
      if (lista.length > 0) {
        comCobrancas++
        comCobrancasNoPedido++
      }
      let parcelamentoCobrado = 0
      let parcelamentoRepassado = 0
      for (const c of lista) {
        const valor = centavos(num(c.amounts?.original) - num(c.amounts?.refunded))
        if (Math.abs(valor) < ZERO) continue
        const nome = c.name ?? 'cobranca'
        const tipo = c.type ?? 'outro'
        const daLoja = c.accounts?.from === 'collector'
        const paraLoja = c.accounts?.to === 'collector'
        if (!daLoja && !paraLoja) continue
        cobrancas.push({ pagamento: mp.id, nome, tipo, valor, credito: paraLoja })
        if (paraLoja) {
          // Acréscimo do parcelamento pago pelo comprador: entra e sai (ver financing_fee).
          if (nome === 'financing_transfer') parcelamentoRepassado += valor
          continue
        }
        if (tipo === 'shipping') freteCobrado += valor
        else if (nome === 'financing_fee') parcelamentoCobrado += valor
        else if (tipo === 'fee') {
          tarifaDoPedido += valor
          tarifaLancada = true
        }
        // Imposto retido e outras cobranças ficam em "outros ajustes" (a diferença da conta).
      }
      // Parcelamento que o comprador não pagou fica por conta da loja: é tarifa.
      if (parcelamentoCobrado - parcelamentoRepassado > ZERO) tarifaDoPedido += parcelamentoCobrado - parcelamentoRepassado
    }

    const linhas = pedido.order_items ?? []
    const valores = linhas.map((l) => centavos(num(l.unit_price) * num(l.quantity)))
    const tarifaPeloPedido = linhas.reduce((s, l) => s + num(l.sale_fee) * num(l.quantity), 0)
    if (vale && !tarifaLancada && tarifaPeloPedido > ZERO && (!pedidoLiberado || comCobrancasNoPedido === 0)) {
      // O Mercado Pago lança a tarifa alguns segundos depois de aprovar o pagamento. Sem ela, vale
      // a tarifa informada no pedido — e, se o dinheiro ainda não foi liberado, o líquido que o
      // Mercado Pago informa ainda está sem esse desconto. (Dinheiro liberado com as cobranças
      // detalhadas e nenhuma tarifa: o Mercado Livre não cobrou tarifa neste pagamento.)
      tarifaDoPedido += tarifaPeloPedido
      if (!pedidoLiberado) tarifaPendente += tarifaPeloPedido
    }
    const tarifasDasLinhas = vale ? ratear(centavos(tarifaDoPedido), tarifaPeloPedido > 0 ? linhas.map((l) => num(l.sale_fee) * num(l.quantity)) : valores) : []
    if (vale) {
      tarifas += tarifaDoPedido
      valorProdutos += valores.reduce((s, v) => s + v, 0)
    }
    linhas.forEach((l, i) => {
      itens.push({
        pedido_id: pedido.id,
        linha: i,
        item_id: l.item?.id ?? null,
        titulo: (l.item?.title ?? '').trim() || 'Produto',
        sku: String(l.item?.seller_sku ?? l.item?.seller_custom_field ?? '').trim() || null,
        tipo_anuncio: l.listing_type_id ?? null,
        quantidade: Math.max(1, Math.round(num(l.quantity)) || 1),
        preco_unitario: centavos(num(l.unit_price)),
        valor: valores[i],
        tarifa: vale ? tarifasDasLinhas[i] : 0,
        cancelado: !vale,
      })
    })
  }

  const status: StatusVenda = pagamentosValidos > 0 ? 'paga' : aguardandoPagamento ? 'pendente' : 'cancelada'
  // Venda sem dinheiro (cancelada ou aguardando pagamento): mostra o que foi pedido, sem conta.
  if (status !== 'paga') valorProdutos = itens.reduce((s, i) => s + i.valor, 0)

  // Carrinho: o frete que o comprador paga entra num pagamento à parte, ligado ao envio. É
  // dinheiro da venda (o Mercado Livre cobra o frete inteiro da loja, que repassa essa parte).
  if (status === 'paga') {
    const jaContados = new Set(pedidos.flatMap((p) => (p.payments ?? []).map((pg) => pg.id)))
    for (const mp of entrada.pagamentosDoEnvio ?? []) {
      if (jaContados.has(mp.id) || mp.status !== 'approved') continue
      jaContados.add(mp.id)
      freteComprador += num(mp.transaction_amount)
      pagoComprador += num(mp.transaction_details?.total_paid_amount)
      liquidoMl += num(mp.transaction_details?.net_received_amount)
      for (const c of mp.charges_details ?? []) {
        const valor = centavos(num(c.amounts?.original) - num(c.amounts?.refunded))
        const daLoja = c.accounts?.from === 'collector'
        if (Math.abs(valor) < ZERO || (!daLoja && c.accounts?.to !== 'collector')) continue
        cobrancas.push({ pagamento: mp.id, nome: c.name ?? 'cobranca', tipo: c.type ?? 'outro', valor, credito: !daLoja })
        // Tarifa sobre o pagamento do frete (não vista até hoje) cairia em "outros ajustes".
        if (daLoja && c.type === 'shipping') freteCobrado += valor
      }
    }
  }

  valorProdutos = centavos(valorProdutos)
  freteComprador = centavos(freteComprador)
  tarifas = centavos(tarifas)
  freteCobrado = centavos(freteCobrado)
  liquidoMl = centavos(liquidoMl)
  reembolsado = centavos(reembolsado)
  tarifaPendente = centavos(tarifaPendente)

  const liberado = pagamentosValidos > 0 && pagamentosLiberados === pagamentosValidos
  const logistica = entrada.envio?.logistic?.type ?? entrada.envio?.logistic_type ?? null
  // Frete devido ao Mercado Livre por este envio: o custo do envio para a loja + o frete que o
  // comprador pagou (repassado). No Flex e em envio cancelado, nada é cobrado.
  const semFreteDoMl = logistica === LOGISTICA_FLEX || entrada.envio?.status === 'cancelled'
  const freteDevido = status === 'paga' && !semFreteDoMl ? centavos(num(entrada.custosDoEnvio?.senders?.[0]?.cost) + freteComprador) : 0
  if (status === 'paga' && comCobrancas === 0 && freteDevido > ZERO) {
    // Pagamento sem o detalhe das cobranças: o frete saiu dele se a diferença da conta o cobre.
    if (valorProdutos + freteComprador - (tarifas - tarifaPendente) - liquidoMl >= freteDevido - 0.05) freteCobrado = freteDevido
  }
  // Frete devido que não está dentro do pagamento: ainda por descontar (venda nova) ou debitado
  // da conta à parte. Nos dois casos sai do que a venda rende.
  const freteFora = centavos(Math.max(0, freteDevido - freteCobrado))
  const freteDescontado = freteFora < 0.02
  const freteTotal = centavos(freteCobrado + (freteDescontado ? 0 : freteFora))
  const fretePendente = freteDescontado ? 0 : freteFora
  let outros = status === 'paga' ? centavos(valorProdutos + freteComprador - (tarifas - tarifaPendente) - freteCobrado - liquidoMl) : 0
  if (Math.abs(outros) < 0.01) outros = 0

  const notas: string[] = []
  let liquido = centavos(liquidoMl - fretePendente - tarifaPendente)
  const custoDeCancelados = centavos(tarifaDeCancelados + freteDeCancelados)
  if (status === 'paga' && custoDeCancelados > ZERO) {
    // Parte do carrinho foi cancelada e sobrou tarifa ou frete sem estorno.
    liquido = centavos(liquido - custoDeCancelados)
    outros = centavos(outros + custoDeCancelados)
    notas.push(`Um pedido cancelado deste carrinho deixou ${brl(custoDeCancelados)} de tarifa ou frete sem estorno.`)
  }
  if (reembolsado > ZERO) {
    // Reembolso parcial: tira do líquido (conta conservadora) e pede conferência.
    liquido = centavos(liquido - reembolsado)
    outros = centavos(outros + reembolsado)
    notas.push(`Reembolso parcial de ${brl(reembolsado)} ao comprador: confira o valor final no Mercado Livre.`)
  }
  if (reembolsoCoberto) notas.push('Reembolso ao comprador coberto pelo Mercado Livre: confira se o valor ficou mesmo com a loja.')

  const primeiro = pedidos[0]
  const datas = pedidos.map((p) => p.date_created).filter((d): d is string => Boolean(d)).sort()
  const atualizadas = pedidos.map(ultimaAtualizacao).filter((d): d is string => d !== null).sort()

  return {
    id: entrada.id,
    pack_id: primeiro.pack_id ?? null,
    pedidos: pedidos.map((p) => p.id),
    vendida_em: new Date(datas[0] ?? Date.now()).toISOString(),
    comprador: primeiro.buyer?.nickname?.trim() || null,
    status,
    unidades: itens.filter((i) => !i.cancelado || status !== 'paga').reduce((s, i) => s + i.quantidade, 0),
    valor_produtos: valorProdutos,
    frete_comprador: status === 'paga' ? freteComprador : 0,
    pago_comprador: status === 'paga' ? centavos(pagoComprador) : 0,
    tarifas: status === 'paga' ? tarifas : centavos(tarifaDeCancelados),
    frete_total: status === 'paga' ? freteTotal : centavos(freteDeCancelados),
    frete_loja: status === 'paga' ? centavos(freteTotal - freteComprador) : 0,
    frete_descontado: status === 'paga' ? freteDescontado : freteDeCancelados > ZERO,
    outros_ajustes: status === 'paga' ? outros : 0,
    reembolsado,
    liquido_ml: status === 'paga' ? liquidoMl : 0,
    // Cancelada: o que sobrou de tarifa e frete sem estorno sai do bolso da loja.
    liquido: status === 'paga' ? liquido : status === 'cancelada' ? centavos(-custoDeCancelados) : 0,
    liberacao_em: liberacao ? new Date(liberacao).toISOString() : null,
    liberado,
    // Cancelada com tarifa ou frete ainda sem estorno continua em conferência (o estorno pode chegar depois).
    valores_finais: status === 'cancelada' ? custoDeCancelados < ZERO : status === 'paga' && liberado,
    logistica,
    envio_id: primeiro.shipping?.id ?? entrada.envio?.id ?? null,
    envio_status: entrada.envio?.status ?? null,
    cobrancas,
    revisar: notas.length ? notas.join(' ') : null,
    atualizada_ml_em: atualizadas.at(-1) ?? null,
    itens,
  }
}

// ---------------------------------------------------------------------------------------------
// Custo na Olist

/** Produto do catálogo de custos (tabela olist_custos). */
export type ProdutoDeCusto = {
  olist_id: number
  sku: string | null
  tipo: string | null
  situacao: string | null
  preco_custo: number
  custo_medio: number
  componentes: Array<{ olist_id: number; quantidade: number }> | null
}

export type CustoResolvido = { olist_id: number | null; custo_unitario: number | null; custo_origem: OrigemCusto | null }

export type CatalogoDeCustos = { porSku: Map<string, ProdutoDeCusto[]>; porId: Map<number, ProdutoDeCusto> }

export const chaveSku = (sku: string) => sku.trim().toLowerCase()

export function montarCatalogo(produtos: ProdutoDeCusto[]): CatalogoDeCustos {
  const porSku = new Map<string, ProdutoDeCusto[]>()
  const porId = new Map<number, ProdutoDeCusto>()
  for (const p of produtos) {
    porId.set(p.olist_id, p)
    if (!p.sku?.trim()) continue
    const chave = chaveSku(p.sku)
    const lista = porSku.get(chave)
    if (lista) lista.push(p)
    else porSku.set(chave, [p])
  }
  return { porSku, porId }
}

/** Preço de custo do cadastro; sem ele, o custo médio. Kit sem nenhum dos dois: soma das cervejas. */
function custoDoProduto(p: ProdutoDeCusto, catalogo: CatalogoDeCustos, nivel = 0): { valor: number; origem: OrigemCusto } | null {
  if (p.preco_custo > 0) return { valor: p.preco_custo, origem: 'preco_custo' }
  if (p.custo_medio > 0) return { valor: p.custo_medio, origem: 'custo_medio' }
  if (p.tipo === 'K' && p.componentes?.length && nivel < 2) {
    let soma = 0
    for (const c of p.componentes) {
      const parte = catalogo.porId.get(c.olist_id)
      const custo = parte ? custoDoProduto(parte, catalogo, nivel + 1) : null
      if (!custo) return null
      soma += custo.valor * c.quantidade
    }
    return { valor: Math.round(soma * 10_000) / 10_000, origem: 'kit' }
  }
  return null
}

const ORDEM_SITUACAO: Record<string, number> = { A: 0, I: 1, E: 2 }

/** Produto da Olist com este SKU: o ativo primeiro; "pai" de variações só se não houver outro. */
export function produtoDoSku(sku: string | null, catalogo: CatalogoDeCustos): ProdutoDeCusto | null {
  if (!sku?.trim()) return null
  const candidatos = [...(catalogo.porSku.get(chaveSku(sku)) ?? [])].sort(
    (a, b) =>
      (ORDEM_SITUACAO[a.situacao ?? ''] ?? 1) - (ORDEM_SITUACAO[b.situacao ?? ''] ?? 1) || Number(a.tipo === 'P') - Number(b.tipo === 'P'),
  )
  return candidatos[0] ?? null
}

/**
 * Custo unitário do SKU. olist_id nulo = SKU não existe na Olist (ou anúncio sem SKU);
 * custo nulo com olist_id = produto existe, mas sem preço de custo.
 */
export function resolverCusto(sku: string | null, catalogo: CatalogoDeCustos): CustoResolvido {
  const produto = produtoDoSku(sku, catalogo)
  if (!produto) return { olist_id: null, custo_unitario: null, custo_origem: null }
  const custo = custoDoProduto(produto, catalogo)
  return { olist_id: produto.olist_id, custo_unitario: custo?.valor ?? null, custo_origem: custo?.origem ?? null }
}

// ---------------------------------------------------------------------------------------------
// 2. O lado da loja

/**
 * Fecha a conta da venda: rateia frete e ajustes entre os itens pelo valor, aplica o custo de
 * cada item (`custoDe`), o imposto e o custo extra. Resultado = ML paga − custo − imposto − extra.
 */
export function fecharVenda(
  venda: VendaApurada,
  custoDe: (item: ItemApurado) => CustoResolvido,
  parametros: ParametrosDaConferencia,
): VendaConferida {
  const paga = venda.status === 'paga'
  const ativos = venda.itens.filter((i) => !i.cancelado)
  const pesos = ativos.map((i) => i.valor)
  const custoExtraTotal = paga ? centavos(parametros.custoExtraVenda + (venda.logistica === LOGISTICA_FLEX ? parametros.custoFlex : 0)) : 0
  const fretes = ratear(paga ? venda.frete_loja : 0, pesos)
  const outros = ratear(paga ? venda.outros_ajustes : 0, pesos)
  const extras = ratear(custoExtraTotal, pesos)
  // O imposto é da venda (sobre o valor dos produtos); os itens dividem pelo valor.
  const imposto = paga ? centavos((venda.valor_produtos * parametros.impostoPercentual) / 100) : 0
  const impostos = ratear(imposto, pesos)

  let posicao = 0
  let custoProdutos = 0
  let semCusto = 0
  let comPrejuizo = 0
  const itens: ItemConferido[] = venda.itens.map((item) => {
    const custo = custoDe(item)
    const base = { ...item, olist_id: custo.olist_id, custo_unitario: custo.custo_unitario, custo_origem: custo.custo_origem }
    if (item.cancelado || !paga) return { ...base, frete: 0, outros: 0, imposto: 0, custo_extra: 0, custo: null, resultado: null }

    const i = posicao++
    const impostoDoItem = impostos[i]
    const custoDoItem = custo.custo_unitario === null ? null : centavos(custo.custo_unitario * item.quantidade)
    const resultado =
      custoDoItem === null ? null : centavos(item.valor - item.tarifa - fretes[i] - outros[i] - impostoDoItem - extras[i] - custoDoItem)
    if (custoDoItem === null) semCusto++
    else custoProdutos += custoDoItem
    if (resultado !== null && resultado < -ZERO) comPrejuizo++
    return { ...base, frete: fretes[i], outros: outros[i], imposto: impostoDoItem, custo_extra: extras[i], custo: custoDoItem, resultado }
  })

  custoProdutos = centavos(custoProdutos)
  const resultado = paga && semCusto === 0 ? centavos(venda.liquido - custoProdutos - imposto - custoExtraTotal) : null
  const situacao: SituacaoVenda =
    venda.status === 'cancelada'
      ? 'cancelada'
      : venda.status === 'pendente'
        ? 'pendente'
        : semCusto > 0
          ? 'sem_custo'
          : (resultado ?? 0) < -ZERO
            ? 'prejuizo'
            : 'lucro'

  const { itens: _itens, ...resto } = venda
  void _itens
  return {
    ...resto,
    custo_produtos: paga && ativos.length > semCusto ? custoProdutos : paga && semCusto === 0 ? 0 : null,
    itens_sem_custo: paga ? semCusto : 0,
    imposto,
    custo_extra: custoExtraTotal,
    resultado,
    margem: resultado !== null && venda.valor_produtos > 0 ? Math.round((resultado / venda.valor_produtos) * 10_000) / 10_000 : null,
    situacao,
    itens_com_prejuizo: paga ? comPrejuizo : 0,
    busca: textoDeBusca(venda, itens),
    itens,
  }
}

/** Marca de SKU no texto de busca: "sku:440" acha só o SKU 440 (e não "440ml" ou um número de venda). */
export const marcaDoSku = (sku: string) => `sku:${chaveSku(sku).replace(/\s+/g, '-')}`

/** Texto pesquisável da venda (minúsculo, com espaço nas pontas para achar palavras inteiras). */
function textoDeBusca(venda: Pick<VendaApurada, 'id' | 'pedidos' | 'comprador'>, itens: ItemApurado[]): string {
  const partes = [venda.id, ...venda.pedidos, venda.comprador ?? '', ...itens.flatMap((i) => [i.sku ? marcaDoSku(i.sku) : '', i.titulo, i.item_id ?? ''])]
  return ` ${partes.join(' ').toLowerCase().replace(/\s+/g, ' ').trim().slice(0, 4000)} `
}

/** A venda (ou algum produto dela) deu prejuízo? É o que o painel mostra como "com prejuízo". */
export function temPrejuizo(venda: Pick<VendaConferida, 'status' | 'situacao' | 'itens_com_prejuizo'>): boolean {
  return venda.status === 'paga' && (venda.situacao === 'prejuizo' || venda.itens_com_prejuizo > 0)
}

/** Tolerância do aviso quando a conferência ainda não tem uma gravada. */
export const TOLERANCIA_PADRAO_DO_AVISO = 0.5

/**
 * O aviso no WhatsApp só sai quando o prejuízo da venda — ou de um produto dela — PASSA da
 * tolerância (em reais; 0 = qualquer centavo). Com R$ 0,50: −R$ 0,50 não avisa, −R$ 0,51 avisa.
 */
export function passaDaTolerancia(venda: Pick<VendaConferida, 'status' | 'resultado' | 'itens'>, tolerancia: number): boolean {
  if (venda.status !== 'paga') return false
  const limite = Math.max(0, tolerancia) + ZERO
  const perdeu = (resultado: number | null) => resultado !== null && -resultado > limite
  return perdeu(venda.resultado) || venda.itens.some((i) => !i.cancelado && perdeu(i.resultado))
}

// ---------------------------------------------------------------------------------------------
// Aviso no WhatsApp

const moeda = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })
/** R$ 1.234,56 — negativo com o sinal na frente: −R$ 12,34. */
export function brl(valor: number): string {
  return valor < 0 ? `−${moeda.format(-valor)}` : moeda.format(valor)
}

function porcento(fracao: number): string {
  const texto = `${Math.abs(fracao * 100).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`
  return fracao < 0 ? `−${texto}` : texto
}

function diaEHora(iso: string): string {
  const d = new Date(iso)
  const dia = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit' }).format(d)
  const hora = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' }).format(d)
  return `${dia} às ${hora}`
}

const encurtar = (texto: string, max: number) => (texto.length > max ? `${texto.slice(0, max - 1).trimEnd()}…` : texto)

/** Mensagem do aviso de prejuízo (negrito e itálico do WhatsApp). `link` abre a venda no CRM. */
export function mensagemDePrejuizo(venda: VendaConferida, link: string, opcoes: { teste?: boolean } = {}): string {
  const ruins = venda.itens.filter((i) => !i.cancelado && i.resultado !== null && i.resultado < -ZERO)
  const vendaNoVermelho = venda.situacao === 'prejuizo'
  const linhas: Array<string | null> = [
    opcoes.teste ? '🧪 *MENSAGEM DE TESTE* — pode ignorar\n' : null,
    vendaNoVermelho ? '🚨 *PREJUÍZO NO MERCADO LIVRE*' : '⚠️ *PRODUTO COM PREJUÍZO NO MERCADO LIVRE*',
    vendaNoVermelho ? null : '_A venda fechou no positivo, mas um produto dela não paga o próprio custo._',
    '',
    `🧾 Venda #${venda.id} · ${diaEHora(venda.vendida_em)}${venda.comprador ? ` · ${venda.comprador}` : ''}`,
    '',
  ]
  for (const item of ruins.slice(0, 6)) {
    linhas.push(`📦 ${item.quantidade}x ${encurtar(item.titulo, 60)}${item.sku ? ` (SKU ${item.sku})` : ''}`)
    linhas.push(`     vendeu por ${brl(item.valor)} · custo ${brl(item.custo ?? 0)} → *${brl(item.resultado ?? 0)}*`)
  }
  if (ruins.length > 6) linhas.push(`     …e mais ${ruins.length - 6} produto(s) com prejuízo`)
  if (ruins.length > 0) linhas.push('')

  linhas.push(`💰 Produtos: ${brl(venda.valor_produtos)}`)
  if (venda.frete_comprador > ZERO) linhas.push(`➕ Frete pago pelo comprador: ${brl(venda.frete_comprador)}`)
  linhas.push(`➖ Tarifas do Mercado Livre: ${brl(venda.tarifas)}`)
  if (venda.frete_total > ZERO) linhas.push(`➖ Frete: ${brl(venda.frete_total)}${venda.frete_descontado ? '' : ' (fora do pagamento)'}`)
  if (Math.abs(venda.outros_ajustes) > ZERO) linhas.push(`${venda.outros_ajustes > 0 ? '➖' : '➕'} Outros ajustes: ${brl(Math.abs(venda.outros_ajustes))}`)
  linhas.push(`🟰 Mercado Livre paga: *${brl(venda.liquido)}*`)
  if (venda.custo_produtos !== null) linhas.push(`➖ Custo dos produtos (Olist): ${brl(venda.custo_produtos)}`)
  if (venda.imposto > ZERO) linhas.push(`➖ Imposto: ${brl(venda.imposto)}`)
  if (venda.custo_extra > ZERO) linhas.push(`➖ Custo extra da venda: ${brl(venda.custo_extra)}`)
  if (venda.resultado !== null) {
    linhas.push(`${venda.resultado < 0 ? '📉' : '📈'} *Resultado: ${brl(venda.resultado)}*${venda.margem !== null ? ` (${porcento(venda.margem)})` : ''}`)
  } else if (venda.itens_sem_custo > 0) {
    linhas.push(`❔ Resultado da venda: falta o custo de ${venda.itens_sem_custo} produto(s) na Olist`)
  }
  linhas.push('', `👉 Ver a conta completa: ${link}`)
  return linhas.filter((l): l is string => l !== null).join('\n')
}
