import 'server-only'

import { ErroApiOlist, listarPedidos, obterComponentesDoKitOlist, obterItensDoPedidoOlist, paraPedidoErp } from '@/features/olist/api'
import { obterTokenOlist } from '@/features/olist/token'
import { hojeISO, somarDias } from '@/lib/datas'
import { createAdminClient } from '@/lib/supabase/admin'

/**
 * Em qual canal foi vendida cada baixa do histórico de Lotes e validades (Mercado Livre, Shopee,
 * Shopify ou Grupo VIP). A leitura do estoque só vê "caiu de 2 para 0"; o canal vem dos pedidos
 * de venda da Olist. Tudo aqui é SÓ LEITURA na Olist.
 *
 * Roda no fim da rotina /api/cron/olist-estoque (a cada 5 min) e só consulta a Olist quando há
 * baixa esperando a conferência:
 *   1. lista os pedidos criados desde o dia da baixa mais antiga (canal e situação de agora);
 *   2. lê os itens dos pedidos que ainda não têm itens (poucos por rodada; kit vira as cervejas
 *      de dentro dele, porque é o estoque delas que sai);
 *   3. o banco cruza baixa × pedido (conferir_vendas_das_baixas_dos_lotes) e grava o resultado
 *      no próprio evento do histórico.
 * No limite de chamadas da Olist, para e continua na próxima rodada.
 */

type Admin = ReturnType<typeof createAdminClient>

/** Pedidos com os itens lidos por rodada (1 chamada cada, mais 1 por kit ainda desconhecido). */
const PEDIDOS_POR_RODADA = 20
const PAUSA_ENTRE_CHAMADAS_MS = 400
const LOTE = 500

const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms))

export type ResultadoVendasDasBaixas = {
  /** Baixas que estavam sem o canal no começo da rodada. */
  pendentes: number
  /** Pedidos da Olist que tiveram os itens lidos agora. */
  pedidosLidos: number
  /** Baixas que ficaram com o canal conferido agora. */
  conferidas: number
  /** Por que a rodada parou antes do fim (continua na próxima). */
  motivo?: string
}

/** Uma cerveja de dentro de um kit (quantidade por kit). */
export type Componente = { id: number; sku: string | null; nome: string | null; quantidade: number }
export type ItemParaGravar = {
  olist_produto_id: number
  sku: string | null
  quantidade: number
  kit_olist_id: number | null
  kit_sku: string | null
  kit_nome: string | null
}

/** Componentes de um kit como ficam gravados em olist_custos.componentes. */
function componentesGravados(valor: unknown): Componente[] {
  if (!Array.isArray(valor)) return []
  return (valor as Array<{ olist_id?: unknown; sku?: unknown; nome?: unknown; quantidade?: unknown }>).flatMap((c) =>
    typeof c?.olist_id === 'number' && Number(c.quantidade) > 0
      ? [{ id: c.olist_id, sku: typeof c.sku === 'string' ? c.sku : null, nome: typeof c.nome === 'string' ? c.nome : null, quantidade: Number(c.quantidade) }]
      : [],
  )
}

/**
 * Cervejas de dentro de cada kit entre os produtos de um pedido ([] = não é kit). O tipo do
 * produto vem do catálogo de custos (olist_custos, que tem todos os produtos da Olist); a
 * composição é lida na Olist uma vez por kit e fica guardada no catálogo.
 */
export async function kitsDoPedido(supabase: Admin, token: string, ids: number[], memoria: Map<number, Componente[]>): Promise<void> {
  const novos = ids.filter((id) => !memoria.has(id))
  if (novos.length === 0) return
  const [{ data: catalogo, error }, { data: noControle }] = await Promise.all([
    supabase.from('olist_custos').select('olist_id, tipo, componentes').in('olist_id', novos),
    supabase.from('lotes_cervejas').select('olist_id').in('olist_id', novos),
  ])
  if (error) throw error
  const doCatalogo = new Map((catalogo ?? []).map((p) => [p.olist_id, p]))
  const cervejas = new Set((noControle ?? []).map((c) => c.olist_id))
  for (const id of novos) {
    const produto = doCatalogo.get(id)
    // Produto simples conhecido (ou cerveja do controle de lotes): não é kit.
    if (produto ? produto.tipo !== 'K' : cervejas.has(id)) {
      memoria.set(id, [])
      continue
    }
    let componentes = componentesGravados(produto?.componentes)
    if (componentes.length === 0) {
      await esperar(PAUSA_ENTRE_CHAMADAS_MS)
      const lidos = await obterComponentesDoKitOlist(token, id)
      componentes = lidos.map((c) => ({ id: c.id, sku: c.sku, nome: c.nome, quantidade: c.quantidade }))
      if (produto && lidos.length) {
        await supabase
          .from('olist_custos')
          .update({
            componentes: lidos.map((c) => ({ olist_id: c.id, sku: c.sku, nome: c.nome, quantidade: c.quantidade })),
            componentes_lidos_em: new Date().toISOString(),
          })
          .eq('olist_id', id)
      }
    }
    memoria.set(id, componentes)
  }
}

