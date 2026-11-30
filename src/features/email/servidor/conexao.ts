import 'server-only'

import type { Json } from '@/types/database.types'

import type { ClienteAdmin, Resultado } from '../servico'
import {
  garantirChaveDescadastro,
  guardarSegredo,
  lerConfig,
  lerCredenciais,
  remetenteDoEmail,
  SEM_CHAVE,
  SEM_REMETENTE,
  type Contexto,
} from './credenciais'
import { EVENTOS_DO_WEBHOOK, inicioDoDiaUtc, inicioDoMesUtc, mascararEmailsNoTexto, recortarUso, type UsoLocal, type UsoResend } from './regras'
import { clienteResend, ehErroResend, ErroResend, listarTudo, mensagemDoErro, resumoDoErro, type ClienteResend } from './resend'

/**
 * Conexão com o Resend: conferir a chave e o domínio, ler o uso (cota) e ligar o webhook.
 * Tudo grava o resultado em email_config para a tela de Configurações › E-mail mostrar.
 */

type Dominio = { id: string; name: string; status: string }
type Webhook = { id: string; endpoint?: string | null; status?: string | null; signing_secret?: string | null }

const ROTULO_STATUS_DOMINIO: Record<string, string> = {
  not_started: 'a verificação ainda não começou',
  pending: 'a verificação está em andamento',
  failed: 'a verificação falhou',
  temporary_failure: 'a verificação falhou por instabilidade do DNS',
  partially_verified: 'o domínio está verificado só em parte',
}

/** GET /usage → email_config.uso (só o recorte que interessa). */
export async function lerUsoResend(admin: ClienteAdmin, resend: ClienteResend): Promise<{ uso: UsoResend; lidoEm: string }> {
  const uso = recortarUso(await resend.get('/usage'))
  const lidoEm = new Date().toISOString()
  const { error } = await admin.from('email_config').update({ uso: uso as unknown as Json, uso_lido_em: lidoEm }).eq('id', 1)
  if (error) console.error('[email] gravar uso', mascararEmailsNoTexto(error.message))
  return { uso, lidoEm }
}

/**
 * Envios do CRM hoje e neste mês (UTC), contados no banco: itens da fila que saíram pelo
 * transacional (sem campanha) + e-mails de teste registrados pelo webhook. A cota usa o MAIOR entre
 * isto e o /usage do Resend (que pode atrasar, falhar ou vir vazio).
 */
export async function lerUsoLocal(admin: ClienteAdmin, agora: Date = new Date()): Promise<UsoLocal> {
  const contar = async (desde: string) => {
    const [fila, testes] = await Promise.all([
      admin.from('email_rotina_fila').select('id', { count: 'exact', head: true }).eq('status', 'enviado').is('campanha_id', null).gte('enviado_em', desde),
      admin.from('email_eventos').select('id', { count: 'exact', head: true }).eq('teste', true).eq('tipo', 'enviado').gte('ocorrido_em', desde),
    ])
    if (fila.error || testes.error) throw new Error(`envios do dia: ${(fila.error ?? testes.error)?.message}`)
    return (fila.count ?? 0) + (testes.count ?? 0)
  }
  const [dia, mes] = await Promise.all([contar(inicioDoDiaUtc(agora).toISOString()), contar(inicioDoMesUtc(agora).toISOString())])
  return { dia, mes }
}

/**
 * Antes de enviar: lê o uso no Resend (GET /usage) e conta os envios do CRM no banco. Cada um
 * pode falhar sozinho (fica o que já se sabia); devolve os problemas para o resumo.
 */
export async function carregarUso(ctx: Contexto, onde: string): Promise<string[]> {
  const problemas: string[] = []
  try {
    const lido = await lerUsoResend(ctx.admin, ctx.resend)
    ctx.uso = lido.uso
    ctx.usoLidoEm = lido.lidoEm
  } catch (e) {
    console.error(`[email] uso do Resend (${onde})`, resumoDoErro(e))
    problemas.push(`Uso do Resend: ${mensagemDoErro(e)}`)
  }
  try {
    ctx.usoLocal = await lerUsoLocal(ctx.admin)
  } catch (e) {
    console.error(`[email] envios contados no banco (${onde})`, resumoDoErro(e))
    problemas.push(`Envios do dia no banco: ${mensagemDoErro(e)}`)
  }
  return problemas
}

