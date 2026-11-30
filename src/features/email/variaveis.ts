/**
 * Variáveis dos layouts de e-mail — UMA sintaxe só no editor, convertida na hora do envio:
 *   • Broadcast (campanha): o Resend troca por contato → {{{contact.first_name|amigo}}} e
 *     {{{RESEND_UNSUBSCRIBE_URL}}} (página de descadastro do próprio Resend).
 *   • Transacional (teste e rotinas): o CRM troca os valores e põe o link de descadastro próprio
 *     (assinado), porque a variável do Resend só funciona em Broadcast.
 * Docs: https://resend.com/docs/dashboard/broadcasts/editor
 *
 * Arquivo puro (sem 'server-only'): o editor usa as mesmas funções para salvar e para a prévia.
 */

export const VARIAVEIS = {
  primeiroNome: '{{primeiro_nome}}',
  linkDescadastro: '{{link_descadastro}}',
  rodapeEmpresa: '{{rodape_empresa}}',
} as const

export type Variavel = (typeof VARIAVEIS)[keyof typeof VARIAVEIS]

/** Quando o cliente não tem nome no cadastro. */
export const NOME_PADRAO = 'amigo'

export const ROTULO_VARIAVEL: Record<Variavel, string> = {
  '{{primeiro_nome}}': 'Primeiro nome (ou "amigo")',
  '{{link_descadastro}}': 'Link para não receber mais',
  '{{rodape_empresa}}': 'Razão social e endereço (Configurações › E-mail)',
}

/**
 * O editor às vezes guarda a variável codificada dentro de links (href="%7B%7Blink_descadastro%7D%7D")
 * ou com espaços ({{ primeiro_nome }}). Antes de salvar, tudo volta para a forma única.
 */
export function normalizarVariaveis(html: string): string {
  return html.replace(/(?:\{\{|%7B%7B)\s*(primeiro_nome|link_descadastro|rodape_empresa)\s*(?:\}\}|%7D%7D)/gi, (_, nome: string) => `{{${nome.toLowerCase()}}}`)
}

/** O layout tem o link de descadastro? Sem ele o envio é bloqueado (aqui e no banco). */
export function temLinkDescadastro(html: string | null | undefined): boolean {
  return Boolean(html && normalizarVariaveis(html).includes(VARIAVEIS.linkDescadastro))
}

/**
 * Imagem embutida no HTML (data:image — a imagem de exemplo dos blocos ou uma colada no editor),
 * em <img src>, no atributo background ou em CSS url(): o Gmail não mostra, chega quebrada.
 */
export function temImagemEmbutida(html: string | null | undefined): boolean {
  return Boolean(html && /(?<![\w-])(?:src|background)\s*=\s*["']?\s*data:image\/|url\(\s*["']?\s*data:image\//i.test(html))
}

/** Aviso único (layout, campanha e rotina) para a imagem embutida. */
export const AVISO_IMAGEM_EMBUTIDA =
  'O layout tem imagem que não aparece no e-mail (a imagem de exemplo ou uma imagem colada): no Gmail ela chega quebrada. Abra o layout em E-mail › Layouts, clique duas vezes na imagem e envie a imagem de verdade.'

export function escaparHtml(texto: string): string {
  return texto.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')
}

/** Zero-width non-joiner: invisível, não quebra linha e não junta com o caractere seguinte. */
const ZWNJ = '\u200C'

/**
 * Rodapé da empresa em HTML (quebras de linha viram <br>). O Gmail transforma CNPJ, número e CEP
 * (e o endereço que começa por eles) em link azul, ilegível no fundo verde: um &zwnj; invisível
 * depois de cada dígito desfaz o reconhecimento. Só nos dígitos (o mínimo) e nunca dentro de
 * e-mail ou site, que continuam clicáveis e copiáveis. Entra ANTES de escapar (o escape gera
 * entidades com dígitos, como &#39;).
 */
function rodapeHtml(rodape: string | null | undefined): string {
  const texto = (rodape ?? '')
    .trim()
    .normalize('NFC')
    .split(/(\s+)/)
    .map((parte) => (/@|:\/\/|\bwww\./i.test(parte) ? parte : parte.replace(/\d/g, `$&${ZWNJ}`)))
    .join('')
  return escaparHtml(texto).replace(/\r?\n/g, '<br>')
}

/**
 * Texto de prévia (o que aparece depois do assunto na caixa de entrada): um bloco escondido logo
 * no começo do <body>. Funciona igual no Broadcast e no transacional.
 */
export function injetarPreview(html: string, preview: string | null | undefined): string {
  const texto = (preview ?? '').trim()
  if (!texto) return html
  const bloco =
    `<div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all;font-size:1px;line-height:1px;color:transparent">` +
    `${escaparHtml(texto)}${'&#847;&zwnj;&nbsp;'.repeat(40)}</div>`
  return /<body[^>]*>/i.test(html) ? html.replace(/<body[^>]*>/i, (m) => `${m}${bloco}`) : `${bloco}${html}`
}

/** HTML para o Broadcast: o Resend põe o nome e o link de descadastro de cada contato. */
export function paraBroadcast(html: string, opcoes: { rodapeEmpresa: string | null | undefined; preview?: string | null }): string {
  const pronto = normalizarVariaveis(html)
    .replaceAll(VARIAVEIS.primeiroNome, `{{{contact.first_name|${NOME_PADRAO}}}}`)
    .replaceAll(VARIAVEIS.linkDescadastro, '{{{RESEND_UNSUBSCRIBE_URL}}}')
    .replaceAll(VARIAVEIS.rodapeEmpresa, rodapeHtml(opcoes.rodapeEmpresa))
  return injetarPreview(pronto, opcoes.preview)
}

/** HTML para o transacional: o CRM troca os valores (o nome vem escapado). */
export function paraTransacional(
  html: string,
  valores: { primeiroNome: string | null | undefined; linkDescadastro: string; rodapeEmpresa: string | null | undefined; preview?: string | null },
): string {
  const nome = escaparHtml((valores.primeiroNome ?? '').trim() || NOME_PADRAO)
  const pronto = normalizarVariaveis(html)
    .replaceAll(VARIAVEIS.primeiroNome, nome)
    .replaceAll(VARIAVEIS.linkDescadastro, escaparHtml(valores.linkDescadastro))
    .replaceAll(VARIAVEIS.rodapeEmpresa, rodapeHtml(valores.rodapeEmpresa))
  return injetarPreview(pronto, valores.preview)
}

/** Prévia na tela (sem enviar): nome de exemplo e link de descadastro desativado. */
export function paraPrevia(html: string, rodapeEmpresa?: string | null, primeiroNome = 'Maria'): string {
  return paraTransacional(html, { primeiroNome, linkDescadastro: '#descadastro', rodapeEmpresa: rodapeEmpresa ?? '[Razão social · CNPJ · endereço]' })
}
