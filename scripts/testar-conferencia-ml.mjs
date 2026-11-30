// =============================================================================
// Teste das contas da conferência de vendas do Mercado Livre, sem rede nem banco.
// Os casos em scripts/dados/conferencia-ml.json são respostas REAIS das APIs do
// Mercado Livre, do Mercado Pago e da Olist (2026-11-29), só com os campos usados.
// Os valores são os reais; números de venda, títulos e SKUs foram trocados por
// fictícios e não há dado do comprador. Os valores esperados foram conferidos com
// o líquido que o Mercado Pago informa e com o frete do faturamento do Mercado Livre.
//   npm run test:conferencia
// =============================================================================
import { readFileSync } from 'node:fs'

import {
  apurarVenda,
  centavos,
  fecharVenda,
  mensagemDePrejuizo,
  montarCatalogo,
  passaDaTolerancia,
  ratear,
  resolverCusto,
  temPrejuizo,
  ultimaAtualizacao,
} from '../src/features/conferencia-ml/calculo.ts'

let falhas = 0
const igual = (rotulo, atual, esperado) => {
  const a = JSON.stringify(atual)
  const e = JSON.stringify(esperado)
  if (a === e) console.log(`✓ ${rotulo}`)
  else {
    falhas++
    console.log(`✗ ${rotulo}: esperado ${e}, veio ${a}`)
  }
}

const dados = JSON.parse(readFileSync(new URL('./dados/conferencia-ml.json', import.meta.url), 'utf8'))
const catalogo = montarCatalogo(dados.catalogo)
const SEM_EXTRAS = { impostoPercentual: 0, custoExtraVenda: 0, custoFlex: 0 }
const caso = (nome) => dados.vendas.find((v) => v.nome === nome)
const apurar = (nome) => {
  const f = caso(nome)
  return apurarVenda({
    id: f.id,
    pedidos: f.pedidos,
    pagamentos: new Map(f.pagamentos.map((p) => [p.id, p])),
    pagamentosDoEnvio: f.pagamentosDoEnvio,
    custosDoEnvio: f.custos,
    envio: f.envio,
  })
}
const conferir = (nome, parametros = SEM_EXTRAS, cat = catalogo) => fecharVenda(apurar(nome), (i) => resolverCusto(i.sku, cat), parametros)
const resumo = (v) => ({
  status: v.status,
  situacao: v.situacao,
  vendeu: v.valor_produtos,
  freteComprador: v.frete_comprador,
  tarifas: v.tarifas,
  frete: v.frete_total,
  freteLoja: v.frete_loja,
  noPagamento: v.frete_descontado,
  ajustes: v.outros_ajustes,
  mlInforma: v.liquido_ml,
  mlPaga: v.liquido,
  final: v.valores_finais,
  custo: v.custo_produtos,
  resultado: v.resultado,
})

// --- Utilidades -------------------------------------------------------------------------------
igual('centavos arredonda sem erro de ponto flutuante', [centavos(1.005), centavos(0.1 + 0.2), centavos(-4.805)], [1.01, 0.3, -4.81])
igual('rateio soma exatamente o total', ratear(10, [1, 1, 1]), [3.33, 3.33, 3.34])
igual('rateio pelo valor', ratear(56.74, [56.9, 57.9, 43.9]), [20.34, 20.7, 15.7])
igual('rateio sem peso divide igual', ratear(9, [0, 0, 0]), [3, 3, 3])
igual('última atualização usa o campo mais recente', ultimaAtualizacao({ last_updated: '2026-11-29T18:58:59.000-04:00', date_last_updated: '2026-11-29T23:26:47+00:00' }), '2026-11-29T23:26:47.000Z')

