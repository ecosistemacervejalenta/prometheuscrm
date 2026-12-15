'use server'

import { revalidatePath } from 'next/cache'
import { exigirEquipe } from '@/lib/auth'
import { falha, sucesso } from '@/lib/acoes'
import { createAdminClient } from '@/lib/supabase/admin'
import { whatsappConfirmado, enviarCodigo, conferirCodigo } from '@/features/pre-vendas/publico/verificacao'
import { ETAPAS, TIPO_ACOMPANHAMENTO, statusDaAtividade, type StatusAcompanhamento } from './status'

export async function definirAcompanhamento(id: string, status: StatusAcompanhamento) {
  const { supabase } = await exigirEquipe()
  if (!ETAPAS.some((etapa) => etapa.id === status)) return falha('Status inválido.')
  const { data: pedido, error: erroPedido } = await supabase.from('pedidos').select('id, numero, cliente_id, status').eq('id', id).maybeSingle()
  if (erroPedido || !pedido || pedido.status === 'cancelado') return falha('Pedido não encontrado ou cancelado.')
  const etapa = ETAPAS.find((item) => item.id === status)!
  const { error } = await supabase.from('atividades').insert({
    pedido_id: pedido.id, cliente_id: pedido.cliente_id, tipo: TIPO_ACOMPANHAMENTO,
    descricao: `Acompanhamento atualizado: ${etapa.titulo}.`, dados: { status },
  })
  if (error) return falha('Não foi possível atualizar o acompanhamento. Tente novamente.')
  revalidatePath(`/pedidos/${id}`)
  revalidatePath('/grupo-vip')
  return sucesso('Acompanhamento atualizado.')
}

export async function solicitarAcesso(whatsapp: string) { return enviarCodigo(whatsapp) }
export async function confirmarAcesso(whatsapp: string, codigo: string) { return conferirCodigo(whatsapp, codigo) }

export async function minhasCaixas() {
  const numero = await whatsappConfirmado()
  if (!numero) return null
  const db = createAdminClient()
  const { data: cliente, error: erroCliente } = await db.from('clientes').select('id').eq('whatsapp', numero).maybeSingle()
  if (erroCliente) throw new Error('Não foi possível consultar suas caixas.')
  if (!cliente) return []
  const { data, error } = await db.from('pedidos').select('*').eq('cliente_id', cliente.id).in('caixa', ['aberta', 'fechada']).neq('status', 'cancelado').order('criado_em', { ascending: false })
  if (error) throw new Error('Não foi possível consultar suas caixas.')
  const ids = (data ?? []).map((pedido) => pedido.id)
  const { data: atividades, error: erroAtividades } = ids.length
    ? await db.from('atividades').select('pedido_id, dados').in('pedido_id', ids).eq('tipo', TIPO_ACOMPANHAMENTO).order('criado_em', { ascending: false }).order('id', { ascending: false })
    : { data: [], error: null }
  if (erroAtividades) throw new Error('Não foi possível consultar o acompanhamento.')
  const statusPorPedido = new Map<string, StatusAcompanhamento>()
  for (const atividade of atividades ?? []) {
    const status = statusDaAtividade(atividade.dados)
    if (atividade.pedido_id && status && !statusPorPedido.has(atividade.pedido_id)) statusPorPedido.set(atividade.pedido_id, status)
  }
  // Envia ao navegador somente os dados necessários para a lista.
  return (data ?? []).map((pedido) => ({
    id: pedido.id, numero: pedido.numero, criado_em: pedido.criado_em,
    total: pedido.total, caixa: pedido.caixa, status_acompanhamento: statusPorPedido.get(pedido.id) ?? null,
  }))
}
