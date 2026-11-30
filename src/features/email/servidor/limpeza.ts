import 'server-only'

import type { Contexto } from './credenciais'
import { ehSegmentDoCrm } from './regras'
import { ehErroResend, listarTudo, mensagemDoErro, resumoDoErro } from './resend'

/**
 * Limpeza dos contatos no Resend: quem não pode mais receber (descadastro, recusa, bounce, spam,
 * anonimização, e-mail trocado) sai do Resend para liberar a cota de contatos
 * (contatos_resend_para_remover também limpa os eventos de clientes anonimizados — LGPD).
 *
 * A conta do Resend é dividida com outra marca e os contatos são GLOBAIS (um por e-mail):
 *   • só é APAGADO o contato que o CRM criou (criado_pelo_crm) e que não está em nenhum segment
 *     fora do CRM (nome fora do padrão exato "Prometheus · <nome> · <8 hex>", ehSegmentDoCrm);
 *   • nos outros casos o CRM só esquece o vínculo (contato_resend_removido_email).
 * Conta como removido só o que foi apagado de fato.
 */

const POR_RODADA = 50

export async function removerContatos(ctx: Contexto, semTempo: () => boolean, erros: string[]): Promise<number> {
  const { data, error } = await ctx.admin.rpc('contatos_resend_para_remover', { p_limite: POR_RODADA })
  if (error) throw new Error(`contatos_resend_para_remover: ${error.message}`)
  let removidos = 0
  for (const c of data ?? []) {
    if (semTempo()) break
    let apagado = false
    if (c.criado_pelo_crm) {
      const contato = encodeURIComponent(c.resend_contato_id || c.resend_email)
      try {
        const segments = await listarTudo<{ id: string; name?: string | null }>(ctx.resend, `/contacts/${contato}/segments`, 500)
        const deOutraLista = segments.some((s) => !ehSegmentDoCrm(s.name))
        if (!deOutraLista) {
          await ctx.resend.delete(`/contacts/${contato}`)
          apagado = true
        }
      } catch (e) {
        if (!ehErroResend(e, 'nao_encontrado')) {
          console.error('[email] remover contato', resumoDoErro(e))
          if (ehErroResend(e, 'chave', 'permissao')) {
            erros.push(`Limpeza de contatos: ${mensagemDoErro(e)}`)
            break
          }
          continue // tenta de novo na próxima rodada
        }
        // Já não existia no Resend: só esquece o vínculo.
      }
    }
    const { error: erroAnotar } = await ctx.admin.rpc('contato_resend_removido_email', { p_cliente_id: c.cliente_id })
    if (erroAnotar) throw new Error(`contato_resend_removido_email: ${erroAnotar.message}`)
    if (apagado) removidos++
  }
  return removidos
}