// --- Casos reais --------------------------------------------------------------------------------
// vendeu + freteComprador − tarifas − frete − ajustes = mlPaga; mlPaga − custo = resultado.
// noPagamento: o frete saiu de dentro do pagamento (senão foi debitado à parte ou ainda vai ser).
const ESPERADO = {
  // Full a R$ 23,94 com custo de R$ 18,80: sobra R$ 18,79 — prejuízo de 1 centavo.
  prejuizo_por_um_centavo: { status: 'paga', situacao: 'prejuizo', vendeu: 23.94, freteComprador: 0, tarifas: 3.35, frete: 1.8, freteLoja: 1.8, noPagamento: true, ajustes: 0, mlInforma: 18.79, mlPaga: 18.79, final: true, custo: 18.8, resultado: -0.01 },
  // O comprador pagou R$ 10,99 de frete num pagamento ligado ao envio (não ao pedido). Sem ele a
  // venda pareceria prejuízo de R$ 4,81: o frete de R$ 18,44 inclui a parte do comprador.
  frete_do_comprador_em_pagamento_a_parte: { status: 'paga', situacao: 'lucro', vendeu: 26.9, freteComprador: 10.99, tarifas: 3.77, frete: 18.44, freteLoja: 7.45, noPagamento: true, ajustes: 0, mlInforma: 15.68, mlPaga: 15.68, final: false, custo: 9.5, resultado: 6.18 },
  carrinho_com_frete_do_comprador_a_parte: { status: 'paga', situacao: 'lucro', vendeu: 71.8, freteComprador: 5.99, tarifas: 10.06, frete: 19.89, freteLoja: 13.9, noPagamento: true, ajustes: 0, mlInforma: 47.84, mlPaga: 47.84, final: false, custo: 30.5, resultado: 17.34 },
  // O comprador pagou R$ 26,99 de frete e o Mercado Livre ainda não cobrou o envio: os R$ 26,99
  // não são da loja (serão repassados junto com os R$ 7,15 dela).
  frete_do_comprador_ainda_nao_repassado: { status: 'paga', situacao: 'lucro', vendeu: 34.9, freteComprador: 26.99, tarifas: 4.89, frete: 34.14, freteLoja: 7.15, noPagamento: false, ajustes: 0, mlInforma: 57, mlPaga: 22.86, final: false, custo: 16.4, resultado: 6.46 },
  // Dinheiro liberado e o frete de R$ 48,70 nunca apareceu no pagamento: o Mercado Livre debitou
  // da conta à parte (confirmado no faturamento). A conta tira do mesmo jeito.
  frete_debitado_fora_do_pagamento: { status: 'paga', situacao: 'lucro', vendeu: 331.8, freteComprador: 0, tarifas: 46.46, frete: 48.7, freteLoja: 48.7, noPagamento: false, ajustes: 0, mlInforma: 285.34, mlPaga: 236.64, final: true, custo: 166, resultado: 70.64 },
  carrinho_frete_fora_do_pagamento: { status: 'paga', situacao: 'lucro', vendeu: 491.27, freteComprador: 0, tarifas: 68.81, frete: 76.68, freteLoja: 76.68, noPagamento: false, ajustes: 0, mlInforma: 422.46, mlPaga: 345.78, final: false, custo: 239.1, resultado: 106.68 },
  carrinho_frete_descontado: { status: 'paga', situacao: 'lucro', vendeu: 89.8, freteComprador: 0, tarifas: 12.58, frete: 14.29, freteLoja: 14.29, noPagamento: true, ajustes: 0, mlInforma: 62.93, mlPaga: 62.93, final: true, custo: 41.5, resultado: 21.43 },
  // Aqui o frete do comprador (R$ 9,99) veio dentro do pagamento do próprio pedido.
  frete_do_comprador_no_pagamento_do_pedido: { status: 'paga', situacao: 'lucro', vendeu: 75.9, freteComprador: 9.99, tarifas: 10.63, frete: 18.44, freteLoja: 8.45, noPagamento: true, ajustes: 0, mlInforma: 56.82, mlPaga: 56.82, final: true, custo: 46.7, resultado: 10.12 },
  flex_sem_frete: { status: 'paga', situacao: 'lucro', vendeu: 495.9, freteComprador: 0, tarifas: 140.34, frete: 0, freteLoja: 0, noPagamento: true, ajustes: 0, mlInforma: 355.56, mlPaga: 355.56, final: true, custo: 266, resultado: 89.56 },
  // Flex: o envio informa um "custo" de R$ 9,80 para a loja, mas o Mercado Livre não cobra.
  flex_com_custo_no_envio: { status: 'paga', situacao: 'lucro', vendeu: 93.22, freteComprador: 0, tarifas: 13.05, frete: 0, freteLoja: 0, noPagamento: true, ajustes: 0, mlInforma: 80.17, mlPaga: 80.17, final: false, custo: 45.9, resultado: 34.27 },
  full: { status: 'paga', situacao: 'lucro', vendeu: 32.9, freteComprador: 0, tarifas: 4.61, frete: 1.6, freteLoja: 1.6, noPagamento: true, ajustes: 0, mlInforma: 26.69, mlPaga: 26.69, final: true, custo: 10.77, resultado: 15.92 },
  // O acréscimo do parcelamento é pago pelo comprador e fica com o Mercado Pago: não é tarifa da loja.
  parcelamento_repassado: { status: 'paga', situacao: 'lucro', vendeu: 119.6, freteComprador: 0, tarifas: 16.76, frete: 28.59, freteLoja: 28.59, noPagamento: true, ajustes: 0, mlInforma: 74.25, mlPaga: 74.25, final: true, custo: 47.6, resultado: 26.65 },
  cancelada_estornada: { status: 'cancelada', situacao: 'cancelada', vendeu: 19.74, freteComprador: 0, tarifas: 0, frete: 0, freteLoja: 0, noPagamento: false, ajustes: 0, mlInforma: 0, mlPaga: 0, final: true, custo: null, resultado: null },
  // Pedido cancelado, mas o Mercado Livre cobriu o reembolso: a loja recebeu.
  reembolso_coberto_pelo_ml: { status: 'paga', situacao: 'lucro', vendeu: 103.8, freteComprador: 0, tarifas: 14.52, frete: 6, freteLoja: 6, noPagamento: true, ajustes: 0, mlInforma: 83.28, mlPaga: 83.28, final: true, custo: 56.16, resultado: 27.12 },
  sem_sku: { status: 'paga', situacao: 'sem_custo', vendeu: 100.82, freteComprador: 0, tarifas: 28.52, frete: 0, freteLoja: 0, noPagamento: true, ajustes: 0, mlInforma: 72.3, mlPaga: 72.3, final: true, custo: 41.29, resultado: null },
  sku_sem_custo_na_olist: { status: 'paga', situacao: 'sem_custo', vendeu: 105.9, freteComprador: 0, tarifas: 14.83, frete: 17.65, freteLoja: 17.65, noPagamento: true, ajustes: 0, mlInforma: 73.42, mlPaga: 73.42, final: false, custo: null, resultado: null },
}
igual('todos os casos do arquivo têm valor esperado', dados.vendas.map((v) => v.nome).sort(), Object.keys(ESPERADO).sort())
for (const [nome, esperado] of Object.entries(ESPERADO)) igual(`caso real: ${nome.replace(/_/g, ' ')}`, resumo(conferir(nome)), esperado)

