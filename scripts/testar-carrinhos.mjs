// =============================================================================
// Teste das regras do CARRINHO ABANDONADO, SEM rede e sem banco: o que chega da Shopify (webhook
// e leitura) vira o registro do CRM, o texto das mensagens (com e sem nome, com e sem cupom), o
// HTML do e-mail (tudo que vem de fora entra escapado), o link de recuperação (cupom, origem e
// só https), o filtro de robôs do clique, a previsão do próximo lembrete, o horário de silêncio
// e a rota pública /c/ do proxy.
//   npm run test:carrinhos
// =============================================================================
import { readFileSync } from 'node:fs'

import {
  avisoDeEsgotados,
  brl,
  carrinhoDaLeitura,
  carrinhoDoWebhook,
  cartTokenDoLink,
  destinoDoLink,
  ehRobo,
  emailComEstoque,
  emailsPrevistos,
  emSilencio,
  estoqueDoNo,
  faltaCupom,
  htmlDoEmailDoCarrinho,
  htmlParaVer,
  idNumerico,
  lerImagens,
  lerItens,
  limparTexto,
  linkCurto,
  MODELOS,
  montarMensagem,
  pedidoDaLeitura,
  pedidoDoWebhook,
  primeiroNomeDoCliente,
  proximoLembrete,
  quandoSai,
  resumoDosItens,
  separarPorEstoque,
  tempoDeEspera,
  totalDoQueTem,
  variantesDoCarrinho,
  variaveisDesconhecidas,
  whatsappComEstoque,
} from '../src/features/carrinhos/regras.ts'

let falhas = 0
let total = 0
const igual = (rotulo, atual, esperado) => {
  total++
  const a = JSON.stringify(atual)
  const e = JSON.stringify(esperado)
  if (a === e) console.log(`✓ ${rotulo}`)
  else {
    falhas++
    console.log(`✗ ${rotulo}\n    esperado ${e}\n    veio     ${a}`)
  }
}
const verdade = (rotulo, valor) => igual(rotulo, Boolean(valor), true)

// -----------------------------------------------------------------------------
// Webhook checkouts/create e checkouts/update
// -----------------------------------------------------------------------------
const LINK = 'https://loja.myshopify.com/65683554379/checkouts/ac/hWNGMpULabc123/recover?key=segredo'
const webhook = {
  id: 39972003840075,
  token: '3c8ff8aaaa',
  cart_token: 'hWNGMpULabc123',
  name: '#39972003840075',
  email: 'Jaque@Hotmail.com',
  phone: null,
  created_at: '2026-09-02T10:11:34-03:00',
  updated_at: '2026-09-02T10:15:00-03:00',
  completed_at: null,
  abandoned_checkout_url: LINK,
  total_price: '108.94',
  subtotal_price: '74.90',
  buyer_accepts_marketing: false,
  discount_codes: [{ code: 'CERVEJALENTA10', amount: '8.00', type: 'percentage' }, { code: '' }],
  customer: { id: 9413141790795, first_name: 'JACQUELINE', last_name: 'souza', phone: null, default_address: { phone: '(77) 3333-0000' } },
  shipping_address: { first_name: 'Jacqueline', last_name: 'Souza', phone: '77 98888-7791', city: 'Vitória da Conquista', province_code: 'BA', zip: '45012-900' },
  billing_address: { phone: '77 90000-0000' },
  line_items: [
    { title: 'Kit Dogma IPA/Hazy/Hop + Copo 320ml', quantity: 1, price: '74.90', line_price: '74.90', product_id: 7622757089355, variant_id: 42214123896907, sku: '129', variant_title: '' },
    { title: 'Cerveja Stout 473ml', quantity: 2, price: '20.00', product_id: 1, variant_id: 2, sku: null },
    { quantity: 3, price: '1.00' },
  ],
}
const c = carrinhoDoWebhook(webhook)
igual('webhook: id, tokens e link', [c.shopify_checkout_id, c.token, c.cart_token, c.link], ['39972003840075', '3c8ff8aaaa', 'hWNGMpULabc123', LINK])
igual('webhook: e-mail do checkout', c.email, 'Jaque@Hotmail.com')
igual('webhook: telefone vem do endereço de entrega quando phone é nulo', c.telefone, '77 98888-7791')
igual('webhook: nome do endereço de entrega', c.nome_cliente, 'Jacqueline Souza')
igual('webhook: cliente, cidade e UF', [c.shopify_customer_id, c.cidade, c.uf], ['9413141790795', 'Vitória da Conquista', 'BA'])
igual('webhook: itens (sem título fica de fora) e total da linha calculado quando falta', c.itens.map((i) => [i.titulo, i.quantidade, i.preco, i.total, i.produto_id]), [
  ['Kit Dogma IPA/Hazy/Hop + Copo 320ml', 1, 74.9, 74.9, '7622757089355'],
  ['Cerveja Stout 473ml', 2, 20, 40, '1'],
])
igual('webhook: quantidade, subtotal, total', [c.quantidade_itens, c.subtotal, c.total], [3, 74.9, 108.94])
igual('webhook: cupons (vazio fica de fora)', c.cupons, ['CERVEJALENTA10'])
igual('webhook: datas em UTC e não concluído', [c.criado_em, c.atualizado_em, c.concluido_em], ['2026-09-02T13:11:34.000Z', '2026-09-02T13:15:00.000Z', null])
igual('webhook: aceite de marketing e origem', [c.aceita_marketing, c.origem], [false, 'webhook'])
igual('webhook: sem imagens (o webhook não manda)', c.imagens, {})
igual('webhook: sem id, token nem cart_token não vira carrinho', carrinhoDoWebhook({ email: 'a@b.co' }), null)
const webhookAtual = { ...webhook }
delete webhookAtual.id
igual('webhook da API atual (sem id): a chave provisória é o cart_token', [carrinhoDoWebhook(webhookAtual).shopify_checkout_id, carrinhoDoWebhook(webhookAtual).cart_token], ['ct:hWNGMpULabc123', 'hWNGMpULabc123'])
igual('webhook sem id nem cart_token: cai no token', carrinhoDoWebhook({ ...webhookAtual, cart_token: null, abandoned_checkout_url: null }).shopify_checkout_id, 'tk:3c8ff8aaaa')
igual('webhook sem cart_token no corpo: tira do link', carrinhoDoWebhook({ ...webhookAtual, cart_token: null }).shopify_checkout_id, 'ct:hWNGMpULabc123')
igual('webhook: corpo estranho não quebra', [carrinhoDoWebhook(null), carrinhoDoWebhook('x'), carrinhoDoWebhook([])], [null, null, null])
igual('webhook: telefone cai para cobrança, cliente e endereço padrão, nessa ordem', [
  carrinhoDoWebhook({ ...webhook, shipping_address: null }).telefone,
  carrinhoDoWebhook({ ...webhook, shipping_address: null, billing_address: null, customer: { ...webhook.customer, phone: '+5511911112222' } }).telefone,
  carrinhoDoWebhook({ ...webhook, shipping_address: null, billing_address: null }).telefone,
], ['77 90000-0000', '+5511911112222', '(77) 3333-0000'])
igual('webhook: sem cart_token, tira do link', carrinhoDoWebhook({ ...webhook, cart_token: undefined }).cart_token, 'hWNGMpULabc123')
igual('webhook: concluído', carrinhoDoWebhook({ ...webhook, completed_at: '2026-09-02T10:20:00-03:00' }).concluido_em, '2026-09-02T13:20:00.000Z')
igual('cartTokenDoLink', [cartTokenDoLink(LINK), cartTokenDoLink('https://x/y'), cartTokenDoLink(null)], ['hWNGMpULabc123', null, null])
igual('idNumerico', [idNumerico('gid://shopify/AbandonedCheckout/674921'), idNumerico(123), idNumerico('abc'), idNumerico(null)], ['674921', '123', null, null])

