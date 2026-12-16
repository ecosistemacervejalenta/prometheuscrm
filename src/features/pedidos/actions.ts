'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { z } from 'zod'

import { errosDeValidacao, falha, sucesso, traduzirErro, type EstadoAcao } from '@/lib/acoes'
import { exigirEquipe } from '@/lib/auth'
import { formatarMoeda } from '@/lib/format'
import { STATUS_PAGAMENTO, STATUS_PEDIDO } from '@/lib/rotulos'
import { createAdminClient } from '@/lib/supabase/admin'
import { dinheiroOpcional, textoOpcional } from '@/lib/validacao'
import type { SituacaoCaixa, StatusPagamento, StatusPedido } from '@/types'

import { agendarProcessamentoDeEventos } from '../integracoes/eventos'
import { agendarEnvioEstoqueOlist } from '../olist/rotina-estoque'
import { garantirFreteDoPedido } from '../shopify/frete'

function atualizarTelas(id?: string) {
  if (id) revalidatePath(`/pedidos/${id}`)
  revalidatePath('/pedidos')
  revalidatePath('/grupo-vip')
  revalidatePath('/pre-vendas', 'layout')
  revalidatePath('/')
}

const esquemaPedidoManual = z.object({
  cliente_id: z.uuid('Selecione o cliente.'),
  pre_venda_id: z.preprocess((v) => (v ? String(v) : undefined), z.uuid().optional()),
  canal: z.enum(['grupo_vip', 'whatsapp', 'loja', 'shopify', 'app']),
  itens: z.preprocess(
    (v) => {
      try {
        return JSON.parse(String(v ?? '[]'))
      } catch {
        return []
      }
    },
    z
      .array(z.object({ produto_id: z.uuid(), quantidade: z.number().int().positive() }))
      .min(1, 'Adicione pelo menos uma cerveja.'),
  ),
  taxa_entrega: dinheiroOpcional,
  desconto: dinheiroOpcional,
  observacoes: textoOpcional,
})

export async function criarPedidoManual(_: EstadoAcao, formData: FormData): Promise<EstadoAcao> {
  const { supabase } = await exigirEquipe()
  const dados = esquemaPedidoManual.safeParse(Object.fromEntries(formData))
  if (!dados.success) return errosDeValidacao(dados.error)

  const { data, error } = await supabase.rpc('criar_pedido', {
    p_cliente_id: dados.data.cliente_id,
    p_itens: dados.data.itens,
    p_pre_venda_id: dados.data.pre_venda_id,
    p_canal: dados.data.canal,
    p_origem: 'manual',
    p_observacoes: dados.data.observacoes ?? undefined,
    p_taxa_entrega: dados.data.taxa_entrega,
    p_desconto: dados.data.desconto,
  })
  if (error) return falha(traduzirErro(error))

  agendarProcessamentoDeEventos()
  await agendarEnvioEstoqueOlist() // pedido de pré-venda baixa o estoque na Olist
  atualizarTelas()
  redirect(`/pedidos/${data.id}`)
}

/** Registra que a cobrança foi enviada pelo WhatsApp (pendente → cobrado). */
export async function registrarCobranca(id: string): Promise<EstadoAcao> {
  const { supabase } = await exigirEquipe()
  const { error } = await supabase.rpc('registrar_cobranca', { p_pedido_id: id })
  if (error) return falha(traduzirErro(error))
  agendarProcessamentoDeEventos()
  atualizarTelas(id)
  return sucesso('Cobrança registrada.')
}

/**
 * Desfaz a última cobrança registrada (o "Cobrar" foi clicado sem querer). Sem outra
 * cobrança antes dela, o pagamento volta de "cobrado" para "pendente".
 */
export async function desfazerCobranca(id: string): Promise<EstadoAcao> {
  const { supabase } = await exigirEquipe()
  const { data: p } = await supabase.from('pedidos').select('numero, cliente_id, status_pagamento, cobrancas_enviadas').eq('id', id).maybeSingle()
  if (!p) return falha('Pedido não encontrado.')
  if (p.status_pagamento !== 'cobrado' || p.cobrancas_enviadas < 1) return falha('Este pedido não tem cobrança para desfazer.')

  const restantes = p.cobrancas_enviadas - 1
  // A cobrança anterior (se houver) volta a ser a "última".
  const { data: anterior } = await supabase
    .from('atividades')
    .select('criado_em')
    .eq('pedido_id', id)
    .eq('tipo', 'cobranca_enviada')
    .order('criado_em', { ascending: false })
    .range(1, 1)
  const { data: feito, error } = await supabase
    .from('pedidos')
    .update({
      cobrancas_enviadas: restantes,
      ultima_cobranca_em: restantes > 0 ? (anterior?.[0]?.criado_em ?? null) : null,
      status_pagamento: restantes > 0 ? 'cobrado' : 'pendente',
    })
    .eq('id', id)
    .eq('status_pagamento', 'cobrado')
    .eq('cobrancas_enviadas', p.cobrancas_enviadas)
    .select('id')
  if (error) return falha(traduzirErro(error))
  if (!feito?.length) return falha('O pedido mudou enquanto isso. Atualize a página e tente de novo.')

  await supabase.from('atividades').insert({
    cliente_id: p.cliente_id,
    pedido_id: id,
    tipo: 'cobranca_desfeita',
    descricao: `Cobrança do pedido #${p.numero} desfeita: foi registrada por engano`,
  })
  agendarProcessamentoDeEventos()
  atualizarTelas(id)
  return sucesso(restantes > 0 ? `Última cobrança desfeita. Ficam ${restantes} cobrança(s).` : 'Cobrança desfeita: o pagamento voltou para pendente.')
}

