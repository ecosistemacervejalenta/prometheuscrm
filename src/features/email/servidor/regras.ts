import { createCipheriv, createDecipheriv, createHmac, hkdfSync, timingSafeEqual } from 'node:crypto'

/**
 * E-mail marketing — regras PURAS do servidor (sem rede, sem banco, sem 'server-only'), para o
 * teste `npm run test:email` importar direto no Node:
 *   • token do link de descadastro (cifrado e autenticado com AES-256-GCM);
 *   • assinatura dos webhooks do Resend (Svix) e da Shopify;
 *   • tradução dos eventos do Resend para o tipo do banco (email_evento_tipo);
 *   • cota do Resend (quanto ainda dá para enviar hoje) e próximo horário em que ela volta;
 *   • erros da API do Resend em português.
 * Só sintaxe "apagável" de TypeScript aqui (nada de enum/namespace/parameter properties): o Node
 * roda este arquivo tirando os tipos. Sem imports relativos (só `import type`).
 */

// ---------------------------------------------------------------------------------------------
// Utilidades
// ---------------------------------------------------------------------------------------------

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/

export function ehUuid(valor: unknown): valor is string {
  return typeof valor === 'string' && UUID.test(valor)
}

export function ehEmail(valor: unknown): valor is string {
  return typeof valor === 'string' && valor.length <= 320 && EMAIL.test(valor)
}

/** "Cerveja Lenta <novidades@news.exemplo.com.br>" → "novidades@news.exemplo.com.br". */
export function enderecoDoRemetente(remetente: string | null | undefined): string | null {
  const texto = (remetente ?? '').trim()
  if (!texto) return null
  const entre = /<([^<>]+)>/.exec(texto)?.[1] ?? texto
  const endereco = entre.trim().toLowerCase()
  return ehEmail(endereco) ? endereco : null
}

/** Domínio de um endereço (aceita "Nome <a@b.com>"): "b.com". */
export function dominioDoEndereco(remetente: string | null | undefined): string | null {
  const endereco = enderecoDoRemetente(remetente)
  return endereco ? endereco.slice(endereco.lastIndexOf('@') + 1) : null
}

/** Nome de exibição do remetente ("Cerveja Lenta"), ou null. */
export function nomeDoRemetente(remetente: string | null | undefined): string | null {
  const texto = (remetente ?? '').trim()
  const nome = /^(.*?)<[^<>]+>\s*$/.exec(texto)?.[1]?.trim().replace(/^"|"$/g, '')
  return nome || null
}

/** Para logs: "joao.silva@gmail.com" → "jo***@gmail.com" (nunca logar o e-mail inteiro). */
export function mascararEmail(email: string | null | undefined): string {
  const texto = (email ?? '').trim()
  const arroba = texto.lastIndexOf('@')
  if (arroba < 1) return '***'
  return `${texto.slice(0, Math.min(2, arroba))}***${texto.slice(arroba)}`
}

