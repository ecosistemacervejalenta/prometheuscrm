import 'server-only'

import { exigirEquipe } from '@/lib/auth'
import { createAdminClient } from '@/lib/supabase/admin'

import {
  EVENTOS_DAS_VENDAS,
  campanhaTemVendas,
  campanhasNosLinks,
  inicioDaJanela,
  janelaDaConversao,
  montarVendas,
  resumoDasVendas,
  separarSemEntrega,
  type ResumoDasVendas,
  type VendaDaCampanha,
} from './conversao'
import { produtosNoHtml } from './loja'
import { origemDosPedidos } from './servidor/loja'

/**
 * Vendas da campanha (tela da campanha): pedidos da loja de quem recebeu, em até 7 dias depois da
 * 1ª entrega, com o valor, o que levou e quanto o e-mail pesou (regras em conversao.ts). Calculado
 * na hora a partir do que o CRM já guarda (destinatários, eventos do Resend, pedidos lidos da
 * Shopify a cada 30 min); a Shopify só diz, por pedido, se ele guardou a campanha do link e o cupom.
 */

export type { VendaDaCampanha }

export type VendasDaCampanha = {
  janela: { de: string; ate: string; aberta: boolean }
  /** Os pedidos que contam (com a entrega confirmada, ou ainda dentro do prazo de confirmar). */
  vendas: VendaDaCampanha[]
  resumo: ResumoDasVendas
  /** Fora da conta: o Resend não confirmou a entrega do e-mail no prazo (provavelmente não recebeu). */
  semEntrega: { vendas: VendaDaCampanha[]; receita: number }
  /** Até quando uma entrega ainda pode ser confirmada (depois, o pedido sai da conta). */
  confirmarEntregaAte: string
  /** Deu para saber quais pedidos vieram pelo link? (Shopify respondeu e os links levam a campanha). */
  peloLink: { ok: true } | { ok: false; motivo: string }
  /** Última leitura dos pedidos da Shopify (a rotina roda a cada 30 min). */
  pedidosLidosEm: string | null
}

type CampanhaParaVendas = {
  id: string
  status: string
  modo_teste: boolean | null
  enviada_em: string | null
  resend_broadcast_id: string | null
  html_snapshot: string | null
  html: string | null
}

/** O PostgREST devolve no máximo 1.000 linhas por consulta: lê em páginas. */
const PAGINA = 1000
/** Filtros `in` em lotes (a URL tem limite; 150 UUIDs ≈ 5,5 KB). */
const LOTE = 150

function emLotes<T>(lista: T[], tamanho = LOTE): T[][] {
  const lotes: T[][] = []
  for (let i = 0; i < lista.length; i += tamanho) lotes.push(lista.slice(i, i + tamanho))
  return lotes
}

async function todasAsLinhas<T>(pagina: (de: number, ate: number) => PromiseLike<{ data: T[] | null; error: unknown }>): Promise<T[]> {
  const linhas: T[] = []
  for (let de = 0; ; de += PAGINA) {
    const { data, error } = await pagina(de, de + PAGINA - 1)
    if (error) throw error
    linhas.push(...(data ?? []))
    if ((data ?? []).length < PAGINA) return linhas
  }
}