/** Uma linha por produto cujo estoque sai (somando repetidos); kit vira as cervejas dele. */
export function itensParaGravar(itens: Array<{ id: number; sku: string | null; nome: string; quantidade: number }>, kits: Map<number, Componente[]>): ItemParaGravar[] {
  const linhas = new Map<string, ItemParaGravar>()
  const somar = (linha: ItemParaGravar) => {
    const chave = `${linha.olist_produto_id}|${linha.kit_olist_id ?? ''}`
    const atual = linhas.get(chave)
    if (atual) atual.quantidade += linha.quantidade
    else linhas.set(chave, linha)
  }
  for (const item of itens) {
    const componentes = kits.get(item.id) ?? []
    if (componentes.length === 0) {
      somar({ olist_produto_id: item.id, sku: item.sku, quantidade: item.quantidade, kit_olist_id: null, kit_sku: null, kit_nome: null })
      continue
    }
    // O próprio kit também entra: se ele estiver no controle de lotes, a baixa dele acha o pedido.
    somar({ olist_produto_id: item.id, sku: item.sku, quantidade: item.quantidade, kit_olist_id: null, kit_sku: null, kit_nome: null })
    for (const c of componentes) {
      somar({
        olist_produto_id: c.id,
        sku: c.sku,
        quantidade: item.quantidade * c.quantidade,
        kit_olist_id: item.id,
        kit_sku: item.sku,
        kit_nome: item.nome.slice(0, 200),
      })
    }
  }
  return [...linhas.values()]
}

export async function conferirVendasDasBaixas(): Promise<ResultadoVendasDasBaixas> {
  const supabase = createAdminClient()
  const { data: pendencia, error: erroPendencia } = await supabase.rpc('baixas_dos_lotes_a_conferir')
  if (erroPendencia) throw erroPendencia
  const pendentes = pendencia?.[0]?.quantas ?? 0
  const desde = pendencia?.[0]?.desde
  // Relógio do banco, de antes da listagem: só as baixas registradas até aqui são conferidas agora.
  const ate = pendencia?.[0]?.agora
  const resultado: ResultadoVendasDasBaixas = { pendentes, pedidosLidos: 0, conferidas: 0 }
  if (!pendentes || !desde || !ate) return resultado

  const token = await obterTokenOlist(supabase)
  const limite = (erro: unknown) => erro instanceof ErroApiOlist && erro.status === 429

  // 1) Pedidos criados desde o dia da baixa mais antiga, com o canal e a situação de agora.
  const listadoEm = new Date().toISOString()
  let pedidos
  try {
    // dataFinal = amanhã: cobre o dia de hoje mesmo se o filtro da API for exclusivo.
    pedidos = await listarPedidos(token, { dataInicial: desde, dataFinal: somarDias(hojeISO(), 1) }, { esperarLimite: false })
  } catch (erro) {
    if (limite(erro)) return { ...resultado, motivo: 'limite de chamadas da Olist' }
    throw erro
  }
  const linhas = pedidos.flatMap((p) => paraPedidoErp(p, listadoEm) ?? [])
  for (let i = 0; i < linhas.length; i += LOTE) {
    // Só as colunas da listagem: itens_lidos_em e numero_ecommerce de quem já foi lido ficam como estão.
    const { error } = await supabase.from('pedidos_erp').upsert(linhas.slice(i, i + LOTE))
    if (error) throw error
  }

  // 2) Itens dos pedidos que ainda não foram lidos, do mais antigo para o mais novo. Os cancelados
  // também: a Olist baixa o estoque quando o pedido nasce, e ele pode ser cancelado depois.
  const { data: semItens, error: erroSemItens } = await supabase
    .from('pedidos_erp')
    .select('id')
    .gte('data_pedido', desde)
    .is('itens_lidos_em', null)
    .order('data_pedido')
    .order('id')
    .limit(PEDIDOS_POR_RODADA)
  if (erroSemItens) throw erroSemItens

  const kits = new Map<number, Componente[]>()
  for (const { id } of semItens ?? []) {
    await esperar(PAUSA_ENTRE_CHAMADAS_MS)
    let gravar: { numero: string | null; itens: ItemParaGravar[] }
    try {
      const pedido = await obterItensDoPedidoOlist(token, id)
      await kitsDoPedido(supabase, token, [...new Set(pedido.itens.map((i) => i.id))], kits)
      gravar = { numero: pedido.numeroEcommerce, itens: itensParaGravar(pedido.itens, kits) }
    } catch (erro) {
      if (limite(erro)) {
        resultado.motivo = 'limite de chamadas da Olist'
        break
      }
      // Pedido que a Olist não entrega (apagado, inválido): fica sem itens e não trava os outros.
      const semPedido = erro instanceof ErroApiOlist && erro.status >= 400 && erro.status < 500 && erro.status !== 401 && erro.status !== 403
      if (!semPedido) {
        // Acesso negado, Olist fora do ar ou rede: os outros também falhariam.
        resultado.motivo = erro instanceof Error ? erro.message.slice(0, 200) : 'erro ao ler o pedido na Olist'
        console.error('[lotes] itens do pedido', id, resultado.motivo)
        break
      }
      console.error('[lotes] pedido sem itens na Olist', id, erro instanceof Error ? erro.message : erro)
      gravar = { numero: null, itens: [] }
    }
    const { error } = await supabase.rpc('gravar_itens_do_pedido_erp', { p_pedido_id: id, p_numero_ecommerce: gravar.numero, p_itens: gravar.itens })
    if (error) throw error
    resultado.pedidosLidos++
  }

  // 3) Baixa × pedido. Se ainda falta ler pedido de algum dia, o banco para ali e continua depois.
  const { data: conferidas, error: erroConferir } = await supabase.rpc('conferir_vendas_das_baixas_dos_lotes', { p_ate: ate })
  if (erroConferir) throw erroConferir
  resultado.conferidas = conferidas ?? 0
  return resultado
}
