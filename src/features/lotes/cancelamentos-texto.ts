import { formatarData, formatarDataHora, formatarMoeda, formatarNumero } from '@/lib/format'
import type { Tom } from '@/lib/rotulos'
import type { Json } from '@/types'

/**
 * Pedidos cancelados na Olist (Lotes e validades › Cancelamentos): rótulos da tela e as mensagens
 * que vão ao grupo da equipe pelo n8n (o mesmo fluxo dos avisos de validade). Sem nada de servidor:
 * a tela e a rotina usam os mesmos textos.
 */

export type StatusCancelamento = 'pendente' | 'em_transito' | 'devolvendo' | 'conferir' | 'devolvido' | 'sem_devolucao' | 'reativado'

export const SITUACOES_CANCELAMENTO: Record<StatusCancelamento, { rotulo: string; tom: Tom }> = {
  pendente: { rotulo: 'Aguardando decisão', tom: 'alerta' },
  em_transito: { rotulo: 'Em trânsito', tom: 'shopify' },
  devolvendo: { rotulo: 'Devolvendo…', tom: 'neutro' },
  conferir: { rotulo: 'A conferir', tom: 'perigo' },
  devolvido: { rotulo: 'Voltou ao estoque', tom: 'sucesso' },
  sem_devolucao: { rotulo: 'Não voltou ao estoque', tom: 'neutro' },
  reativado: { rotulo: 'Pedido voltou a valer', tom: 'neutro' },
}

export const situacaoDoCancelamento = (status: string) => SITUACOES_CANCELAMENTO[status as StatusCancelamento] ?? SITUACOES_CANCELAMENTO.pendente

/** Casos que ainda pedem alguma ação da equipe. */
export const STATUS_ABERTOS: StatusCancelamento[] = ['pendente', 'conferir', 'em_transito', 'devolvendo']

const NOMES_DOS_CANAIS: Record<string, string> = {
  mercado_livre: 'Mercado Livre',
  shopee: 'Shopee',
  shopify: 'Shopify',
  sem_ecommerce: 'Pedido direto na Olist',
}

/** Cerveja (ou produto) de dentro de um kit, já multiplicada pelos kits do pedido. */
export type ComponenteDoItem = { olist_id: number; sku: string | null; nome: string | null; quantidade: number }
export type ItemDoCancelamento = { olist_id: number; sku: string | null; nome: string; quantidade: number; componentes?: ComponenteDoItem[] }

/** Lote para onde voltou (ou vai voltar) cada cerveja do controle. */
export type DestinoDaDevolucao = {
  olist_id: number
  cerveja_id: string
  nome: string
  sku: string | null
  quantidade: number
  lote_id: string | null
  lote: string | null
  validade: string | null
}

export type DadosDoCancelamento = {
  id: string
  pedido_id: number
  numero: number | null
  numero_ecommerce: string | null
  canal: string
  ecommerce: string | null
  valor: number | null
  data_pedido: string | null
  itens: unknown
  status: string
  teste: boolean
}

export const nomeDoCanal = (c: Pick<DadosDoCancelamento, 'canal' | 'ecommerce'>) => NOMES_DOS_CANAIS[c.canal] ?? c.ecommerce ?? 'Outro canal'

/** "Shopee · pedido 1234 (nº 2412ABC no canal)". */
export function pedidoTexto(c: Pick<DadosDoCancelamento, 'canal' | 'ecommerce' | 'numero' | 'numero_ecommerce' | 'pedido_id'>): string {
  const numero = c.numero === null ? `pedido ${c.pedido_id} (id na Olist)` : `pedido ${c.numero}`
  return `${nomeDoCanal(c)} · ${numero}${c.numero_ecommerce ? ` (nº ${c.numero_ecommerce} no canal)` : ''}`
}

const numeroValido = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : null)
const textoValido = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null)