export async function vendasDaCampanhaEmail(c: CampanhaParaVendas): Promise<VendasDaCampanha | null> {
  if (!campanhaTemVendas(c)) return null
  const { supabase } = await exigirEquipe()

  // Começa na 1ª entrega de verdade (não na hora em que virou "enviando").
  const primeiro = await supabase
    .from('email_eventos')
    .select('ocorrido_em')
    .eq('campanha_id', c.id)
    .eq('teste', false)
    .in('tipo', ['enviado', 'entregue'])
    .order('ocorrido_em')
    .limit(1)
    .maybeSingle()
  if (primeiro.error) throw primeiro.error
  const inicio = inicioDaJanela(primeiro.data?.ocorrido_em, c.enviada_em)
  if (!inicio) return null // ainda não saiu para ninguém
  const janela = janelaDaConversao(inicio)

  const [destinatarios, pedidosDaJanela, config] = await Promise.all([
    todasAsLinhas((de, ate) =>
      supabase
        .from('email_campanha_destinatarios')
        .select('cliente_id, email')
        .eq('campanha_id', c.id)
        .not('cliente_id', 'is', null)
        .order('email')
        .range(de, ate),
    ),
    todasAsLinhas((de, ate) =>
      supabase
        .from('shopify_compras')
        .select('id, numero, cliente_id, comprado_em, valor')
        .eq('valida', true)
        .not('cliente_id', 'is', null)
        .gte('comprado_em', janela.de)
        .lt('comprado_em', janela.ate)
        .order('comprado_em')
        .order('id')
        .range(de, ate),
    ),
    supabase.from('configuracoes').select('compras_sincronizado_em').eq('id', 1).maybeSingle(),
  ])
  const pedidosLidosEm = config.data?.compras_sincronizado_em ?? null

  const emailsDoCliente = new Map<string, string[]>()
  for (const d of destinatarios) {
    if (!d.cliente_id) continue
    emailsDoCliente.set(d.cliente_id, [...(emailsDoCliente.get(d.cliente_id) ?? []), d.email])
  }
  const pedidos = pedidosDaJanela
    .filter((p) => p.cliente_id && emailsDoCliente.has(p.cliente_id))
    .map((p) => ({ id: p.id, numero: p.numero, clienteId: p.cliente_id as string, compradoEm: p.comprado_em, valor: Number(p.valor) || 0 }))

  const html = c.html_snapshot ?? c.html
  const campanhasDoEmail = campanhasNosLinks(html)
  const semCampanhaNosLinks = { ok: false as const, motivo: 'Os links deste e-mail não levam o nome da campanha, então não dá para saber quais pedidos vieram por eles.' }

  if (pedidos.length === 0) {
    return {
      janela,
      vendas: [],
      resumo: resumoDasVendas([]),
      semEntrega: { vendas: [], receita: 0 },
      confirmarEntregaAte: separarSemEntrega([], inicio).confirmarAte,
      peloLink: campanhasDoEmail.length ? { ok: true } : semCampanhaNosLinks,
      pedidosLidosEm,
    }
  }

  const compradores = [...new Set(pedidos.map((p) => p.clienteId))]
  const emailsDosCompradores = [...new Set(compradores.flatMap((id) => emailsDoCliente.get(id) ?? []))]
  const [itens, eventos, clientes, naShopify] = await Promise.all([
    Promise.all(
      emLotes(pedidos.map((p) => p.id)).map((lote) =>
        todasAsLinhas((de, ate) =>
          supabase.from('shopify_compra_itens').select('compra_id, linha, produto_id, titulo, quantidade').in('compra_id', lote).order('compra_id').order('linha').range(de, ate),
        ),
      ),
    ),
    Promise.all(
      emLotes(emailsDosCompradores, 100).map((lote) =>
        todasAsLinhas((de, ate) =>
          supabase
            .from('email_eventos')
            .select('email, tipo, ocorrido_em')
            .eq('campanha_id', c.id)
            .eq('teste', false)
            .in('tipo', [...EVENTOS_DAS_VENDAS])
            .in('email', lote)
            .order('ocorrido_em')
            .order('id')
            .range(de, ate),
        ),
      ),
    ),
    Promise.all(emLotes(compradores).map((lote) => supabase.from('clientes').select('id, nome').in('id', lote))),
    origemDosPedidos(
      createAdminClient(),
      pedidos.map((p) => p.id),
    ),
  ])
  const nomes = new Map<string, string>()
  for (const r of clientes) {
    // Sem o nome a linha mostra "Cliente" com o link: a tela não cai.
    if (r.error) console.error('[email] nomes dos compradores', r.error)
    for (const cl of r.data ?? []) nomes.set(cl.id, cl.nome)
  }

  const todas = montarVendas({
    pedidos,
    emailsDoCliente,
    eventos: eventos.flat(),
    itens: itens.flat().map((i) => ({ compraId: i.compra_id, titulo: i.titulo, quantidade: i.quantidade, produtoId: i.produto_id })),
    nomes,
    produtosDoEmail: produtosNoHtml(html).map((p) => p.id),
    campanhasDoEmail,
    origens: naShopify.ok ? new Map(naShopify.itens) : null,
  })

  const { contam, semEntrega, confirmarAte } = separarSemEntrega(todas, inicio)

  return {
    janela,
    vendas: contam,
    resumo: resumoDasVendas(contam),
    semEntrega: { vendas: semEntrega, receita: resumoDasVendas(semEntrega).receita },
    confirmarEntregaAte: confirmarAte,
    peloLink: !naShopify.ok
      ? { ok: false, motivo: `Não deu para ver na Shopify quais pedidos vieram pelo link: ${naShopify.mensagem}` }
      : campanhasDoEmail.length
        ? { ok: true }
        : semCampanhaNosLinks,
    pedidosLidosEm,
  }
}