/** Erro que muda o estado da conexão (chave inválida, sem permissão, domínio). O resto é passageiro. */
const ehErroDaConexao = (e: unknown) => ehErroResend(e, 'chave', 'permissao', 'dominio')

/**
 * Confere a chave (domínios e uso) e grava resend_verificado_em, dominio e uso — ou resend_erro.
 * Só chave ausente/inválida, sem permissão, remetente/domínio ausente ou não verificado derrubam
 * resend_verificado_em. Erro passageiro (429, tempo esgotado, Resend fora do ar, banco) só grava
 * resend_erro e devolve a mensagem: a conexão que já estava conferida continua valendo.
 */
export async function verificarResend(admin: ClienteAdmin): Promise<Resultado> {
  const gravarErro = async (mensagem: string, derrubar: boolean) => {
    const { error } = await admin
      .from('email_config')
      .update(derrubar ? { resend_verificado_em: null, resend_erro: mensagem } : { resend_erro: mensagem })
      .eq('id', 1)
    if (error) console.error('[email] gravar erro da conexão', mascararEmailsNoTexto(error.message))
    return { ok: false as const, mensagem }
  }
  try {
    const { apiKey, tokenDescadastro } = await lerCredenciais(admin)
    if (!apiKey) return gravarErro(SEM_CHAVE, true)
    const remetente = remetenteDoEmail()
    if (!remetente) return gravarErro(SEM_REMETENTE, true)
    const resend = clienteResend(apiKey)

    const dominios = await listarTudo<Dominio>(resend, '/domains', 200)
    const dominio =
      dominios.find((d) => d.name.toLowerCase() === remetente.dominio) ??
      dominios.find((d) => remetente.dominio.endsWith(`.${d.name.toLowerCase()}`))
    // O uso é só informativo aqui: falha passageira do /usage não derruba a conferência.
    try {
      await lerUsoResend(admin, resend)
    } catch (e) {
      if (ehErroDaConexao(e)) throw e
      console.error('[email] uso ao conferir o Resend', resumoDoErro(e))
    }
    // A chave do link de descadastro já fica pronta (o 1º envio não precisa criá-la).
    await garantirChaveDescadastro(admin, tokenDescadastro)

    if (!dominio) {
      await admin.from('email_config').update({ dominio: remetente.dominio, dominio_status: 'ausente' }).eq('id', 1)
      return gravarErro(`O domínio ${remetente.dominio} (do EMAIL_REMETENTE) não está nesta conta do Resend. Adicione e verifique em resend.com/domains.`, true)
    }
    const verificado = dominio.status === 'verified'
    const mensagem = verificado
      ? null
      : `O domínio ${dominio.name} ainda não está verificado no Resend (${ROTULO_STATUS_DOMINIO[dominio.status] ?? dominio.status}). Confira os registros de DNS em resend.com/domains.`
    const { error } = await admin
      .from('email_config')
      .update({
        dominio: dominio.name,
        dominio_status: dominio.status,
        resend_verificado_em: verificado ? new Date().toISOString() : null,
        resend_erro: mensagem,
      })
      .eq('id', 1)
    if (error) throw new Error(`email_config: ${error.message}`)
    return verificado ? { ok: true, mensagem: `Resend conectado. Domínio ${dominio.name} verificado.` } : { ok: false, mensagem: mensagem as string }
  } catch (e) {
    console.error('[email] verificar Resend', resumoDoErro(e))
    const mensagem = mensagemDoErro(e, 'Não foi possível conferir o Resend. Tente de novo em instantes.')
    if (ehErroDaConexao(e)) return gravarErro(mensagem, true)
    return gravarErro(`${mensagem} A conexão não foi alterada; tente conferir de novo em instantes.`, false)
  }
}