const prejuizo = conferir('prejuizo_por_um_centavo')
igual('prejuízo de 1 centavo dispara o aviso e marca o produto', [temPrejuizo(prejuizo), prejuizo.itens_com_prejuizo, prejuizo.margem], [true, 1, -0.0004])

// Regressão: sem o pagamento do envio, o frete do comprador some e a venda parece prejuízo.
const aParte = caso('frete_do_comprador_em_pagamento_a_parte')
const semPagamentoDoEnvio = fecharVenda(
  apurarVenda({ id: aParte.id, pedidos: aParte.pedidos, pagamentos: new Map(aParte.pagamentos.map((p) => [p.id, p])), custosDoEnvio: aParte.custos, envio: aParte.envio }),
  (i) => resolverCusto(i.sku, catalogo),
  SEM_EXTRAS,
)
igual('frete do comprador à parte muda a venda de prejuízo para lucro', [semPagamentoDoEnvio.resultado, temPrejuizo(conferir('frete_do_comprador_em_pagamento_a_parte'))], [-4.81, false])
const repetido = caso('carrinho_com_frete_do_comprador_a_parte')
igual(
  'pagamento do envio repetido (ou que já está num pedido) não conta duas vezes',
  apurarVenda({
    id: repetido.id,
    pedidos: repetido.pedidos,
    pagamentos: new Map(repetido.pagamentos.map((p) => [p.id, p])),
    pagamentosDoEnvio: [...repetido.pagamentosDoEnvio, ...repetido.pagamentosDoEnvio, repetido.pagamentos[0]],
    custosDoEnvio: repetido.custos,
    envio: repetido.envio,
  }).liquido,
  47.84,
)
const carrinho = conferir('carrinho_frete_fora_do_pagamento')
igual('carrinho: o frete, a tarifa e o resultado dos itens somam os da venda', [
  centavos(carrinho.itens.reduce((s, i) => s + i.frete, 0)),
  centavos(carrinho.itens.reduce((s, i) => s + i.tarifa, 0)),
  centavos(carrinho.itens.reduce((s, i) => s + i.resultado, 0)),
], [76.68, 68.81, 106.68])
const parcelada = conferir('parcelamento_repassado')
igual('parcelamento: o comprador pagou mais que o preço, mas não é tarifa da loja', parcelada.pago_comprador > parcelada.valor_produtos, true)
igual('cancelada não avisa', temPrejuizo(conferir('cancelada_estornada')), false)
const coberto = conferir('reembolso_coberto_pelo_ml')
igual('reembolso coberto pelo Mercado Livre pede conferência à mão', /coberto pelo Mercado Livre/.test(coberto.revisar ?? ''), true)
const semSku = conferir('sem_sku')
igual('anúncio sem SKU: sem custo, sem resultado', [semSku.itens_sem_custo, semSku.resultado], [1, null])
igual('…o item sem SKU não acha produto na Olist', semSku.itens.filter((i) => !i.sku).map((i) => [i.olist_id, i.custo]), [[null, null]])
const semCusto = conferir('sku_sem_custo_na_olist')
igual('SKU na Olist sem preço de custo: sabe qual é o produto e não avisa', [semCusto.itens[0].olist_id !== null, semCusto.itens[0].custo, temPrejuizo(semCusto)], [true, null, false])