/** Itens como o banco guarda (lidos na Olist pela rotina); null = ainda não lidos. */
export function itensDoCancelamento(valor: unknown): ItemDoCancelamento[] | null {
  if (!Array.isArray(valor)) return null
  return valor.flatMap((bruto) => {
    const i = bruto as Record<string, unknown>
    const olistId = numeroValido(i?.olist_id)
    const quantidade = numeroValido(i?.quantidade)
    if (olistId === null || quantidade === null) return []
    const componentes = Array.isArray(i.componentes)
      ? (i.componentes as Array<Record<string, unknown>>).flatMap((c) => {
          const id = numeroValido(c?.olist_id)
          const q = numeroValido(c?.quantidade)
          return id === null || q === null ? [] : [{ olist_id: id, sku: textoValido(c.sku), nome: textoValido(c.nome), quantidade: q }]
        })
      : []
    return [{ olist_id: olistId, sku: textoValido(i.sku), nome: textoValido(i.nome) ?? `Produto ${olistId}`, quantidade, ...(componentes.length ? { componentes } : {}) }]
  })
}

/** Destinos como o banco guarda na aprovação. */
export function destinosDaDevolucao(valor: unknown): DestinoDaDevolucao[] {
  if (!Array.isArray(valor)) return []
  return (valor as Array<Record<string, unknown>>).flatMap((d) => {
    const olistId = numeroValido(d?.olist_id)
    const quantidade = numeroValido(d?.quantidade)
    const cervejaId = textoValido(d?.cerveja_id)
    if (olistId === null || quantidade === null || !cervejaId) return []
    return [
      {
        olist_id: olistId,
        cerveja_id: cervejaId,
        nome: textoValido(d.nome) ?? `Produto ${olistId}`,
        sku: textoValido(d.sku),
        quantidade,
        lote_id: textoValido(d.lote_id),
        lote: textoValido(d.lote),
        validade: textoValido(d.validade),
      },
    ]
  })
}

/** Unidades de cada produto cujo estoque saiu com o pedido (kit vira as cervejas de dentro). */
export function produtosDoEstoque(itens: ItemDoCancelamento[]): Array<{ olist_id: number; nome: string; quantidade: number }> {
  const porProduto = new Map<number, { olist_id: number; nome: string; quantidade: number }>()
  const somar = (olistId: number, nome: string, quantidade: number) => {
    const atual = porProduto.get(olistId)
    if (atual) atual.quantidade += quantidade
    else porProduto.set(olistId, { olist_id: olistId, nome, quantidade })
  }
  for (const item of itens) {
    if (item.componentes?.length) for (const c of item.componentes) somar(c.olist_id, c.nome ?? `Produto ${c.olist_id}`, c.quantidade)
    else somar(item.olist_id, item.nome, item.quantidade)
  }
  return [...porProduto.values()].map((p) => ({ ...p, quantidade: Math.round(p.quantidade) }))
}

const un = (n: number) => `${formatarNumero(n)} un.`

/** "1× Kit 12 Stout (12 un. de Stout Lata)" — uma linha por item do pedido. */
export function linhasDosItens(itens: ItemDoCancelamento[]): string[] {
  return itens.map((i) => {
    const dentro = i.componentes?.length ? ` (${i.componentes.map((c) => `${un(c.quantidade)} de ${c.nome ?? `produto ${c.olist_id}`}`).join(', ')})` : ''
    return `${formatarNumero(i.quantidade)}× ${i.nome}${dentro}`
  })
}

const MAX_LINHAS_DE_ITENS = 8

function blocoDosItens(itens: ItemDoCancelamento[] | null): string[] {
  if (itens === null) return ['📦 Itens: ainda lendo na Olist (aparecem no link).']
  if (itens.length === 0) return ['📦 Itens: a Olist não informou (confira o pedido lá).']
  const linhas = linhasDosItens(itens)
  const extras = linhas.length - MAX_LINHAS_DE_ITENS
  return ['📦 Itens:', ...linhas.slice(0, MAX_LINHAS_DE_ITENS).map((l) => `• ${l}`), ...(extras > 0 ? [`• … e mais ${extras} ${extras === 1 ? 'item' : 'itens'}`] : [])]
}

