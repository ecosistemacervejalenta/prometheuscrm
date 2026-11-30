import 'server-only'

import { listarCustosOlist, obterComponentesDoKitOlist } from '@/features/olist/api'
import { obterTokenOlist } from '@/features/olist/token'
import type { createAdminClient } from '@/lib/supabase/admin'

import { montarCatalogo, produtoDoSku, type CatalogoDeCustos, type ProdutoDeCusto } from './calculo'

/**
 * Catálogo de custos da Olist (tabela olist_custos): o CRM só LÊ a Olist aqui. A listagem de
 * produtos já traz o preço de custo e o custo médio — o catálogo inteiro custa ~9 chamadas —,
 * então ele é relido a cada 6 horas e na hora, pelo botão "Atualizar custos da Olist".
 */

type Admin = ReturnType<typeof createAdminClient>

/** Depois disso o catálogo é relido na próxima rodada. */
export const VALIDADE_DO_CATALOGO_MS = 6 * 3600_000
/** Kits sem preço de custo lidos por rodada (1 chamada à Olist cada). */
const KITS_POR_RODADA = 8

const mensagemDe = (erro: unknown) => (erro instanceof Error ? erro.message : 'Erro inesperado ao ler a Olist.')

/** Relê o custo de todos os produtos na Olist e grava no catálogo. */
export async function atualizarCatalogoDeCustos(supabase: Admin): Promise<{ produtos: number }> {
  try {
    const token = await obterTokenOlist(supabase)
    const lista = await listarCustosOlist(token)
    if (lista.length === 0) throw new Error('A Olist não devolveu nenhum produto.')
    const lidoEm = new Date().toISOString()
    for (let i = 0; i < lista.length; i += 500) {
      const { error } = await supabase.from('olist_custos').upsert(
        lista.slice(i, i + 500).map((p) => ({
          olist_id: p.id,
          sku: p.sku,
          nome: p.nome,
          tipo: p.tipo,
          situacao: p.situacao,
          preco_custo: p.precoCusto,
          custo_medio: p.custoMedio,
          lido_em: lidoEm,
        })),
        { onConflict: 'olist_id' },
      )
      if (error) throw error
    }
    await supabase.from('ml_conferencia').update({ custos_lidos_em: lidoEm, custos_erro: null }).eq('id', 1)
    return { produtos: lista.length }
  } catch (erro) {
    console.error('[conferencia-ml] catálogo de custos', erro)
    await supabase.from('ml_conferencia').update({ custos_erro: mensagemDe(erro).slice(0, 500) }).eq('id', 1)
    throw erro
  }
}

type ComponenteGravado = { olist_id?: unknown; quantidade?: unknown }

function componentesDe(valor: unknown): ProdutoDeCusto['componentes'] {
  if (!Array.isArray(valor)) return null
  const lista = (valor as ComponenteGravado[]).flatMap((c) =>
    typeof c?.olist_id === 'number' && Number(c.quantidade) > 0 ? [{ olist_id: c.olist_id, quantidade: Number(c.quantidade) }] : [],
  )
  return lista.length ? lista : null
}

/** Catálogo inteiro em memória (por SKU e por id da Olist). */
export async function carregarCatalogo(supabase: Admin): Promise<CatalogoDeCustos> {
  const produtos: ProdutoDeCusto[] = []
  for (let inicio = 0; ; inicio += 1000) {
    const { data, error } = await supabase
      .from('olist_custos')
      .select('olist_id, sku, tipo, situacao, preco_custo, custo_medio, componentes')
      .order('olist_id')
      .range(inicio, inicio + 999)
    if (error) throw error
    for (const p of data ?? []) {
      produtos.push({
        olist_id: p.olist_id,
        sku: p.sku,
        tipo: p.tipo,
        situacao: p.situacao,
        preco_custo: Number(p.preco_custo) || 0,
        custo_medio: Number(p.custo_medio) || 0,
        componentes: componentesDe(p.componentes),
      })
    }
    if ((data ?? []).length < 1000) break
  }
  return montarCatalogo(produtos)
}

/**
 * Kit vendido que está na Olist sem preço de custo: lê as cervejas do kit (1 chamada) para o
 * custo sair da soma delas. Falha aqui não derruba a conferência — o item fica "sem custo".
 */
export async function completarKits(supabase: Admin, catalogo: CatalogoDeCustos, skus: Array<string | null>): Promise<void> {
  const kits = new Map<number, ProdutoDeCusto>()
  for (const sku of skus) {
    const p = produtoDoSku(sku, catalogo)
    if (p && p.tipo === 'K' && p.preco_custo <= 0 && p.custo_medio <= 0 && !p.componentes) kits.set(p.olist_id, p)
  }
  if (kits.size === 0) return
  let token: string
  try {
    token = await obterTokenOlist(supabase)
  } catch (erro) {
    console.error('[conferencia-ml] kits: Olist indisponível', erro)
    return
  }
  for (const kit of [...kits.values()].slice(0, KITS_POR_RODADA)) {
    try {
      const partes = await obterComponentesDoKitOlist(token, kit.olist_id)
      if (partes.length === 0) continue
      const componentes = partes.map((c) => ({ olist_id: c.id, sku: c.sku, nome: c.nome, quantidade: c.quantidade }))
      await supabase.from('olist_custos').update({ componentes, componentes_lidos_em: new Date().toISOString() }).eq('olist_id', kit.olist_id)
      kit.componentes = componentes.map((c) => ({ olist_id: c.olist_id, quantidade: c.quantidade }))
    } catch (erro) {
      console.error('[conferencia-ml] kit sem custo', kit.olist_id, erro)
    }
  }
}