// -----------------------------------------------------------------------------
// Leitura (GraphQL abandonedCheckouts)
// -----------------------------------------------------------------------------
const no = {
  id: 'gid://shopify/AbandonedCheckout/67235154690123',
  name: '#67235154690123',
  createdAt: '2026-11-11T13:49:02Z',
  updatedAt: '2026-11-11T13:55:00Z',
  completedAt: null,
  abandonedCheckoutUrl: LINK,
  discountCodes: ['blackfriday5'],
  totalPriceSet: { shopMoney: { amount: '442.49' } },
  subtotalPriceSet: { shopMoney: { amount: '397.77' } },
  customer: { legacyResourceId: '31339526619211', firstName: 'Thiago', lastName: 'Lima', defaultEmailAddress: { emailAddress: 'thiago@outlook.com', marketingState: 'SUBSCRIBED' }, defaultPhoneNumber: { phoneNumber: '+5515999990000' } },
  shippingAddress: { firstName: 'Thiago', lastName: 'Lima', phone: '15 99123-4528', city: 'Sorocaba', provinceCode: 'SP' },
  billingAddress: null,
  lineItems: {
    nodes: [
      { title: 'Cerveja Dogma Citra', variantTitle: null, quantity: 2, sku: '749', image: { url: 'https://cdn.shopify.com/a.jpg' }, originalUnitPriceSet: { shopMoney: { amount: '34.0' } }, discountedTotalPriceSet: { shopMoney: { amount: '61.2' } }, product: { legacyResourceId: '8113594073163' }, variant: { legacyResourceId: '43216218882123' } },
      { title: 'Sem foto', quantity: 1, image: null, originalUnitPriceSet: { shopMoney: { amount: '10' } }, product: null, variant: null },
      { title: 'Foto insegura', quantity: 1, image: { url: 'http://cdn/x.jpg' }, originalUnitPriceSet: { shopMoney: { amount: '10' } }, product: { legacyResourceId: '5' } },
    ],
  },
}
const l = carrinhoDaLeitura(no)
igual('leitura: id numérico é o mesmo do webhook', l.shopify_checkout_id, '67235154690123')
igual('leitura: cart_token sai do link e o token fica vazio', [l.cart_token, l.token], ['hWNGMpULabc123', null])
igual('leitura: contato', [l.email, l.telefone, l.nome_cliente, l.shopify_customer_id], ['thiago@outlook.com', '15 99123-4528', 'Thiago Lima', '31339526619211'])
igual('leitura: total com desconto do item e total da linha calculado quando falta', l.itens.map((i) => i.total), [61.2, 10, 10])
igual('leitura: fotos só https, por produto', l.imagens, { 8113594073163: 'https://cdn.shopify.com/a.jpg' })
igual('leitura: valores e cupom', [l.total, l.subtotal, l.cupons, l.quantidade_itens], [442.49, 397.77, ['blackfriday5'], 4])
igual('leitura: inscrito conta como aceite; o resto fica desconhecido', [l.aceita_marketing, carrinhoDaLeitura({ ...no, customer: { ...no.customer, defaultEmailAddress: { emailAddress: 'a@b.co', marketingState: 'NOT_SUBSCRIBED' } } }).aceita_marketing], [true, null])
igual('leitura: origem', l.origem, 'leitura')
igual('leitura: telefone cai para o do cliente', carrinhoDaLeitura({ ...no, shippingAddress: null }).telefone, '+5515999990000')
igual('leitura: sem id', carrinhoDaLeitura({ name: 'x' }), null)

