// =============================================================================
// Teste da conta do "Rastrear estoque" (Lotes e validades), sem rede nem banco.
// Casos fictícios (números de pedido, vendas e SKUs inventados), no formato que o
// banco grava em lote_movimentos.detalhes (conferir_vendas_das_baixas_dos_lotes).
//   npm run test:rastreio
// =============================================================================
import { conferirPrateleira, montarRastreio } from '../src/features/lotes/rastreio-conta.ts'

let falhas = 0
const igual = (rotulo, atual, esperado) => {
  const a = JSON.stringify(atual)
  const e = JSON.stringify(esperado)
  if (a === e) console.log(`✓ ${rotulo}`)
  else {
    falhas++
    console.error(`✗ ${rotulo}\n    esperado: ${e}\n    veio:     ${a}`)
  }
}

const AGORA = '2026-12-07T18:00:00.000Z'
const BALANCO = '2026-12-02T23:54:15.000Z' // 20:54 em Brasília, dia 02/12

/** Entrada mínima: balanço com `contado`, Olist lida há 10 min com `olist`. */
function entrada(contado, olist, extra = {}) {
  return {
    agora: AGORA,
    cerveja: { estoqueOlist: olist, estoqueLidoEm: '2026-12-07T17:50:00.000Z', leituraErro: null },
    partida: { tipo: 'balanco', eventoId: 1, em: BALANCO, quantidade: contado, olistDepois: contado, autor: 'Fulano' },
    eventos: [],
    itensDePedidos: [],
    vendasMl: [],
    pedidosDasVendasMl: [],
    diasComPedidosMlSemItens: [],
    pedidosListadosEm: '2026-12-07T17:55:00.000Z',
    lancamentosVip: [],
    cancelamentos: [],
    caixaVip: { naOlist: 0, aCaminho: 0 },
    ...extra,
  }
}

let idEvento = 100
/** Leitura do estoque da Olist (antes → depois), já cruzada com os pedidos. */
function leitura(criadoEm, antes, depois, vendas = [], semPedido = 0, conferida = true) {
  return {
    id: idEvento++,
    tipo: 'leitura_olist',
    quantidade: depois - antes,
    estoqueAntes: antes,
    estoqueDepois: depois,
    origem: 'rotina',
    detalhes: {
      lido_em: criadoEm,
      ...(conferida ? { vendas, vendas_sem_pedido: semPedido, vendas_conferidas_em: criadoEm } : {}),
    },
    criadoEm,
  }
}
const venda = (canal, numero, quantidade, extra = {}) => ({
  canal,
  numero,
  pedido_id: 9000 + numero,
  numero_ecommerce: `X${numero}`,
  quantidade,
  data: '2026-12-04',
  ...extra,
})
function perigos(r) {
  return r.problemas.filter((p) => p.gravidade === 'perigo').map((p) => p.chave.split('-').slice(0, 2).join('-'))
}
function resumo(r) {
  return { vendido: r.vendido, cancelado: r.cancelado, entrou: r.entrou, esperado: r.esperado, diferenca: r.diferenca, semExplicacao: r.semExplicacao }
}

// 1. Tudo certo: balanço 4, vendeu 2 no ML, Olist 2.
{
  const r = montarRastreio(entrada(4, 2, { eventos: [leitura('2026-12-04T22:15:28.000Z', 4, 2, [venda('mercado_livre', 2314, 2)])] }))
  igual('1. conta simples', resumo(r), { vendido: 2, cancelado: 0, entrou: 0, esperado: 2, diferenca: 0, semExplicacao: 0 })
  igual('1. por canal', r.porCanal, [{ canal: 'mercado_livre', nome: 'Mercado Livre', quantidade: 2, pedidos: 1 }])
  igual('1. sem problemas', r.problemas.length, 0)
  igual('1. caminho: partida + 1 venda', r.caminho.map((p) => [p.tipo, p.saldoEsperado, p.saldoOlist]), [['partida', 4, 4], ['venda', 2, 2]])
}

