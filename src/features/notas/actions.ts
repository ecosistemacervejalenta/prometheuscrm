'use server'

import { revalidatePath } from 'next/cache'

import { pedirARotinaEstoque } from '@/features/olist/rotina-estoque'
import { falha, sucesso, traduzirErro, type EstadoAcao } from '@/lib/acoes'
import { exigirEquipe } from '@/lib/auth'

import { cpfValido } from './olist-corpo'

/**
 * Nota fiscal do Grupo VIP na Olist (para usar o Olist Envios). A equipe pede pelo pedido do CRM;
 * o banco confere CPF, endereço, caixa e frete (pedir_nota_vip_olist) e o servidor cria na Olist o
 * cliente, os produtos #VIP, o pedido e a nota (features/notas/olist.ts).
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

/** `confirmado`: a equipe conferiu na Olist que o envio anterior (sem resposta) não criou o pedido. */
export async function gerarNotaNaOlist(pedidoId: string, confirmado = false): Promise<EstadoAcao> {
  const { supabase } = await exigirEquipe()
  if (!UUID.test(pedidoId)) return falha('Pedido inválido.')
  const { error } = await supabase.rpc('pedir_nota_vip_olist', { p_pedido: pedidoId, p_confirmado: confirmado })
  if (error) return falha(traduzirErro(error))

  const resposta = await pedirARotinaEstoque({ acao: 'nota-vip', pedido: pedidoId })
  revalidatePath(`/pedidos/${pedidoId}`)
  revalidatePath('/pedidos')
  if (!('notaVip' in resposta)) {
    // O servidor não respondeu: não dá para saber até onde chegou na Olist.
    const motivo = 'mensagem' in resposta ? resposta.mensagem : 'sem resposta do servidor'
    return falha(`Não deu para confirmar a nota (${motivo}). Espere alguns minutos e recarregue a página antes de tentar de novo.`)
  }
  return resposta.notaVip.situacao === 'nota_gerada' ? sucesso(resposta.notaVip.mensagem) : falha(resposta.notaVip.mensagem)
}

/**
 * CPF do cliente para a nota: fica no cadastro dele para sempre (o link da pré-venda não pede) e
 * vale para todos os pedidos. Salvo do pedido, da página do cliente ou da conversa no Atendimento.
 */
export async function salvarCpfDoCliente(pedidoId: string | null, clienteId: string, cpf: string): Promise<EstadoAcao> {
  const { supabase } = await exigirEquipe()
  if (!UUID.test(clienteId)) return falha('Cliente inválido.')
  const digitos = cpf.replace(/\D/g, '')
  if (!cpfValido(digitos)) return falha('CPF inválido: confira os 11 números.')
  const { error } = await supabase.from('clientes').update({ cpf: digitos }).eq('id', clienteId)
  if (error) return falha(traduzirErro(error))
  revalidatePath(`/clientes/${clienteId}`)
  revalidatePath('/atendimento')
  if (pedidoId && UUID.test(pedidoId)) revalidatePath(`/pedidos/${pedidoId}`)
  return sucesso('CPF salvo no cadastro do cliente.')
}
