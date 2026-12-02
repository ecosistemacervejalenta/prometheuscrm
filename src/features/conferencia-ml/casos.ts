/**
 * Devoluções e estornos do Mercado Livre — as regras, sem rede nem banco (testável:
 * npm run test:conferencia). De uma reclamação ou de um envio não entregue, diz onde está o
 * dinheiro, onde está o produto e o que ainda falta acontecer ou conferir.
 *
 * Como o Mercado Livre registra (conferido em 39 reclamações e 8 envios reais, 2026-11-29):
 *   • Pagamento refunded/bpp_covered ou approved/partially_bpp_covered: o comprador foi
 *     reembolsado pelo Mercado Livre e o dinheiro da venda FICOU com a loja ("cobertura").
 *   • Pagamento refunded/bpp_refunded (ou refunded/by_admin, refunded/refunded): o dinheiro da
 *     venda voltou para o comprador.
 *   • Pagamento in_mediation: dinheiro retido até a decisão.
 *   • Devolução (/post-purchase/v2/claims/{id}/returns): label_generated → shipped → delivered.
 *   • Envio not_delivered com substatus damaged / lost / stolen / returned: avaria, extravio,
 *     roubo ou retorno à loja. NÃO vira reclamação: só aparece no envio.
 *   • Às vezes o Mercado Livre promete um crédito à parte ("decidimos creditar o valor...").
 *     Ele entra na conta do Mercado Pago como um lançamento solto, sem ligação com a venda:
 *     só dá para confirmar olhando — por isso vira pendência de conferência.
 *   • Quando a loja contesta uma devolução (produto voltou errado ou estragado), a reclamação
 *     fica ENCERRADA com o texto "Estamos analisando o que aconteceu com sua devolução" até o
 *     Mercado Livre decidir — é o tipo de caso que se perde: vira pendência "análise do ML".
 */

import type { PagamentoMp, PedidoMl } from './calculo'

// ---------------------------------------------------------------------------------------------
// Respostas das APIs (só os campos usados)

export type ReclamacaoMl = {
  id: number
  resource?: string | null
  resource_id?: number | null
  status?: string | null
  type?: string | null
  stage?: string | null
  reason_id?: string | null
  date_created?: string | null
  last_updated?: string | null
  resolution?: { reason?: string | null; date_created?: string | null; benefited?: string[] | null; applied_coverage?: boolean | null } | null
}

export type DetalheDaReclamacao = {
  title?: string | null
  description?: string | null
  problem?: string | null
  due_date?: string | null
  action_responsible?: string | null
}

export type DevolucaoMl = {
  status?: string | null
  status_money?: string | null
  date_closed?: string | null
  shipments?: Array<{ status?: string | null; type?: string | null; destination?: { name?: string | null } | null }> | null
}

export type EnvioDoCaso = { id?: number | null; status?: string | null; substatus?: string | null; last_updated?: string | null }

// ---------------------------------------------------------------------------------------------
// O caso (os mesmos nomes das colunas de ml_casos)

export type OrigemDoCaso = 'reclamacao' | 'envio' | 'manual'
export type TipoDeCaso = 'mediacao' | 'devolucao' | 'cancelamento' | 'avaria' | 'extravio' | 'roubo' | 'retorno' | 'outro'
export type DinheiroDoCaso = 'retido' | 'com_a_loja' | 'devolvido' | 'parcial' | 'indefinido'
export type ProdutoDoCaso =
  | 'com_o_comprador'
  | 'aguardando_postagem'
  | 'voltando'
  | 'voltou'
  | 'devolucao_cancelada'
  | 'nao_enviado'
  | 'avariado'
  | 'extraviado'
  | 'roubado'
  | 'indefinido'
export type DesfechoDoCaso = 'em_andamento' | 'ml_cobriu' | 'venda_mantida' | 'venda_desfeita' | 'perda' | 'reembolso_parcial'
export type PendenciaDoCaso =
  | 'responder'
  | 'dinheiro_retido'
  | 'dinheiro_a_liberar'
  | 'produto_voltando'
  | 'conferir_produto'
  | 'conferir_credito'
  | 'analise_ml'
  | 'sem_cobertura'

