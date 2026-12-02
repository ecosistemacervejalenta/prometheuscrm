import 'server-only'

import { randomUUID } from 'node:crypto'

import { urlDoSite } from '@/lib/url'

import { esquemaTesteEmail } from '../schema'
import type { ClienteAdmin, Resultado } from '../servico'
import { paraTransacional } from '../variaveis'
import { carregarUso } from './conexao'
import { montarContexto, type Contexto } from './credenciais'
import { corpoDoTransacional, cotaDisponivel, mascararEmail, mascararEmailsNoTexto, primeiroNome } from './regras'
import { ErroResend, mensagemDoErro, resumoDoErro } from './resend'

/**
 * E-mail TRANSACIONAL (POST /emails): o teste e os itens das rotinas. Conta na cota de e-mails
 * do Resend (grátis: 100/dia). O CRM troca as variáveis e põe o link de descadastro próprio,
 * mais os cabeçalhos List-Unsubscribe (um clique, RFC 8058).
 * Docs: https://resend.com/docs/api-reference/emails/send-email
 */

export type EnvioTransacional = {
  para: string
  assunto: string
  /** HTML do layout com as variáveis {{...}}. */
  html: string
  preview?: string | null
  clienteId: string | null
  primeiroNome: string | null
  tags: Record<string, string>
  /**
   * Idempotency-Key (vale 24 h no Resend): a mesma chave nunca gera dois e-mails. O corpo é
   * determinístico (corpoDoTransacional + token determinístico): a re-tentativa manda o mesmo pedido.
   */
  idempotencia?: string
  /** Recebe o HTML final (com o rodapé e o link de descadastro), para quem quer guardar o e-mail como saiu. */
  aoMontar?: (html: string) => void
}

/** Envia um e-mail transacional. Devolve o id do e-mail no Resend. Erros sobem como ErroResend. */
export async function enviarTransacional(ctx: Contexto, envio: EnvioTransacional): Promise<string> {
  const corpo = corpoDoTransacional({
    base: ctx.base,
    chave: ctx.chaveDescadastro,
    de: ctx.remetente.completo,
    para: envio.para,
    clienteId: envio.clienteId,
    assunto: envio.assunto,
    responderPara: ctx.config.responder_para,
    tags: envio.tags,
    html: (linkDescadastro) =>
      paraTransacional(envio.html, { primeiroNome: envio.primeiroNome, linkDescadastro, rodapeEmpresa: ctx.config.rodape_empresa, preview: envio.preview }),
  })
  envio.aoMontar?.(corpo.html)
  const resposta = await ctx.resend.post<{ id?: string }>('/emails', corpo, { idempotencia: envio.idempotencia })
  if (!resposta.id) throw new ErroResend('O Resend não devolveu o id do e-mail.', 'fora_do_ar', 200, null, '')
  return resposta.id
}

/**
 * E-mail de teste para um endereço digitado. Assunto com "[Teste] ", nome do cliente daquele
 * e-mail (se for cliente) ou "amigo", link de descadastro real e a tag teste=true (o evento não
 * mexe em nenhum cliente). Pode usar a reserva de testes da cota do dia.
 */
export async function enviarTesteEmail(
  admin: ClienteAdmin,
  dados: { para: string; assunto: string; previewTexto?: string | null; html: string; campanhaId?: string | null; rotinaId?: string | null },
): Promise<Resultado> {
  const email = esquemaTesteEmail.safeParse({ para: dados.para })
  if (!email.success) return { ok: false, mensagem: 'Digite um e-mail válido para o teste.' }
  const para = email.data.para
  if (!dados.html?.trim()) return { ok: false, mensagem: 'Escolha o layout antes de enviar o teste.' }
  if (!dados.assunto?.trim()) return { ok: false, mensagem: 'Escreva o assunto antes de enviar o teste.' }

  try {
    const preparo = await montarContexto(admin, { base: await urlDoSite() })
    if (!preparo.ok) return { ok: false, mensagem: preparo.mensagem }
    const ctx = preparo.ctx

    // Cota do dia: lê agora (o teste pode usar a reserva). Sem /usage, vale a conta do banco.
    await carregarUso(ctx, 'teste')
    const livre = cotaDisponivel({
      uso: ctx.uso,
      lidoEm: ctx.usoLidoEm,
      locais: ctx.usoLocal,
      cotaDiaria: ctx.config.cota_diaria,
      cotaMensal: ctx.config.cota_mensal,
      reserva: ctx.config.reserva_testes,
      usarReserva: true,
    })
    if (livre <= 0) return { ok: false, mensagem: 'A cota de e-mails de hoje do Resend acabou. Ela volta às 21h (horário de Brasília).' }

    const { data: cliente } = await admin
      .from('clientes')
      .select('id, nome')
      .eq('email', para)
      .is('anonimizado_em', null)
      .order('criado_em', { ascending: false })
      .limit(1)
      .maybeSingle()

    const tags: Record<string, string> = { teste: 'true' }
    if (dados.campanhaId) tags.campanha_id = dados.campanhaId
    if (dados.rotinaId) tags.rotina_id = dados.rotinaId

    await enviarTransacional(ctx, {
      para,
      // Sem "[Teste] [Teste]" quando o próprio assunto já começa assim.
      assunto: (/^\[teste\]/i.test(dados.assunto.trim()) ? dados.assunto.trim() : `[Teste] ${dados.assunto.trim()}`).slice(0, 250),
      html: dados.html,
      preview: dados.previewTexto,
      clienteId: cliente?.id ?? null,
      primeiroNome: primeiroNome(cliente?.nome),
      tags,
      idempotencia: `teste-${randomUUID()}`,
    })

    if (dados.campanhaId) {
      const { error } = await admin
        .from('email_campanhas')
        .update({ teste_enviado_em: new Date().toISOString(), teste_enviado_para: para })
        .eq('id', dados.campanhaId)
      if (error) console.error('[email] anotar teste na campanha', mascararEmailsNoTexto(error.message))
    }
    return { ok: true, mensagem: `Teste enviado para ${para}. Confira a caixa de entrada (e o spam).` }
  } catch (e) {
    console.error('[email] teste para', mascararEmail(para), resumoDoErro(e))
    return { ok: false, mensagem: mensagemDoErro(e, 'Não foi possível enviar o teste. Tente de novo em instantes.') }
  }
}
