import 'server-only'

import { urlDoSite } from '@/lib/url'

import type { ClienteAdmin } from '../servico'
import { garantirChaveDescadastro, lerCredenciais } from './credenciais'
import { montarLinksDescadastro, verificarTokenDescadastro, type DadosDescadastro } from './regras'

/**
 * Link de descadastro dos e-mails TRANSACIONAIS (teste e rotinas). No Broadcast quem cuida é o
 * Resend ({{{RESEND_UNSUBSCRIBE_URL}}}); no transacional o CRM põe o próprio link, assinado:
 *   • página:     /descadastro?t=TOKEN      (o cliente confirma com um botão; o GET não descadastra);
 *   • um clique:  /api/email/descadastro?t=TOKEN  (cabeçalho List-Unsubscribe, RFC 8058, POST).
 * O token leva cliente + e-mail CIFRADOS e autenticados (AES-256-GCM, chave derivada da chave do
 * Vault email_token_descadastro): o e-mail não aparece no link e quem tem o link só consegue
 * descadastrar aquele e-mail (token mexido ou inventado é recusado). O token é determinístico (o
 * mesmo cliente/e-mail dá o mesmo link): o corpo de um item da fila não muda entre tentativas.
 * Os links em si são montados em regras.ts (montarLinksDescadastro, testado em `npm run test:email`).
 */

/** Link (página) de descadastro de um cliente/e-mail. */
export async function linkDescadastro(admin: ClienteAdmin, dados: { clienteId: string | null; email: string }): Promise<string> {
  const chave = await garantirChaveDescadastro(admin, (await lerCredenciais(admin)).tokenDescadastro)
  return montarLinksDescadastro(await urlDoSite(), chave, dados).pagina
}

/** Confere um token recebido (página/rota pública). Sem chave guardada ou token inválido → null. */
export async function lerTokenDescadastro(admin: ClienteAdmin, token: string | null | undefined): Promise<DadosDescadastro | null> {
  if (!token) return null
  const { tokenDescadastro } = await lerCredenciais(admin)
  return verificarTokenDescadastro(token, tokenDescadastro)
}

/**
 * Descadastra o e-mail do token (descadastrar_email, origem 'link'). Todos os cadastros com o
 * mesmo e-mail saem juntos (regra do banco). Devolve false se o token for inválido; erro do
 * banco sobe como exceção.
 */
export async function descadastrarPeloToken(admin: ClienteAdmin, token: string | null | undefined): Promise<boolean> {
  const dados = await lerTokenDescadastro(admin, token)
  if (!dados) return false
  const { error } = await admin.rpc('descadastrar_email', {
    p_cliente_id: dados.clienteId as string,
    p_email: dados.email,
    p_origem: 'link',
  })
  if (error) throw new Error(`descadastrar_email: ${error.message}`)
  return true
}