export type CasoMl = {
  chave: string
  origem: OrigemDoCaso
  tipo: TipoDeCaso
  claim_id: number | null
  envio_id: number | null
  pedido_id: number | null
  venda_id: number | null
  aberto_em: string
  atualizado_ml_em: string | null
  encerrado_em: string | null
  aberto: boolean
  comprador: string | null
  produtos: string | null
  unidades: number
  valor: number
  motivo: string | null
  titulo_ml: string | null
  texto_ml: string | null
  prazo: string | null
  responsavel: string | null
  resolucao: string | null
  cobertura: boolean
  dinheiro: DinheiroDoCaso
  valor_loja: number
  valor_devolvido: number
  liberado: boolean
  liberacao_em: string | null
  produto: ProdutoDoCaso
  devolucao_status: string | null
  devolucao_destino: string | null
  desfecho: DesfechoDoCaso
  pendencias: PendenciaDoCaso[]
}

// ---------------------------------------------------------------------------------------------

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : Number(v) || 0)
const centavos = (v: number) => Math.round(Math.abs(v) * 100 + 1e-7) / 100
const iso = (d: string | null | undefined) => (d && Number.isFinite(Date.parse(d)) ? new Date(d).toISOString() : null)

/** O dinheiro desta venda ficou com a loja porque o Mercado Livre cobriu o reembolso ao comprador. */
const COBERTO = new Set(['bpp_covered', 'partially_bpp_covered'])

const MOTIVO_DO_ENVIO: Record<string, { tipo: TipoDeCaso; produto: ProdutoDoCaso; motivo: string }> = {
  damaged: { tipo: 'avaria', produto: 'avariado', motivo: 'Pacote avariado no transporte.' },
  lost: { tipo: 'extravio', produto: 'extraviado', motivo: 'Pacote extraviado no transporte.' },
  stolen: { tipo: 'roubo', produto: 'roubado', motivo: 'Pacote roubado no transporte.' },
  returned: { tipo: 'retorno', produto: 'voltou', motivo: 'Pacote não entregue e devolvido à loja pela transportadora.' },
  returned_to_sender: { tipo: 'retorno', produto: 'voltou', motivo: 'Pacote não entregue e devolvido à loja pela transportadora.' },
  returning_to_sender: { tipo: 'retorno', produto: 'voltando', motivo: 'Pacote não entregue: está voltando para a loja.' },
}

/** O Mercado Livre promete creditar a loja por fora da venda? (texto do caso) */
export function prometeCredito(texto: string): boolean {
  return /\bcredit(ar|amos|aremos|ado)\b|liberamos o valor|reembolsaremos|vamos (te )?(reembolsar|devolver)/i.test(texto)
}

/** O Mercado Livre diz que ainda está analisando o caso? (texto do caso) */
export function emAnalise(texto: string): boolean {
  return /\banalisando\b|\bem an[áa]lise\b|vamos analisar/i.test(texto)
}

function produtoDaDevolucao(status: string): ProdutoDoCaso {
  if (/^(pending|label_generated|scheduled)$/.test(status)) return 'aguardando_postagem'
  if (/^(shipped|pending_delivered)$/.test(status)) return 'voltando'
  if (status === 'delivered') return 'voltou'
  return 'devolucao_cancelada'
}

function produtoDoEnvio(envio: EnvioDoCaso | null): ProdutoDoCaso {
  const status = envio?.status ?? ''
  if (status === 'delivered') return 'com_o_comprador'
  if (status === 'not_delivered') {
    const sub = envio?.substatus ?? ''
    return MOTIVO_DO_ENVIO[sub]?.produto ?? (/return/.test(sub) ? 'voltando' : 'indefinido')
  }
  if (['pending', 'handling', 'ready_to_ship', 'cancelled'].includes(status)) return 'nao_enviado'
  return 'indefinido'
}

/**
 * Monta o caso. Devolve nulo quando não há o que acompanhar: cancelamento feito pela própria
 * loja, ou envio sem reclamação que não está "não entregue".
 */
