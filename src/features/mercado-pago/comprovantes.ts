type CobrancaRecebida = {
  mp_pagamento_id: string | null
  link_mp: string | null
  pago_em: string | null
  valor_pago: number | null
  valor: number
}

// A integração de Orders grava o ID da ordem (ORD…). No Pix, o caminho do
// ticket contém o número do pagamento. Nunca repassamos a URL do QR Code ao navegador.
function numeroDoPagamento(cobranca: CobrancaRecebida) {
  const id = cobranca.mp_pagamento_id
  if (id && /^[1-9]\d*$/.test(id)) return id
  if (!cobranca.link_mp || !URL.canParse(cobranca.link_mp)) return null
  const url = new URL(cobranca.link_mp)
  if (url.origin !== 'https://www.mercadopago.com.br') return null
  return /^\/payments\/([1-9]\d*)\/ticket\/?$/.exec(url.pathname)?.[1] ?? null
}

export function comprovantesMercadoPago(cobrancas: CobrancaRecebida[]) {
  return cobrancas.flatMap((cobranca) => {
    const numero = numeroDoPagamento(cobranca)
    const id = numero ?? cobranca.mp_pagamento_id
    if (!id || !/^[A-Za-z0-9_-]+$/.test(id)) return []
    // A página de detalhe usa uma chave de atividade própria. O número do
    // pagamento serve para a busca, mas não pode ser usado como chave da página.
    const atividades = new URL('https://www.mercadopago.com.br/activities')
    if (numero) atividades.searchParams.set('q', numero)
    return [{
      id,
      valor: cobranca.valor_pago ?? cobranca.valor,
      pagoEm: cobranca.pago_em,
      tipo: numero ? 'Pagamento' : 'Ordem',
      href: atividades.href,
    }]
  })
}
