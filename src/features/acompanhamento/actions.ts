'use server'

import { revalidatePath } from 'next/cache'
import { exigirEquipe } from '@/lib/auth'
import { falha, sucesso } from '@/lib/acoes'
import { createAdminClient } from '@/lib/supabase/admin'
import { whatsappConfirmado, enviarCodigo, conferirCodigo } from '@/features/pre-vendas/publico/verificacao'
import { normalizarRastreio, rastreioDaAtividade, TIPO_RASTREIO } from './rastreio'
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

/** Salva ou remove o rastreio sem expor o link no histórico descritivo. */
export async function salvarRastreio(id: string, entrada: string | null) {
  const { supabase } = await exigirEquipe()
  if (entrada !== null && typeof entrada !== 'string') return falha('Informe um link válido ou um código de rastreio.')
  const valor = entrada === null ? null : normalizarRastreio(entrada)
  if (entrada !== null && !valor) return falha('Informe um link válido ou um código de rastreio.')
  const { data: pedido, error: erroPedido } = await supabase.from('pedidos').select('id, cliente_id, status').eq('id', id).maybeSingle()
  if (erroPedido || !pedido || pedido.status === 'cancelado') return falha('Pedido não encontrado ou cancelado.')
  const { error } = await supabase.from('atividades').insert({
    pedido_id: pedido.id, cliente_id: pedido.cliente_id, tipo: TIPO_RASTREIO,
    descricao: valor ? 'Rastreio atualizado.' : 'Rastreio removido.', dados: { valor },
  })
  if (error) return falha('Não foi possível salvar o rastreio. Tente novamente.')
  revalidatePath(`/pedidos/${id}`)
  revalidatePath('/grupo-vip')
  return sucesso(valor ? 'Rastreio salvo para o cliente.' : 'Rastreio removido.')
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
    ? await db.from('atividades').select('pedido_id, tipo, dados').in('pedido_id', ids).in('tipo', [TIPO_ACOMPANHAMENTO, TIPO_RASTREIO]).order('criado_em', { ascending: false }).order('id', { ascending: false })
    : { data: [], error: null }
  if (erroAtividades) throw new Error('Não foi possível consultar o acompanhamento.')
  const statusPorPedido = new Map<string, StatusAcompanhamento>()
  const rastreioPorPedido = new Map<string, string | null>()
  for (const atividade of atividades ?? []) {
    if (!atividade.pedido_id) continue
    if (atividade.tipo === TIPO_RASTREIO && !rastreioPorPedido.has(atividade.pedido_id)) {
      rastreioPorPedido.set(atividade.pedido_id, rastreioDaAtividade(atividade.dados))
    } else if (atividade.tipo === TIPO_ACOMPANHAMENTO) {
      const status = statusDaAtividade(atividade.dados)
      if (status && !statusPorPedido.has(atividade.pedido_id)) statusPorPedido.set(atividade.pedido_id, status)
    }
  }
  // Envia ao navegador somente os dados necessários para a lista.
  return (data ?? []).map((pedido) => ({
    id: pedido.id, numero: pedido.numero, criado_em: pedido.criado_em,
    total: pedido.total, caixa: pedido.caixa, status_acompanhamento: statusPorPedido.get(pedido.id) ?? null,
    rastreio: rastreioPorPedido.get(pedido.id) ?? null,
  }))
}