export function montarCaso(entrada: {
  reclamacao: ReclamacaoMl | null
  detalhe?: DetalheDaReclamacao | null
  /** Motivo da reclamação em texto (do comprador). */
  motivo?: string | null
  pedidos: PedidoMl[]
  pagamentos: PagamentoMp[]
  envio: EnvioDoCaso | null
  devolucao?: DevolucaoMl | null
}): CasoMl | null {
  const { reclamacao, envio } = entrada
  const pedidos = [...entrada.pedidos].sort((a, b) => a.id - b.id)
  const incidente = envio?.status === 'not_delivered' ? (MOTIVO_DO_ENVIO[envio.substatus ?? ''] ?? null) : null
  if (reclamacao?.type === 'cancel_sale') return null
  if (!reclamacao && (envio?.status !== 'not_delivered' || !envio.id)) return null

  // Dinheiro ---------------------------------------------------------------------------------
  const pagos = entrada.pagamentos.filter((p) => ['approved', 'refunded', 'in_mediation', 'charged_back'].includes(p.status ?? ''))
  const retidos = pagos.filter((p) => p.status === 'in_mediation')
  const mantidos = pagos.filter((p) => (p.status === 'approved' && p.status_detail !== 'partially_bpp_refunded') || (p.status === 'refunded' && COBERTO.has(p.status_detail ?? '')))
  const parciais = pagos.filter((p) => p.status === 'approved' && p.status_detail === 'partially_bpp_refunded')
  const devolvidos = pagos.filter((p) => (p.status === 'refunded' && !COBERTO.has(p.status_detail ?? '')) || p.status === 'charged_back')
  const liquido = (lista: PagamentoMp[]) => lista.reduce((s, p) => s + num(p.transaction_details?.net_received_amount), 0)
  const reembolsado = (lista: PagamentoMp[]) => lista.reduce((s, p) => s + (num(p.transaction_amount_refunded) || num(p.transaction_amount)), 0)

  let dinheiro: DinheiroDoCaso = 'indefinido'
  let valorLoja = 0
  let valorDevolvido = 0
  if (retidos.length) {
    dinheiro = 'retido'
    valorLoja = liquido(retidos)
  } else if (parciais.length || (devolvidos.length && mantidos.length)) {
    dinheiro = 'parcial'
    // No reembolso parcial o líquido informado ainda é o da venda cheia: tira o que voltou ao comprador.
    valorLoja = liquido(mantidos) + parciais.reduce((s, p) => s + Math.max(0, num(p.transaction_details?.net_received_amount) - num(p.transaction_amount_refunded)), 0)
    valorDevolvido = reembolsado(devolvidos) + parciais.reduce((s, p) => s + num(p.transaction_amount_refunded), 0)
  } else if (devolvidos.length) {
    dinheiro = 'devolvido'
    valorDevolvido = reembolsado(devolvidos)
  } else if (mantidos.length) {
    dinheiro = 'com_a_loja'
    valorLoja = liquido(mantidos)
  }
  const daLoja = [...mantidos, ...parciais]
  const liberado = (dinheiro === 'com_a_loja' || dinheiro === 'parcial') && daLoja.length > 0 && daLoja.every((p) => p.money_release_status === 'released')
  const liberacao = daLoja.map((p) => p.money_release_date).filter((d): d is string => Boolean(d)).sort().at(-1) ?? null
  const cobertura =
    pagos.some((p) => COBERTO.has(p.status_detail ?? '')) ||
    (reclamacao?.resolution?.applied_coverage === true && (reclamacao.resolution.benefited ?? []).includes('respondent'))

  // Produto ----------------------------------------------------------------------------------
  const devolucao = entrada.devolucao ?? null
  const envioDaDevolucao = devolucao?.shipments?.find((e) => e.type === 'return') ?? devolucao?.shipments?.[0] ?? null
  let produto = devolucao?.status ? produtoDaDevolucao(devolucao.status) : produtoDoEnvio(envio)
  // Devolução que não aconteceu: o produto ficou onde o envio original o deixou.
  if (produto === 'devolucao_cancelada' && envio?.status !== 'delivered') produto = produtoDoEnvio(envio)

  // O que o Mercado Livre diz ------------------------------------------------------------------
  const detalhe = entrada.detalhe ?? null
  const titulo = detalhe?.title?.trim() || null
  const texto = [detalhe?.description, detalhe?.problem].map((t) => t?.trim()).filter(Boolean).join(' ') || null
  const promessa = prometeCredito(`${titulo ?? ''} ${texto ?? ''}`)

  // Tipo -------------------------------------------------------------------------------------
  const tipo: TipoDeCaso = !reclamacao
    ? (incidente?.tipo ?? 'outro')
    : reclamacao.type === 'returns' || reclamacao.type === 'return'
      ? 'devolucao'
      : reclamacao.type === 'cancel_purchase'
        ? 'cancelamento'
        : reclamacao.type === 'mediations'
          ? 'mediacao'
          : 'outro'

  const aberto = reclamacao ? reclamacao.status === 'opened' : produto === 'voltando'
  const responsavel = aberto ? (detalhe?.action_responsible ?? null) : null

  // Pendências: o que falta acontecer ou conferir --------------------------------------------
  const pendencias: PendenciaDoCaso[] = []
  if (aberto && responsavel === 'seller') pendencias.push('responder')
  if (dinheiro === 'retido') pendencias.push('dinheiro_retido')
  if ((dinheiro === 'com_a_loja' || dinheiro === 'parcial') && !liberado) pendencias.push('dinheiro_a_liberar')
  if (produto === 'aguardando_postagem' || produto === 'voltando') pendencias.push('produto_voltando')
  // Devolução que vai para o centro do Full não passa pela loja: não há o que conferir à mão.
  if (produto === 'voltou' && envioDaDevolucao?.destination?.name !== 'warehouse') pendencias.push('conferir_produto')
  if (promessa && dinheiro !== 'com_a_loja') pendencias.push('conferir_credito')
  // Reclamação encerrada, dinheiro fora da loja e o Mercado Livre ainda "analisando": falta a resposta dele.
  if (reclamacao && !aberto && !promessa && dinheiro !== 'com_a_loja' && emAnalise(`${titulo ?? ''} ${texto ?? ''}`)) pendencias.push('analise_ml')
  if (['avariado', 'extraviado', 'roubado'].includes(produto) && dinheiro === 'devolvido' && !promessa) pendencias.push('sem_cobertura')

  // Desfecho -----------------------------------------------------------------------------------
  let desfecho: DesfechoDoCaso
  if (aberto || dinheiro === 'retido') desfecho = 'em_andamento'
  else if (dinheiro === 'com_a_loja') desfecho = cobertura ? 'ml_cobriu' : 'venda_mantida'
  else if (dinheiro === 'parcial') desfecho = 'reembolso_parcial'
  else if (dinheiro === 'devolvido') {
    if (promessa) desfecho = 'ml_cobriu'
    else desfecho = ['com_o_comprador', 'avariado', 'extraviado', 'roubado', 'devolucao_cancelada'].includes(produto) ? 'perda' : 'venda_desfeita'
  } else desfecho = 'venda_desfeita'

  const itens = pedidos.flatMap((p) => p.order_items ?? [])
  const unidades = itens.reduce((s, i) => s + Math.max(1, Math.round(num(i.quantity)) || 1), 0)
  const nomes = itens.map((i) => `${num(i.quantity) > 1 ? `${num(i.quantity)}x ` : ''}${(i.item?.title ?? 'Produto').trim()}`)
  const primeiro = pedidos[0] ?? null
  const datas = pedidos.map((p) => iso(p.date_created)).filter((d): d is string => d !== null).sort()
  const mexidas = [iso(reclamacao?.last_updated), iso(envio?.last_updated), ...pedidos.map((p) => iso(p.date_last_updated ?? p.last_updated))].filter((d): d is string => d !== null).sort()

  return {
    chave: reclamacao ? `reclamacao:${reclamacao.id}` : `envio:${envio?.id}`,
    origem: reclamacao ? 'reclamacao' : 'envio',
    tipo,
    claim_id: reclamacao?.id ?? null,
    envio_id: envio?.id ?? null,
    pedido_id: primeiro?.id ?? null,
    venda_id: primeiro ? (primeiro.pack_id ?? primeiro.id) : null,
    aberto_em: iso(reclamacao?.date_created) ?? iso(envio?.last_updated) ?? datas[0] ?? new Date().toISOString(),
    atualizado_ml_em: mexidas.at(-1) ?? null,
    encerrado_em: aberto ? null : (iso(reclamacao?.resolution?.date_created) ?? iso(devolucao?.date_closed) ?? (reclamacao ? iso(reclamacao.last_updated) : iso(envio?.last_updated))),
    aberto,
    comprador: primeiro?.buyer?.nickname?.trim() || null,
    produtos: nomes.length ? `${nomes.slice(0, 3).join(' · ')}${nomes.length > 3 ? ` · +${nomes.length - 3}` : ''}`.slice(0, 500) : null,
    unidades,
    valor: centavos(itens.reduce((s, i) => s + num(i.unit_price) * num(i.quantity), 0)),
    motivo: (reclamacao ? entrada.motivo?.trim() : incidente?.motivo) || null,
    titulo_ml: titulo,
    texto_ml: texto,
    prazo: aberto ? iso(detalhe?.due_date) : null,
    responsavel,
    resolucao: reclamacao?.resolution?.reason ?? null,
    cobertura,
    dinheiro,
    valor_loja: centavos(valorLoja),
    valor_devolvido: centavos(valorDevolvido),
    liberado,
    liberacao_em: iso(liberacao),
    produto,
    devolucao_status: devolucao?.status ?? null,
    devolucao_destino: envioDaDevolucao?.destination?.name ?? null,
    desfecho,
    pendencias,
  }
}