export async function definirPagamento(id: string, status: StatusPagamento, forma?: string): Promise<EstadoAcao> {
  const { supabase } = await exigirEquipe()
  const { error } = await supabase
    .from('pedidos')
    .update({ status_pagamento: status, ...(forma ? { forma_pagamento: forma } : {}) })
    .eq('id', id)
  if (error) return falha(traduzirErro(error))
  agendarProcessamentoDeEventos()
  atualizarTelas(id)
  return sucesso(`Pagamento: ${STATUS_PAGAMENTO[status].rotulo.toLowerCase()}.`)
}

export async function definirStatusPedido(id: string, status: StatusPedido): Promise<EstadoAcao> {
  const { supabase, perfil } = await exigirEquipe()
  if (status === 'cancelado' && perfil.papel !== 'admin') {
    const { data: pedido, error: erro } = await supabase.from('pedidos').select('caixa').eq('id', id).maybeSingle()
    if (erro || !pedido) return falha('Pedido não encontrado.')
    if (pedido.caixa) return falha('Somente administradores podem cancelar uma Caixa VIP.')
  }
  const { error } = await supabase.from('pedidos').update({ status }).eq('id', id)
  if (error) return falha(traduzirErro(error))
  agendarProcessamentoDeEventos()
  await agendarEnvioEstoqueOlist() // cancelar devolve o estoque na Olist; reabrir baixa de novo
  atualizarTelas(id)
  return sucesso(`Pedido marcado como ${STATUS_PEDIDO[status].rotulo.toLowerCase()}.`)
}

/**
 * Caixa VIP: a equipe fecha a caixa para cobrar (o cliente deixou aberta) ou reabre.
 * Fechada ou aberta, compras novas do cliente continuam entrando nela até o pedido ser separado.
 * Ao fechar, o frete "a cotar" é calculado antes (Olist Envios pela Shopify, quando conectada),
 * para a cobrança já sair com o valor da caixa inteira.
 */
export async function definirCaixa(id: string, caixa: SituacaoCaixa): Promise<EstadoAcao> {
  const { supabase } = await exigirEquipe()
  // Chave secreta só para o cálculo do frete: as credenciais da Shopify ficam no Vault, fora do alcance da sessão da equipe.
  const calculo = caixa === 'fechada' ? await garantirFreteDoPedido(createAdminClient(), id) : null
  const { data, error } = await supabase.from('pedidos').update({ caixa }).eq('id', id).not('caixa', 'is', null).select('frete')
  if (error) return falha(traduzirErro(error))
  atualizarTelas(id)
  if (caixa === 'aberta') return sucesso('Caixa reaberta: o cliente pode continuar juntando cervejas.')
  if (data?.[0]?.frete === 'a_cotar') {
    return sucesso(
      calculo?.situacao === 'nao_calculado'
        ? 'Caixa fechada. O frete não pôde ser calculado sozinho: informe o valor antes de cobrar o cliente.'
        : 'Caixa fechada. O frete ainda está a cotar: informe o valor antes de cobrar o cliente.',
    )
  }
  if (calculo?.situacao === 'calculado') {
    return sucesso(`Caixa fechada. Frete calculado: ${formatarMoeda(calculo.valor)} (${calculo.servico}). Agora é só cobrar o cliente.`)
  }
  return sucesso('Caixa fechada. Agora é só cobrar o cliente.')
}

const esquemaEdicaoCaixa = z
  .object({
    pedidoId: z.uuid(),
    itens: z.array(z.object({ itemId: z.uuid(), quantidade: z.number().int().min(0).max(999) })).max(100),
    novos: z
      .array(z.object({ preVendaId: z.uuid(), produtoId: z.uuid(), quantidade: z.number().int().min(1).max(999) }))
      .max(50),
  })
  .refine((d) => d.itens.length + d.novos.length > 0)

export type EdicaoDaCaixa = z.input<typeof esquemaEdicaoCaixa>

type ResultadoEdicao = { alterado?: boolean; frete_refazer?: boolean; frete_conferir?: boolean; pago?: number; slugs?: string[] }