// A conta fecha em todos os casos: produtos + frete do comprador − tarifas − frete − ajustes = ML paga.
igual(
  'identidade da conta em todas as vendas pagas',
  dados.vendas.map((v) => conferir(v.nome)).filter((v) => v.status === 'paga').map((v) => centavos(v.valor_produtos + v.frete_comprador - v.tarifas - v.frete_total - v.outros_ajustes - v.liquido)),
  dados.vendas.map((v) => conferir(v.nome)).filter((v) => v.status === 'paga').map(() => 0),
)

// --- Custo ------------------------------------------------------------------------------------
const kit = montarCatalogo([
  { olist_id: 1, sku: 'LATA', tipo: 'S', situacao: 'A', preco_custo: 20.75, custo_medio: 0, componentes: null },
  { olist_id: 2, sku: 'PACK4', tipo: 'K', situacao: 'A', preco_custo: 0, custo_medio: 0, componentes: [{ olist_id: 1, quantidade: 4 }] },
  { olist_id: 3, sku: 'PACK-COM-CUSTO', tipo: 'K', situacao: 'A', preco_custo: 80, custo_medio: 0, componentes: [{ olist_id: 1, quantidade: 4 }] },
  { olist_id: 4, sku: 'SO-MEDIO', tipo: 'S', situacao: 'A', preco_custo: 0, custo_medio: 12.3, componentes: null },
  { olist_id: 5, sku: 'KIT-FURADO', tipo: 'K', situacao: 'A', preco_custo: 0, custo_medio: 0, componentes: [{ olist_id: 1, quantidade: 1 }, { olist_id: 99, quantidade: 1 }] },
  { olist_id: 6, sku: 'repetido', tipo: 'S', situacao: 'E', preco_custo: 1, custo_medio: 0, componentes: null },
  { olist_id: 7, sku: 'REPETIDO', tipo: 'S', situacao: 'A', preco_custo: 2, custo_medio: 0, componentes: null },
])
igual('custo: preço de custo do cadastro', resolverCusto('LATA', kit), { olist_id: 1, custo_unitario: 20.75, custo_origem: 'preco_custo' })
igual('custo: kit sem preço de custo = soma das cervejas', resolverCusto('pack4', kit), { olist_id: 2, custo_unitario: 83, custo_origem: 'kit' })
igual('custo: kit com preço de custo usa o do kit', resolverCusto('PACK-COM-CUSTO', kit), { olist_id: 3, custo_unitario: 80, custo_origem: 'preco_custo' })
igual('custo: sem preço de custo, vale o custo médio', resolverCusto(' SO-MEDIO ', kit), { olist_id: 4, custo_unitario: 12.3, custo_origem: 'custo_medio' })
igual('custo: kit com cerveja sem custo fica sem custo', resolverCusto('KIT-FURADO', kit), { olist_id: 5, custo_unitario: null, custo_origem: null })
igual('custo: SKU repetido prefere o produto ativo', resolverCusto('repetido', kit).olist_id, 7)
igual('custo: SKU que não existe / anúncio sem SKU', [resolverCusto('NAO-EXISTE', kit), resolverCusto(null, kit)], [
  { olist_id: null, custo_unitario: null, custo_origem: null },
  { olist_id: null, custo_unitario: null, custo_origem: null },
])

