import { linkWhatsapp, mensagemCobranca, mensagemFrete } from '@/lib/whatsapp'
import type { Configuracoes } from '@/types'

/** Link do WhatsApp com a mensagem de cobrança já preenchida. */
export function linkDeCobranca(
  config: Configuracoes,
  pedido: {
    numero: number
    total: number
    taxa_entrega: number
    cliente: { nome: string; whatsapp: string | null } | null
    pre_venda_titulo?: string | null
    itens: Array<{ descricao: string; quantidade: number; total: number }>
  },
  linkPix?: string | null,
  /** O link de pagamento também aceita cartão de crédito. */
  comCartao = false,
): string | null {
  if (!pedido.cliente?.whatsapp) return null
  const texto = mensagemCobranca(config, {
    numero: pedido.numero,
    total: pedido.total,
    taxa_entrega: pedido.taxa_entrega,
    cliente_nome: pedido.cliente.nome,
    pre_venda_titulo: pedido.pre_venda_titulo,
    itens: pedido.itens,
    link_pix: linkPix,
    com_cartao: comCartao,
  })
  return linkWhatsapp(pedido.cliente.whatsapp, texto)
}

/** Link do WhatsApp com o frete cotado e os dados do PIX. */
export function linkDeFrete(
  config: Configuracoes,
  pedido: {
    numero: number
    total: number
    taxa_entrega: number
    cliente: { nome: string; whatsapp: string | null } | null
    pre_venda_titulo?: string | null
  },
  linkPix?: string | null,
  comCartao = false,
): string | null {
  if (!pedido.cliente?.whatsapp) return null
  const texto = mensagemFrete(config, {
    numero: pedido.numero,
    total: pedido.total,
    taxa_entrega: pedido.taxa_entrega,
    cliente_nome: pedido.cliente.nome,
    pre_venda_titulo: pedido.pre_venda_titulo,
    link_pix: linkPix,
    com_cartao: comCartao,
  })
  return linkWhatsapp(pedido.cliente.whatsapp, texto)
}