// Qualquer coisa com cara de e-mail no meio de um texto (mensagens do Resend e do banco).
const EMAIL_NO_TEXTO = /[^\s@<>()[\]"'`,;:]+@[^\s@<>()[\]"'`,;:]+\.[^\s@<>()[\]"'`,;:]+/g

/** Mascara todos os e-mails de um texto (mensagens de erro que vão para log, tela ou resumo da rodada). */
export function mascararEmailsNoTexto(texto: string | null | undefined): string {
  return (texto ?? '').replace(EMAIL_NO_TEXTO, (email) => mascararEmail(email))
}

/** Primeiro nome a partir do nome completo (igual ao banco: split_part do nome sem espaços extras). */
export function primeiroNome(nome: string | null | undefined): string | null {
  const primeiro = (nome ?? '').trim().replace(/\s+/g, ' ').split(' ')[0]
  return primeiro || null
}

/** Segments criados pelo CRM no Resend (o resto da conta, inclusive da outra marca, não é mexido). */
export const PREFIXO_SEGMENT = 'Prometheus · '

/**
 * O Resend recusa nome de Broadcast com mais de 70 caracteres (erro real da 1ª campanha, 30/11/2026:
 * "The `name` field must not have more than 70 characters"). O nome da campanha é cortado para o
 * nome inteiro caber, sem perder o padrão "Prometheus · <nome> · <8 hex>" (limpeza dos órfãos).
 */
export const LIMITE_NOME_NO_RESEND = 70

export function nomeDoSegment(nomeCampanha: string, campanhaId: string): string {
  const fim = ` · ${campanhaId.slice(0, 8)}`
  const nome = nomeCampanha.trim().replace(/\s+/g, ' ')
  // Conta como o Resend (unidades UTF-16: emoji vale 2) e corta sem partir um emoji ao meio.
  const cabe = LIMITE_NOME_NO_RESEND - PREFIXO_SEGMENT.length - fim.length
  let curto = nome
  if (nome.length > cabe) {
    curto = ''
    for (const letra of nome) {
      if (curto.length + letra.length > cabe - 1) break
      curto += letra
    }
    curto = `${curto.trimEnd()}…`
  }
  return `${PREFIXO_SEGMENT}${curto}${fim}`
}

/** Nome no padrão exato dos segments temporários do CRM ("Prometheus · <nome> · <8 hex>"). */
const PADRAO_SEGMENT_DO_CRM = /^Prometheus · .* · [0-9a-f]{8}$/

export function ehSegmentDoCrm(nome: string | null | undefined): boolean {
  return typeof nome === 'string' && PADRAO_SEGMENT_DO_CRM.test(nome)
}

/** Os 8 primeiros caracteres do id da campanha, guardados no fim do nome do segment. */
export function prefixoDoSegment(nome: string): string | null {
  return ehSegmentDoCrm(nome) ? nome.slice(-8) : null
}

export type SegmentDoResend = { id: string; name?: string | null; created_at?: string | null }

/**
 * Segments temporários do CRM que ficaram órfãos (a rodada caiu entre criar e anotar, campanha
 * apagada…) e podem ser apagados: nome no padrão do CRM, sem campanha que ainda vá cuidar dele
 * (`ligados` = resend_segment_id de campanhas com o segment ainda não apagado), sem campanha
 * "enviando" com o mesmo prefixo de id e criado há mais de `idadeMinimaMs` (data do Resend).
 * Segment fora do padrão (General, outra marca) NUNCA entra.
 */
export function segmentsOrfaos(
  segments: SegmentDoResend[],
  e: { ligados: Set<string>; prefixosVivos: Set<string>; agora: number; idadeMinimaMs: number },
): SegmentDoResend[] {
  return segments.filter((s) => {
    const prefixo = prefixoDoSegment(s.name ?? '')
    if (!prefixo || e.ligados.has(s.id) || e.prefixosVivos.has(prefixo)) return false
    const criado = dataDoResend(s.created_at)
    return criado !== null && e.agora - Date.parse(criado) > e.idadeMinimaMs
  })
}

/**
 * Avisar no sino que a campanha travou (ainda não saiu e o CRM vai tentar de novo)? Recusa que pede
 * alguém agir (validação, chave, domínio, cota…) → já; instabilidade (Resend fora do ar, limite de
 * pedidos por segundo) → só depois de ~30 min (6 tentativas). Falha que não vem do Resend (rede,
 * banco) também espera — e desiste antes, na 5ª: aí quem avisa é o "não saiu" do gatilho do banco.
 * O "uma vez só" fica com quem avisa (confere se já avisou desta tentativa de envio).
 * Lição do 1º envio real (30/11/2026): travou com a tela verde "Enviando" e ninguém soube.
 */
export function avisarQueTravou(tentativas: number, instabilidade: boolean): boolean {
  return instabilidade ? tentativas >= 6 : true
}

/** Texto que termina com pontuação (para emendar outra frase depois). */
export function comPonto(texto: string): string {
  const limpo = texto.trim()
  return /[.!?…:]$/.test(limpo) ? limpo : `${limpo}.`
}

/** Nome do Broadcast de uma campanha: o MESMO padrão dos segments ("Prometheus · <nome> · <8 hex>"). */
export function nomeDoBroadcast(nomeCampanha: string, campanhaId: string): string {
  return nomeDoSegment(nomeCampanha, campanhaId)
}

export type BroadcastDoResend = { id: string; name?: string | null; status?: string | null; created_at?: string | null }

/**
 * Rascunhos de Broadcast do CRM sem dono (a rodada caiu entre criar o rascunho e gravar o id):
 * estado "draft", nome no padrão do CRM, sem campanha ligada (`ligados` = resend_broadcast_id de
 * qualquer campanha) e criado há mais de `idadeMinimaMs`. Broadcast fora do padrão (outra marca,
 * criado no painel) ou que já saiu NUNCA entra.
 */
export function rascunhosOrfaos(
  broadcasts: BroadcastDoResend[],
  e: { ligados: Set<string>; agora: number; idadeMinimaMs: number },
): BroadcastDoResend[] {
  return broadcasts.filter((b) => {
    if ((b.status ?? '').toLowerCase() !== 'draft' || !ehSegmentDoCrm(b.name) || e.ligados.has(b.id)) return false
    const criado = dataDoResend(b.created_at)
    return criado !== null && e.agora - Date.parse(criado) > e.idadeMinimaMs
  })
}

export type ConferenciaDoSegment = 'ok' | 'incompleto' | 'vazio'

/**
 * O Broadcast (o novo ou o rascunho reenviado) só sai com o segment conferido NESTA rodada: tirar
 * os bloqueados não falhou e a conferência terminou ('ok'). Senão espera a próxima rodada — nunca
 * vai o /send com alguém bloqueado ainda no segment.
 */
export function segmentProntoParaEnviar(e: { falhouTirarBloqueado: boolean; conferencia: ConferenciaDoSegment }): boolean {
  return !e.falhouTirarBloqueado && e.conferencia === 'ok'
}

/** Data do Resend ("2026-12-01 19:32:22.980+00" ou ISO) → ISO; null se não der para ler. */
export function dataDoResend(valor: unknown): string | null {
  if (typeof valor !== 'string' || !valor.trim()) return null
  const texto = valor.trim()
  const direto = Date.parse(texto)
  if (Number.isFinite(direto)) return new Date(direto).toISOString()
  const ajustado = Date.parse(texto.replace(' ', 'T').replace(/([+-]\d{2})$/, '$1:00'))
  return Number.isFinite(ajustado) ? new Date(ajustado).toISOString() : null
}

// ---------------------------------------------------------------------------------------------
// Token do link de descadastro
// token = base64url(iv[12] | cifra | tag[16]) — AES-256-GCM do JSON {c, e, v:2}, com a chave
// derivada (HKDF-SHA256) da chave do Vault. O e-mail não aparece no link (nem em logs de acesso,
// nem para quem vê a URL) e qualquer bit mexido é recusado (tag do GCM).
// DETERMINÍSTICO: iv = HMAC-SHA256(chave do iv, texto claro)[0..12], com outra chave derivada.
// O mesmo cliente/e-mail dá sempre o mesmo token, então o corpo do e-mail de um item da fila é o
// mesmo em toda tentativa (a Idempotency-Key do Resend recusa a mesma chave com corpo diferente).
// IV repetido só acontece com o MESMO texto (mesma cifra): não vaza nada além de "é o mesmo link".
// Não vence: o link de descadastro precisa funcionar em qualquer e-mail antigo.
// ---------------------------------------------------------------------------------------------

export type DadosDescadastro = { clienteId: string | null; email: string }

const VERSAO_TOKEN = 2
const IV_BYTES = 12
const TAG_BYTES = 16

function derivarChave(chave: string, uso: string): Buffer {
  return Buffer.from(hkdfSync('sha256', Buffer.from(chave, 'utf8'), Buffer.from('prometheus-crm/email', 'utf8'), Buffer.from(uso, 'utf8'), 32))
}

/** Cria o token (cifrado e autenticado) do link de descadastro. Mesmos dados + mesma chave → mesmo token. */
export function assinarTokenDescadastro(dados: DadosDescadastro, chave: string): string {
  if (!chave) throw new Error('Chave do link de descadastro ausente.')
  const texto = Buffer.from(JSON.stringify({ c: dados.clienteId ?? null, e: dados.email.trim().toLowerCase(), v: VERSAO_TOKEN }), 'utf8')
  const iv = createHmac('sha256', derivarChave(chave, 'descadastro-v2-iv')).update(texto).digest().subarray(0, IV_BYTES)
  const cifra = createCipheriv('aes-256-gcm', derivarChave(chave, 'descadastro-v2'), iv, { authTagLength: TAG_BYTES })
  const cifrado = Buffer.concat([cifra.update(texto), cifra.final()])
  return Buffer.concat([iv, cifrado, cifra.getAuthTag()]).toString('base64url')
}

export type LinksDescadastro = { pagina: string; umClique: string }

/** Links de descadastro do transacional: página (/descadastro) e um clique (List-Unsubscribe, RFC 8058). */
export function montarLinksDescadastro(base: string, chave: string, dados: DadosDescadastro): LinksDescadastro {
  const t = encodeURIComponent(assinarTokenDescadastro(dados, chave))
  const raiz = base.replace(/\/+$/, '')
  return { pagina: `${raiz}/descadastro?t=${t}`, umClique: `${raiz}/api/email/descadastro?t=${t}` }
}

/**
 * Corpo do POST /emails de um transacional (teste e itens da fila). Determinístico: a mesma
 * entrada dá sempre o mesmo corpo — a re-tentativa de um item da fila manda exatamente o mesmo
 * pedido com a mesma Idempotency-Key. `html` recebe o link (página) de descadastro e devolve o
 * HTML pronto (no servidor: paraTransacional do layout).
 */
export function corpoDoTransacional(e: {
  base: string
  chave: string
  de: string
  para: string
  clienteId: string | null
  assunto: string
  responderPara?: string | null
  tags: Record<string, string>
  html: (linkDescadastro: string) => string
}) {
  const links = montarLinksDescadastro(e.base, e.chave, { clienteId: e.clienteId, email: e.para })
  return {
    from: e.de,
    to: [e.para],
    subject: e.assunto,
    html: e.html(links.pagina),
    ...(e.responderPara ? { reply_to: e.responderPara } : {}),
    headers: {
      'List-Unsubscribe': `<${links.umClique}>`,
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    },
    tags: Object.entries(e.tags).map(([name, value]) => ({ name, value })),
  }
}

/** Abre e confere o token. Inválido, adulterado ou de outra chave → null. */
export function verificarTokenDescadastro(token: string | null | undefined, chave: string | null | undefined): DadosDescadastro | null {
  if (!token || !chave || token.length > 2000) return null
  const limpo = token.trim()
  if (!/^[A-Za-z0-9_-]+$/.test(limpo)) return null
  const bruto = Buffer.from(limpo, 'base64url')
  if (bruto.length < IV_BYTES + TAG_BYTES + 2) return null

  let texto: string
  try {
    const decifra = createDecipheriv('aes-256-gcm', derivarChave(chave, 'descadastro-v2'), bruto.subarray(0, IV_BYTES), { authTagLength: TAG_BYTES })
    decifra.setAuthTag(bruto.subarray(bruto.length - TAG_BYTES))
    texto = Buffer.concat([decifra.update(bruto.subarray(IV_BYTES, bruto.length - TAG_BYTES)), decifra.final()]).toString('utf8')
  } catch {
    return null
  }

  let dados: { c?: unknown; e?: unknown; v?: unknown } | null
  try {
    dados = JSON.parse(texto)
  } catch {
    return null
  }
  if (!dados || typeof dados !== 'object' || dados.v !== VERSAO_TOKEN || !ehEmail(dados.e)) return null
  if (dados.c !== null && dados.c !== undefined && !ehUuid(dados.c)) return null
  return { clienteId: (dados.c as string | null | undefined) ?? null, email: (dados.e as string).toLowerCase() }
}

// ---------------------------------------------------------------------------------------------
// Assinaturas dos webhooks
// ---------------------------------------------------------------------------------------------

/** Tolerância do Svix: entrega com relógio a mais de 5 min do nosso é recusada (replay). */
export const TOLERANCIA_SVIX_S = 5 * 60

/**
 * Webhook do Resend (Svix): HMAC-SHA256 em base64 de `${svix-id}.${svix-timestamp}.${corpoCru}`,
 * com a chave = base64 do segredo depois de "whsec_". O cabeçalho svix-signature traz uma lista
 * separada por espaço de "v1,<assinatura>" (mais de uma quando o segredo foi trocado).
 */
export function assinaturaSvixValida(e: {
  id: string | null
  timestamp: string | null
  assinaturas: string | null
  corpo: string
  segredo: string | null | undefined
  /** Agora em ms (para teste). */
  agora?: number
}): boolean {
  if (!e.id || !e.timestamp || !e.assinaturas || !e.segredo) return false
  if (!/^\d{1,12}$/.test(e.timestamp)) return false
  const agoraS = Math.floor((e.agora ?? Date.now()) / 1000)
  if (Math.abs(agoraS - Number(e.timestamp)) > TOLERANCIA_SVIX_S) return false

  const chave = Buffer.from(e.segredo.startsWith('whsec_') ? e.segredo.slice(6) : e.segredo, 'base64')
  if (chave.length === 0) return false
  const esperada = createHmac('sha256', chave).update(`${e.id}.${e.timestamp}.${e.corpo}`, 'utf8').digest()

  for (const parte of e.assinaturas.trim().split(/\s+/)) {
    const virgula = parte.indexOf(',')
    if (virgula < 0 || parte.slice(0, virgula) !== 'v1') continue
    const recebida = Buffer.from(parte.slice(virgula + 1), 'base64')
    if (recebida.length === esperada.length && timingSafeEqual(recebida, esperada)) return true
  }
  return false
}

/**
 * Webhook da Shopify: X-Shopify-Hmac-Sha256 = base64 do HMAC-SHA256 do corpo cru. Para webhook
 * criado pelo app (webhookSubscriptionCreate) a chave é o Client secret do app; aceita uma lista
 * (Client secret, segredo guardado no Vault e o SHOPIFY_WEBHOOK_SECRET das notificações da loja).
 */
export function hmacShopifyValido(corpo: string, hmac: string | null | undefined, segredos: Array<string | null | undefined>): boolean {
  if (!hmac) return false
  const recebida = Buffer.from(hmac.trim(), 'base64')
  if (recebida.length === 0) return false
  for (const segredo of segredos) {
    if (!segredo) continue
    const esperada = createHmac('sha256', segredo).update(corpo, 'utf8').digest()
    if (recebida.length === esperada.length && timingSafeEqual(recebida, esperada)) return true
  }
  return false
}

// ---------------------------------------------------------------------------------------------
// Consentimento da Shopify (webhook customers_email_marketing_consent/update)
// Corpo: { customer_id, email_address, email_marketing_consent: { state, opt_in_level,
//          consent_updated_at, consent_collected_from } }
// ---------------------------------------------------------------------------------------------

export type ItemConsentimentoShopify = { shopify_customer_id: string; estado: string; atualizado_em: string | null }

export function lerConsentimentoDoWebhook(corpoCru: string): ItemConsentimentoShopify | null {
  // O id da Shopify passa de 2^53 em lojas antigas: lido do texto, não do número do JSON.
  const id = /"customer_id"\s*:\s*"?(\d{1,20})"?/.exec(corpoCru)?.[1]
  let dados: { email_marketing_consent?: { state?: unknown; consent_updated_at?: unknown } | null } | null
  try {
    dados = JSON.parse(corpoCru)
  } catch {
    return null
  }
  const consentimento = dados?.email_marketing_consent
  const estado = typeof consentimento?.state === 'string' ? consentimento.state.trim().toUpperCase() : ''
  if (!id || !/^[A-Z_]{3,30}$/.test(estado)) return null
  const quando = typeof consentimento?.consent_updated_at === 'string' ? Date.parse(consentimento.consent_updated_at) : NaN
  return { shopify_customer_id: id, estado, atualizado_em: Number.isFinite(quando) ? new Date(quando).toISOString() : null }
}

// ---------------------------------------------------------------------------------------------
// Eventos do webhook do Resend
// ---------------------------------------------------------------------------------------------

export type TipoEventoEmail = 'enviado' | 'entregue' | 'atrasado' | 'aberto' | 'clicado' | 'bounce' | 'spam' | 'descadastro' | 'falhou' | 'suprimido'

/** Eventos assinados no webhook do Resend (ligarWebhookResend). */
export const EVENTOS_DO_WEBHOOK = [
  'email.sent',
  'email.delivered',
  'email.delivery_delayed',
  'email.opened',
  'email.clicked',
  'email.bounced',
  'email.complained',
  'email.failed',
  'email.suppressed',
  'contact.updated',
] as const

export const TIPO_DO_EVENTO: Record<string, TipoEventoEmail> = {
  'email.sent': 'enviado',
  'email.delivered': 'entregue',
  'email.delivery_delayed': 'atrasado',
  'email.opened': 'aberto',
  'email.clicked': 'clicado',
  'email.bounced': 'bounce',
  'email.complained': 'spam',
  'email.failed': 'falhou',
  'email.suppressed': 'suprimido',
  // Descadastro pela página do Resend (Broadcast): o contato fica com unsubscribed = true.
  'contact.updated': 'descadastro',
}

/** O que vai para registrar_evento_email(p). */
export type EventoParaRegistrar = {
  evento_id: string
  tipo: TipoEventoEmail
  resend_email_id: string | null
  broadcast_id: string | null
  email: string | null
  link: string | null
  ocorrido_em: string | null
  bounce_tipo: string | null
  motivo: string | null
  tags: Record<string, string>
  payload: Record<string, unknown>
}

/**
 * `conferirBroadcast`: o e-mail não é do domínio do remetente nem tem tags do CRM, mas tem
 * broadcast_id — só vale se esse Broadcast for de uma campanha do CRM (quem chama confere no banco).
 */
export type LeituraDoEvento =
  | { registrar: true; evento: EventoParaRegistrar; contatoId: string | null; conferirBroadcast: boolean }
  | { registrar: false; motivo: string }

/** Tags que só o CRM põe nos envios (cliente_id sozinho não basta: é um nome comum). */
const TAGS_QUE_IDENTIFICAM = ['fila_id', 'rotina_id', 'campanha_id', 'teste'] as const

type Objeto = Record<string, unknown>
const objeto = (v: unknown): Objeto | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Objeto) : null)
const texto = (v: unknown, max = 300): string | null => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null)

/** Tags do Resend: objeto { nome: valor } (ou a lista antiga [{name, value}]). Só as do CRM, validadas. */
export function tagsDoCrm(bruto: unknown): Record<string, string> {
  const pares: Array<[string, unknown]> = Array.isArray(bruto)
    ? bruto.map((t) => [String(objeto(t)?.name ?? ''), objeto(t)?.value] as [string, unknown])
    : Object.entries(objeto(bruto) ?? {})
  const tags: Record<string, string> = {}
  for (const [nome, valor] of pares) {
    if ((nome === 'campanha_id' || nome === 'rotina_id' || nome === 'fila_id' || nome === 'cliente_id') && ehUuid(valor)) {
      tags[nome] = valor.toLowerCase()
    } else if (nome === 'teste' && (valor === 'true' || valor === true)) {
      tags.teste = 'true'
    }
  }
  return tags
}

/**
 * Traduz o corpo do webhook do Resend. A conta do Resend é dividida com outra marca: o e-mail é do
 * CRM se vier do domínio do EMAIL_REMETENTE (`dominioRemetente`), OU tiver tags do CRM
 * (fila_id/rotina_id/campanha_id/teste), OU tiver um broadcast_id (aí quem chama confere se o
 * Broadcast é de uma campanha do CRM). O resto é ignorado.
 * `contact.updated` só vale quando o contato se descadastrou (unsubscribed = true).
 */
export function lerEventoResend(corpo: unknown, eventoId: string, dominioRemetente: string | null): LeituraDoEvento {
  const raiz = objeto(corpo)
  const tipoResend = texto(raiz?.type, 60)
  const dados = objeto(raiz?.data)
  if (!raiz || !tipoResend || !dados) return { registrar: false, motivo: 'corpo sem type/data' }
  const tipo = TIPO_DO_EVENTO[tipoResend]
  if (!tipo) return { registrar: false, motivo: `evento ${tipoResend} não tratado` }

  const ocorrido = dataDoResend(raiz.created_at) ?? dataDoResend(dados.created_at)

  if (tipoResend === 'contact.updated') {
    if (dados.unsubscribed !== true) return { registrar: false, motivo: 'contato atualizado sem descadastro' }
    const email = texto(dados.email, 320)?.toLowerCase() ?? null
    if (!ehEmail(email)) return { registrar: false, motivo: 'contato sem e-mail' }
    const contatoId = texto(dados.id, 100)
    return {
      registrar: true,
      contatoId,
      conferirBroadcast: false,
      evento: {
        evento_id: eventoId,
        tipo,
        resend_email_id: null,
        broadcast_id: null,
        email,
        link: null,
        ocorrido_em: ocorrido,
        bounce_tipo: null,
        motivo: null,
        tags: {},
        payload: { type: tipoResend, contact_id: contatoId },
      },
    }
  }

  if (!dominioRemetente) return { registrar: false, motivo: 'EMAIL_REMETENTE não configurado' }
  const dominio = dominioDoEndereco(texto(dados.from, 400))
  const tags = tagsDoCrm(dados.tags)
  const doCrm = dominio === dominioRemetente.toLowerCase() || TAGS_QUE_IDENTIFICAM.some((t) => t in tags)
  const broadcastId = texto(dados.broadcast_id, 100)
  if (!doCrm && !broadcastId) return { registrar: false, motivo: 'e-mail de outro remetente' }

  const para = Array.isArray(dados.to) ? dados.to : typeof dados.to === 'string' ? [dados.to] : []
  const email = texto(para[0], 320)?.toLowerCase() ?? null
  const bounce = objeto(dados.bounce)
  const falha = objeto(dados.failed)
  const suprimido = objeto(dados.suppressed)
  const clique = objeto(dados.click)
  const emailId = texto(dados.email_id, 100)
  const link = texto(clique?.link, 2000)

  const motivo =
    tipo === 'falhou'
      ? texto(falha?.reason)
      : tipo === 'bounce'
        ? texto(bounce?.message)
        : tipo === 'suprimido'
          ? texto(suprimido?.message)
          : null

  // Só o essencial (sem HTML, IP nem navegador do cliente).
  const payload: Record<string, unknown> = { type: tipoResend, email_id: emailId }
  if (broadcastId) payload.broadcast_id = broadcastId
  if (texto(dados.subject, 200)) payload.subject = texto(dados.subject, 200)
  if (bounce) payload.bounce = { type: texto(bounce.type, 40), subType: texto(bounce.subType, 60) }
  if (falha) payload.failed = { reason: texto(falha.reason, 120) }
  if (suprimido) payload.suppressed = { type: texto(suprimido.type, 60) }
  if (link) payload.click = { link }

  return {
    registrar: true,
    contatoId: null,
    conferirBroadcast: !doCrm,
    evento: {
      evento_id: eventoId,
      tipo,
      resend_email_id: emailId,
      broadcast_id: broadcastId,
      email: ehEmail(email) ? email : null,
      link,
      ocorrido_em: ocorrido,
      bounce_tipo: texto(bounce?.type, 40),
      motivo,
      tags,
      payload,
    },
  }
}

// ---------------------------------------------------------------------------------------------
// Cota do Resend
// ---------------------------------------------------------------------------------------------

type Faixa = { used?: number | null; limit?: number | null; resets_at?: string | null } | null | undefined

/** Recorte de GET /usage guardado em email_config.uso. */
export type UsoResend = {
  emails?: { daily?: Faixa; monthly?: Faixa } | null
  contacts?: Faixa
  segments?: Faixa
  broadcasts?: Faixa
  domains?: Faixa
  rate_limit?: { limit?: number | null; duration?: string | null } | null
}

const numero = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)

/** Só o que interessa do GET /usage (o resto da resposta não vai para o banco). */
export function recortarUso(bruto: unknown): UsoResend {
  const r = objeto(bruto) ?? {}
  const faixa = (v: unknown): Faixa => {
    const f = objeto(v)
    if (!f) return null
    return { used: numero(f.used), limit: numero(f.limit), ...(typeof f.resets_at === 'string' ? { resets_at: f.resets_at } : {}) }
  }
  const emails = objeto(r.emails)
  const rate = objeto(r.rate_limit)
  return {
    emails: emails ? { daily: faixa(emails.daily), monthly: faixa(emails.monthly) } : null,
    contacts: faixa(r.contacts),
    segments: faixa(r.segments),
    broadcasts: faixa(r.broadcasts),
    domains: faixa(r.domains),
    rate_limit: rate ? { limit: numero(rate.limit), duration: typeof rate.duration === 'string' ? rate.duration : null } : null,
  }
}

const mesmoDiaUtc = (a: Date, b: Date) => a.toISOString().slice(0, 10) === b.toISOString().slice(0, 10)
const mesmoMesUtc = (a: Date, b: Date) => a.toISOString().slice(0, 7) === b.toISOString().slice(0, 7)

/** O maior dos valores conhecidos (null = nenhum conhecido). */
function maiorConhecido(...valores: Array<number | null | undefined>): number | null {
  const conhecidos = valores.filter((v): v is number => typeof v === 'number' && Number.isFinite(v))
  return conhecidos.length ? Math.max(...conhecidos) : null
}

/** Envios do CRM contados no banco (UTC): itens da fila que saíram pelo transacional + testes. */
export type UsoLocal = { dia: number; mes: number }

/** 00:00 UTC de hoje e do dia 1º do mês (a cota do Resend conta em UTC). */
export function inicioDoDiaUtc(agora: Date = new Date()): Date {
  return new Date(Date.UTC(agora.getUTCFullYear(), agora.getUTCMonth(), agora.getUTCDate()))
}
export function inicioDoMesUtc(agora: Date = new Date()): Date {
  return new Date(Date.UTC(agora.getUTCFullYear(), agora.getUTCMonth(), 1))
}

/**
 * Quantos e-mails TRANSACIONAIS (POST /emails) ainda dá para enviar agora.
 * limite = o menor entre o plano (GET /usage; null = sem limite) e o do CRM (email_config);
 * usados = o MAIOR entre o do Resend (só se foi lido hoje/neste mês, UTC) e o que o CRM contou no
 * banco (`locais`) — a conta é dividida com outra marca e o /usage pode atrasar ou falhar;
 * disponível = limite − usados − reserva dos testes (dia e mês) − enviados nesta rodada.
 * Sem nenhum dos dois (nem /usage nem a conta do banco) não dá para saber: 0 (nunca supõe zero usado).
 * Broadcast não conta aqui (conta contatos, não e-mails). A cota do dia zera 00:00 UTC.
 */
export function cotaDisponivel(e: {
  uso: UsoResend | null | undefined
  cotaDiaria: number
  cotaMensal: number
  reserva: number
  /** E-mail de teste pode usar a reserva. */
  usarReserva?: boolean
  enviadosAgora?: number
  lidoEm?: string | null
  /** Envios contados no banco (hoje e neste mês, UTC). */
  locais?: UsoLocal | null
  agora?: Date
}): number {
  const agora = e.agora ?? new Date()
  const lido = e.lidoEm ? new Date(e.lidoEm) : agora
  const dia = e.uso?.emails?.daily
  const mes = e.uso?.emails?.monthly
  const limiteDia = Math.min(numero(dia?.limit) ?? Infinity, e.cotaDiaria > 0 ? e.cotaDiaria : Infinity)
  const limiteMes = Math.min(numero(mes?.limit) ?? Infinity, e.cotaMensal > 0 ? e.cotaMensal : Infinity)
  const usadosDia = maiorConhecido(mesmoDiaUtc(lido, agora) ? numero(dia?.used) : null, e.locais?.dia)
  const usadosMes = maiorConhecido(mesmoMesUtc(lido, agora) ? numero(mes?.used) : null, e.locais?.mes)
  if (usadosDia === null || usadosMes === null) return 0
  const reserva = e.usarReserva ? 0 : Math.max(0, e.reserva)
  const livre = Math.min(limiteDia - usadosDia, limiteMes - usadosMes) - reserva - Math.max(0, e.enviadosAgora ?? 0)
  return Number.isFinite(livre) ? Math.max(0, Math.floor(livre)) : Number.MAX_SAFE_INTEGER
}

/** Próximo 00:05 UTC (21h05 em Brasília): a cota do dia do Resend zera à meia-noite UTC. */
export function proximaLiberacaoDaCota(agora: Date = new Date()): Date {
  const hoje = Date.UTC(agora.getUTCFullYear(), agora.getUTCMonth(), agora.getUTCDate(), 0, 5)
  return new Date(agora.getTime() < hoje ? hoje : Date.UTC(agora.getUTCFullYear(), agora.getUTCMonth(), agora.getUTCDate() + 1, 0, 5))
}

/** Dia 1º do próximo mês, 00:05 UTC (cota do mês). */
export function proximaLiberacaoDoMes(agora: Date = new Date()): Date {
  return new Date(Date.UTC(agora.getUTCFullYear(), agora.getUTCMonth() + 1, 1, 0, 5))
}

/** Vagas de segment (o plano grátis tem 3 e 1 já é o "General" da conta). */
export function segmentsLivres(uso: UsoResend | null | undefined, limiteCrm: number, usadosConhecidos?: number | null): number {
  const limite = Math.min(numero(uso?.segments?.limit) ?? Infinity, limiteCrm > 0 ? limiteCrm : Infinity)
  const usados = usadosConhecidos ?? numero(uso?.segments?.used) ?? 0
  const livre = limite - usados
  return Number.isFinite(livre) ? Math.max(0, livre) : Number.MAX_SAFE_INTEGER
}

/**
 * Cabe mais `novos` contatos no plano? (O Resend recusa o Broadcast acima do limite de contatos.)
 * usados = o MAIOR entre o do Resend (/usage) e os contatos que o CRM tem anotados (`locais`);
 * sem nenhum dos dois, não cabe (nunca supõe zero).
 */
export function cabemContatos(
  uso: UsoResend | null | undefined,
  limiteCrm: number,
  novos: number,
  locais: number | null,
): { cabe: boolean; usados: number | null; limite: number } {
  const limite = Math.min(numero(uso?.contacts?.limit) ?? Infinity, limiteCrm > 0 ? limiteCrm : Infinity)
  const usados = maiorConhecido(numero(uso?.contacts?.used), locais)
  const limiteFinito = Number.isFinite(limite) ? limite : Number.MAX_SAFE_INTEGER
  if (usados === null) return { cabe: false, usados: null, limite: limiteFinito }
  return { cabe: usados + Math.max(0, novos) <= limite, usados, limite: limiteFinito }
}

// ---------------------------------------------------------------------------------------------
// Erros da API do Resend → português
// Corpo do erro: { statusCode, name, message }. Docs: https://resend.com/docs/api-reference/errors
// ---------------------------------------------------------------------------------------------

export type TipoErroResend =
  | 'chave'
  | 'permissao'
  | 'cota_diaria'
  | 'cota_mensal'
  | 'limite'
  | 'contatos'
  | 'dominio'
  | 'conflito'
  | 'validacao'
  | 'nao_encontrado'
  | 'fora_do_ar'

export function classificarErroResend(status: number, codigo: string | null | undefined, mensagem: string | null | undefined): { tipo: TipoErroResend; mensagem: string } {
  const nome = (codigo ?? '').toLowerCase()
  // O texto do Resend pode trazer o e-mail do cliente: nunca vai inteiro para a mensagem.
  const msg = mascararEmailsNoTexto((mensagem ?? '').trim())
  const baixo = (mensagem ?? '').trim().toLowerCase()

  if (nome === 'daily_quota_exceeded') {
    return { tipo: 'cota_diaria', mensagem: 'A cota de hoje do Resend acabou. Ela volta às 21h (horário de Brasília).' }
  }
  if (nome === 'monthly_quota_exceeded') {
    return { tipo: 'cota_mensal', mensagem: 'A cota do mês do Resend acabou. Ela volta no dia 1º (ou mude de plano no Resend).' }
  }
  if (status === 429) {
    return { tipo: 'limite', mensagem: 'O Resend pediu para ir mais devagar (muitas chamadas seguidas).' }
  }
  if (nome === 'restricted_api_key' && baixo.includes('only send')) {
    return { tipo: 'permissao', mensagem: 'A chave do Resend só pode enviar e-mails. Gere uma chave com "Full access" no Resend e cole de novo em Configurações › E-mail.' }
  }
  if (nome === 'suspended_api_key') {
    return { tipo: 'chave', mensagem: 'A chave do Resend foi suspensa. Fale com o suporte do Resend ou gere outra chave.' }
  }
  if (status === 401 || nome === 'missing_api_key' || nome === 'invalid_api_key' || nome === 'restricted_api_key' || baixo.includes('api key is invalid')) {
    return { tipo: 'chave', mensagem: 'O Resend não aceitou a chave da API. Gere outra (Full access) e cole de novo em Configurações › E-mail.' }
  }
  if (nome === 'invalid_permission') {
    return { tipo: 'permissao', mensagem: 'A chave do Resend não tem permissão para isso. Use uma chave "Full access".' }
  }
  if (baixo.includes('contacts quota') || (baixo.includes('contact') && baixo.includes('quota'))) {
    return { tipo: 'contatos', mensagem: 'O Resend chegou ao limite de contatos do plano. Remova contatos no Resend ou mude de plano.' }
  }
  if (nome === 'invalid_from_address' || (baixo.includes('domain') && baixo.includes('not verified')) || baixo.includes('only send testing emails')) {
    return { tipo: 'dominio', mensagem: 'O domínio do remetente não está verificado no Resend. Confira o domínio em resend.com/domains e o EMAIL_REMETENTE.' }
  }
  if (status === 404 || nome === 'not_found') {
    return { tipo: 'nao_encontrado', mensagem: 'O Resend não achou o item pedido (pode ter sido apagado no painel).' }
  }
  if (status === 409) {
    return { tipo: 'conflito', mensagem: `O Resend recusou por conflito${msg ? `: ${msg.slice(0, 200)}` : '.'}` }
  }
  if (status >= 500 || status === 0) {
    return { tipo: 'fora_do_ar', mensagem: `O Resend está fora do ar ou instável${status ? ` (HTTP ${status})` : ''}. A rotina tenta de novo sozinha.` }
  }
  if (status === 403) {
    return { tipo: 'permissao', mensagem: `O Resend recusou o pedido${msg ? `: ${msg.slice(0, 200)}` : '.'}` }
  }
  return { tipo: 'validacao', mensagem: `O Resend recusou o pedido${msg ? `: ${msg.slice(0, 200)}` : '.'}` }
}

/**
 * 409 da Idempotency-Key no POST /emails: a mesma chave já foi usada com outro corpo
 * (invalid_idempotent_request) ou o pedido original ainda está em andamento
 * (concurrent_idempotent_requests). Nos dois casos o e-mail provavelmente já saiu com esta chave:
 * o item da fila vira 'enviado' (nunca 'falhou', e nunca é mandado de novo com outra chave).
 */
export function jaSaiuPelaIdempotencia(codigo: string | null | undefined): boolean {
  return codigo === 'invalid_idempotent_request' || codigo === 'concurrent_idempotent_requests'
}

/** Criar contato que já existe (o upsert não é documentado): conflito ou "already exists". */
export function contatoJaExiste(status: number, mensagem: string | null | undefined): boolean {
  return status === 409 || /already (exists|been taken|in use)|duplicate|exists/i.test(mensagem ?? '')
}

/** Espera antes de repetir depois de um 429 (retry-after / ratelimit-reset, em segundos), até 10 s. */
export function esperaDoLimite(cabecalhos: { retryAfter?: string | null; reset?: string | null }, tentativa: number): number {
  const segundos = [cabecalhos.retryAfter, cabecalhos.reset].map((v) => Number(v)).find((v) => Number.isFinite(v) && v > 0)
  const ms = segundos ? segundos * 1000 : 1000 * 2 ** Math.max(0, tentativa)
  return Math.min(Math.max(ms, 250), 10_000)
}

// ---------------------------------------------------------------------------------------------
// Fila das rotinas: tentativa incerta e travas relidas no meio da rodada
// ---------------------------------------------------------------------------------------------

/** A Idempotency-Key do Resend vale 24 h; com folga, o CRM só repete a mesma chave até 23 h depois. */
export const PRAZO_DA_IDEMPOTENCIA_MS = 23 * 3600_000

/**
 * Item da fila que volta com `primeira_tentativa_em` preenchida = uma tentativa anterior pode ter
 * saído (timeout, 5xx, anotação que falhou, queda no meio). Até 23 h depois, repetir com a MESMA
 * chave é seguro (o Resend devolve o e-mail que já saiu); depois disso a chave pode ter vencido e um
 * novo POST mandaria outro e-mail → não reenvia. Data que não dá para ler conta como vencida.
 */
export function tentativaIncertaVencida(primeiraTentativaEm: string | null | undefined, agora: number = Date.now()): boolean {
  if (!primeiraTentativaEm) return false
  const desde = Date.parse(primeiraTentativaEm)
  return !Number.isFinite(desde) || agora - desde > PRAZO_DA_IDEMPOTENCIA_MS
}

/** Chave geral e modo de teste num instante (email_config). */
export type TravasDaFila = { automacoes: boolean; automacoesEm: string | null; modoTeste: boolean; modoTesteEm: string | null; emailsTeste: Set<string> }

/**
 * Os automáticos desta leitura não saem mais: a chave geral está desligada agora, ou a chave ou o
 * modo de teste mudaram desde a leitura do banco (o banco trata o que entrou antes da mudança como
 * "evento antigo"; a próxima leitura decide de novo).
 */
export function automaticosTravados(base: TravasDaFila, agora: TravasDaFila): boolean {
  return !agora.automacoes || agora.automacoesEm !== base.automacoesEm || agora.modoTeste !== base.modoTeste || agora.modoTesteEm !== base.modoTesteEm
}

/** Pelas travas de agora: o item sai ou tem a reserva solta? Com o teste ligado, só e-mails de teste (manuais também). */
export function destinoPelasTravas(item: { manual: boolean; email: string }, base: TravasDaFila, agora: TravasDaFila): 'enviar' | 'soltar' {
  if (!item.manual && automaticosTravados(base, agora)) return 'soltar'
  if (agora.modoTeste && !agora.emailsTeste.has(item.email.trim().toLowerCase())) return 'soltar'
  return 'enviar'
}