// ---------------------------------------------------------------------------------------------
// Resumo diário no grupo da equipe

const moeda = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })

export type CasoNoResumo = Pick<CasoMl, 'tipo' | 'produtos' | 'pendencias' | 'valor' | 'valor_loja' | 'prazo'> & { venda_id: number | null }

const FRASE_DA_PENDENCIA: Record<PendenciaDoCaso, (c: CasoNoResumo) => string> = {
  responder: () => 'responder a reclamação no Mercado Livre',
  dinheiro_retido: (c) => `${moeda.format(c.valor_loja)} retidos até a decisão`,
  dinheiro_a_liberar: (c) => `${moeda.format(c.valor_loja)} a liberar`,
  produto_voltando: () => 'produto voltando para a loja',
  conferir_produto: () => 'conferir se o produto chegou',
  conferir_credito: (c) => (c.valor_loja > 0.004 ? `${moeda.format(c.valor_loja)} prometidos: conferir se caiu` : 'conferir se o crédito prometido caiu'),
  analise_ml: () => 'Mercado Livre analisando a devolução: cobrar a resposta',
  sem_cobertura: () => 'sem cobertura: cobrar o Mercado Livre',
}

export const fraseDaPendencia = (p: PendenciaDoCaso, c: CasoNoResumo) => FRASE_DA_PENDENCIA[p](c)