// 2. Saída na Olist sem pedido: balanço 10, Olist caiu 3 (1 Shopee + 2 sem pedido).
{
  const r = montarRastreio(entrada(10, 7, { eventos: [leitura('2026-12-03T20:45:00.000Z', 10, 7, [venda('shopee', 2290, 1)], 2)] }))
  igual('2. conta', resumo(r), { vendido: 1, cancelado: 0, entrou: 0, esperado: 9, diferenca: -2, semExplicacao: 0 })
  igual('2. problema: saída sem pedido (−2)', r.problemas.map((p) => [p.gravidade, p.efeito]), [['perigo', -2]])
  igual('2. caminho mostra onde divergiu', r.caminho.at(-1).saldoEsperado !== r.caminho.at(-1).saldoOlist, true)
}

// 3. Pedido da Olist que não baixou o estoque (pedido no dia seguinte ao balanço).
{
  const item = {
    pedidoId: 777,
    numero: 2300,
    canal: 'shopify',
    ecommerce: 'Shopify',
    situacao: 1,
    data: '2026-12-05',
    numeroEcommerce: 'S1',
    itensLidosEm: '2026-12-05T15:00:00.000Z',
    quantidade: 1,
    kitSku: null,
    kitNome: null,
    movimentoId: null,
  }
  const r = montarRastreio(entrada(5, 5, { itensDePedidos: [item] }))
  igual('3. conta', resumo(r), { vendido: 1, cancelado: 0, entrou: 0, esperado: 4, diferenca: 1, semExplicacao: 0 })
  igual('3. problema: pedido sem baixa (+1)', perigos(r), ['sem-baixa'])
  // A Olist já estava zerada quando o pedido chegou: o canal vendeu sem estoque.
  const r0 = montarRastreio(entrada(1, 0, { itensDePedidos: [item], eventos: [leitura('2026-12-03T10:00:00.000Z', 1, 0, [venda('shopee', 2290, 1)])] }))
  igual('3. venda sem estoque', [r0.esperado, r0.problemas[0].titulo], [-1, 'Pedido 2300 (Shopify) vendeu sem estoque'])
  // No dia do balanço não dá para saber se veio antes ou depois da contagem: fica de fora.
  const r2 = montarRastreio(entrada(5, 5, { itensDePedidos: [{ ...item, data: '2026-12-02' }] }))
  igual('3. pedido do dia do balanço não entra', resumo(r2).esperado, 5)
  // Itens lidos depois da última leitura do estoque: a baixa ainda pode chegar.
  const r3 = montarRastreio(entrada(5, 5, { itensDePedidos: [{ ...item, itensLidosEm: '2026-12-07T17:45:00.000Z' }] }))
  igual('3. pedido recente ainda pode baixar', r3.problemas.length, 0)
  // Pedido cancelado que não baixou: não é problema.
  const r4 = montarRastreio(entrada(5, 5, { itensDePedidos: [{ ...item, situacao: 2 }] }))
  igual('3. cancelado sem baixa não entra', r4.problemas.length, 0)
  // Baixa em conferência: espera (o pedido pode ser dela).
  const r5 = montarRastreio(
    entrada(5, 4, { itensDePedidos: [item], eventos: [leitura('2026-12-07T17:50:00.000Z', 5, 4, [], 0, false)] }),
  )
  igual('3. com baixa em conferência, espera', [resumo(r5).esperado, r5.porCanal[0].canal, perigos(r5)], [4, 'conferindo', []])
}

