import type { Metadata } from 'next'
import { createAdminClient } from '@/lib/supabase/admin'
import { MinhasCaixas } from '@/features/acompanhamento/components/minhas-caixas'
export const metadata: Metadata = { title: 'Minhas caixas', robots: { index: false, follow: false } }
export default async function PaginaMinhasCaixas() {
  const db = createAdminClient()
  const { data, error } = await db.from('vw_pre_vendas')
    .select('id, titulo, slug, previsao_entrega').eq('status_efetivo', 'ativa').order('criado_em', { ascending: false })
  if (error) console.error('[minhas-caixas] pré-vendas', error.message)
  const ids = (data ?? []).flatMap((venda) => venda.id ? [venda.id] : [])
  const { data: itens, error: erroItens } = ids.length
    ? await db.from('vw_pre_venda_itens').select('pre_venda_id, imagem_url, fotos, ordem').in('pre_venda_id', ids).order('ordem')
    : { data: [], error: null }
  if (erroItens) console.error('[minhas-caixas] fotos das pré-vendas', erroItens.message)
  const preVendas = (data ?? []).flatMap((venda) => venda.slug && venda.titulo
    ? [{ titulo: venda.titulo, slug: venda.slug, previsao: venda.previsao_entrega,
         imagem: (itens ?? []).filter((item) => item.pre_venda_id === venda.id).map((item) => item.imagem_url || item.fotos?.[0]).find(Boolean) ?? null }]
    : [])
  return <MinhasCaixas preVendas={preVendas} erroPreVendas={Boolean(error)} />
}