/** Mensagem do resumo diário (WhatsApp). `link` abre a tela de devoluções e estornos. */
export function mensagemDoResumoDeCasos(casos: CasoNoResumo[], link: string): string {
  const aReceber = casos.filter((c) => c.pendencias.some((p) => p === 'dinheiro_a_liberar' || p === 'dinheiro_retido')).reduce((s, c) => s + c.valor_loja, 0)
  const voltando = casos.filter((c) => c.pendencias.includes('produto_voltando') || c.pendencias.includes('conferir_produto')).length
  const linhas = [
    '📋 *Devoluções e estornos do Mercado Livre*',
    `${casos.length} ${casos.length === 1 ? 'caso para acompanhar' : 'casos para acompanhar'}` +
      (aReceber > 0.004 ? ` · ${moeda.format(aReceber)} a receber` : '') +
      (voltando ? ` · ${voltando} ${voltando === 1 ? 'produto para conferir ou voltando' : 'produtos para conferir ou voltando'}` : ''),
    '',
  ]
  for (const c of casos.slice(0, 8)) {
    const nome = (c.produtos ?? 'Produto').split(' · ')[0]
    linhas.push(`• ${nome.length > 48 ? `${nome.slice(0, 47).trimEnd()}…` : nome}${c.venda_id ? ` (#${c.venda_id})` : ''}`)
    linhas.push(`   ${c.pendencias.map((p) => fraseDaPendencia(p, c)).join(' · ')}`)
  }
  if (casos.length > 8) linhas.push(`…e mais ${casos.length - 8}.`)
  linhas.push('', `👉 Ver e marcar como conferido: ${link}`)
  return linhas.join('\n')
}

// ---------------------------------------------------------------------------------------------
// Alerta no grupo quando um envio não chega ao comprador (avaria, extravio, roubo, retorno)

/** Tipos de caso que nascem do envio (não viram reclamação, então não têm outro alerta). */
export const TIPOS_DE_ENVIO_NAO_ENTREGUE: TipoDeCaso[] = ['avaria', 'extravio', 'roubo', 'retorno']

const O_QUE_HOUVE_NO_ENVIO: Partial<Record<TipoDeCaso, { titulo: string; frase: string }>> = {
  avaria: { titulo: 'Avaria no transporte', frase: '💥 *Pacote avariado no transporte* — não foi entregue ao comprador' },
  extravio: { titulo: 'Extravio no transporte', frase: '❓ *Pacote extraviado no transporte* — não foi entregue ao comprador' },
  roubo: { titulo: 'Roubo no transporte', frase: '🚫 *Pacote roubado no transporte* — não foi entregue ao comprador' },
  retorno: { titulo: 'Voltou sem entregar', frase: '↩️ *Pacote voltou sem ser entregue ao comprador*' },
}

export type CasoDoEnvio = Pick<
  CasoMl,
  'tipo' | 'venda_id' | 'comprador' | 'produtos' | 'valor' | 'dinheiro' | 'valor_loja' | 'valor_devolvido' | 'cobertura' | 'liberado' | 'produto' | 'pendencias'
>

/** Título curto do alerta (lista de alertas no CRM). */
export const tituloDoAlertaDeEnvio = (c: Pick<CasoMl, 'tipo' | 'venda_id'>) =>
  `${O_QUE_HOUVE_NO_ENVIO[c.tipo]?.titulo ?? 'Envio não entregue'}${c.venda_id ? ` · venda #${c.venda_id}` : ''}`

/** Onde ficou o dinheiro da venda, em uma linha do WhatsApp. */
function dinheiroDoEnvio(c: CasoDoEnvio): string {
  switch (c.dinheiro) {
    case 'com_a_loja':
      return c.cobertura
        ? `✅ O Mercado Livre cobriu: reembolsa o comprador e a venda fica com a loja (${moeda.format(c.valor_loja)}${c.liberado ? '' : ', a liberar'}).`
        : `✅ ${moeda.format(c.valor_loja)} ficam com a loja.`
    case 'devolvido':
      return c.pendencias.includes('sem_cobertura')
        ? `⚠️ ${moeda.format(c.valor_devolvido)} devolvidos ao comprador *sem cobertura do Mercado Livre* — cobrar o Mercado Livre.`
        : `↩️ ${moeda.format(c.valor_devolvido)} devolvidos ao comprador.`
    case 'retido':
      return `⏳ ${moeda.format(c.valor_loja)} retidos até o Mercado Livre decidir.`
    case 'parcial':
      return `⚠️ ${moeda.format(c.valor_devolvido)} devolvidos ao comprador e ${moeda.format(c.valor_loja)} com a loja.`
    default:
      return '⏳ O Mercado Livre ainda não definiu o dinheiro desta venda.'
  }
}

/** Mensagem do alerta (WhatsApp). `link` abre Mercado Livre › Devoluções e estornos no CRM. */
export function mensagemDoAlertaDeEnvio(c: CasoDoEnvio, link: string): string {
  const voltando = c.produto === 'voltando' || c.produto === 'voltou' || c.pendencias.includes('produto_voltando') || c.pendencias.includes('conferir_produto')
  return [
    '🚨 *ALERTA · MERCADO LIVRE*',
    O_QUE_HOUVE_NO_ENVIO[c.tipo]?.frase ?? '📦 *Envio não entregue ao comprador*',
    '',
    c.venda_id ? `🧾 Venda #${c.venda_id}${c.comprador ? ` · ${c.comprador}` : ''}` : null,
    c.produtos ? `📦 ${c.produtos}` : null,
    c.valor > 0.004 ? `💰 ${moeda.format(c.valor)} em produtos` : null,
    dinheiroDoEnvio(c),
    voltando ? `🔁 O produto ${c.produto === 'voltou' ? 'voltou' : 'está voltando'} para a loja: conferir se chegou e em que estado.` : null,
    '',
    `👉 Acompanhe em Mercado Livre › Devoluções e estornos: ${link}`,
  ]
    .filter((linha): linha is string => linha !== null)
    .join('\n')
}