// --- Parâmetros opcionais -----------------------------------------------------------------------
const comExtras = conferir('carrinho_frete_descontado', { impostoPercentual: 6, custoExtraVenda: 2, custoFlex: 15 })
igual('imposto (6% dos produtos) e custo extra entram no resultado', [comExtras.imposto, comExtras.custo_extra, comExtras.resultado], [5.39, 2, 14.04])
igual('…e são divididos entre os itens', [centavos(comExtras.itens.reduce((s, i) => s + i.custo_extra, 0)), centavos(comExtras.itens.reduce((s, i) => s + i.resultado, 0))], [2, 14.04])
igual('custo do Flex só entra em venda Flex', [comExtras.custo_extra, conferir('flex_sem_frete', { impostoPercentual: 0, custoExtraVenda: 2, custoFlex: 15 }).custo_extra], [2, 17])
igual('…e entra no resultado da venda Flex', conferir('flex_com_custo_no_envio', { impostoPercentual: 0, custoExtraVenda: 0, custoFlex: 15 }).resultado, 19.27)

// --- Custo congelado e produto no vermelho dentro de venda no azul -------------------------------
const base = apurar('carrinho_frete_descontado')
const caro = fecharVenda(base, (i) => (i.linha === 0 && i.pedido_id === base.itens[0].pedido_id ? { olist_id: 1, custo_unitario: 40, custo_origem: 'preco_custo' } : { olist_id: 2, custo_unitario: 1, custo_origem: 'preco_custo' }), SEM_EXTRAS)
igual('venda no azul com um produto no vermelho', [caro.situacao, caro.itens_com_prejuizo, temPrejuizo(caro), caro.resultado > 0], ['lucro', 1, true, true])
const mensagem = mensagemDePrejuizo(caro, 'https://crm.test/mercado-livre/1')
igual('aviso de produto no vermelho', [/PRODUTO COM PREJUÍZO/.test(mensagem), /fechou no positivo/.test(mensagem), /crm\.test\/mercado-livre\/1/.test(mensagem)], [true, true, true])