// -----------------------------------------------------------------------------
// Pedidos
// -----------------------------------------------------------------------------
const pw = pedidoDoWebhook({ id: 19047851032651, name: '#1115', created_at: '2026-12-02T00:13:59-03:00', total_price: '118.64', checkout_token: 'b14fb6', cart_token: 'hWNJo1', email: 'a@b.co', customer: { id: 313 }, shipping_address: { phone: '11 95555-0024' }, cancelled_at: null, test: false })
igual('pedido (webhook)', pw, { pedido_id: '19047851032651', numero: '#1115', criado_em: '2026-12-02T03:13:59.000Z', valor: 118.64, checkout_token: 'b14fb6', cart_token: 'hWNJo1', shopify_customer_id: '313', email: 'a@b.co', telefone: '11 95555-0024', cancelado: false, teste: false, origem: 'webhook' })
igual('pedido (webhook): cancelado e de teste', [pedidoDoWebhook({ id: 1, cancelled_at: '2026-12-02T00:00:00Z' }).cancelado, pedidoDoWebhook({ id: 1, test: true }).teste], [true, true])
igual('pedido (webhook): sem id', pedidoDoWebhook({ name: '#1' }), null)
const pl = pedidoDaLeitura({ legacyResourceId: '19047851032651', name: '#1115', createdAt: '2026-12-02T03:13:59Z', cancelledAt: null, test: false, checkoutToken: 'b14fb6', cartToken: 'hWNJo1', email: 'a@b.co', phone: null, totalPriceSet: { shopMoney: { amount: '118.64' } }, customer: { legacyResourceId: '313', defaultPhoneNumber: { phoneNumber: '+5511955550024' } }, shippingAddress: { phone: null } })
igual('pedido (leitura) bate com o do webhook', { ...pl, telefone: null, origem: null }, { ...pw, telefone: null, origem: null })
igual('pedido (leitura): telefone do cliente', pl.telefone, '+5511955550024')

// -----------------------------------------------------------------------------
// Itens e imagens guardados
// -----------------------------------------------------------------------------
igual('lerItens: lixo vira lista vazia', [lerItens(null), lerItens('x'), lerItens([{ quantidade: 2 }])], [[], [], []])
igual('lerItens: quantidade inválida vira 1', lerItens([{ titulo: 'IPA', quantidade: -3, preco: '10', total: '10' }])[0].quantidade, 1)
igual('lerImagens: só https', lerImagens({ 1: 'https://a/b.jpg', 2: 'javascript:alert(1)', 3: 5 }), { 1: 'https://a/b.jpg' })

// -----------------------------------------------------------------------------
// Textos
// -----------------------------------------------------------------------------
igual('brl', [brl(137.05), brl('1234.5'), brl(null), brl('abc')], ['R$ 137,05', 'R$ 1.234,50', 'R$ 0,00', 'R$ 0,00'])
igual('primeiro nome: maiúsculas viram nome próprio', [primeiroNomeDoCliente('JACQUELINE de souza'), primeiroNomeDoCliente('ândrea lima'), primeiroNomeDoCliente('  paulo eduardo ')], ['Jacqueline', 'Ândrea', 'Paulo'])
igual('primeiro nome: vazio, número ou uma letra → sem nome', [primeiroNomeDoCliente(''), primeiroNomeDoCliente(null), primeiroNomeDoCliente('11999'), primeiroNomeDoCliente('J')], [null, null, null, null])
const itens = c.itens
igual('resumo dos itens', resumoDosItens(itens), '1× Kit Dogma IPA/Hazy/Hop + Copo 320ml, 2× Cerveja Stout 473ml')
igual('resumo com mais itens que cabem', resumoDosItens([...itens, ...itens], 3), '1× Kit Dogma IPA/Hazy/Hop + Copo 320ml, 2× Cerveja Stout 473ml, 1× Kit Dogma IPA/Hazy/Hop + Copo 320ml e mais 1')
igual('resumo vazio', resumoDosItens([]), 'Carrinho sem itens')
igual('tempo de espera', [10, 30, 60, 90, 1440, 1500, 4320].map(tempoDeEspera), ['10 min', '30 min', '1 h', '1 h 30 min', '1 dia', '1 dia e 1 h', '3 dias'])

const dados = { nome: 'JACQUELINE souza', itens, total: 108.94, link: 'https://crm/c/abc' }
const msg = montarMensagem(MODELOS.whatsapp, dados)
verdade('mensagem: nome próprio, itens em linhas e link', msg.startsWith('Oi, Jacqueline! Aqui é do Cerveja Lenta') && msg.includes('• 1× Kit Dogma IPA/Hazy/Hop + Copo 320ml\n• 2× Cerveja Stout 473ml') && msg.includes('\nhttps://crm/c/abc\n'))
verdade('mensagem: nenhuma chave sobra', !/[{}]/.test(msg))
igual('mensagem sem nome: "Oi, {nome}!" vira "Oi!"', montarMensagem('Oi, {nome}! Tudo bem?', { ...dados, nome: null }), 'Oi! Tudo bem?')
igual('mensagem sem nome: "Oi {nome}, tudo bem?"', montarMensagem('Oi {nome}, tudo bem?', { ...dados, nome: '   ' }), 'Oi, tudo bem?')
igual('mensagem sem nome no começo: não sobra vírgula e a frase começa com maiúscula', montarMensagem('{nome}, suas cervejas: {link}', { ...dados, nome: '' }), 'Suas cervejas: https://crm/c/abc')
igual('mensagem: total e cupom', montarMensagem('Total {total} com o cupom {cupom}', { ...dados, cupom: 'VOLTA5' }), 'Total R$ 108,94 com o cupom VOLTA5')
igual('mensagem: linha que fica vazia some', montarMensagem('Oi!\n\n{cupom}\n\n\n\nAté já: {link}', dados), 'Oi!\n\nAté já: https://crm/c/abc')
igual('mensagem: itens em uma linha (assunto do e-mail)', montarMensagem('Faltou: {itens}', dados, { itensEmLinha: true }), 'Faltou: 1× Kit Dogma IPA/Hazy/Hop + Copo 320ml, 2× Cerveja Stout 473ml')
igual('mensagem: mais de 8 itens resume o resto', montarMensagem('{itens}', { ...dados, itens: Array.from({ length: 10 }, (_, i) => ({ ...itens[0], titulo: `C${i}` })) }).split('\n').at(-1), '• e mais 2 itens')
igual('falta cupom', [faltaCupom('use {cupom}', null), faltaCupom('use {cupom}', ' '), faltaCupom('use {cupom}', 'X1'), faltaCupom('sem', null)], [true, true, false, false])
igual('variáveis desconhecidas', variaveisDesconhecidas('Oi {Nome}, veja {link} e {links}', '{total}', null), ['{Nome}', '{links}'])
verdade('os modelos de fábrica só usam variáveis conhecidas', variaveisDesconhecidas(...Object.values(MODELOS)).length === 0)
verdade('o modelo de WhatsApp tem {link}', MODELOS.whatsapp.includes('{link}') && MODELOS.whatsappComCupom.includes('{link}'))

