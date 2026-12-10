import 'server-only'

import { cache } from 'react'

import { configCartao } from '@/features/mercado-pago/cobranca'
import { lerKit } from '@/features/produtos/kit'
import { garantirFreteDoPedido } from '@/features/shopify/frete'
import { createAdminClient } from '@/lib/supabase/admin'

import { lerCaixa } from './caixa-dados'

/**
 * Dados da página pública /p/{slug}. Usa a chave secreta (não há login),
 * por isso devolve SOMENTE o necessário para o cliente montar o pedido e pagar.
 */
export const obterPreVendaPublica = cache(async (slug: string) => {
  const db = createAdminClient()
  const { data: preVenda } = await db
    .from('vw_pre_vendas')
    .select('id, titulo, descricao, slug, canal, status, status_efetivo, encerra_em, previsao_entrega')
    .eq('slug', slug)
    .maybeSingle()

  if (!preVenda?.id || preVenda.status === 'rascunho') return null

  const [{ data: itens }, { data: loja }, { data: mercadoPago }, { data: shopify }, cartao] = await Promise.all([
    db
      .from('vw_pre_venda_itens')
      .select('produto_id, nome, estilo, cervejaria, volume_ml, teor_alcoolico, descricao, imagem_url, fotos, cervejas_do_kit, preco, limite_por_cliente, restante, ordem')
      .eq('pre_venda_id', preVenda.id)
      .order('ordem'),
    db
      .from('configuracoes')
      .select('nome_loja, whatsapp_loja, chave_pix, nome_recebedor_pix, whatsapp_comprovante, frete_vip_valor')
      .eq('id', 1)
      .maybeSingle(),
    db.from('integracao_mercado_pago').select('conta_id').eq('id', 1).maybeSingle(),
    db.from('integracao_shopify').select('conectado_em').eq('id', 1).maybeSingle(),
    configCartao(db),
  ])

  return {
    preVenda: {
      titulo: preVenda.titulo ?? '',
      descricao: preVenda.descricao,
      slug: preVenda.slug ?? slug,
      grupoVip: preVenda.canal === 'grupo_vip',
      ativa: preVenda.status_efetivo === 'ativa',
      encerra_em: preVenda.encerra_em,
      previsao_entrega: preVenda.previsao_entrega,
    },
    itens: (itens ?? []).map((i) => ({
      produto_id: i.produto_id ?? '',
      nome: i.nome ?? '',
      estilo: i.estilo,
      cervejaria: i.cervejaria,
      volume_ml: i.volume_ml,
      teor_alcoolico: i.teor_alcoolico === null ? null : Number(i.teor_alcoolico),
      descricao: i.descricao,
      imagem_url: i.imagem_url,
      fotos: i.fotos?.length ? i.fotos : i.imagem_url ? [i.imagem_url] : [],
      cervejas_do_kit: lerKit(i.cervejas_do_kit),
      preco: Number(i.preco ?? 0),
      limite_por_cliente: i.limite_por_cliente,
      restante: i.restante,
    })),
    loja: {
      nome: loja?.nome_loja ?? 'Prometheus',
      whatsapp: loja?.whatsapp_loja ?? null,
      pix: loja?.chave_pix ? { chave: loja.chave_pix, favorecido: loja.nome_recebedor_pix } : null,
      whatsappComprovante: loja?.whatsapp_comprovante ?? loja?.whatsapp_loja ?? null,
      freteVip: Number(loja?.frete_vip_valor ?? 15),
      /** PIX automático (QR Code + copia e cola com baixa sozinha) pelo Mercado Pago. */
      mercadoPago: Boolean(mercadoPago?.conta_id),
      /** Cartão de crédito pelo Mercado Pago, além do PIX (ligado em Configurações › Mercado Pago). */
      cartao: Boolean(mercadoPago?.conta_id && cartao),
      /** CEP fora da lista VIP: o frete é calculado sozinho (Olist Envios pela Shopify), não cotado pela equipe. */
      freteAutomatico: Boolean(shopify?.conectado_em),
    },
  }
})

export type PreVendaPublica = NonNullable<Awaited<ReturnType<typeof obterPreVendaPublica>>>

/**
 * Página pública /pagar/{id}: a Caixa VIP (ou o pedido) para o cliente pagar o que falta (PIX ou cartão) —
 * fechamento da caixa, frete cotado, cobrança da equipe. Identificado só pelo UUID do pedido.
 * Abrir esta página é fechar a conta: se o frete ainda está "a cotar", é calculado aqui (quando
 * a Shopify está conectada), para o PIX já sair com o frete.
 */
export const obterPedidoParaPagar = cache(async (id: string) => {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return null
  const db = createAdminClient()
  await garantirFreteDoPedido(db, id)
  const [{ data: caixa }, { data: loja }, { data: mercadoPago }, cartao] = await Promise.all([
    db.rpc('caixa_publica', { p_pedido_id: id }),
    db
      .from('configuracoes')
      .select('nome_loja, whatsapp_loja, chave_pix, nome_recebedor_pix, whatsapp_comprovante')
      .eq('id', 1)
      .maybeSingle(),
    db.from('integracao_mercado_pago').select('conta_id').eq('id', 1).maybeSingle(),
    configCartao(db),
  ])
  const dados = lerCaixa(caixa)
  if (!dados) return null

  return {
    caixa: dados,
    loja: {
      nome: loja?.nome_loja ?? 'Prometheus',
      pix: loja?.chave_pix ? { chave: loja.chave_pix, favorecido: loja.nome_recebedor_pix } : null,
      whatsappComprovante: loja?.whatsapp_comprovante ?? loja?.whatsapp_loja ?? null,
      mercadoPago: Boolean(mercadoPago?.conta_id),
      cartao: Boolean(mercadoPago?.conta_id && cartao),
    },
  }
})

export type PedidoParaPagar = NonNullable<Awaited<ReturnType<typeof obterPedidoParaPagar>>>