/** Lê o uso (GET /usage) e grava em email_config.uso. */
export async function atualizarUsoResend(admin: ClienteAdmin): Promise<Resultado> {
  try {
    const { apiKey } = await lerCredenciais(admin)
    if (!apiKey) return { ok: false, mensagem: SEM_CHAVE }
    const { uso } = await lerUsoResend(admin, clienteResend(apiKey))
    const dia = uso.emails?.daily
    return { ok: true, mensagem: dia?.limit ? `Hoje: ${dia.used ?? 0} de ${dia.limit} e-mails.` : 'Uso atualizado.' }
  } catch (e) {
    console.error('[email] uso do Resend', resumoDoErro(e))
    return { ok: false, mensagem: mensagemDoErro(e, 'Não foi possível ler o uso do Resend.') }
  }
}

/**
 * Cria (ou atualiza) o webhook do Resend para `${base}/api/webhooks/resend` e guarda o segredo
 * de assinatura no Vault. A conta é dividida com outra marca e o plano grátis tem 1 webhook só:
 * NUNCA apaga webhook de outro endereço — reaproveita o do CRM (pelo id guardado ou pelo endereço).
 */
export async function ligarWebhookResend(admin: ClienteAdmin, base: string): Promise<Resultado> {
  try {
    const endpoint = `${base.replace(/\/+$/, '')}/api/webhooks/resend`
    if (!endpoint.startsWith('https://')) {
      return { ok: false, mensagem: 'O webhook precisa de um endereço público com HTTPS (abra o CRM pelo domínio de produção).' }
    }
    const [{ apiKey }, config] = await Promise.all([lerCredenciais(admin), lerConfig(admin)])
    if (!apiKey) return { ok: false, mensagem: SEM_CHAVE }
    const resend = clienteResend(apiKey)

    const existentes = await listarTudo<Webhook>(resend, '/webhooks', 200)
    const nosso = existentes.find((w) => config.webhook_id && w.id === config.webhook_id) ?? existentes.find((w) => w.endpoint === endpoint)

    let id: string
    let segredo: string | null = null
    if (nosso) {
      await resend.patch(`/webhooks/${encodeURIComponent(nosso.id)}`, { endpoint, events: [...EVENTOS_DO_WEBHOOK], status: 'enabled' })
      const detalhe = await resend.get<Webhook>(`/webhooks/${encodeURIComponent(nosso.id)}`)
      id = nosso.id
      segredo = detalhe.signing_secret ?? nosso.signing_secret ?? null
    } else {
      try {
        const criado = await resend.post<Webhook>('/webhooks', { endpoint, events: [...EVENTOS_DO_WEBHOOK] })
        id = criado.id
        segredo = criado.signing_secret ?? null
      } catch (e) {
        if (e instanceof ErroResend && (e.tipo === 'validacao' || e.tipo === 'permissao') && existentes.length > 0) {
          // O texto do Resend fica só no log (mascarado); a tela recebe a explicação em português.
          console.error('[email] criar webhook recusado', resumoDoErro(e))
          return {
            ok: false,
            mensagem: `O Resend não deixou criar outro webhook (a conta já tem ${existentes.length}, talvez da outra marca, e o plano grátis permite 1). Libere um no painel do Resend ou mude de plano.`,
          }
        }
        throw e
      }
    }
    if (!segredo?.startsWith('whsec_')) {
      return { ok: false, mensagem: 'O Resend não devolveu o segredo de assinatura do webhook. Tente de novo.' }
    }
    await guardarSegredo(admin, 'email_resend_webhook_secret', segredo)
    const { error } = await admin
      .from('email_config')
      .update({ webhook_id: id, webhook_url: endpoint, webhook_criado_em: new Date().toISOString() })
      .eq('id', 1)
    if (error) throw new Error(`email_config: ${error.message}`)
    return { ok: true, mensagem: nosso ? 'Webhook do Resend atualizado.' : 'Webhook do Resend ligado.' }
  } catch (e) {
    console.error('[email] ligar webhook', resumoDoErro(e))
    return { ok: false, mensagem: mensagemDoErro(e, 'Não foi possível ligar o webhook do Resend.') }
  }
}