export function linkDoCancelamento(site: string, id: string) {
  return `${site}/lotes/cancelamentos/${id}`
}

const resumoDoCaso = (c: DadosDoCancelamento, link: string) => ({
  id: c.id,
  pedido: c.numero,
  pedido_id: c.pedido_id,
  canal: c.canal,
  numero_ecommerce: c.numero_ecommerce,
  link,
})

/** Evento lote.pedido_cancelado: o aviso no grupo, com o botão para aprovar o retorno ao estoque. */
export function eventoDoCancelamento(c: DadosDoCancelamento, site: string): Json {
  const link = linkDoCancelamento(site, c.id)
  const quando = [c.data_pedido ? `Pedido de ${formatarData(c.data_pedido)}` : null, c.valor ? formatarMoeda(c.valor) : null].filter(Boolean).join(' · ')
  const linhas = [
    c.teste ? '🧪 *MENSAGEM DE TESTE* — pode ignorar\n' : null,
    '🚫 *Pedido cancelado*',
    '',
    `🛒 ${pedidoTexto(c)}`,
    quando ? `📅 ${quando}` : null,
    ...blocoDosItens(itensDoCancelamento(c.itens)),
    '',
    'O estoque *não volta sozinho* na Olist. O produto está na empresa ou ainda em trânsito?',
    '',
    `👉 Aprove o retorno ao estoque: ${link}`,
  ].filter((l): l is string => l !== null)
  return { mensagem: linhas.join('\n'), botao: { texto: 'Aprovar retorno', url: link }, teste: c.teste, status: c.status, cancelamento: resumoDoCaso(c, link) }
}

export type DecisaoDoCancelamento =
  | { status: 'em_transito'; autor: string; quando: string }
  | { status: 'devolvido'; autor: string; quando: string; destinos: DestinoDaDevolucao[] }
  | { status: 'sem_devolucao'; autor: string; quando: string; motivo: string }

/** Evento lote.cancelamento_tratado: a confirmação da decisão no grupo (quem, quando e o quê). */
export function eventoDaDecisao(c: DadosDoCancelamento, decisao: DecisaoDoCancelamento, site: string): Json {
  const link = linkDoCancelamento(site, c.id)
  const quem = `*${decisao.autor}* em ${formatarDataHora(decisao.quando)}`
  const corpo =
    decisao.status === 'em_transito'
      ? ['🚚 *Cancelamento em trânsito*', '', `🛒 ${pedidoTexto(c)}`, `👤 Marcado por ${quem}`, '', `O produto ainda não voltou. Quando chegar, aprove o retorno ao estoque: ${link}`]
      : decisao.status === 'devolvido'
        ? [
            '✅ *Estoque devolvido*',
            '',
            `🛒 ${pedidoTexto(c)}`,
            `👤 Aprovado por ${quem}`,
            ...(decisao.destinos.length
              ? decisao.destinos.map((d) => `📦 ${un(d.quantidade)} ${d.nome} → ${d.lote ? `lote ${d.lote}` : 'sem lote'}`)
              : ['📦 Os itens do pedido voltaram ao estoque da Olist.']),
          ]
        : ['⛔ *Não volta ao estoque*', '', `🛒 ${pedidoTexto(c)}`, `👤 Decidido por ${quem}`, `📝 ${decisao.motivo}`]
  const linhas = [c.teste ? '🧪 *MENSAGEM DE TESTE* — pode ignorar\n' : null, ...corpo].filter((l): l is string => l !== null)
  return {
    mensagem: linhas.join('\n'),
    ...(decisao.status === 'em_transito' ? { botao: { texto: 'Aprovar retorno', url: link } } : {}),
    teste: c.teste,
    status: decisao.status,
    cancelamento: resumoDoCaso(c, link),
    decisao: { autor: decisao.autor, quando: decisao.quando, ...(decisao.status === 'sem_devolucao' ? { motivo: decisao.motivo } : {}) },
  }
}