/**
 * Caixa VIP: a equipe muda as quantidades (0 = tirar) e acrescenta cervejas de qualquer
 * pré-venda — o caminho para o que o link recusa (caixa paga, pré-venda encerrada, separada).
 * O banco confere o estoque, ajusta o pagamento e devolve à Olist o que saiu; aqui o frete
 * pelo peso é recalculado na hora, para a mensagem já dizer o que falta cobrar ou devolver.
 */
export async function editarItensDaCaixa(entrada: EdicaoDaCaixa): Promise<EstadoAcao> {
  const { supabase } = await exigirEquipe()
  const dados = esquemaEdicaoCaixa.safeParse(entrada)
  if (!dados.success) return falha('Confira as quantidades e tente de novo.')
  const { pedidoId, itens, novos } = dados.data

  const { data, error } = await supabase.rpc('editar_itens_caixa', {
    p_pedido_id: pedidoId,
    p_itens: itens.map((i) => ({ item_id: i.itemId, quantidade: i.quantidade })),
    p_novos: novos.map((n) => ({ pre_venda_id: n.preVendaId, produto_id: n.produtoId, quantidade: n.quantidade })),
  })
  if (error) return falha(traduzirErro(error))
  const r = (data ?? {}) as ResultadoEdicao
  if (!r.alterado) return sucesso('Nada mudou na caixa.')

  await agendarEnvioEstoqueOlist() // o que saiu volta à Olist; o que entrou baixa
  agendarProcessamentoDeEventos()
  // Chave secreta só para o cálculo do frete: as credenciais da Shopify ficam no Vault.
  const frete = r.frete_refazer ? await garantirFreteDoPedido(createAdminClient(), pedidoId) : null
  for (const slug of r.slugs ?? []) revalidatePath(`/p/${slug}`)
  atualizarTelas(pedidoId)

  const partes = ['Itens salvos.']
  if (frete?.situacao === 'calculado') partes.push(`Frete recalculado: ${formatarMoeda(frete.valor)}.`)
  else if (r.frete_refazer) partes.push('O frete ficou a cotar: calcule ou informe o valor.')
  if (r.frete_conferir) partes.push('Confira o frete: ele foi cotado para a caixa antiga.')

  const { data: p } = await supabase.from('pedidos').select('subtotal, desconto, total, frete').eq('id', pedidoId).maybeSingle()
  if (p) {
    const aCotar = p.frete === 'a_cotar'
    const base = aCotar ? Math.max(Number(p.subtotal) - Number(p.desconto), 0) : Number(p.total)
    const pago = Number(r.pago ?? 0)
    const diferenca = Math.round((base - pago) * 100) / 100
    if (pago <= 0) partes.push(`Novo total: ${formatarMoeda(base)}${aCotar ? ' + frete' : ''}.`)
    else if (diferenca > 0) partes.push(`Já pago ${formatarMoeda(pago)}: falta cobrar ${formatarMoeda(diferenca)}${aCotar ? ' + frete' : ''}.`)
    else if (diferenca < 0) partes.push(`O cliente já pagou ${formatarMoeda(pago)}: devolva ${formatarMoeda(-diferenca)} a ele.`)
    else partes.push('O que o cliente já pagou cobre a caixa.')
  }
  return sucesso(partes.join(' '))
}

/** Valor do frete de um pedido do link com CEP fora da lista VIP (ou correção de frete). */
export async function cotarFrete(id: string, valor: string): Promise<EstadoAcao> {
  const { supabase } = await exigirEquipe()
  const dados = dinheiroOpcional.safeParse(valor)
  if (!dados.success || !valor.trim()) return falha('Informe o valor do frete.')
  const { error } = await supabase.rpc('cotar_frete_pedido', { p_pedido_id: id, p_valor: dados.data })
  if (error) return falha(traduzirErro(error))
  atualizarTelas(id)
  return sucesso('Frete salvo. Agora envie o valor ao cliente pelo WhatsApp.')
}

/**
 * Exclui a venda de vez (só administradores): sai do faturamento e dos relatórios.
 * Para manter o histórico, o caminho é marcar como "cancelado".
 */
export async function excluirPedido(id: string, voltarPara: string | null): Promise<EstadoAcao> {
  const { supabase, perfil } = await exigirEquipe()
  if (perfil.papel !== 'admin') return falha('Só administradores podem excluir vendas.')
  const { error } = await supabase.rpc('excluir_pedido', { p_pedido_id: id })
  if (error) return falha(traduzirErro(error))
  await agendarEnvioEstoqueOlist() // itens de pré-venda devolvem o estoque na Olist
  atualizarTelas()
  revalidatePath('/clientes', 'layout')
  if (voltarPara) redirect(voltarPara)
  return sucesso('Venda excluída. Ela saiu do faturamento.')
}
