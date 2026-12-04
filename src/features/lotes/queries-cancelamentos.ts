import 'server-only'

import { exigirEquipe } from '@/lib/auth'

import {
  destinosDaDevolucao,
  itensDoCancelamento,
  STATUS_ABERTOS,
  type DestinoDaDevolucao,
  type ItemDoCancelamento,
  type StatusCancelamento,
} from './cancelamentos-texto'
import type { EntregaDoAviso } from './queries'

/** Pedidos cancelados na Olist que esperam (ou esperaram) a decisão da equipe sobre o estoque. */

export type ResumoDoCancelamento = {
  id: string
  pedido_id: number
  numero: number | null
  numero_ecommerce: string | null
  canal: string
  ecommerce: string | null
  valor: number | null
  data_pedido: string | null
  itens: ItemDoCancelamento[] | null
  status: StatusCancelamento
  teste: boolean
  detectado_em: string
  em_transito_desde: string | null
  resolvido_em: string | null
  erro: string | null
}

export type LoteParaDevolucao = { id: string; lote: string; validade: string; quantidade: number }

/** Cerveja do controle de lotes que está no pedido: para qual lote as unidades podem voltar. */
export type CervejaDaDevolucao = {
  olist_id: number
  cerveja_id: string
  nome: string
  sku: string | null
  foto_url: string | null
  quantidade: number
  sugerido: string | null
  lotes: LoteParaDevolucao[]
}

export type DetalheDoCancelamento = ResumoDoCancelamento & {
  destinos: DestinoDaDevolucao[]
  estoques: Array<{ olist_id: number; antes: number | null; depois: number | null }>
  devolvido_em: string | null
  sem_devolucao_motivo: string | null
  pessoas: { emTransito: string | null; devolucao: string | null; semDevolucao: string | null }
  aviso: { entrega: EntregaDoAviso; erro: string | null } | null
  cervejas: CervejaDaDevolucao[]
}

const CAMPOS = 'id, pedido_id, numero, numero_ecommerce, canal, ecommerce, valor, data_pedido, itens, status, teste, detectado_em, em_transito_desde, resolvido_em, erro'

type Linha = Omit<ResumoDoCancelamento, 'itens' | 'status' | 'valor'> & { itens: unknown; status: string; valor: number | string | null }

const paraResumo = (l: Linha): ResumoDoCancelamento => ({
  ...l,
  valor: l.valor === null ? null : Number(l.valor),
  status: l.status as StatusCancelamento,
  itens: itensDoCancelamento(l.itens),
})

/** Quantos casos pedem decisão agora (aguardando ou a conferir) e quantos aguardam o produto voltar. */
export async function contarCancelamentosAbertos(): Promise<{ decidir: number; emTransito: number }> {
  const { supabase } = await exigirEquipe()
  const { data, error } = await supabase.from('lotes_cancelamentos').select('status').in('status', STATUS_ABERTOS)
  if (error) {
    console.error('[lotes] cancelamentos abertos', error.message)
    return { decidir: 0, emTransito: 0 }
  }
  return {
    decidir: data.filter((c) => c.status === 'pendente' || c.status === 'conferir' || c.status === 'devolvendo').length,
    emTransito: data.filter((c) => c.status === 'em_transito').length,
  }
}

/** Abertos (todos) ou resolvidos (últimos 60 dias), do mais recente para o mais antigo. */
export async function listarCancelamentos(ver: 'abertos' | 'resolvidos'): Promise<ResumoDoCancelamento[]> {
  const { supabase } = await exigirEquipe()
  let consulta = supabase.from('lotes_cancelamentos').select(CAMPOS)
  consulta =
    ver === 'abertos'
      ? consulta.in('status', STATUS_ABERTOS).order('detectado_em', { ascending: false }).limit(500)
      : consulta
          .not('status', 'in', `(${STATUS_ABERTOS.join(',')})`)
          .gte('detectado_em', new Date(Date.now() - 60 * 86_400_000).toISOString())
          .order('resolvido_em', { ascending: false, nullsFirst: false })
          .limit(300)
  const { data, error } = await consulta
  if (error) throw error
  return (data as Linha[]).map(paraResumo)
}

function entregaDoEvento(evento: { status: string; tentativas: number; ultimo_erro: string | null } | null): { entrega: EntregaDoAviso; erro: string | null } | null {
  if (!evento) return null
  const entrega: EntregaDoAviso =
    evento.status === 'enviado'
      ? 'entregue'
      : evento.status === 'ignorado'
        ? 'sem_webhook'
        : evento.status === 'erro'
          ? 'falhou'
          : evento.tentativas > 0
            ? 'tentando'
            : 'na_fila'
  return { entrega, erro: evento.ultimo_erro }
}

const numero = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : v === null || v === undefined || v === '' ? null : Number.isFinite(Number(v)) ? Number(v) : null)

export async function obterCancelamento(id: string): Promise<DetalheDoCancelamento | null> {
  if (!/^[0-9a-f-]{36}$/.test(id)) return null
  const { supabase } = await exigirEquipe()
  const { data, error } = await supabase
    .from('lotes_cancelamentos')
    .select(
      `${CAMPOS}, destinos, estoques, devolvido_em, sem_devolucao_motivo, em_transito_por, devolucao_por, sem_devolucao_por, ` +
        'aviso:eventos_integracao!lotes_cancelamentos_aviso_evento_id_fkey(status, tentativas, ultimo_erro)',
    )
    .eq('id', id)
    .maybeSingle()
  if (error) throw error
  if (!data) return null
  const linha = data as unknown as Linha & {
    destinos: unknown
    estoques: unknown
    devolvido_em: string | null
    sem_devolucao_motivo: string | null
    em_transito_por: string | null
    devolucao_por: string | null
    sem_devolucao_por: string | null
    aviso: { status: string; tentativas: number; ultimo_erro: string | null } | null
  }

  const ids = [linha.em_transito_por, linha.devolucao_por, linha.sem_devolucao_por].filter((v): v is string => Boolean(v))
  const aberto = STATUS_ABERTOS.includes(linha.status as StatusCancelamento)
  const [{ data: perfis }, { data: cervejas, error: erroCervejas }] = await Promise.all([
    ids.length ? supabase.from('perfis').select('id, nome').in('id', ids) : Promise.resolve({ data: [] as Array<{ id: string; nome: string | null }> }),
    aberto ? supabase.rpc('lotes_para_devolucao', { p_id: id }) : Promise.resolve({ data: [] as unknown, error: null }),
  ])
  if (erroCervejas) console.error('[lotes] lotes para a devolução', erroCervejas.message)
  const nome = (perfilId: string | null) => (perfilId ? (perfis ?? []).find((p) => p.id === perfilId)?.nome?.trim() || 'equipe' : null)

  return {
    ...paraResumo(linha),
    destinos: destinosDaDevolucao(linha.destinos),
    estoques: Array.isArray(linha.estoques)
      ? (linha.estoques as Array<Record<string, unknown>>).flatMap((e) => {
          const olistId = numero(e?.olist_id)
          return olistId === null ? [] : [{ olist_id: olistId, antes: numero(e.antes), depois: numero(e.depois) }]
        })
      : [],
    devolvido_em: linha.devolvido_em,
    sem_devolucao_motivo: linha.sem_devolucao_motivo,
    pessoas: { emTransito: nome(linha.em_transito_por), devolucao: nome(linha.devolucao_por), semDevolucao: nome(linha.sem_devolucao_por) },
    aviso: entregaDoEvento(linha.aviso),
    cervejas: Array.isArray(cervejas) ? (cervejas as CervejaDaDevolucao[]) : [],
  }
}