// -----------------------------------------------------------------------------
// Link
// -----------------------------------------------------------------------------
igual('link curto', [linkCurto('https://prometheuscrm.com.br/', 'abc'), linkCurto('https://x', 'abc')], ['https://prometheuscrm.com.br/c/abc', 'https://x/c/abc'])
const destino = new URL(destinoDoLink(LINK, { cupom: 'VOLTA5', canal: 'email' }))
igual('destino: mantém a chave do carrinho, põe o cupom e a origem', [destino.searchParams.get('key'), destino.searchParams.get('discount'), destino.searchParams.get('utm_source'), destino.searchParams.get('utm_medium'), destino.searchParams.get('utm_campaign')], ['segredo', 'VOLTA5', 'prometheus', 'email', 'carrinho-abandonado'])
igual('destino: o caminho do checkout não muda', destino.origin + destino.pathname, 'https://loja.myshopify.com/65683554379/checkouts/ac/hWNGMpULabc123/recover')
igual('destino: sem cupom não põe discount; canal padrão é WhatsApp', [new URL(destinoDoLink(LINK)).searchParams.has('discount'), new URL(destinoDoLink(LINK)).searchParams.get('utm_medium')], [false, 'whatsapp'])
igual('destino: cupom com caractere estranho é ignorado', new URL(destinoDoLink(LINK, { cupom: 'A&B=1' })).searchParams.has('discount'), false)
igual('destino: só https (nada de javascript:, http ou texto solto)', [destinoDoLink('javascript:alert(1)'), destinoDoLink('http://loja/x'), destinoDoLink('data:text/html,x'), destinoDoLink('loja.com/x'), destinoDoLink(null), destinoDoLink('')], [null, null, null, null, null, null])
igual('destino: não troca a origem que já vier no link', new URL(destinoDoLink(`${LINK}&utm_source=x`)).searchParams.get('utm_source'), 'x')

const SAFARI = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1'
const CHROME = 'Mozilla/5.0 (Linux; Android 14; SM-A546E) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36'
igual('robô: navegador de gente conta', [ehRobo(SAFARI), ehRobo(CHROME)], [false, false])
igual('robô: prévia do WhatsApp, Facebook, buscadores, scripts e vazio não contam', [
  ehRobo('WhatsApp/2.23.20.0 A'),
  ehRobo('facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)'),
  ehRobo('Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)'),
  ehRobo('Mozilla/5.0 (X11; Linux x86_64) HeadlessChrome/120.0'),
  ehRobo('curl/8.4.0'),
  ehRobo('node'),
  ehRobo(''),
  ehRobo(null),
  ehRobo('Mozilla/5.0 (compatible; bingbot/2.0)'),
  ehRobo('Mozilla/5.0 TelegramBot (like TwitterBot)'),
], Array(10).fill(true))