// 4. Mercado Livre: venda que não chegou à Olist, venda do Full e venda recente.
{
  const vendasMl = [
    { id: '2000000000000001', vendidaEm: '2026-12-04T13:55:00.000Z', status: 'paga', logistica: 'xd_drop_off', unidades: 1, kitSku: null },
    { id: '2000000000000002', vendidaEm: '2026-12-04T14:00:00.000Z', status: 'paga', logistica: 'fulfillment', unidades: 3, kitSku: null },
    { id: '2000000000000003', vendidaEm: '2026-12-07T17:40:00.000Z', status: 'paga', logistica: 'xd_drop_off', unidades: 1, kitSku: null },
  ]
  const r = montarRastreio(entrada(6, 6, { vendasMl }))
  igual('4. conta (Full fora, recente aguardando)', resumo(r), { vendido: 1, cancelado: 0, entrou: 0, esperado: 5, diferenca: 1, semExplicacao: 0 })
  igual('4. problema: venda do ML fora da Olist', perigos(r), ['ml-2000000000000001'])
  igual('4. mercado livre', r.mercadoLivre, { disponivel: true, conferidas: 0, aguardando: 1, full: 3 })
  // Dia com pedidos do ML ainda sem itens lidos: não dá para afirmar que falta.
  const r2 = montarRastreio(entrada(6, 6, { vendasMl: [vendasMl[0]], diasComPedidosMlSemItens: ['2026-12-04'] }))
  igual('4. dia sem itens lidos: aguardando', [r2.esperado, r2.mercadoLivre.aguardando], [6, 1])
  // Venda que chegou à Olist e baixou: conferida.
  const r3 = montarRastreio(
    entrada(6, 5, {
      vendasMl: [vendasMl[0]],
      pedidosDasVendasMl: [{ numeroEcommerce: vendasMl[0].id, pedidoId: 1, numero: 2320, situacao: 1, itensLidos: true, temEstaCerveja: true }],
      eventos: [leitura('2026-12-04T14:30:00.000Z', 6, 5, [venda('mercado_livre', 2320, 1)])],
    }),
  )
  igual('4. venda do ML conferida', [resumo(r3).diferenca, r3.mercadoLivre.conferidas, r3.problemas.length], [0, 1, 0])
  // Pedido da Olist sem esta cerveja (anúncio ligado ao produto errado).
  const r4 = montarRastreio(
    entrada(6, 6, {
      vendasMl: [vendasMl[0]],
      pedidosDasVendasMl: [{ numeroEcommerce: vendasMl[0].id, pedidoId: 1, numero: 2320, situacao: 1, itensLidos: true, temEstaCerveja: false }],
    }),
  )
  igual('4. pedido da Olist sem a cerveja', [r4.esperado, perigos(r4)], [5, ['ml-2000000000000001']])
  // Cancelada no ML, ativa na Olist: alerta (a conta já segue a Olist).
  const r5 = montarRastreio(
    entrada(6, 6, {
      vendasMl: [{ ...vendasMl[0], status: 'cancelada' }],
      pedidosDasVendasMl: [{ numeroEcommerce: vendasMl[0].id, pedidoId: 1, numero: 2320, situacao: 1, itensLidos: true, temEstaCerveja: true }],
    }),
  )
  igual('4. cancelada no ML e ativa na Olist', r5.problemas.map((p) => [p.gravidade, p.chave]), [['alerta', 'ml-cancelada-2000000000000001']])
  // Sem as vendas do ML: segue só com a Olist e avisa.
  const r6 = montarRastreio(entrada(6, 6, { vendasMl: null }))
  igual('4. ML indisponível', [r6.mercadoLivre.disponivel, r6.problemas[0].chave], [false, 'ml-indisponivel'])
}

// 5. Mesma venda do canal em dois pedidos da Olist: baixou duas vezes.
{
  const r = montarRastreio(
    entrada(8, 6, {
      eventos: [leitura('2026-12-05T10:00:00.000Z', 8, 6, [venda('shopee', 2330, 1, { numero_ecommerce: 'SH1' }), venda('shopee', 2331, 1, { numero_ecommerce: 'SH1' })])],
    }),
  )
  igual('5. conta (conta a venda uma vez)', resumo(r), { vendido: 1, cancelado: 0, entrou: 0, esperado: 7, diferenca: -1, semExplicacao: 0 })
  igual('5. problema: pedido repetido', perigos(r), ['repetido-' + (idEvento - 1)])
}

// 6. Entrada direta na Olist e devolução de Caixa VIP.
{
  const ev = leitura('2026-12-05T12:00:00.000Z', 3, 9)
  ev.detalhes.leitura_anterior_em = '2026-12-05T11:00:00.000Z'
  const vip = { id: 1, tipo: 'E', quantidade: 2, status: 'enviado', caixa: 10050, criadoEm: '2026-12-05T11:20:00.000Z', enviadoEm: '2026-12-05T11:30:00.000Z' }
  const r = montarRastreio(entrada(3, 9, { eventos: [ev], lancamentosVip: [vip] }))
  igual('6. conta', resumo(r), { vendido: 0, cancelado: 0, entrou: 6, esperado: 9, diferenca: 0, semExplicacao: 0 })
  igual('6. entrada direta vira informação', r.problemas.map((p) => [p.gravidade, p.efeito, p.titulo.startsWith('Entrou +4')]), [['info', 0, true]])
  igual('6. caminho: devolução VIP + entrada', r.caminho.slice(1).map((p) => [p.tipo, p.esperado]), [['entrada', 2], ['entrada', 4]])
}