const aviso = mensagemDePrejuizo(prejuizo, `https://crm.test/mercado-livre/${prejuizo.id}`).replace(/\s/g, ' ')
igual(
  'aviso de venda com prejuízo traz a conta',
  ['🚨 *PREJUÍZO NO MERCADO LIVRE*', `Venda #${prejuizo.id}`, '(SKU T006)', 'Tarifas do Mercado Livre: R$ 3,35', 'Frete: R$ 1,80', 'Mercado Livre paga: *R$ 18,79*', 'Custo dos produtos (Olist): R$ 18,80', '*Resultado: −R$ 0,01* (−0,0%)'].map((trecho) => aviso.includes(trecho)),
  [true, true, true, true, true, true, true, true],
)
const avisoComFreteDoComprador = mensagemDePrejuizo(conferir('frete_do_comprador_ainda_nao_repassado'), 'https://crm.test').replace(/\s/g, ' ')
igual('aviso mostra o frete do comprador e o frete fora do pagamento', [avisoComFreteDoComprador.includes('Frete pago pelo comprador: R$ 26,99'), avisoComFreteDoComprador.includes('Frete: R$ 34,14 (fora do pagamento)')], [true, true])
igual('mensagem de teste vem marcada', mensagemDePrejuizo(prejuizo, 'https://crm.test', { teste: true }).startsWith('🧪 *MENSAGEM DE TESTE*'), true)

igual('busca: SKU vira marca exata e o texto tem espaço nas pontas', [prejuizo.busca.includes(' sku:t006 '), prejuizo.busca.startsWith(' '), prejuizo.busca.endsWith(' '), prejuizo.busca.includes(String(prejuizo.id))], [true, true, true, true])

// --- Tolerância do aviso -----------------------------------------------------------------------
// O painel mostra qualquer centavo negativo como prejuízo; o WhatsApp só avisa acima da tolerância.
igual('prejuízo de 1 centavo: aparece no painel, mas não avisa com tolerância de R$ 0,50', [temPrejuizo(prejuizo), passaDaTolerancia(prejuizo, 0.5), passaDaTolerancia(prejuizo, 0)], [true, false, true])
const comResultado = (resultado, itens = []) => ({ status: 'paga', resultado, itens })
igual(
  'tolerância de R$ 0,50: só avisa quando PASSA do valor',
  [-0.49, -0.5, -0.51, -4.81, 0, 12].map((r) => passaDaTolerancia(comResultado(r), 0.5)),
  [false, false, true, true, false, false],
)
igual('tolerância zero avisa qualquer centavo', [-0.01, 0, 0.01].map((r) => passaDaTolerancia(comResultado(r), 0)), [true, false, false])
igual(
  'venda no azul com produto no vermelho: vale a tolerância por produto',
  [
    passaDaTolerancia(comResultado(8.6, [{ cancelado: false, resultado: -0.03 }, { cancelado: false, resultado: 8.63 }]), 0.5),
    passaDaTolerancia(comResultado(5, [{ cancelado: false, resultado: -2 }, { cancelado: false, resultado: 7 }]), 0.5),
    passaDaTolerancia(comResultado(5, [{ cancelado: true, resultado: -2 }, { cancelado: false, resultado: 5 }]), 0.5),
    passaDaTolerancia(caro, 0.5),
  ],
  [false, true, false, true],
)
igual('sem custo, cancelada e aguardando pagamento nunca avisam', [
  passaDaTolerancia(semCusto, 0),
  passaDaTolerancia(conferir('cancelada_estornada'), 0),
  passaDaTolerancia({ status: 'pendente', resultado: -10, itens: [] }, 0),
], [false, false, false])

// --- Estados sem dinheiro -----------------------------------------------------------------------
const pedidoSemPagamento = { id: 1, status: 'payment_required', date_created: '2026-11-29T10:00:00.000-04:00', order_items: [{ item: { id: 'MLB1', title: 'Cerveja', seller_sku: 'LATA' }, quantity: 2, unit_price: 30, sale_fee: 4 }], payments: [] }
const pendente = fecharVenda(apurarVenda({ id: 1, pedidos: [pedidoSemPagamento], pagamentos: new Map(), custosDoEnvio: null, envio: null }), (i) => resolverCusto(i.sku, kit), SEM_EXTRAS)
igual('aguardando pagamento: sem conta e sem aviso', [pendente.status, pendente.situacao, pendente.valor_produtos, pendente.resultado, temPrejuizo(pendente)], ['pendente', 'pendente', 60, null, false])