// -----------------------------------------------------------------------------
// E-mail
// -----------------------------------------------------------------------------
const MARCA = { logo: 'https://cdn/logo.png', urlDaLoja: 'https://loja.com.br', cores: { verde: '#1F5A2A', dourado: '#C9A227', creme: '#F4EFE3', branco: '#FFFFFF', texto: '#2B2B2B', textoSuave: '#6B6B6B' } }
const html = htmlDoEmailDoCarrinho(
  {
    titulo: 'Você <b>deixou</b> cervejas',
    mensagem: 'Oi, Maria & cia!\nLinha dois\n\nOutro <script>alert(1)</script> parágrafo',
    textoBotao: 'Finalizar "minha" compra',
    link: 'https://crm/c/abc?x=1&y="2"',
    itens: [{ titulo: '<img src=x onerror=alert(1)> IPA', variante: 'Lata "473"', quantidade: 2, preco: 30, total: 60, produto_id: '11', variante_id: null, sku: null }, { titulo: 'Sem foto', variante: null, quantidade: 1, preco: 10, total: 10, produto_id: '12', variante_id: null, sku: null }],
    imagens: { 11: 'https://cdn/ipa.jpg?a=1&b=2' },
    total: 70,
    cupom: 'VOLTA5',
  },
  MARCA,
)
verdade('e-mail: nada que vem de fora entra como HTML', !html.includes('<script>') && !html.includes('<img src=x') && !html.includes('<b>deixou</b>') && html.includes('&lt;script&gt;alert(1)&lt;/script&gt;') && html.includes('&lt;img src=x onerror=alert(1)&gt; IPA'))
verdade('e-mail: o link do botão vai escapado no atributo', html.includes('href="https://crm/c/abc?x=1&amp;y=&quot;2&quot;"'))
verdade('e-mail: parágrafos e quebra de linha', html.includes('Oi, Maria &amp; cia!<br>Linha dois</p>') && (html.match(/<p style="margin:0 0 14px/g) ?? []).length === 2)
verdade('e-mail: foto do produto que tem, quadro vazio no que não tem', html.includes('src="https://cdn/ipa.jpg?a=1&amp;b=2"') && html.includes('<div style="width:64px;height:64px'))
verdade('e-mail: preços, total e cupom', html.includes('2 × R$ 30,00') && html.includes('R$ 70,00') && html.includes('>VOLTA5</strong>'))
verdade('e-mail: leva as variáveis do rodapé e do descadastro para o transacional trocar', html.includes('{{rodape_empresa}}') && html.includes('href="{{link_descadastro}}"'))
verdade('e-mail: avisos de bebida alcoólica', html.includes('Beba com moderação.') && html.includes('Venda proibida para menores de 18 anos.'))
verdade('e-mail: sem cupom não mostra o quadro do cupom', !htmlDoEmailDoCarrinho({ titulo: 't', mensagem: 'm', textoBotao: 'b', link: 'https://x', itens: [], imagens: {}, total: 0 }, MARCA).includes('Use o cupom'))
const muitos = htmlDoEmailDoCarrinho({ titulo: 't', mensagem: 'm', textoBotao: 'b', link: 'https://x', itens: Array.from({ length: 15 }, (_, i) => ({ titulo: `Cerveja ${i}`, variante: null, quantidade: 1, preco: 1, total: 1, produto_id: null, variante_id: null, sku: null })), imagens: {}, total: 15 }, MARCA)
verdade('e-mail: mais de 12 itens resume o resto', muitos.includes('Cerveja 11') && !muitos.includes('Cerveja 12') && muitos.includes('e mais 3 itens'))

// -----------------------------------------------------------------------------
// Régua na tela
// -----------------------------------------------------------------------------
const AGORA = new Date('2026-12-02T15:00:00Z')
const haMin = (m) => new Date(AGORA.getTime() - m * 60_000).toISOString()
const R = (id, canal, espera, extra = {}) => ({ id, nome: id, canal, espera_minutos: espera, ligada: true, valor_minimo: null, publico: 'todos', ...extra })
const rotinas = [R('w30', 'whatsapp', 30), R('e60', 'email', 60, { publico: 'sem_whatsapp' }), R('e1d', 'email', 1440), R('off', 'whatsapp', 10, { ligada: false }), R('caro', 'email', 20, { valor_minimo: 500 })]
const carr = (extra = {}) => ({ atividade_em: haMin(10), total: 100, email: 'a@b.co', whatsapp: '5511999990000', whatsapp_invalido: false, ...extra })
igual('próximo: a rotina ligada que vence primeiro', proximoLembrete(carr(), rotinas, [], AGORA)?.rotina.id, 'w30')
igual('próximo: a hora é a atividade + espera', proximoLembrete(carr(), rotinas, [], AGORA)?.quando.toISOString(), new Date(AGORA.getTime() + 20 * 60_000).toISOString())
igual('próximo: rotina já usada sai da conta; e-mail só-sem-WhatsApp não vale para quem deixou WhatsApp', proximoLembrete(carr(), rotinas, ['w30'], AGORA)?.rotina.id, 'e1d')
igual('próximo: sem WhatsApp, vale o e-mail de 60 min', proximoLembrete(carr({ whatsapp: null }), rotinas, [], AGORA)?.rotina.id, 'e60')
igual('próximo: número sem WhatsApp conta como sem WhatsApp', proximoLembrete(carr({ whatsapp_invalido: true }), rotinas, [], AGORA)?.rotina.id, 'e60')
igual('próximo: valor mínimo', proximoLembrete(carr({ total: 600, whatsapp: null }), rotinas, [], AGORA)?.rotina.id, 'caro')
igual('próximo: sem contato para nenhuma rotina', proximoLembrete(carr({ email: null, whatsapp: null }), rotinas, [], AGORA), null)
igual('próximo: tudo usado', proximoLembrete(carr(), rotinas, ['w30', 'e1d', null], AGORA), null)
igual('próximo: vencida há mais de 18 h não conta', proximoLembrete(carr({ atividade_em: haMin(60 * 20) }), [R('w30', 'whatsapp', 30)], [], AGORA), null)

const as = (h) => new Date(`2026-12-02T${h}:00-03:00`)
igual('silêncio 21h–8h', [emSilencio('21:00', '08:00', as('22:30')), emSilencio('21:00:00', '08:00:00', as('07:59')), emSilencio('21:00', '08:00', as('08:00')), emSilencio('21:00', '08:00', as('12:00')), emSilencio('21:00', '08:00', as('21:00'))], [true, true, false, false, true])
igual('silêncio no mesmo dia (12h–14h)', [emSilencio('12:00', '14:00', as('13:00')), emSilencio('12:00', '14:00', as('14:00')), emSilencio('12:00', '14:00', as('11:59'))], [true, false, false])
igual('início = fim → sem silêncio', emSilencio('00:00', '00:00', as('03:00')), false)

// -----------------------------------------------------------------------------
// Revisão: entradas maliciosas ou estragadas
// -----------------------------------------------------------------------------
const emoji = '🍺'
igual('limparTexto: tira o caractere nulo e a metade solta de um emoji', [limparTexto('a\u0000b'), limparTexto('x' + emoji.slice(0, 1)), limparTexto(emoji.slice(1) + 'y'), limparTexto(`ok ${emoji}`)], ['ab', 'x', 'y', `ok ${emoji}`])
const nomeLongo = 'A'.repeat(79) + emoji
const cortado = carrinhoDoWebhook({ ...webhook, shipping_address: { ...webhook.shipping_address, first_name: nomeLongo, last_name: '' } }).nome_cliente
verdade('webhook: nome cortado no meio de um emoji não deixa metade solta (o banco recusaria)', !/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(cortado))
igual('webhook: quantidade absurda tem teto; valor absurdo também', [carrinhoDoWebhook({ ...webhook, line_items: [{ title: 'X', quantity: 1e15, price: '1e20' }] }).itens[0].quantidade, carrinhoDoWebhook({ ...webhook, total_price: '1e20' }).total], [100000, 9999999999.99])
igual('webhook: link que não é https fica de fora', [carrinhoDoWebhook({ ...webhook, abandoned_checkout_url: 'javascript:alert(1)' }).link, carrinhoDoWebhook({ ...webhook, abandoned_checkout_url: 'http://loja/x' }).link], [null, null])
igual('mensagem: "$" no nome ou no produto não vira padrão do replace', montarMensagem('Oi, {nome}! {itens}', { ...dados, nome: "Ana$' Souza", itens: [{ ...itens[0], titulo: 'IPA $& $`' }] }), "Oi, Ana$'! • 1× IPA $& $`")
const comecoRegex = Date.now()
montarMensagem(`Oi${' '.repeat(5000)}{nome}`, { ...dados, nome: null })
verdade('mensagem sem nome com muitos espaços não trava (regex sem retrocesso caro)', Date.now() - comecoRegex < 200)
const HOSTS = ['myshopify.com', 'cervejalentamarket.com.br']
igual('destino: só para a loja (checkout da Shopify ou o domínio da loja)', [
  Boolean(destinoDoLink(LINK, { hosts: HOSTS })),
  Boolean(destinoDoLink('https://checkout.cervejalentamarket.com.br/x', { hosts: HOSTS })),
  destinoDoLink('https://evil.example/x', { hosts: HOSTS }),
  destinoDoLink('https://loja.myshopify.com.evil.example/x', { hosts: HOSTS }),
  destinoDoLink('https://loja.myshopify.com@evil.example/x', { hosts: HOSTS }),
  destinoDoLink('https://user:senha@loja.myshopify.com/x', { hosts: HOSTS }),
], [true, true, null, null, null, null])

// -----------------------------------------------------------------------------
// Estoque: a mensagem nunca oferece o que esgotou
// -----------------------------------------------------------------------------
const noVariante = (campos) => ({ legacyResourceId: '1', availableForSale: true, inventoryQuantity: 10, inventoryItem: { tracked: true }, product: { status: 'ACTIVE' }, ...campos })
igual('estoque: com quantidade, disponível', estoqueDoNo(noVariante({ inventoryQuantity: 14 })), { disponivel: true, quantidade: 14 })
igual('estoque: zerado não é oferecido', estoqueDoNo(noVariante({ availableForSale: false, inventoryQuantity: 0 })), { disponivel: false, quantidade: 0 })
igual('estoque: NEGATIVO não é oferecido, mesmo com a venda sem estoque liberada', estoqueDoNo(noVariante({ availableForSale: true, inventoryQuantity: -3 })), { disponivel: false, quantidade: 0 })
igual('estoque: sem controle de estoque na loja, disponível (sem quantidade)', estoqueDoNo(noVariante({ inventoryQuantity: 0, inventoryItem: { tracked: false } })), { disponivel: true, quantidade: null })
igual('estoque: produto fora do ar (rascunho/arquivado) não é oferecido', estoqueDoNo(noVariante({ product: { status: 'DRAFT' } })).disponivel, false)
igual('estoque: variante apagada (nó nulo) conta como esgotada', estoqueDoNo(null), { disponivel: false, quantidade: 0 })

const item = (titulo, variante_id, quantidade, preco) => ({ titulo, variante: null, quantidade, preco, total: preco * quantidade, produto_id: null, variante_id, sku: null })
const ipa = item('Cerveja IPA 473ml', '101', 2, 30)
const sour = item('Cerveja Sour 473ml', '102', 6, 20)
const stout = item('Cerveja Stout <Especial>', '103', 1, 40)
const avulso = item('Taça avulsa', null, 1, 15)
const ESTOQUE = { 101: { disponivel: true, quantidade: 10 }, 102: { disponivel: true, quantidade: 5 }, 103: { disponivel: false, quantidade: 0 } }
const estoqueParcial = separarPorEstoque([ipa, sour, stout, avulso], ESTOQUE)
igual(
  'estoque: separa o que tem (com "restam" quando a loja tem menos) do que esgotou; item sem variante segue',
  { tem: estoqueParcial.disponiveis.map((i) => [i.titulo, i.restam ?? null]), esgotou: estoqueParcial.esgotados.map((i) => i.titulo) },
  { tem: [['Cerveja IPA 473ml', null], ['Cerveja Sour 473ml', 5], ['Taça avulsa', null]], esgotou: ['Cerveja Stout <Especial>'] },
)
igual('estoque: variante que a consulta não trouxe conta como esgotada', separarPorEstoque([item('X', '999', 1, 1)], ESTOQUE).esgotados.length, 1)
igual('estoque: total recalculado só com o que tem (60 + 5×20 + 15)', totalDoQueTem(estoqueParcial.disponiveis), 175)
igual('estoque: ids das variantes para consultar (sem repetir, sem item avulso)', variantesDoCarrinho([ipa, sour, stout, avulso, ipa]), ['101', '102', '103'])

const LOJA = 'https://cervejalentamarket.com.br/'
const dadosBase = { nome: 'MARIA souza', itens: [ipa, sour, stout, avulso], total: 300, link: 'https://crm.exemplo/c/abc', urlDaLoja: LOJA }
const wParcial = whatsappComEstoque(MODELOS.whatsapp, { ...dadosBase, estoque: estoqueParcial })
verdade('WhatsApp parcial: lista só o que tem (com o que resta)', wParcial.texto.includes('• 2× Cerveja IPA 473ml') && wParcial.texto.includes('• 6× Cerveja Sour 473ml — restam 5') && !wParcial.texto.includes('• 1× Cerveja Stout'))
verdade('WhatsApp parcial: avisa o que esgotou, logo depois da lista, e oferece outras opções', /Taça avulsa\n\nSó um aviso: Cerveja Stout <Especial> esgotou desde então, mas temos outras opções parecidas/.test(wParcial.texto))
verdade('WhatsApp parcial: mantém o link do carrinho', wParcial.texto.includes('https://crm.exemplo/c/abc') && !wParcial.tudoEsgotado)
verdade('WhatsApp parcial: {total} recalculado', whatsappComEstoque('Total: {total}', { ...dadosBase, estoque: estoqueParcial }).texto.startsWith('Total: R$ 175,00\n\nSó um aviso:'))
verdade('WhatsApp parcial: texto sem {itens} recebe o aviso no fim', whatsappComEstoque(MODELOS.whatsappComCupom, { ...dadosBase, cupom: 'VOLTA10', estoque: estoqueParcial }).texto.endsWith('é só responder que a gente indica.'))
verdade('WhatsApp: vários esgotados viram uma frase só', avisoDeEsgotados([stout, item('A', '1', 1, 1), item('B', '2', 1, 1), item('C', '3', 1, 1)]).startsWith('Só um aviso: Cerveja Stout <Especial>, A, B e mais 1 item esgotaram desde então'))
igual('WhatsApp sem conferir estoque (prévia/teste): o carrinho vai como está', whatsappComEstoque(MODELOS.whatsapp, dadosBase).texto, montarMensagem(MODELOS.whatsapp, dadosBase))

const estoqueTodos = separarPorEstoque([stout], ESTOQUE)
const wTodos = whatsappComEstoque(MODELOS.whatsapp, { ...dadosBase, estoque: estoqueTodos })
verdade('WhatsApp tudo esgotado: no lugar do carrinho, o aviso com outras opções', wTodos.tudoEsgotado && wTodos.texto.startsWith('Oi, Maria! Aqui é do Cerveja Lenta') && wTodos.texto.includes('A cerveja que você separou na nossa loja esgotou desde então') && wTodos.texto.includes('• 1× Cerveja Stout <Especial>'))
verdade('WhatsApp tudo esgotado: leva à loja (com a origem), nunca ao carrinho', wTodos.texto.includes('https://cervejalentamarket.com.br/?utm_source=prometheus&utm_medium=whatsapp') && !wTodos.texto.includes('/c/abc') && !/\{[a-z]+\}/.test(wTodos.texto))
verdade('WhatsApp tudo esgotado: o cupom da rotina continua valendo', whatsappComEstoque(MODELOS.whatsapp, { ...dadosBase, cupom: 'VOLTA10', estoque: estoqueTodos }).texto.includes('O cupom *VOLTA10* continua valendo'))
igual('WhatsApp tudo esgotado: texto livre da equipe (sem carrinho) sai como foi escrito', whatsappComEstoque('Oi, {nome}! Chegaram novidades, quer que eu separe?', { ...dadosBase, estoque: estoqueTodos }).texto, 'Oi, Maria! Chegaram novidades, quer que eu separe?')

const eParcial = emailComEstoque({ mensagem: 'Oi, {nome}!', assunto: 'Assunto', cupom: null }, { ...dadosBase, estoque: estoqueParcial })
igual('E-mail parcial: lista e total só com o que tem; o carrinho continua no botão', [eParcial.itens.length, eParcial.esgotados.length, eParcial.total, eParcial.link, eParcial.tudoEsgotado], [3, 1, 175, 'https://crm.exemplo/c/abc', false])
const eTodos = emailComEstoque({ mensagem: 'Oi, {nome}!', assunto: 'Assunto', cupom: 'VOLTA10' }, { ...dadosBase, estoque: estoqueTodos })
igual('E-mail tudo esgotado: vira o aviso com outras opções e o botão leva à loja', [eTodos.conteudo.assunto, eTodos.conteudo.textoBotao, eTodos.conteudo.cupom, eTodos.link.startsWith(LOJA), eTodos.tudoEsgotado], [MODELOS.emailEsgotadoAssunto, MODELOS.emailEsgotadoBotao, 'VOLTA10', true, true])

const hParcial = htmlDoEmailDoCarrinho({ titulo: 't', mensagem: 'm', textoBotao: 'b', link: 'https://crm.exemplo/c/abc', itens: estoqueParcial.disponiveis, esgotados: estoqueParcial.esgotados, imagens: {}, total: 175 }, MARCA)
verdade('E-mail parcial: o que esgotou aparece como "Esgotou" (escapado) e fora do total', hParcial.includes('>Esgotou</td>') && hParcial.includes('Cerveja Stout &lt;Especial&gt;') && hParcial.includes('Total do que ainda tem') && hParcial.includes('R$ 175,00'))
verdade('E-mail parcial: mostra o que resta e convida para outras opções', hParcial.includes('você separou 6, restam 5') && hParcial.includes('R$ 100,00') && hParcial.includes('Uma cerveja esgotou desde então'))
const hTodos = htmlDoEmailDoCarrinho({ titulo: 't', mensagem: 'm', textoBotao: 'Ver outras opções', link: LOJA, itens: [], esgotados: estoqueTodos.esgotados, imagens: {}, total: 0, cupom: 'VOLTA10' }, MARCA)
verdade('E-mail tudo esgotado: sem total, botão para a loja e cupom para usar no fechamento', !hTodos.includes('Total do') && hTodos.includes('O botão abre a nossa loja') && hTodos.includes('É só usar no fechamento da compra') && hTodos.includes(`href="${LOJA}"`))
verdade('E-mail sem esgotados: igual a antes', html.includes('Total do carrinho') && html.includes('do jeito que você deixou') && !html.includes('Esgotou'))

// -----------------------------------------------------------------------------
// Aba E-mails: ver o e-mail como saiu, e o que vai sair
// -----------------------------------------------------------------------------
const comoSaiuAba = '<html><head><title>x</title></head><body><a href="https://crm/c/abc" target="_blank">Finalizar</a> <a class="x" href=\'https://crm/descadastro?t=1\'>Sair</a><img src="https://cdn/x.png" onerror="alert(1)"><script>alert(2)</script></body></html>'
const paraVerAba = htmlParaVer(comoSaiuAba)
verdade('ver e-mail: os links ficam desativados (nem o do carrinho nem o de descadastro saem da tela)', !paraVerAba.includes('https://crm/c/abc') && !paraVerAba.includes('descadastro') && (paraVerAba.match(/href="#"/g) ?? []).length === 2 && !paraVerAba.includes('target='))
verdade('ver e-mail: nada que rode código (script e on*)', !/<script/i.test(paraVerAba) && !/onerror/i.test(paraVerAba))
verdade('ver e-mail: o resto fica igual (imagem, texto) e o clique é bloqueado por estilo', paraVerAba.includes('<img src="https://cdn/x.png">') && paraVerAba.includes('Finalizar') && paraVerAba.includes('pointer-events:none') && paraVerAba.indexOf('<style>') < paraVerAba.indexOf('</head>'))
verdade('ver e-mail: sem <head> o estilo entra no começo', htmlParaVer('<p><a href="https://x">a</a></p>').startsWith('<style>'))

const SILENCIO_ABA = { inicio: '21:00', fim: '08:00' }
const brtAba = (iso) => new Date(`${iso}-03:00`)
igual('quando sai: fora do silêncio, na hora', quandoSai(brtAba('2026-12-02T15:00:00'), SILENCIO_ABA), { quando: brtAba('2026-12-02T15:00:00'), depoisDoSilencio: false })
igual('quando sai: à noite (22:30), às 8h do dia seguinte', quandoSai(brtAba('2026-12-02T22:30:00'), SILENCIO_ABA), { quando: brtAba('2026-12-03T08:00:00'), depoisDoSilencio: true })
igual('quando sai: de madrugada (03:00), às 8h do mesmo dia', quandoSai(brtAba('2026-12-03T03:00:00'), SILENCIO_ABA), { quando: brtAba('2026-12-03T08:00:00'), depoisDoSilencio: true })
igual('quando sai: sem silêncio (início = fim), na hora', quandoSai(brtAba('2026-12-02T23:00:00'), { inicio: '00:00', fim: '00:00' }).depoisDoSilencio, false)

const AGORA_ABA = brtAba('2026-12-02T15:00:00')
const haMinAba = (m) => new Date(AGORA_ABA.getTime() - m * 60_000).toISOString()
const R1H = { id: 'r1h', nome: 'E-mail 1 h (sem WhatsApp)', canal: 'email', espera_minutos: 60, ligada: true, ligada_em: haMinAba(60 * 24 * 3), valor_minimo: null, publico: 'sem_whatsapp' }
const R1D = { id: 'r1d', nome: 'E-mail no dia seguinte', canal: 'email', espera_minutos: 1440, ligada: true, ligada_em: haMinAba(60 * 24 * 3), valor_minimo: null, publico: 'todos' }
const RWA = { id: 'rwa', nome: 'WhatsApp 30 min', canal: 'whatsapp', espera_minutos: 30, ligada: true, ligada_em: haMinAba(60 * 24 * 3), valor_minimo: null, publico: 'todos' }
const CONFIG_ABA = { automacoes_ligadas: true, automacoes_ligadas_em: haMinAba(60 * 24 * 3), modo_teste: false, modo_teste_alterado_em: haMinAba(60 * 24 * 2), emails_teste: ['teste@loja.com'], validade_dias: 7, silencio_inicio: '21:00', silencio_fim: '08:00' }
const carAba = (id, campos) => ({ id, nome_cliente: `Cliente ${id}`, email: `${id}@x.com`, whatsapp: null, whatsapp_invalido: false, atividade_em: haMinAba(20), total: 100, status: 'aberto', esgotado_avisado_em: null, ...campos })
const previsaoAba = (carrinhos, extra = {}) => emailsPrevistos(carrinhos, [R1H, R1D, RWA], extra.usadas ?? {}, { ...CONFIG_ABA, ...extra.config }, AGORA_ABA)
igual('programados: sem WhatsApp recebe os dois e-mails (1 h e dia seguinte), em ordem', previsaoAba([carAba('a')]).map((p) => [p.rotinaId, p.quando]), [['r1h', new Date(Date.parse(haMinAba(20)) + 60 * 60_000).toISOString()], ['r1d', brtAba('2026-12-03T14:40:00').toISOString()]])
igual('programados: quem deixou WhatsApp não recebe o "só sem WhatsApp" (e WhatsApp não entra na aba)', previsaoAba([carAba('b', { whatsapp: '5511999999999' })]).map((p) => p.rotinaId), ['r1d'])
igual('programados: rotina já usada no carrinho não sai de novo', previsaoAba([carAba('c')], { usadas: { c: ['r1h'] } }).map((p) => p.rotinaId), ['r1d'])
igual('programados: carrinho que não está em aberto, sem e-mail ou com o aviso de esgotado não entra', previsaoAba([carAba('d', { status: 'recuperado' }), carAba('e', { email: null }), carAba('f', { esgotado_avisado_em: haMinAba(5) })]).length, 0)
igual('programados: modo de teste = só os contatos de teste', previsaoAba([carAba('g'), carAba('teste', { email: 'teste@loja.com' })], { config: { modo_teste: true } }).map((p) => p.para), ['teste@loja.com', 'teste@loja.com'])
igual('programados: chave geral desligada = nada', previsaoAba([carAba('h')], { config: { automacoes_ligadas: false } }).length, 0)
igual('programados: não solta represa (venceu antes de ligar a rotina)', emailsPrevistos([carAba('i', { atividade_em: haMinAba(60 * 5) })], [{ ...R1H, ligada_em: haMinAba(60) }], {}, CONFIG_ABA, AGORA_ABA).length, 0)
igual('programados: depois da validade do carrinho não sai', emailsPrevistos([carAba('j')], [{ ...R1D, espera_minutos: 60 * 24 * 8 }], {}, CONFIG_ABA, AGORA_ABA).length, 0)
igual('programados: atrasado há mais de 18 h não sai mais', emailsPrevistos([carAba('k', { atividade_em: haMinAba(60 * 20) })], [R1H], {}, CONFIG_ABA, AGORA_ABA).length, 0)
const atrasadoAba = emailsPrevistos([carAba('l', { atividade_em: haMinAba(90) })], [R1H], {}, CONFIG_ABA, AGORA_ABA)[0]
igual('programados: já venceu (esperando a rodada) aparece como agora', atrasadoAba.quando, AGORA_ABA.toISOString())
const noturnoAba = emailsPrevistos([carAba('m', { atividade_em: brtAba('2026-12-02T14:30:00').toISOString() })], [{ ...R1H, espera_minutos: 60 * 8 }], {}, CONFIG_ABA, AGORA_ABA)[0]
igual('programados: vencendo no silêncio (22:30), sai às 8h e avisa', [noturnoAba.quando, noturnoAba.depoisDoSilencio], [brtAba('2026-12-03T08:00:00').toISOString(), true])
igual('programados: valor mínimo da rotina vale', emailsPrevistos([carAba('n', { total: 50 })], [{ ...R1D, valor_minimo: 80 }], {}, CONFIG_ABA, AGORA_ABA).length, 0)

// -----------------------------------------------------------------------------
// Rota pública do link curto
// -----------------------------------------------------------------------------
const fonteProxy = readFileSync(new URL('../src/lib/supabase/proxy.ts', import.meta.url), 'utf8')
const listaProxy = /const ROTAS_PUBLICAS = (\[[^\]]*\])/.exec(fonteProxy)?.[1]
const rotasPublicas = listaProxy ? JSON.parse(listaProxy.replace(/'/g, '"')) : []
const ehPublica = (pathname) => rotasPublicas.some((rota) => pathname === rota.replace(/\/$/, '') || pathname.startsWith(rota))
verdade('proxy: o link curto /c/<código> abre sem login', ehPublica('/c/0123456789abcdef0123456789abcdef'))
igual('proxy: as telas do CRM que começam com "c" continuam fechadas', ['/carrinhos', '/carrinhos/rotinas', '/clientes', '/campanhas', '/contas', '/configuracoes'].map(ehPublica), Array(6).fill(false))

console.log(falhas ? `\n${falhas} de ${total} verificações falharam` : `\nTudo certo (${total} verificações)`)
process.exit(falhas ? 1 : 0)