// 7. Pedido cancelado: saiu da Olist e espera a decisão.
{
  const r = montarRastreio(
    entrada(4, 3, {
      eventos: [leitura('2026-12-04T10:00:00.000Z', 4, 3, [venda('mercado_livre', 2249, 1, { cancelado: true })])],
      cancelamentos: [{ id: 'caso-1', pedidoId: 9000 + 2249, status: 'pendente' }],
    }),
  )
  igual('7. conta', resumo(r), { vendido: 0, cancelado: 1, entrou: 0, esperado: 3, diferenca: 0, semExplicacao: 0 })
  igual('7. sem decisão', r.canceladosSemDecisao, 1)
  igual('7. link do caso', r.problemas[0].link, '/lotes/cancelamentos/caso-1')
  igual('7. sobra na prateleira explicada pelo cancelado', conferirPrateleira(r, 4).dicas[0].includes('cancelados'), true)
}

// 8. Mudança na Olist que o CRM não viu e Olist diferente da contagem logo depois do balanço.
{
  const e = entrada(5, 3, { eventos: [leitura('2026-12-04T10:00:00.000Z', 4, 3, [venda('shopify', 2301, 1)])] })
  e.partida.olistDepois = 4 // saiu uma venda no mesmo instante do balanço, sem pedido conhecido
  const r = montarRastreio(e)
  igual('8. conta', resumo(r), { vendido: 1, cancelado: 0, entrou: 0, esperado: 4, diferenca: -1, semExplicacao: 0 })
  igual('8. problema da partida', r.problemas.map((p) => p.chave), ['partida-olist-1'])
  const r2 = montarRastreio(entrada(5, 3, { eventos: [leitura('2026-12-04T10:00:00.000Z', 4, 3, [venda('shopify', 2301, 1)])] }))
  igual('8. salto entre leituras', [resumo(r2).semExplicacao, r2.problemas.map((p) => [p.chave.split('-')[0], p.efeito])], [0, [['salto', -1]]])
}

// 9. Caixa VIP com a baixa ainda não enviada à Olist.
{
  const vip = { id: 7, tipo: 'S', quantidade: 2, status: 'erro', caixa: 10060, criadoEm: '2026-12-06T10:00:00.000Z', enviadoEm: null }
  const r = montarRastreio(entrada(5, 5, { lancamentosVip: [vip] }))
  igual('9. conta', resumo(r), { vendido: 2, cancelado: 0, entrou: 0, esperado: 3, diferenca: 2, semExplicacao: 0 })
  igual('9. canal Grupo VIP', r.porCanal.map((c) => c.canal), ['grupo_vip'])
}

// 10. Conferência com a prateleira e leitura atrasada.
{
  const r = montarRastreio(entrada(4, 2, { eventos: [leitura('2026-12-04T22:15:28.000Z', 4, 2, [venda('mercado_livre', 2314, 2)])] }))
  igual('10. prateleira bate', conferirPrateleira(r, 2).titulo, 'Bate com o que era para ter')
  igual('10. faltam', [conferirPrateleira(r, 1).diferenca, conferirPrateleira(r, 1).titulo], [-1, 'Falta 1 un. na prateleira'])
  igual('10. sobram', conferirPrateleira(r, 5).diferenca, 3)
  const e = entrada(4, 4)
  e.cerveja.estoqueLidoEm = '2026-12-07T10:00:00.000Z'
  igual('10. leitura atrasada', montarRastreio(e).problemas.map((p) => p.chave), ['leitura-atrasada'])
  igual('10. sem partida', montarRastreio({ ...entrada(1, 1), partida: null }), null)
}

// 11. Baixa antiga (mais de 30 dias) sem canal: entra como venda de canal não conferido.
{
  const e = entrada(10, 9, { eventos: [leitura('2026-11-01T10:00:00.000Z', 10, 9, [], 0, false)] })
  e.partida.em = '2026-10-30T10:00:00.000Z'
  const r = montarRastreio(e)
  igual('11. baixa antiga', [resumo(r).esperado, r.porCanal[0].canal], [9, 'nao_conferido'])
}

if (falhas) {
  console.error(`\n${falhas} verificação(ões) falharam.`)
  process.exit(1)
}
console.log('\nTudo certo.')