// Devolvida ao comprador com o frete NÃO estornado: o cancelamento custou o frete.
const devolvida = fecharVenda(
  apurarVenda({
    id: 2,
    pedidos: [{ ...pedidoSemPagamento, id: 2, status: 'cancelled', payments: [{ id: 9, status: 'refunded' }] }],
    pagamentos: new Map([[9, { id: 9, status: 'refunded', status_detail: 'by_admin', transaction_amount: 60, transaction_details: { net_received_amount: 40 }, money_release_status: 'released',
      charges_details: [
        { name: 'ml_sale_fee', type: 'fee', accounts: { from: 'collector', to: 'ml' }, amounts: { original: 8, refunded: 8 } },
        { name: 'shp_cross_docking', type: 'shipping', accounts: { from: 'collector', to: 'transportadora' }, amounts: { original: 12, refunded: 0 } },
      ] }]]),
    custosDoEnvio: { senders: [{ cost: 12 }] },
    envio: { status: 'cancelled', logistic: { type: 'xd_drop_off' } },
  }),
  (i) => resolverCusto(i.sku, kit),
  SEM_EXTRAS,
)
igual('cancelada com frete sem estorno: mostra quanto custou e segue em conferência', [devolvida.situacao, devolvida.frete_total, devolvida.liquido, devolvida.valores_finais, devolvida.resultado], ['cancelada', 12, -12, false, null])

// Corrida dos primeiros segundos: pagamento aprovado, tarifa ainda não lançada no Mercado Pago.
const recem = (cobrancas, liberado = false) =>
  fecharVenda(
    apurarVenda({
      id: 4,
      pedidos: [{ ...pedidoSemPagamento, id: 4, status: 'paid', shipping: { id: 5 }, payments: [{ id: 10, status: 'approved' }] }],
      pagamentos: new Map([[10, { id: 10, status: 'approved', transaction_amount: 60, shipping_amount: 0, transaction_details: { net_received_amount: cobrancas.length > 1 ? 52 : 60, total_paid_amount: 60 }, money_release_status: liberado ? 'released' : 'pending', charges_details: cobrancas }]]),
      custosDoEnvio: { senders: [{ cost: 20 }] },
      envio: { status: 'ready_to_ship', logistic: { type: 'xd_drop_off' } },
    }),
    (i) => resolverCusto(i.sku, kit),
    SEM_EXTRAS,
  )
const semTarifa = recem([])
igual('tarifa ainda não lançada: usa a do pedido e não deixa a conta otimista', [semTarifa.tarifas, semTarifa.liquido_ml, semTarifa.liquido, semTarifa.outros_ajustes, semTarifa.resultado, semTarifa.situacao], [8, 60, 32, 0, -9.5, 'prejuizo'])
const comTarifa = recem([
  { name: 'ml_sale_fee', type: 'fee', accounts: { from: 'collector', to: 'ml' }, amounts: { original: 6.5, refunded: 0 } },
  { name: 'mp_processing_fee', type: 'fee', accounts: { from: 'collector', to: 'mp' }, amounts: { original: 1.5, refunded: 0 } },
])
igual('…e dá o mesmo resultado quando a tarifa é lançada', [comTarifa.tarifas, comTarifa.liquido_ml, comTarifa.liquido, comTarifa.outros_ajustes, comTarifa.resultado], [8, 52, 32, 0, -9.5])

let acusou = false
try {
  apurarVenda({ id: 3, pedidos: [{ ...pedidoSemPagamento, id: 3, status: 'paid', payments: [{ id: 77, status: 'approved' }] }], pagamentos: new Map(), custosDoEnvio: null, envio: null })
} catch {
  acusou = true
}
igual('pagamento aprovado que não foi lido no Mercado Pago acusa (a rotina tenta de novo)', acusou, true)

console.log(falhas ? `\n✗ ${falhas} verificação(ões) falharam` : '\n✓ contas da conferência OK')
process.exit(falhas ? 1 : 0)
