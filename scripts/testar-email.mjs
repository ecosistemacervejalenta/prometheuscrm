// =============================================================================
// Teste das regras do e-mail marketing (Resend), SEM rede e sem banco:
// token do link de descadastro (cifrado e determinístico), corpo do transacional (o mesmo item dá
// sempre o mesmo corpo — Idempotency-Key), assinatura dos webhooks (Svix e Shopify), tradução dos
// eventos do Resend (e quais são do CRM), conversão das variáveis do layout, cota do dia (Resend +
// conta do banco) e o horário em que ela volta, segments e rascunhos de Broadcast órfãos, quando o
// Broadcast pode sair (segment conferido), tentativa incerta da fila (23 h da idempotência), travas
// relidas antes de cada item, e-mails mascarados nos erros e a rota pública /descadastro do proxy.
// Os segredos daqui são de mentira, gerados no próprio teste.
//   npm run test:email
// =============================================================================
import { createCipheriv, createHmac, hkdfSync, randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'

import {
  PRAZO_DA_IDEMPOTENCIA_MS,
  assinarTokenDescadastro,
  assinaturaSvixValida,
  automaticosTravados,
  cabemContatos,
  classificarErroResend,
  contatoJaExiste,
  corpoDoTransacional,
  cotaDisponivel,
  dataDoResend,
  destinoPelasTravas,
  dominioDoEndereco,
  ehSegmentDoCrm,
  esperaDoLimite,
  hmacShopifyValido,
  jaSaiuPelaIdempotencia,
  lerConsentimentoDoWebhook,
  lerEventoResend,
  mascararEmail,
  mascararEmailsNoTexto,
  montarLinksDescadastro,
  avisarQueTravou,
  nomeDoBroadcast,
  nomeDoRemetente,
  nomeDoSegment,
  primeiroNome,
  proximaLiberacaoDaCota,
  proximaLiberacaoDoMes,
  rascunhosOrfaos,
  recortarUso,
  segmentProntoParaEnviar,
  segmentsLivres,
  segmentsOrfaos,
  tagsDoCrm,
  tentativaIncertaVencida,
  verificarTokenDescadastro,
} from '../src/features/email/servidor/regras.ts'
import { injetarPreview, normalizarVariaveis, paraBroadcast, paraTransacional, temImagemEmbutida, temLinkDescadastro } from '../src/features/email/variaveis.ts'
import { lerUso, limitesDoResend, restamParaRotinas, situacaoDosContatos } from '../src/features/email/cota.ts'
import {
  atualizarPrecosNoHtml,
  comUtm,
  comUtmCampanha,
  corrigirLinksDaLoja,
  formatarPreco,
  htmlComparavel,
  marcasNaoReconhecidas,
  htmlDoPreco,
  produtosNoHtml,
  situacaoDoProduto,
  slugDaCampanha,
  temLink,
  urlDaColecao,
  urlDoProduto,
} from '../src/features/email/loja.ts'
import {
  JANELA_CONVERSAO_DIAS,
  campanhaTemVendas,
  campanhasNosLinks,
  inicioDaJanela,
  janelaDaConversao,
  maisAntigo,
  marcosPorEmail,
  montarVendas,
  origemDaVenda,
  pedidoVeioDoEmail,
  resumoDasVendas,
  separarSemEntrega,
} from '../src/features/email/conversao.ts'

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
const verdade = (rotulo, valor) => igual(rotulo, Boolean(valor), true)

const CLIENTE = '3f6c2a1e-9b7d-4c1a-8e2f-0a1b2c3d4e5f'
const FILA = 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d'
const ROTINA = 'b2c3d4e5-f6a7-4b8c-9d0e-1f2a3b4c5d6e'

// ---- Token do descadastro (AES-256-GCM, {c, e, v:2}) ----------------------------------
const chave = randomBytes(32).toString('hex')
const token = assinarTokenDescadastro({ clienteId: CLIENTE, email: '  Maria.Silva@Exemplo.com ' }, chave)
igual('token: cria e abre (e-mail em minúsculas)', verificarTokenDescadastro(token, chave), { clienteId: CLIENTE, email: 'maria.silva@exemplo.com' })
igual('token: sem cliente (e-mail digitado no teste)', verificarTokenDescadastro(assinarTokenDescadastro({ clienteId: null, email: 'x@y.com' }, chave), chave), {
  clienteId: null,
  email: 'x@y.com',
})
igual('token: cabe numa URL (só base64url)', /^[A-Za-z0-9_-]+$/.test(token), true)
const decodificado = Buffer.from(token, 'base64url').toString('latin1')
igual(
  'token: o e-mail não aparece em claro (nem no texto, nem decodificado do base64)',
  [token.toLowerCase().includes('maria'), decodificado.toLowerCase().includes('maria'), decodificado.includes('exemplo.com'), decodificado.includes(CLIENTE)],
  [false, false, false, false],
)
// Determinístico (iv = HMAC do texto claro): o corpo de um item da fila não muda entre tentativas.
const tokenAB = assinarTokenDescadastro({ clienteId: CLIENTE, email: 'a@b.com' }, chave)
igual(
  'token: o mesmo cliente/e-mail dá sempre o mesmo token (e-mail normalizado)',
  [assinarTokenDescadastro({ clienteId: CLIENTE, email: 'a@b.com' }, chave), assinarTokenDescadastro({ clienteId: CLIENTE, email: ' A@B.com ' }, chave)],
  [tokenAB, tokenAB],
)
const tokensDiferentes = [
  assinarTokenDescadastro({ clienteId: CLIENTE, email: 'a@b.com' }, chave),
  assinarTokenDescadastro({ clienteId: CLIENTE, email: 'c@b.com' }, chave),
  assinarTokenDescadastro({ clienteId: null, email: 'a@b.com' }, chave),
  assinarTokenDescadastro({ clienteId: FILA, email: 'a@b.com' }, chave),
  assinarTokenDescadastro({ clienteId: CLIENTE, email: 'a@b.com' }, randomBytes(32).toString('hex')),
]
igual('token: cliente, e-mail ou chave diferentes → tokens diferentes', new Set(tokensDiferentes).size, tokensDiferentes.length)
igual(
  'token: IVs diferentes entre dados diferentes (o IV não repete fora do mesmo texto)',
  new Set(tokensDiferentes.map((t) => Buffer.from(t, 'base64url').subarray(0, 12).toString('hex'))).size,
  tokensDiferentes.length,
)

const bytesToken = Buffer.from(token, 'base64url')
const mexerByte = (posicao) => {
  const copia = Buffer.from(bytesToken)
  copia[posicao] ^= 0x01
  return copia.toString('base64url')
}
igual(
  'token: qualquer byte mexido (IV, cifra, tag) é recusado',
  [mexerByte(0), mexerByte(12), mexerByte(Math.floor(bytesToken.length / 2)), mexerByte(bytesToken.length - 1)].map((t) => verificarTokenDescadastro(t, chave)),
  [null, null, null, null],
)
igual('token: cortado é recusado', verificarTokenDescadastro(token.slice(0, -4), chave), null)
igual('token: chave errada é recusada', verificarTokenDescadastro(token, randomBytes(32).toString('hex')), null)
igual('token: sem chave guardada → recusado', verificarTokenDescadastro(token, null), null)
igual('token: lixo é recusado', [verificarTokenDescadastro('abc', chave), verificarTokenDescadastro('', chave), verificarTokenDescadastro('a.b.c', chave), verificarTokenDescadastro('x'.repeat(3000), chave)], [
  null,
  null,
  null,
  null,
])
// Formato antigo (JSON assinado com HMAC, v:1) não vale mais.
const corpoV1 = Buffer.from(JSON.stringify({ c: CLIENTE, e: 'a@b.com', v: 1 })).toString('base64url')
igual('token: formato antigo (assinado, e-mail legível) é recusado', verificarTokenDescadastro(`${corpoV1}.${createHmac('sha256', chave).update(corpoV1).digest('base64url')}`, chave), null)
// Cifrado com a chave certa mas conteúdo fora do formato (cliente que não é uuid / versão errada).
const cifrar = (obj) => {
  const k = Buffer.from(hkdfSync('sha256', Buffer.from(chave, 'utf8'), Buffer.from('prometheus-crm/email', 'utf8'), Buffer.from('descadastro-v2', 'utf8'), 32))
  const iv = randomBytes(12)
  const c = createCipheriv('aes-256-gcm', k, iv)
  const cifrado = Buffer.concat([c.update(Buffer.from(JSON.stringify(obj), 'utf8')), c.final()])
  return Buffer.concat([iv, cifrado, c.getAuthTag()]).toString('base64url')
}
igual('token: o próprio teste cifra igual (confere o formato iv|cifra|tag)', verificarTokenDescadastro(cifrar({ c: null, e: 'a@b.com', v: 2 }), chave), { clienteId: null, email: 'a@b.com' })
igual('token: cliente que não é uuid é recusado', verificarTokenDescadastro(cifrar({ c: '1 or 1=1', e: 'a@b.com', v: 2 }), chave), null)
igual('token: versão desconhecida é recusada', verificarTokenDescadastro(cifrar({ c: null, e: 'a@b.com', v: 1 }), chave), null)
igual('token: e-mail inválido é recusado', verificarTokenDescadastro(cifrar({ c: null, e: 'sem-arroba', v: 2 }), chave), null)

// ---- Corpo do transacional (Idempotency-Key fila-<id>: o mesmo item, o mesmo corpo) ------
const LAYOUT_ITEM = '<html><body><p>Oi, {{primeiro_nome}}!</p><a href="{{link_descadastro}}">Sair</a><footer>{{rodape_empresa}}</footer></body></html>'
const corpoDoItem = (item, chaveUsada = chave) =>
  corpoDoTransacional({
    base: 'https://crm.exemplo.com.br/',
    chave: chaveUsada,
    de: 'Prometheus <ola@exemplo.com.br>',
    para: item.email,
    clienteId: item.cliente_id,
    assunto: 'Bem-vindo',
    responderPara: 'contato@exemplo.com.br',
    tags: { fila_id: item.fila_id, rotina_id: ROTINA, cliente_id: item.cliente_id },
    html: (linkDescadastro) => paraTransacional(LAYOUT_ITEM, { primeiroNome: item.primeiro_nome, linkDescadastro, rodapeEmpresa: 'Empresa LTDA\nRua A, 1', preview: 'Prévia' }),
  })
const ITEM_A = { fila_id: FILA, cliente_id: CLIENTE, email: 'maria@exemplo.com', primeiro_nome: 'Maria' }
const ITEM_B = { fila_id: ROTINA, cliente_id: FILA, email: 'joao@exemplo.com', primeiro_nome: 'João' }
igual('transacional: o mesmo item gera exatamente o mesmo corpo (re-tentativa com a mesma chave)', JSON.stringify(corpoDoItem(ITEM_A)), JSON.stringify(corpoDoItem({ ...ITEM_A })))
const corpoA = corpoDoItem(ITEM_A)
const corpoB = corpoDoItem(ITEM_B)
const tokenDoCorpo = (corpo) => /\/api\/email\/descadastro\?t=([A-Za-z0-9_%-]+)>/.exec(corpo.headers['List-Unsubscribe'])?.[1]
igual('transacional: itens diferentes → corpos e tokens diferentes', [JSON.stringify(corpoA) !== JSON.stringify(corpoB), tokenDoCorpo(corpoA) !== tokenDoCorpo(corpoB)], [true, true])
igual(
  'transacional: o token do corpo abre no cliente/e-mail do item',
  verificarTokenDescadastro(decodeURIComponent(tokenDoCorpo(corpoA) ?? ''), chave),
  { clienteId: CLIENTE, email: 'maria@exemplo.com' },
)
const linksA = montarLinksDescadastro('https://crm.exemplo.com.br/', chave, { clienteId: CLIENTE, email: 'maria@exemplo.com' })
igual(
  'transacional: página e um clique com o mesmo token; o e-mail não aparece nos links',
  [
    linksA.pagina.startsWith('https://crm.exemplo.com.br/descadastro?t='),
    linksA.umClique.startsWith('https://crm.exemplo.com.br/api/email/descadastro?t='),
    linksA.pagina.split('?t=')[1] === linksA.umClique.split('?t=')[1],
    corpoA.html.includes(linksA.pagina.replace(/&/g, '&amp;')),
    [linksA.pagina, linksA.umClique, corpoA.headers['List-Unsubscribe']].some((l) => l.toLowerCase().includes('maria')),
  ],
  [true, true, true, true, false],
)
igual('transacional: cabeçalhos do descadastro em um clique (RFC 8058)', [corpoA.headers['List-Unsubscribe'], corpoA.headers['List-Unsubscribe-Post']], [`<${linksA.umClique}>`, 'List-Unsubscribe=One-Click'])
const tokenA = decodeURIComponent(tokenDoCorpo(corpoA) ?? '')
const bytesA = Buffer.from(tokenA, 'base64url')
igual(
  'transacional: o token determinístico mexido (IV, cifra, tag) é recusado',
  [0, 12, bytesA.length - 1].map((pos) => {
    const copia = Buffer.from(bytesA)
    copia[pos] ^= 0x01
    return verificarTokenDescadastro(copia.toString('base64url'), chave)
  }),
  [null, null, null],
)
igual('transacional: outra chave do Vault → outro corpo', JSON.stringify(corpoDoItem(ITEM_A, randomBytes(32).toString('hex'))) !== JSON.stringify(corpoA), true)
igual(
  'idempotência: 409 da mesma chave (corpo diferente / ainda em andamento) conta como "já saiu"; o resto não',
  ['invalid_idempotent_request', 'concurrent_idempotent_requests', 'invalid_idempotency_key', 'validation_error', null, undefined].map((c) => jaSaiuPelaIdempotencia(c)),
  [true, true, false, false, false, false],
)

// ---- Assinatura do webhook do Resend (Svix) -----------------------------------------
const segredoBytes = randomBytes(24)
const segredo = `whsec_${segredoBytes.toString('base64')}`
const agora = Date.now()
const ts = String(Math.floor(agora / 1000))
const corpoWebhook = JSON.stringify({ type: 'email.delivered', created_at: new Date(agora).toISOString(), data: { email_id: 'e1' } })
const assinaturaSvix = createHmac('sha256', segredoBytes).update(`msg_teste.${ts}.${corpoWebhook}`).digest('base64')
const svix = (extra = {}) => ({ id: 'msg_teste', timestamp: ts, assinaturas: `v1,${assinaturaSvix}`, corpo: corpoWebhook, segredo, agora, ...extra })

igual('svix: assinatura certa é aceita', assinaturaSvixValida(svix()), true)
igual('svix: lista com várias (segredo trocado) aceita a que bate', assinaturaSvixValida(svix({ assinaturas: `v1,bm9wZQ== v2,${assinaturaSvix} v1,${assinaturaSvix}` })), true)
igual('svix: só versão desconhecida (v2) é recusada', assinaturaSvixValida(svix({ assinaturas: `v2,${assinaturaSvix}` })), false)
igual('svix: corpo mexido é recusado', assinaturaSvixValida(svix({ corpo: corpoWebhook.replace('delivered', 'bounced') })), false)
igual('svix: outro svix-id é recusado', assinaturaSvixValida(svix({ id: 'msg_outro' })), false)
igual('svix: segredo errado é recusado', assinaturaSvixValida(svix({ segredo: `whsec_${randomBytes(24).toString('base64')}` })), false)
igual('svix: entrega com mais de 5 min (replay) é recusada', assinaturaSvixValida(svix({ agora: agora + 6 * 60_000 })), false)
igual('svix: relógio adiantado mais de 5 min é recusado', assinaturaSvixValida(svix({ agora: agora - 6 * 60_000 })), false)
igual('svix: dentro da tolerância (4 min) é aceita', assinaturaSvixValida(svix({ agora: agora + 4 * 60_000 })), true)
igual('svix: sem cabeçalhos é recusada', assinaturaSvixValida(svix({ assinaturas: null })), false)
// Vetor publicado na documentação do Svix (verificação manual).
igual(
  'svix: vetor da documentação do Svix',
  assinaturaSvixValida({
    id: 'msg_p5jXN8AQM9LWM0D4loKWxJek',
    timestamp: '1614265330',
    assinaturas: 'v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE=',
    corpo: '{"test": 2432232314}',
    segredo: 'whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw',
    agora: 1614265330 * 1000,
  }),
  true,
)

// ---- HMAC da Shopify ----------------------------------------------------------------
const clientSecret = randomBytes(16).toString('hex')
const corpoShopify = '{"customer_id":706405506930370084,"email_address":"bob@biller.com","email_marketing_consent":{"state":"unsubscribed","opt_in_level":null,"consent_updated_at":"2026-11-27T10:00:00-03:00"}}'
const hmac = createHmac('sha256', clientSecret).update(corpoShopify, 'utf8').digest('base64')
igual('shopify: HMAC com o Client secret é aceito', hmacShopifyValido(corpoShopify, hmac, [null, 'outro', clientSecret]), true)
igual('shopify: corpo mexido é recusado', hmacShopifyValido(corpoShopify.replace('unsubscribed', 'subscribed'), hmac, [clientSecret]), false)
igual('shopify: sem cabeçalho é recusado', hmacShopifyValido(corpoShopify, null, [clientSecret]), false)
igual('shopify: sem segredo é recusado', hmacShopifyValido(corpoShopify, hmac, [null, undefined]), false)
igual('shopify: consentimento lido (id grande preservado, estado em maiúsculas, data em UTC)', lerConsentimentoDoWebhook(corpoShopify), {
  shopify_customer_id: '706405506930370084',
  estado: 'UNSUBSCRIBED',
  atualizado_em: '2026-11-27T13:00:00.000Z',
})
igual('shopify: corpo sem estado é ignorado', lerConsentimentoDoWebhook('{"customer_id":1}'), null)

// ---- Eventos do Resend ----------------------------------------------------------------
const DOMINIO = 'news.cervejalentamarket.com.br'
const evento = (type, data, created_at = '2026-11-27T12:00:00.000Z') => ({ type, created_at, data })
const deNos = (extra = {}) => ({
  email_id: 'em_1',
  from: 'Cerveja Lenta <novidades@news.cervejalentamarket.com.br>',
  to: ['Cliente@Exemplo.com'],
  subject: 'Novidades',
  tags: { fila_id: FILA, rotina_id: ROTINA, cliente_id: CLIENTE },
  ...extra,
})
const tipoDe = (type, data) => {
  const r = lerEventoResend(evento(type, data), 'msg_1', DOMINIO)
  return r.registrar ? r.evento.tipo : `ignorado: ${r.motivo}`
}
igual(
  'eventos: mapa dos tipos',
  ['email.sent', 'email.delivered', 'email.delivery_delayed', 'email.opened', 'email.clicked', 'email.bounced', 'email.complained', 'email.failed', 'email.suppressed'].map((t) =>
    tipoDe(t, deNos()),
  ),
  ['enviado', 'entregue', 'atrasado', 'aberto', 'clicado', 'bounce', 'spam', 'falhou', 'suprimido'],
)
igual('eventos: tipo sem uso (email.received) é ignorado', tipoDe('email.received', deNos()), 'ignorado: evento email.received não tratado')
const daOutraMarca = (extra = {}) => deNos({ from: 'Sopro <oi@soprodourado.com.br>', tags: { category: 'promo' }, ...extra })
igual('eventos: e-mail da outra marca (soprodourado, sem tags do CRM) é ignorado', tipoDe('email.delivered', daOutraMarca()), 'ignorado: e-mail de outro remetente')
const leituraDe = (data) => {
  const r = lerEventoResend(evento('email.delivered', data), 'msg_9', DOMINIO)
  return r.registrar ? { conferirBroadcast: r.conferirBroadcast, tags: r.evento.tags } : r.motivo
}
igual(
  'eventos: outro domínio mas com tags do CRM (fila_id/rotina_id/campanha_id/teste) é do CRM',
  [
    leituraDe(daOutraMarca({ tags: { fila_id: FILA } })),
    leituraDe(daOutraMarca({ tags: { rotina_id: ROTINA } })),
    leituraDe(daOutraMarca({ tags: { campanha_id: CLIENTE } })),
    leituraDe(daOutraMarca({ tags: [{ name: 'teste', value: 'true' }] })),
  ],
  [
    { conferirBroadcast: false, tags: { fila_id: FILA } },
    { conferirBroadcast: false, tags: { rotina_id: ROTINA } },
    { conferirBroadcast: false, tags: { campanha_id: CLIENTE } },
    { conferirBroadcast: false, tags: { teste: 'true' } },
  ],
)
igual('eventos: só cliente_id (nome comum) não basta para ser do CRM', leituraDe(daOutraMarca({ tags: { cliente_id: CLIENTE } })), 'e-mail de outro remetente')
igual(
  'eventos: outro domínio, sem tags, com broadcast_id → registra só depois de conferir o Broadcast no banco',
  leituraDe(daOutraMarca({ broadcast_id: 'bc_9' })),
  { conferirBroadcast: true, tags: {} },
)
igual('eventos: do nosso domínio não precisa conferir o Broadcast', leituraDe(deNos({ broadcast_id: 'bc_9', tags: {} })), { conferirBroadcast: false, tags: {} })
igual(
  'eventos: sem EMAIL_REMETENTE, email.* é ignorado',
  (() => {
    const r = lerEventoResend(evento('email.delivered', deNos()), 'msg_1', null)
    return r.registrar ? 'registrou' : r.motivo
  })(),
  'EMAIL_REMETENTE não configurado',
)

const bounce = lerEventoResend(
  evento('email.bounced', deNos({ broadcast_id: 'bc_1', bounce: { type: 'Permanent', subType: 'Suppressed', message: 'hard bounce' } })),
  'msg_2',
  DOMINIO,
)
igual(
  'eventos: bounce com tipo, motivo, broadcast e e-mail em minúsculas',
  bounce.registrar && {
    evento_id: bounce.evento.evento_id,
    email: bounce.evento.email,
    bounce_tipo: bounce.evento.bounce_tipo,
    motivo: bounce.evento.motivo,
    broadcast_id: bounce.evento.broadcast_id,
    ocorrido_em: bounce.evento.ocorrido_em,
  },
  { evento_id: 'msg_2', email: 'cliente@exemplo.com', bounce_tipo: 'Permanent', motivo: 'hard bounce', broadcast_id: 'bc_1', ocorrido_em: '2026-11-27T12:00:00.000Z' },
)
const clique = lerEventoResend(
  evento('email.clicked', deNos({ click: { link: 'https://cervejalentamarket.com.br/ipa', ipAddress: '1.2.3.4', userAgent: 'Mozilla' } })),
  'msg_3',
  DOMINIO,
)
igual('eventos: clique traz o link', clique.registrar && clique.evento.link, 'https://cervejalentamarket.com.br/ipa')
igual('eventos: payload sem IP nem navegador do cliente', clique.registrar && JSON.stringify(clique.evento.payload).includes('1.2.3.4'), false)
const falhou = lerEventoResend(evento('email.failed', deNos({ failed: { reason: 'reached_daily_quota' } })), 'msg_4', DOMINIO)
igual('eventos: falha traz o motivo', falhou.registrar && falhou.evento.motivo, 'reached_daily_quota')
igual('eventos: tags do CRM vão para o banco', bounce.registrar && bounce.evento.tags, { fila_id: FILA, rotina_id: ROTINA, cliente_id: CLIENTE })
igual(
  'eventos: tags de fora e teste inválido são descartados',
  tagsDoCrm({ fila_id: 'nao-e-uuid', teste: 'sim', category: 'x', campanha_id: CLIENTE.toUpperCase() }),
  { campanha_id: CLIENTE },
)
igual('eventos: tag teste=true e a lista antiga [{name,value}]', tagsDoCrm([{ name: 'teste', value: 'true' }, { name: 'fila_id', value: FILA }]), { teste: 'true', fila_id: FILA })

const descadastro = lerEventoResend(
  evento('contact.updated', { id: 'ct_1', email: 'Cliente@Exemplo.com', unsubscribed: true, first_name: 'Maria' }),
  'msg_5',
  DOMINIO,
)
igual(
  'eventos: contact.updated com unsubscribed=true vira descadastro',
  descadastro.registrar && { tipo: descadastro.evento.tipo, email: descadastro.evento.email, contato: descadastro.contatoId },
  { tipo: 'descadastro', email: 'cliente@exemplo.com', contato: 'ct_1' },
)
igual('eventos: contact.updated sem descadastro é ignorado', tipoDe('contact.updated', { id: 'ct_1', email: 'a@b.com', unsubscribed: false }), 'ignorado: contato atualizado sem descadastro')
igual('eventos: corpo inválido é ignorado', lerEventoResend('lixo', 'msg_6', DOMINIO).registrar, false)

// ---- Variáveis do layout -------------------------------------------------------------
const layout = '<html><body><p>Oi, {{ primeiro_nome }}!</p><a href="%7B%7Blink_descadastro%7D%7D">sair</a><footer>{{rodape_empresa}}</footer></body></html>'
const link = 'https://crm.exemplo.com/descadastro?t=abc.def&x=1'
const transacional = paraTransacional(layout, { primeiroNome: '<script>Zé</script>', linkDescadastro: link, rodapeEmpresa: 'Empresa LTDA\nRua A, 1', preview: 'Prévia' })
verdade('variáveis: link de descadastro (de %7B%7B…%7D%7D) presente e escapado', transacional.includes('href="https://crm.exemplo.com/descadastro?t=abc.def&amp;x=1"'))
verdade('variáveis: nome escapado (sem HTML do cliente)', transacional.includes('Oi, &lt;script&gt;Zé&lt;/script&gt;!') && !transacional.includes('<script>'))
const semZwnj = (s) => s.replaceAll('\u200C', '')
verdade('variáveis: rodapé com quebra de linha (texto visível igual)', semZwnj(transacional).includes('Empresa LTDA<br>Rua A, 1'))
verdade('variáveis: rodapé com &zwnj; só depois dos dígitos (o Gmail não vira link)', transacional.includes('1\u200C') && !transacional.includes('E\u200Cmpresa'))
{
  const comContato = paraTransacional(layout, { primeiroNome: 'Ana', linkDescadastro: link, rodapeEmpresa: 'Fale com loja2@exemplo.com.br ou www.loja3.com.br · CEP 03613-000' })
  verdade(
    'variáveis: rodapé mantém e-mail e site intactos (clicáveis) e quebra só o CEP',
    comContato.includes('loja2@exemplo.com.br') && comContato.includes('www.loja3.com.br') && comContato.includes('0\u200C3\u200C6\u200C1\u200C3\u200C'),
  )
}
// ---- Produtos da loja no e-mail (blocos Produto/Vitrine/Coleção) --------------------------
{
  igual('loja: preço em reais', [formatarPreco(45.5), formatarPreco(1234.9)], ['R$ 45,50', 'R$ 1.234,90'])
  const comDe = htmlDoPreco({ id: '7591', preco: 45.5, de: 59.9 })
  igual('loja: preço marcado com o "de" riscado', comDe, '<span data-cl-produto="7591" data-cl-preco="45.50" data-cl-de="59.90"><s>R$ 59,90</s> R$ 45,50</span>')
  igual('loja: "de" igual ou menor que o preço não entra', htmlDoPreco({ id: '1', preco: 16.5, de: 16.5 }), '<span data-cl-produto="1" data-cl-preco="16.50">R$ 16,50</span>')
  // O editor pode mudar a ordem dos atributos e pôr um id no span.
  const html = `<div><span id="i8x" data-cl-preco="33.50" data-cl-produto="22" data-cl-de="41.88"><s>R$ 41,88</s> R$ 33,50</span> ${comDe} ${comDe}</div>`
  igual('loja: acha os produtos marcados (um por ID, na ordem)', produtosNoHtml(html), [
    { id: '22', preco: 33.5, de: 41.88 },
    { id: '7591', preco: 45.5, de: 59.9 },
  ])
  const novo = atualizarPrecosNoHtml(html, new Map([['7591', { preco: 39.9, de: null }]]))
  verdade(
    'loja: troca só o preço do produto informado (todas as vezes que aparece)',
    novo.split('data-cl-preco="39.90"').length === 3 && !novo.includes('R$ 59,90') && novo.includes('data-cl-preco="33.50"'),
  )
  igual('loja: sem marca → nenhum produto', produtosNoHtml('<p>R$ 10,00</p>'), [])
  {
    const aninhado = '<span data-cl-produto="1" data-cl-preco="10.00"><span style="color:red">R$ 10,00</span> à vista</span>'
    igual('loja: preço editado com outro span dentro não é trocado (HTML fica inteiro)', atualizarPrecosNoHtml(aninhado, new Map([['1', { preco: 12, de: null }]])), aninhado)
    igual('loja: marca editada à mão conta como não reconhecida', [marcasNaoReconhecidas(aninhado), marcasNaoReconhecidas(comDe), marcasNaoReconhecidas("<span data-cl-produto='7'>x</span>")], [1, 0, 1])
  }
  {
    const layout = '<a href="https://cervejalentamarket.myshopify.com/products/x?utm_source=email&utm_medium=email">a</a>' + htmlDoPreco({ id: '9', preco: 10, de: null })
    const campanha = '<a href="https://cervejalentamarket.com.br/produto/x?utm_source=email&utm_medium=email&utm_campaign=sours">a</a>' + htmlDoPreco({ id: '9', preco: 12.5, de: 15 })
    igual('loja: comparação ignora preço, links da loja e utm_campaign', htmlComparavel(layout), htmlComparavel(campanha))
    verdade('loja: comparação acusa mudança de verdade', htmlComparavel(layout) !== htmlComparavel(layout.replace('>a<', '>b<')))
  }
  igual('loja: UTM entra antes da âncora', comUtm('https://loja.com/p#fotos'), 'https://loja.com/p?utm_source=email&utm_medium=email#fotos')
  igual('loja: link com UTM do e-mail', comUtm('https://loja.com/products/x'), 'https://loja.com/products/x?utm_source=email&utm_medium=email')
  igual('loja: link que já tem UTM fica igual', comUtm('https://loja.com/p?utm_source=insta'), 'https://loja.com/p?utm_source=insta')
  igual('loja: slug da campanha', slugDaCampanha('Lançamento das Sours de Dezembro!'), 'lancamento-das-sours-de-dezembro')
  const links = '<a href="https://loja.com/p?utm_source=email&amp;utm_medium=email">x</a><a href="https://loja.com/c?utm_source=email&amp;utm_medium=email&amp;utm_campaign=ja">y</a><a href="https://outra.com">z</a>'
  igual(
    'loja: a campanha põe o nome dela só nos links do e-mail sem utm_campaign',
    comUtmCampanha(links, 'Sours'),
    '<a href="https://loja.com/p?utm_source=email&amp;utm_medium=email&amp;utm_campaign=sours">x</a><a href="https://loja.com/c?utm_source=email&amp;utm_medium=email&amp;utm_campaign=ja">y</a><a href="https://outra.com">z</a>',
  )
  igual(
    'loja: link com "&" puro (como o MJML gera) recebe a campanha com "&"',
    comUtmCampanha('<a href="https://loja.com/p?utm_source=email&utm_medium=email">x</a>', 'Sours'),
    '<a href="https://loja.com/p?utm_source=email&utm_medium=email&utm_campaign=sours">x</a>',
  )
  igual('loja: link do produto é o do site (/produto/<handle>)', urlDoProduto('cerveja-x-473ml'), 'https://cervejalentamarket.com.br/produto/cerveja-x-473ml')
  igual('loja: link da coleção é o do site (/estilos/<handle>)', urlDaColecao('russian-imperial-stout'), 'https://cervejalentamarket.com.br/estilos/russian-imperial-stout')
  const antigos = [
    '<a href="https://cervejalentamarket.myshopify.com/products/cerveja-x?utm_source=email&utm_medium=email">a</a>',
    '<a href="https://cervejalentamarket.myshopify.com/collections/dry-stout">b</a>',
    '<a href="https://cervejalentamarket.myshopify.com/collections/all">c</a>',
    '<a href="https://cervejalentamarket.myshopify.com">d</a>',
    '<a href="https://cervejalentamarket.myshopify.com/">e</a>',
    '<a href="https://cervejalentamarket.myshopify.com/pages/sobre">f</a>',
    '<a href="https://cervejalentamarket.myshopify.com/products/cerveja-y#fotos">g</a>',
    '<a href="http://cervejalentamarket.myshopify.com/collections/sours/products/abc?x=1">h</a>',
  ].join('')
  igual(
    'loja: links antigos do myshopify viram o site (produto, coleção, todas, início; o resto fica)',
    corrigirLinksDaLoja(antigos),
    [
      '<a href="https://cervejalentamarket.com.br/produto/cerveja-x?utm_source=email&utm_medium=email">a</a>',
      '<a href="https://cervejalentamarket.com.br/estilos/dry-stout">b</a>',
      '<a href="https://cervejalentamarket.com.br/cervejas">c</a>',
      '<a href="https://cervejalentamarket.com.br/">d</a>',
      '<a href="https://cervejalentamarket.com.br/">e</a>',
      '<a href="https://cervejalentamarket.myshopify.com/pages/sobre">f</a>',
      '<a href="https://cervejalentamarket.com.br/produto/cerveja-y#fotos">g</a>',
      '<a href="https://cervejalentamarket.com.br/produto/abc?x=1">h</a>',
    ].join(''),
  )
  const base = { id: '1', titulo: 'X', precoNoEmail: 45.5, deNoEmail: 59.9 }
  const agora = (preco, de, disponivel = true, linkNoEmail = true) => ({ preco, de, disponivel, url: 'https://loja.com/products/x', linkNoEmail })
  igual('loja: preço confere', situacaoDoProduto({ ...base, agora: agora(45.5, 59.9) }), 'ok')
  igual('loja: preço mudou', situacaoDoProduto({ ...base, agora: agora(49.9, 59.9) }), 'preco_mudou')
  igual('loja: promoção acabou conta como preço mudou', situacaoDoProduto({ ...base, agora: agora(45.5, null) }), 'preco_mudou')
  igual('loja: esgotado (preço igual)', situacaoDoProduto({ ...base, agora: agora(45.5, 59.9, false) }), 'esgotado')
  igual('loja: fora da loja', situacaoDoProduto({ ...base, agora: null }), 'fora_da_loja')
  igual(
    'loja: link do produto confere o endereço inteiro (ipa ≠ ipa-v2)',
    [
      temLink('<a href="https://x.com.br/produto/dogma-ipa-v2?utm_source=email">a</a>', 'https://x.com.br/produto/dogma-ipa'),
      temLink('<a href="https://x.com.br/produto/dogma-ipa?utm_source=email">a</a>', 'https://x.com.br/produto/dogma-ipa'),
      temLink('<a href="https://x.com.br/produto/dogma-ipa">a</a>', 'https://x.com.br/produto/dogma-ipa'),
    ],
    [false, true, true],
  )
  igual('loja: link do produto mudou na Shopify (handle novo)', situacaoDoProduto({ ...base, agora: agora(45.5, 59.9, true, false) }), 'link_mudou')
}

// ---- Limites do Resend (campanha: contatos; testes e rotinas: e-mails do dia) -----------
{
  const base = { cota_diaria: 100, cota_mensal: 3000, limite_contatos: 1000, limite_segments: 3, reserva_testes: 10, uso_lido_em: '2026-11-30T16:00:00Z' }
  const agora = Date.parse('2026-11-30T17:00:00Z')
  const uso = { emails: { daily: { used: 60, limit: 100, resets_at: '2026-12-01T00:00:00Z' } }, contacts: { used: 950, limit: 1000 } }
  const l = limitesDoResend({ ...base, uso }, agora)
  igual('limites: dia lê usados e restam', [l.dia.usados, l.dia.restam, l.dia.limite], [60, 40, 100])
  igual('limites: contatos lê usados e livres', [l.contatos.usados, l.contatos.restam], [950, 50])
  igual('limites: rotinas podem o que resta menos a reserva dos testes', restamParaRotinas(l), { quantos: 30, porMes: false })
  const mesNoFim = limitesDoResend({ ...base, uso: { emails: { daily: { used: 70, limit: 100, resets_at: '2026-12-01T00:00:00Z' }, monthly: { used: 2990, limit: 3000, resets_at: '2026-12-15T00:00:00Z' } } } }, agora)
  igual('limites: o mês no fim trava as rotinas antes do dia', restamParaRotinas(mesNoFim), { quantos: 0, porMes: true })
  const mesVirou = limitesDoResend({ ...base, uso_lido_em: '2026-10-31T23:00:00Z', uso: { emails: { daily: { used: 10, limit: 100 }, monthly: { used: 3000, limit: 3000 } } } }, agora)
  igual('limites: leitura do mês passado sem resets_at → o mês zerou (mês UTC)', [mesVirou.mes.restam, mesVirou.dia.restam], [3000, 100])
  const virou = limitesDoResend({ ...base, uso: { emails: { daily: { used: 95, limit: 100, resets_at: '2026-11-30T00:00:00Z' } } } }, agora)
  igual('limites: leitura de antes da virada (resets_at passou) → o dia zerou', [virou.dia.usados, virou.dia.restam, virou.dia.zeraEm], [0, 100, null])
  const ontemSemHora = limitesDoResend({ ...base, uso_lido_em: '2026-11-29T22:00:00Z', uso: { emails: { daily: { used: 95, limit: 100 } } } }, agora)
  igual('limites: leitura de ontem sem resets_at → o dia zerou (dia UTC)', ontemSemHora.dia.restam, 100)
  const painel = lerUso({ ...base, uso: { emails: { daily: { used: 100, limit: 100, resets_at: '2026-11-30T00:00:00Z' } } } }, agora)
  igual('limites: o painel aplica a mesma virada', painel.find((m) => m.chave === 'dia').medida.usado, 0)
  const semUso = limitesDoResend({ ...base, uso: null }, agora)
  igual('limites: sem leitura → limites do plano e restam desconhecido', [semUso.dia.limite, semUso.dia.restam, semUso.mes.limite, semUso.contatos.limite, semUso.contatos.restam, restamParaRotinas(semUso)], [100, null, 3000, 1000, null, null])
  igual('contatos: cabe (50 vagas, 50 pessoas)', situacaoDosContatos(l.contatos, 50).tipo, 'cabe')
  igual('contatos: pode não caber (51 com 50 vagas) — só aviso', situacaoDosContatos(l.contatos, 51).tipo, 'pode_nao_caber')
  igual('contatos: contando (envios nulo) → sem situação', situacaoDosContatos(l.contatos, null), null)
  igual('contatos: sem leitura', situacaoDosContatos(semUso.contatos, 10).tipo, 'sem_leitura')
}

verdade('imagem embutida: <img src="data:image/...">', temImagemEmbutida('<img alt="x" src="data:image/svg+xml,%3Csvg%3E">'))
verdade('imagem embutida: background="data:image/..." e url(data:image/...)', temImagemEmbutida('<td background="data:image/png;base64,AA">') && temImagemEmbutida('<div style="background:url(\'data:image/png;base64,AA\')">'))
verdade('imagem embutida: data-src não conta (a imagem de verdade está no src)', !temImagemEmbutida('<img data-src="data:image/png;base64,AA" src="https://x/y.png">'))
verdade(
  'variáveis: site colado ao rótulo (Site:www…) fica intacto no rodapé',
  paraTransacional(layout, { primeiroNome: 'Ana', linkDescadastro: link, rodapeEmpresa: 'Site:www.loja2.com.br/1' }).includes('Site:www.loja2.com.br/1'),
)
verdade('imagem embutida: imagem por https não conta', !temImagemEmbutida('<img src="https://cdn.shopify.com/logo.png"><div style="background:url(https://x/y.png)">'))
{
  const comApostrofo = paraTransacional(layout, { primeiroNome: 'Ana', linkDescadastro: link, rodapeEmpresa: "Rua D'Ávila, 12 · CEP 03613-000" })
  verdade(
    'variáveis: rodapé com apóstrofo e acento mantém a entidade inteira',
    semZwnj(comApostrofo).includes('Rua D&#39;Ávila, 12 · CEP 03613-000') && !/&#[^;]*\u200C/.test(comApostrofo),
  )
}
verdade('variáveis: prévia logo depois do <body>', transacional.includes('<body><div style="display:none') && transacional.includes('Prévia'))
verdade('variáveis: sem nome → "amigo"', paraTransacional(layout, { primeiroNome: null, linkDescadastro: link, rodapeEmpresa: '' }).includes('Oi, amigo!'))
igual('variáveis: nada de {{ }} sobra no transacional', /\{\{|%7B%7B/i.test(transacional), false)
const broadcast = paraBroadcast(layout, { rodapeEmpresa: 'Empresa', preview: null })
verdade('variáveis: Broadcast usa o descadastro do Resend', broadcast.includes('href="{{{RESEND_UNSUBSCRIBE_URL}}}"'))
verdade('variáveis: Broadcast usa o nome do contato (ou "amigo")', broadcast.includes('{{{contact.first_name|amigo}}}'))
igual('variáveis: temLinkDescadastro aceita a forma codificada', [temLinkDescadastro(layout), temLinkDescadastro('<p>sem link</p>'), temLinkDescadastro(null)], [true, false, false])
igual('variáveis: normalizar {{ PRIMEIRO_NOME }} e %7B%7B', normalizarVariaveis('{{ PRIMEIRO_NOME }} %7b%7blink_descadastro%7d%7d'), '{{primeiro_nome}} {{link_descadastro}}')
igual('variáveis: prévia sem <body> vai no começo', injetarPreview('<p>x</p>', 'Oi').startsWith('<div style="display:none'), true)

// ---- Cota do Resend ------------------------------------------------------------------
const AGORA = new Date('2026-11-27T15:00:00Z')
const uso = (diaUsado, mesUsado = 100, diaLimite = 100, mesLimite = 3000) => ({
  emails: { daily: { used: diaUsado, limit: diaLimite }, monthly: { used: mesUsado, limit: mesLimite } },
})
const cota = (extra) => cotaDisponivel({ uso: uso(40), cotaDiaria: 100, cotaMensal: 3000, reserva: 10, lidoEm: AGORA.toISOString(), agora: AGORA, ...extra })
igual('cota: 100 − 40 usados − 10 de reserva = 50', cota({}), 50)
igual('cota: o teste pode usar a reserva (60)', cota({ usarReserva: true }), 60)
igual('cota: desconta o que já saiu nesta rodada', cota({ enviadosAgora: 5 }), 45)
igual('cota: limite do CRM menor que o do plano (30 − 40 → 0)', cota({ cotaDiaria: 30 }), 0)
igual('cota: o mês acabando segura (3000 − 2995 − 10 → 0)', cota({ uso: uso(40, 2995) }), 0)
igual('cota: plano pago (sem limite diário) usa o do mês e o do CRM', cota({ uso: uso(500, 600, null, 50000), cotaDiaria: 1000 }), 490)
igual('cota: uso lido ontem não vale para hoje (vale a conta do banco)', cota({ lidoEm: '2026-11-26T23:50:00Z', locais: { dia: 0, mes: 100 } }), 90)
igual('cota: usados = o MAIOR entre o Resend (40) e o banco (55) → 100 − 55 − 10 = 35', cota({ locais: { dia: 55, mes: 120 } }), 35)
igual('cota: o banco contou menos que o Resend (a outra marca também envia) → vale o Resend', cota({ locais: { dia: 5, mes: 20 } }), 50)
igual('cota: /usage falhou (sem uso) → vale a conta do banco', cotaDisponivel({ uso: null, cotaDiaria: 100, cotaMensal: 3000, reserva: 10, locais: { dia: 30, mes: 500 } }), 60)
igual('cota: /usage veio vazio → vale a conta do banco', cotaDisponivel({ uso: recortarUso({}), cotaDiaria: 100, cotaMensal: 3000, reserva: 10, locais: { dia: 30, mes: 500 }, agora: AGORA }), 60)
igual('cota: uso lido ontem e sem conta do banco → 0 (nunca supõe zero usado)', cota({ lidoEm: '2026-11-26T23:50:00Z' }), 0)
igual('cota: sem uso e sem conta do banco → 0', cotaDisponivel({ uso: null, cotaDiaria: 100, cotaMensal: 3000, reserva: 10 }), 0)
igual('cota: o mês do banco também segura (3000 − 2995)', cotaDisponivel({ uso: null, cotaDiaria: 100, cotaMensal: 3000, reserva: 10, locais: { dia: 1, mes: 2995 } }), 0)
igual('cota: nunca negativa', cota({ uso: uso(100) }), 0)
igual('cota: próximo 00:05 UTC (de tarde → amanhã)', proximaLiberacaoDaCota(AGORA).toISOString(), '2026-11-28T00:05:00.000Z')
igual('cota: entre 00:00 e 00:05 UTC → hoje 00:05', proximaLiberacaoDaCota(new Date('2026-11-27T00:02:00Z')).toISOString(), '2026-11-27T00:05:00.000Z')
igual('cota: virada de mês', proximaLiberacaoDaCota(new Date('2026-11-30T23:59:00Z')).toISOString(), '2026-12-01T00:05:00.000Z')
igual('cota: virada de ano', proximaLiberacaoDaCota(new Date('2026-12-31T21:30:00Z')).toISOString(), '2027-01-01T00:05:00.000Z')
igual('cota: às 20h de Brasília espera até 21h05 (00:05 UTC)', proximaLiberacaoDaCota(new Date('2026-11-27T20:00:00-03:00')).toISOString(), '2026-11-28T00:05:00.000Z')
igual('cota: às 22h de Brasília (já é outro dia em UTC) espera até 21h05 do dia seguinte', proximaLiberacaoDaCota(new Date('2026-11-27T22:00:00-03:00')).toISOString(), '2026-11-29T00:05:00.000Z')
igual('cota do mês: dia 1º, 00:05 UTC', proximaLiberacaoDoMes(new Date('2026-12-15T10:00:00Z')).toISOString(), '2027-01-01T00:05:00.000Z')
igual('segments: 3 no plano, 1 usado (General) → 2 livres', segmentsLivres({ segments: { used: 1, limit: 3 } }, 3), 2)
igual('segments: contagem conhecida da rodada vale mais que o uso lido', segmentsLivres({ segments: { used: 1, limit: 3 } }, 3, 3), 0)
igual('contatos: 990 + 20 novos passa de 1000', cabemContatos({ contacts: { used: 990, limit: 1000 } }, 1000, 20, 500).cabe, false)
igual('contatos: 990 + 10 cabe', cabemContatos({ contacts: { used: 990, limit: 1000 } }, 1000, 10, 500).cabe, true)
igual('contatos: o banco conta mais que o /usage → vale o banco (995 + 10 passa)', cabemContatos({ contacts: { used: 100, limit: 1000 } }, 1000, 10, 995).cabe, false)
igual('contatos: /usage falhou → vale a conta do banco', [cabemContatos(null, 1000, 10, 900).cabe, cabemContatos(null, 1000, 10, 995).cabe], [true, false])
igual('contatos: sem /usage e sem conta do banco → não cabe (nunca supõe zero)', cabemContatos(recortarUso({}), 1000, 1, null), { cabe: false, usados: null, limite: 1000 })
igual(
  'uso: recorte do GET /usage',
  recortarUso({ object: 'usage', emails: { daily: { used: 10, limit: 100, sent: 8, received: 2, resets_at: '2026-07-29T00:00:00.000Z' } }, ai_credits: { used: 1 } }),
  {
    emails: { daily: { used: 10, limit: 100, resets_at: '2026-07-29T00:00:00.000Z' }, monthly: null },
    contacts: null,
    segments: null,
    broadcasts: null,
    domains: null,
    rate_limit: null,
  },
)

// ---- Erros e utilidades ----------------------------------------------------------------
igual(
  'erros: tipos',
  [
    classificarErroResend(429, 'daily_quota_exceeded', 'x').tipo,
    classificarErroResend(429, 'monthly_quota_exceeded', 'x').tipo,
    classificarErroResend(429, 'rate_limit_exceeded', 'x').tipo,
    classificarErroResend(401, 'restricted_api_key', 'This API key is restricted to only send emails.').tipo,
    classificarErroResend(400, 'validation_error', 'API key is invalid').tipo,
    classificarErroResend(403, 'validation_error', 'The `x.com` domain is not verified. Please, add and verify your domain.').tipo,
    classificarErroResend(403, 'validation_error', 'You have reached your contacts quota. Please upgrade your plan to send more emails.').tipo,
    classificarErroResend(404, 'not_found', 'x').tipo,
    classificarErroResend(409, 'concurrent_idempotent_requests', 'x').tipo,
    classificarErroResend(503, 'service_unavailable', 'x').tipo,
    classificarErroResend(422, 'invalid_parameter', 'x').tipo,
  ],
  ['cota_diaria', 'cota_mensal', 'limite', 'permissao', 'chave', 'dominio', 'contatos', 'nao_encontrado', 'conflito', 'fora_do_ar', 'validacao'],
)
verdade('erros: mensagem em português', classificarErroResend(429, 'daily_quota_exceeded', 'You have exceeded').mensagem.startsWith('A cota de hoje do Resend acabou'))
igual(
  'erros: e-mail de cliente no texto do Resend sai mascarado na mensagem',
  [
    classificarErroResend(422, 'validation_error', 'Invalid `to` field: joao.silva@gmail.com is not valid').mensagem.includes('joao.silva@gmail.com'),
    classificarErroResend(409, 'conflict', 'Contact Maria.Souza@Exemplo.com.br already exists').mensagem.includes('Maria.Souza@Exemplo.com.br'),
    classificarErroResend(403, 'validation_error', 'Recusado para ana@x.io').mensagem.includes('an***@x.io'),
  ],
  [false, false, true],
)
igual(
  'erros: mascarar todos os e-mails de um texto (banco/Resend)',
  mascararEmailsNoTexto('Key (email)=(joao.silva@gmail.com) já existe; outro: <bia@empresa.com.br>, fim.'),
  'Key (email)=(jo***@gmail.com) já existe; outro: <bi***@empresa.com.br>, fim.',
)
igual('erros: texto sem e-mail fica igual', [mascararEmailsNoTexto('Resend fora do ar (HTTP 503)'), mascararEmailsNoTexto(null)], ['Resend fora do ar (HTTP 503)', ''])
igual('erros: contato que já existe', [contatoJaExiste(409, ''), contatoJaExiste(400, 'Contact already exists'), contatoJaExiste(422, 'Invalid `email` field')], [true, true, false])
igual('erros: espera do 429 (retry-after, reset, padrão, teto)', [esperaDoLimite({ retryAfter: '2' }, 0), esperaDoLimite({ reset: '1' }, 0), esperaDoLimite({}, 1), esperaDoLimite({ retryAfter: '60' }, 0)], [2000, 1000, 2000, 10000])
igual('remetente: domínio e nome', [dominioDoEndereco('Cerveja Lenta <Novidades@News.CervejaLentaMarket.com.br>'), nomeDoRemetente('Cerveja Lenta <a@b.com>'), dominioDoEndereco('sem-email')], [
  'news.cervejalentamarket.com.br',
  'Cerveja Lenta',
  null,
])
igual('log: e-mail mascarado', [mascararEmail('joao.silva@gmail.com'), mascararEmail('a@b.com'), mascararEmail(null)], ['jo***@gmail.com', 'a***@b.com', '***'])
igual('nome: primeiro nome', [primeiroNome('  Maria   da Silva '), primeiroNome(''), primeiroNome(null)], ['Maria', null, null])
igual('segment: nome com prefixo do CRM', nomeDoSegment('Black Friday', CLIENTE), 'Prometheus · Black Friday · 3f6c2a1e')
igual('travada: recusa avisa já (em qualquer tentativa; o "uma vez" é conferido no sino)', [1, 2, 3].map((n) => avisarQueTravou(n, false)), [true, true, true])
igual('travada: instabilidade só avisa depois de ~30 min (6ª tentativa em diante)', [1, 5, 6, 7].map((n) => avisarQueTravou(n, true)), [false, false, true, true])
{
  // Erro real da 1ª campanha: o Resend recusa nome de Broadcast com mais de 70 caracteres.
  const longo = nomeDoBroadcast('Pós-Black — 10 mais vendidos + cupom BLACKFRIDAY5 e mais um monte de texto', CLIENTE)
  verdade('broadcast: nome longo é cortado para caber em 70 caracteres (com …) e mantém o padrão', longo.length <= 70 && longo.includes('…') && ehSegmentDoCrm(longo) && longo.endsWith('· 3f6c2a1e'))
  const comEmoji = nomeDoBroadcast('🍺'.repeat(40), CLIENTE)
  verdade('broadcast: emoji conta 2 e não é partido ao meio', comEmoji.length <= 70 && !/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/.test(comEmoji))
  igual('broadcast: nome curto fica igual', nomeDoBroadcast('Pós-Black — 10 mais vendidos + cupom', CLIENTE), 'Prometheus · Pós-Black — 10 mais vendidos + cupom · 3f6c2a1e')
}
igual(
  'segment: só o padrão exato do CRM ("Prometheus · … · 8 hex") é do CRM',
  [
    ehSegmentDoCrm(nomeDoSegment('Black Friday', CLIENTE)),
    ehSegmentDoCrm('General'),
    ehSegmentDoCrm('Prometheus · Lista da outra marca'),
    ehSegmentDoCrm('Prometheus · Black Friday · 3F6C2A1E'),
    ehSegmentDoCrm('Sopro · Black Friday · 3f6c2a1e'),
    ehSegmentDoCrm('Prometheus · x · 3f6c2a1ez'),
    ehSegmentDoCrm(null),
  ],
  [true, false, false, false, false, false, false],
)
const AGORA_SEG = Date.parse('2026-11-29T12:00:00Z')
const seg = (id, name, minutosAtras) => ({ id, name, created_at: new Date(AGORA_SEG - minutosAtras * 60_000).toISOString() })
const CAMPANHA_VIVA = 'c0ffee00-1111-4222-8333-444455556666'
const orfaos = segmentsOrfaos(
  [
    seg('s_general', 'General', 999),
    seg('s_outra', 'Clientes Sopro Dourado', 999),
    seg('s_ligado', nomeDoSegment('Ligada', CLIENTE), 60),
    seg('s_viva', nomeDoSegment('Viva', CAMPANHA_VIVA), 60),
    seg('s_novo', nomeDoSegment('Recém-criado', FILA), 5),
    seg('s_orfao', nomeDoSegment('Esquecida', ROTINA), 60),
    { id: 's_sem_data', name: nomeDoSegment('Sem data', ROTINA) },
  ],
  { ligados: new Set(['s_ligado']), prefixosVivos: new Set([CAMPANHA_VIVA.slice(0, 8)]), agora: AGORA_SEG, idadeMinimaMs: 15 * 60_000 },
)
igual('segment órfão: só o do CRM, sem campanha, sem "enviando" com o prefixo, com mais de 15 min', orfaos.map((s) => s.id), ['s_orfao'])
igual('datas do Resend', [dataDoResend('2026-12-01 19:32:22.980+00'), dataDoResend('2026-11-22T23:41:12.126Z'), dataDoResend('ontem')], [
  '2026-12-01T19:32:22.980Z',
  '2026-11-22T23:41:12.126Z',
  null,
])

// ---- Rascunhos de Broadcast órfãos -----------------------------------------------------------
const bc = (id, name, status, minutosAtras) => ({ id, name, status, created_at: new Date(AGORA_SEG - minutosAtras * 60_000).toISOString() })
verdade('Broadcast: o nome segue o padrão do CRM (o mesmo dos segments)', ehSegmentDoCrm(nomeDoBroadcast('Black Friday', CAMPANHA_VIVA)))
igual(
  'rascunho órfão: só "draft" do CRM, sem campanha ligada, com mais de 15 min (nunca fora do padrão nem já enviado)',
  rascunhosOrfaos(
    [
      bc('b_orfao', nomeDoBroadcast('Caiu no meio', CAMPANHA_VIVA), 'draft', 60),
      bc('b_ligado', nomeDoBroadcast('Ligado', CAMPANHA_VIVA), 'draft', 60),
      bc('b_novo', nomeDoBroadcast('Acabou de criar', CAMPANHA_VIVA), 'draft', 5),
      bc('b_enviado', nomeDoBroadcast('Já saiu', CAMPANHA_VIVA), 'sent', 60),
      bc('b_antigo', 'Prometheus · Nome sem id', 'draft', 60),
      bc('b_outra', 'Sopro · Promo · 1a2b3c4d', 'draft', 60),
      { id: 'b_sem_data', name: nomeDoBroadcast('Sem data', CAMPANHA_VIVA), status: 'draft' },
    ],
    { ligados: new Set(['b_ligado']), agora: AGORA_SEG, idadeMinimaMs: 15 * 60_000 },
  ).map((b) => b.id),
  ['b_orfao'],
)

// ---- Broadcast só sai com o segment conferido nesta rodada -----------------------------------
igual(
  'Broadcast/rascunho: só manda o /send com a conferência "ok" e sem falha ao tirar bloqueados',
  [
    segmentProntoParaEnviar({ falhouTirarBloqueado: false, conferencia: 'ok' }),
    segmentProntoParaEnviar({ falhouTirarBloqueado: true, conferencia: 'ok' }),
    segmentProntoParaEnviar({ falhouTirarBloqueado: false, conferencia: 'incompleto' }),
    segmentProntoParaEnviar({ falhouTirarBloqueado: false, conferencia: 'vazio' }),
  ],
  [true, false, false, false],
)

// ---- Fila: tentativa incerta e a idempotência de 24 h ----------------------------------------
const AGORA_FILA = Date.parse('2026-11-29T15:00:00.000Z')
const horasAtras = (h) => new Date(AGORA_FILA - h * 3600_000).toISOString()
igual('fila: prazo seguro da idempotência é 23 h', PRAZO_DA_IDEMPOTENCIA_MS, 23 * 3600_000)
igual(
  'fila: sem 1ª tentativa ou até 23 h reenvia com a mesma chave; depois de 23 h (ou data ilegível) não reenvia',
  [null, undefined, horasAtras(0.2), horasAtras(22.9), horasAtras(23), horasAtras(23.02), horasAtras(30), 'ontem'].map((v) =>
    tentativaIncertaVencida(v, AGORA_FILA),
  ),
  [false, false, false, false, false, true, true, true],
)
igual('fila: data do Postgres com fuso (+00:00) também vale', tentativaIncertaVencida('2026-11-28T15:00:00.000+00:00', AGORA_FILA), true)

// ---- Fila: travas relidas antes de cada item -------------------------------------------------
const travas = (extra = {}) => ({
  automacoes: true,
  automacoesEm: '2026-11-29T10:00:00Z',
  modoTeste: false,
  modoTesteEm: '2026-11-29T09:00:00Z',
  emailsTeste: new Set(['teste@prometheus.com.br']),
  ...extra,
})
const BASE_FILA = travas()
const auto = { manual: false, email: 'cliente@exemplo.com' }
const autoTeste = { manual: false, email: ' Teste@Prometheus.com.br ' }
const manual = { manual: true, email: 'cliente@exemplo.com' }
const manualTeste = { manual: true, email: 'teste@prometheus.com.br' }
const destinos = (agora) => [auto, autoTeste, manual, manualTeste].map((i) => destinoPelasTravas(i, BASE_FILA, agora))
igual('travas: nada mudou → todos saem', destinos(travas()), ['enviar', 'enviar', 'enviar', 'enviar'])
igual(
  'travas: chave geral desligada → automáticos param, manuais saem',
  destinos(travas({ automacoes: false, automacoesEm: '2026-11-29T15:00:00Z' })),
  ['soltar', 'soltar', 'enviar', 'enviar'],
)
igual(
  'travas: modo de teste ligado no meio → automáticos param; manuais só para e-mail de teste',
  destinos(travas({ modoTeste: true, modoTesteEm: '2026-11-29T15:00:00Z' })),
  ['soltar', 'soltar', 'soltar', 'enviar'],
)
igual(
  'travas: teste ligado e desligado no meio (mudou a data) → automáticos param (o banco trata como evento antigo)',
  [automaticosTravados(BASE_FILA, travas({ modoTesteEm: '2026-11-29T15:00:00Z' })), automaticosTravados(BASE_FILA, travas())],
  [true, false],
)
igual(
  'travas: teste já ligado desde a leitura → automático só para e-mail de teste',
  [auto, autoTeste].map((i) => destinoPelasTravas(i, travas({ modoTeste: true }), travas({ modoTeste: true }))),
  ['soltar', 'enviar'],
)

// ---- Vendas da campanha (conversão) — dados inventados (o repositório é público) ---------------
igual(
  'vendas: quadro só em campanha que saiu para clientes (Broadcast, não teste; enviando/enviada/falhou)',
  [
    campanhaTemVendas({ status: 'enviada', modo_teste: false, resend_broadcast_id: 'b1' }),
    campanhaTemVendas({ status: 'enviando', modo_teste: false, resend_broadcast_id: 'b1' }),
    campanhaTemVendas({ status: 'falhou', modo_teste: false, resend_broadcast_id: 'b1' }),
    campanhaTemVendas({ status: 'enviada', modo_teste: null, resend_broadcast_id: 'b1' }),
    campanhaTemVendas({ status: 'enviada', modo_teste: true, resend_broadcast_id: 'b1' }),
    campanhaTemVendas({ status: 'enviando', modo_teste: false, resend_broadcast_id: null }),
    campanhaTemVendas({ status: 'falhou', modo_teste: false, resend_broadcast_id: null }),
    campanhaTemVendas({ status: 'rascunho', modo_teste: null, resend_broadcast_id: null }),
    campanhaTemVendas({ status: 'agendada', modo_teste: false, resend_broadcast_id: null }),
  ],
  [true, true, true, true, false, false, false, false, false],
)
igual(
  'vendas: a janela começa na 1ª entrega ou no envio do Resend (o que vier antes); sem nenhum → ninguém recebeu',
  [
    inicioDaJanela('2026-03-02T10:00:03Z', '2026-03-02T10:00:06Z'),
    inicioDaJanela(null, '2026-03-02T10:00:06Z'),
    inicioDaJanela('2026-03-02T10:00:03Z', null),
    inicioDaJanela(null, null),
  ],
  ['2026-03-02T10:00:03Z', '2026-03-02T10:00:06Z', '2026-03-02T10:00:03Z', null],
)
const janela = janelaDaConversao('2026-03-02T10:00:00.000Z', Date.parse('2026-03-04T12:00:00Z'))
igual(
  `vendas: janela de ${JANELA_CONVERSAO_DIAS} dias (aberta antes do fim, fechada no fim)`,
  [janela, janelaDaConversao('2026-03-02T10:00:00.000Z', Date.parse('2026-03-09T10:00:00Z')).aberta],
  [{ de: '2026-03-02T10:00:00.000Z', ate: '2026-03-09T10:00:00.000Z', aberta: true }, false],
)
igual(
  'vendas: campanhas dos links (com &amp;, %20 e repetidas; ignora link sem utm_campaign)',
  campanhasNosLinks(
    '<a href="https://loja.com/produto/x?utm_source=email&amp;utm_medium=email&amp;utm_campaign=teste-campanha">a</a>' +
      '<a href="https://loja.com/?utm_source=email&utm_campaign=Outra%20Coisa#topo">b</a>' +
      '<a href="https://loja.com/produto/y?utm_campaign=teste-campanha">c</a><a href="https://loja.com/">d</a>',
  ),
  ['teste-campanha', 'outra coisa'],
)
igual('vendas: sem HTML → nenhuma campanha', [campanhasNosLinks(null), campanhasNosLinks('<p>oi</p>')], [[], []])
const doEmail = ['teste-campanha']
igual(
  'vendas: pedido veio do e-mail pela 1ª ou pela última visita (maiúsculas e sem origem valem)',
  [
    pedidoVeioDoEmail([{ source: 'email', campaign: 'teste-campanha' }, null], doEmail),
    pedidoVeioDoEmail([null, { source: 'EMAIL', campaign: 'Teste-Campanha' }], doEmail),
    pedidoVeioDoEmail([{ source: null, campaign: 'teste-campanha' }, null], doEmail),
  ],
  [true, true, true],
)
igual(
  'vendas: não veio do e-mail — outra origem com o mesmo nome, outra campanha, sem UTM, campanha sem links',
  [
    pedidoVeioDoEmail([{ source: 'whatsapp', campaign: 'teste-campanha' }, null], doEmail),
    pedidoVeioDoEmail([{ source: 'email', campaign: 'outra' }, { source: 'email', campaign: '' }], doEmail),
    pedidoVeioDoEmail([null, null], doEmail),
    pedidoVeioDoEmail([], doEmail),
    pedidoVeioDoEmail([{ source: 'email', campaign: 'teste-campanha' }], []),
  ],
  [false, false, false, false, false],
)
const COMPRA = '2026-03-03T15:30:00Z'
igual(
  'vendas: origem — link vence; clique/abertura contam se vieram antes ou na mesma hora da compra',
  [
    origemDaVenda({ veioDoEmail: true, primeiroCliqueEm: null, primeiraAberturaEm: null, compradoEm: COMPRA }),
    origemDaVenda({ veioDoEmail: false, primeiroCliqueEm: '2026-03-03T15:20:00Z', primeiraAberturaEm: '2026-03-03T15:19:00Z', compradoEm: COMPRA }),
    origemDaVenda({ veioDoEmail: false, primeiroCliqueEm: COMPRA, primeiraAberturaEm: null, compradoEm: COMPRA }),
    origemDaVenda({ veioDoEmail: false, primeiroCliqueEm: '2026-03-03T16:00:00Z', primeiraAberturaEm: '2026-03-02T11:00:00Z', compradoEm: COMPRA }),
    origemDaVenda({ veioDoEmail: false, primeiroCliqueEm: null, primeiraAberturaEm: '2026-03-03T18:00:00Z', compradoEm: COMPRA }),
    origemDaVenda({ veioDoEmail: null, primeiroCliqueEm: '2026-03-03T15:20:00Z', primeiraAberturaEm: null, compradoEm: COMPRA }),
  ],
  ['link', 'clicou', 'clicou', 'abriu', 'recebeu', 'clicou'],
)
igual(
  'vendas: marcos por e-mail (1ª entrega/abertura/clique; bounce, suprimido e falhou = não chegou)',
  Object.fromEntries(
    marcosPorEmail([
      { email: 'a@exemplo.com', tipo: 'aberto', ocorrido_em: '2026-03-03T09:00:00Z' },
      { email: 'a@exemplo.com', tipo: 'aberto', ocorrido_em: '2026-03-02T12:00:00Z' },
      { email: 'a@exemplo.com', tipo: 'clicado', ocorrido_em: '2026-03-03T09:05:00Z' },
      { email: 'a@exemplo.com', tipo: 'entregue', ocorrido_em: '2026-03-02T10:00:05Z' },
      { email: 'a@exemplo.com', tipo: 'enviado', ocorrido_em: '2026-03-02T10:00:01Z' },
      { email: null, tipo: 'aberto', ocorrido_em: '2026-03-02T10:30:00Z' },
      { email: 'b@exemplo.com', tipo: 'bounce', ocorrido_em: '2026-03-02T10:00:09Z' },
      { email: 'c@exemplo.com', tipo: 'suprimido', ocorrido_em: '2026-03-02T10:00:09Z' },
    ]),
  ),
  {
    'a@exemplo.com': { entregue: '2026-03-02T10:00:05Z', aberto: '2026-03-02T12:00:00Z', clicado: '2026-03-03T09:05:00Z', naoChegou: false },
    'b@exemplo.com': { entregue: null, aberto: null, clicado: null, naoChegou: true },
    'c@exemplo.com': { entregue: null, aberto: null, clicado: null, naoChegou: true },
  },
)
igual(
  'vendas: devolução não apaga quem recebeu (entregue/abriu/clicou e depois veio bounce ou falhou)',
  [
    ...marcosPorEmail([
      { email: 'x@exemplo.com', tipo: 'entregue', ocorrido_em: '2026-03-02T10:00:05Z' },
      { email: 'x@exemplo.com', tipo: 'bounce', ocorrido_em: '2026-03-02T12:00:00Z' },
      { email: 'y@exemplo.com', tipo: 'falhou', ocorrido_em: '2026-03-02T10:00:01Z' },
      { email: 'y@exemplo.com', tipo: 'clicado', ocorrido_em: '2026-03-03T09:00:00Z' },
    ]).values(),
  ].map((m) => m.naoChegou),
  [false, false],
)
igual('vendas: o mais antigo entre vários ISO', [maisAntigo([null, '2026-03-03T09:00:00Z', undefined, '2026-03-02T11:00:00Z']), maisAntigo([])], [
  '2026-03-02T11:00:00Z',
  null,
])

// Montagem: cliente que não recebeu, e-mail devolvido, dois e-mails, Shopify fora, links sem campanha.
const baseMontagem = {
  pedidos: [
    { id: '901', numero: '#901', clienteId: 'cli-link', compradoEm: '2026-03-03T15:30:00Z', valor: 100.1 },
    { id: '902', numero: '#902', clienteId: 'cli-dois-emails', compradoEm: '2026-03-04T08:00:00Z', valor: 50.25 },
    { id: '903', numero: '#903', clienteId: 'cli-fora-da-lista', compradoEm: '2026-03-04T09:00:00Z', valor: 70 },
    { id: '904', numero: '#904', clienteId: 'cli-devolvido', compradoEm: '2026-03-04T10:00:00Z', valor: 30 },
    { id: '905', numero: '#905', clienteId: 'cli-sem-entrega', compradoEm: '2026-03-02T20:00:00Z', valor: 10.2 },
  ],
  emailsDoCliente: new Map([
    ['cli-link', ['link@exemplo.com']],
    ['cli-dois-emails', ['um@exemplo.com', 'dois@exemplo.com']],
    ['cli-devolvido', ['volta@exemplo.com']],
    ['cli-sem-entrega', ['talvez@exemplo.com']],
  ]),
  eventos: [
    { email: 'link@exemplo.com', tipo: 'entregue', ocorrido_em: '2026-03-02T10:00:05Z' },
    { email: 'link@exemplo.com', tipo: 'clicado', ocorrido_em: '2026-03-03T15:25:00Z' },
    { email: 'um@exemplo.com', tipo: 'entregue', ocorrido_em: '2026-03-02T10:00:05Z' },
    { email: 'um@exemplo.com', tipo: 'aberto', ocorrido_em: '2026-03-03T20:00:00Z' },
    { email: 'dois@exemplo.com', tipo: 'entregue', ocorrido_em: '2026-03-02T10:00:06Z' },
    { email: 'dois@exemplo.com', tipo: 'aberto', ocorrido_em: '2026-03-02T11:00:00Z' },
    { email: 'volta@exemplo.com', tipo: 'bounce', ocorrido_em: '2026-03-02T10:00:07Z' },
  ],
  itens: [
    { compraId: '901', titulo: 'Cerveja Teste IPA', quantidade: 2, produtoId: 'p-email' },
    { compraId: '901', titulo: 'Copo Teste', quantidade: 1, produtoId: 'p-outro' },
    { compraId: '902', titulo: 'Kit Teste', quantidade: 1, produtoId: null },
  ],
  nomes: new Map([['cli-link', 'Cliente Link']]),
  produtosDoEmail: ['p-email'],
  campanhasDoEmail: ['teste-campanha'],
  origens: new Map([
    ['901', { visitas: [{ source: 'email', campaign: 'teste-campanha' }, null], cupons: ['TESTE10'] }],
    ['902', { visitas: [null, null], cupons: [] }],
  ]),
}
const montadas = montarVendas(baseMontagem)
igual(
  'vendas: montagem — só quem recebeu (fora da lista e e-mail devolvido saem), mais novos primeiro',
  montadas.map((v) => v.pedidoId),
  ['902', '901', '905'],
)
igual(
  'vendas: montagem — origem, entrega, cupom, nome e produto do e-mail',
  montadas.map((v) => [v.pedidoId, v.origem, v.entregue, v.cupons, v.cliente, v.itens.map((i) => i.doEmail)]),
  [
    ['902', 'abriu', true, [], null, [false]],
    ['901', 'link', true, ['TESTE10'], 'Cliente Link', [true, false]],
    ['905', 'recebeu', false, [], null, []],
  ],
)
igual(
  'vendas: montagem — Shopify fora ou links sem campanha → origem só por clique/abertura (nunca "link")',
  [montarVendas({ ...baseMontagem, origens: null }), montarVendas({ ...baseMontagem, campanhasDoEmail: [] })].map((l) =>
    l.map((v) => [v.pedidoId, v.origem, v.cupons]),
  ),
  [
    [
      ['902', 'abriu', []],
      ['901', 'clicou', []],
      ['905', 'recebeu', []],
    ],
    [
      ['902', 'abriu', []],
      ['901', 'clicou', ['TESTE10']],
      ['905', 'recebeu', []],
    ],
  ],
)
igual(
  'vendas: resumo (centavos certos, clientes sem repetir, conversão só com entrega confirmada)',
  resumoDasVendas([
    ...montadas,
    { valor: 0.1, clienteId: 'cli-dois-emails', origem: 'abriu', entregue: true },
    { valor: 0.2, clienteId: 'cli-sem-entrega', origem: 'recebeu', entregue: false },
  ]),
  {
    receita: 160.85,
    pedidos: 5,
    compradores: 3,
    compradoresEntregues: 2,
    receitaPeloLink: 100.1,
    pedidosPeloLink: 1,
    porOrigem: {
      link: { pedidos: 1, receita: 100.1 },
      clicou: { pedidos: 0, receita: 0 },
      abriu: { pedidos: 2, receita: 50.35 },
      recebeu: { pedidos: 2, receita: 10.4 },
    },
  },
)
const semConfirmar = [
  { pedidoId: 'a', entregue: true },
  { pedidoId: 'b', entregue: false },
]
const separar = (agora) => {
  const s = separarSemEntrega(semConfirmar, '2026-03-02T10:00:00.000Z', Date.parse(agora))
  return [s.contam.map((v) => v.pedidoId), s.semEntrega.map((v) => v.pedidoId), s.confirmarAte]
}
igual(
  'vendas: sem entrega confirmada conta até 24 h depois do início; depois sai da conta (à parte)',
  [separar('2026-03-03T09:59:00Z'), separar('2026-03-03T10:00:00Z'), separar('2026-03-09T12:00:00Z')],
  [
    [['a', 'b'], [], '2026-03-03T10:00:00.000Z'],
    [['a'], ['b'], '2026-03-03T10:00:00.000Z'],
    [['a'], ['b'], '2026-03-03T10:00:00.000Z'],
  ],
)
igual(
  'vendas: abriu ou clicou conta como recebido mesmo sem o evento "entregue" (aviso perdido)',
  montarVendas({
    ...baseMontagem,
    pedidos: [{ id: '906', numero: '#906', clienteId: 'cli-sem-aviso', compradoEm: '2026-03-03T12:00:00Z', valor: 20 }],
    emailsDoCliente: new Map([['cli-sem-aviso', ['sem-aviso@exemplo.com']]]),
    eventos: [{ email: 'sem-aviso@exemplo.com', tipo: 'aberto', ocorrido_em: '2026-03-03T11:00:00Z' }],
  }).map((v) => [v.pedidoId, v.origem, v.entregue]),
  [['906', 'abriu', true]],
)
igual('vendas: resumo vazio', [resumoDasVendas([]).receita, resumoDasVendas([]).compradoresEntregues], [0, 0])

// ---- Rota pública /descadastro no proxy ----------------------------------------------------
// Lê a lista e a regra direto de src/lib/supabase/proxy.ts (o arquivo importa o Next e não roda no Node puro).
const fonteProxy = readFileSync(new URL('../src/lib/supabase/proxy.ts', import.meta.url), 'utf8')
const listaProxy = /const ROTAS_PUBLICAS = (\[[^\]]*\])/.exec(fonteProxy)?.[1]
const regraProxy = /function ehPublica\(pathname: string\) \{\s*return ([^\n]+)\n\}/.exec(fonteProxy)?.[1]
verdade('proxy: achou ROTAS_PUBLICAS e ehPublica no proxy.ts', listaProxy && regraProxy)
if (listaProxy && regraProxy) {
  const ROTAS = JSON.parse(listaProxy.replace(/'/g, '"'))
  const ehPublica = new Function('ROTAS_PUBLICAS', 'pathname', `return ${regraProxy}`).bind(null, ROTAS)
  igual(
    'proxy: /descadastro e /descadastro/... são públicas; /descadastroX e /descadastros não',
    ['/descadastro', '/descadastro/', '/descadastro/confirmado', '/descadastroX', '/descadastros', '/clientes', '/api/email/descadastro'].map((p) => ehPublica(p)),
    [true, true, true, false, false, false, true],
  )
}

console.log(falhas ? `\n${falhas} verificação(ões) falharam.` : '\nTudo certo.')
process.exit(falhas ? 1 : 0)
