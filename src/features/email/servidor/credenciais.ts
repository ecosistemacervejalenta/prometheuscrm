import 'server-only'

import { randomBytes } from 'node:crypto'

import { envServidor } from '@/lib/env.server'
import type { Database } from '@/types/database.types'

import type { ClienteAdmin } from '../servico'
import { dominioDoEndereco, enderecoDoRemetente, nomeDoRemetente, type UsoLocal, type UsoResend } from './regras'
import { clienteResend, type ClienteResend } from './resend'

/**
 * Segredos (Vault) e configuração do e-mail. Só a service role abre os segredos
 * (credenciais_email); nada daqui vai para o navegador nem para os logs.
 */

export type ConfigEmail = Database['public']['Tables']['email_config']['Row']

export type CredenciaisEmail = {
  apiKey: string | null
  webhookSecret: string | null
  tokenDescadastro: string | null
  shopifyWebhookSecret: string | null
}

export async function lerCredenciais(admin: ClienteAdmin): Promise<CredenciaisEmail> {
  const { data, error } = await admin.rpc('credenciais_email')
  if (error) throw new Error(`credenciais_email: ${error.message}`)
  // Os tipos gerados dizem "string", mas cada segredo pode não existir (null).
  const linha = (Array.isArray(data) ? data[0] : null) as {
    api_key?: string | null
    webhook_secret?: string | null
    token_descadastro?: string | null
    shopify_webhook_secret?: string | null
  } | null
  return {
    apiKey: linha?.api_key || null,
    webhookSecret: linha?.webhook_secret || null,
    tokenDescadastro: linha?.token_descadastro || null,
    shopifyWebhookSecret: linha?.shopify_webhook_secret || null,
  }
}

export async function guardarSegredo(
  admin: ClienteAdmin,
  nome: 'email_resend_webhook_secret' | 'email_token_descadastro' | 'email_shopify_webhook_secret',
  valor: string | null,
) {
  const { error } = await admin.rpc('guardar_segredo_email', { p_nome: nome, p_valor: valor as string })
  if (error) throw new Error(`guardar_segredo_email: ${error.message}`)
}

/**
 * Chave do link de descadastro. garantir_chave_descadastro_email cria (32 bytes aleatórios) só se
 * ainda não existir, com trava no banco, e devolve a que vale: nunca sobrescreve (trocar a chave
 * invalidaria os links já enviados).
 */
export async function garantirChaveDescadastro(admin: ClienteAdmin, atual?: string | null): Promise<string> {
  if (atual) return atual
  const { data, error } = await admin.rpc('garantir_chave_descadastro_email', { p_valor: randomBytes(32).toString('hex') })
  if (error) throw new Error(`garantir_chave_descadastro_email: ${error.message}`)
  if (!data) throw new Error('Não foi possível guardar a chave do link de descadastro.')
  return data
}

export type Remetente = { completo: string; endereco: string; dominio: string; nome: string | null }

/** EMAIL_REMETENTE (ex.: "Cerveja Lenta <novidades@news.cervejalentamarket.com.br>"). */
export function remetenteDoEmail(): Remetente | null {
  const completo = envServidor.emailRemetente
  const endereco = enderecoDoRemetente(completo)
  const dominio = dominioDoEndereco(completo)
  if (!completo || !endereco || !dominio) return null
  return { completo, endereco, dominio, nome: nomeDoRemetente(completo) }
}

export async function lerConfig(admin: ClienteAdmin): Promise<ConfigEmail> {
  const { data, error } = await admin.from('email_config').select('*').eq('id', 1).single()
  if (error || !data) throw new Error(`email_config: ${error?.message ?? 'sem linha'}`)
  return data
}

export const SEM_CHAVE = 'O Resend não está conectado: cole a chave da API em Configurações › E-mail.'
export const SEM_REMETENTE = 'Falta a variável EMAIL_REMETENTE no servidor (ex.: "Cerveja Lenta <novidades@news.cervejalentamarket.com.br>").'

/** Tudo o que um envio precisa, lido uma vez por rodada. */
export type Contexto = {
  admin: ClienteAdmin
  config: ConfigEmail
  resend: ClienteResend
  remetente: Remetente
  chaveDescadastro: string
  /** URL pública do CRM (links de descadastro). */
  base: string
  uso: UsoResend | null
  usoLidoEm: string | null
  /** Envios do CRM contados no banco (hoje/mês, UTC): a cota usa o maior entre isso e o /usage. */
  usoLocal: UsoLocal | null
}

export async function montarContexto(
  admin: ClienteAdmin,
  opcoes: { base: string; config?: ConfigEmail },
): Promise<{ ok: true; ctx: Contexto } | { ok: false; mensagem: string }> {
  const [credenciais, config] = await Promise.all([lerCredenciais(admin), opcoes.config ? Promise.resolve(opcoes.config) : lerConfig(admin)])
  if (!credenciais.apiKey) return { ok: false, mensagem: SEM_CHAVE }
  const remetente = remetenteDoEmail()
  if (!remetente) return { ok: false, mensagem: SEM_REMETENTE }
  const chaveDescadastro = await garantirChaveDescadastro(admin, credenciais.tokenDescadastro)
  return {
    ok: true,
    ctx: {
      admin,
      config,
      resend: clienteResend(credenciais.apiKey),
      remetente,
      chaveDescadastro,
      base: opcoes.base.replace(/\/+$/, ''),
      uso: (config.uso as UsoResend | null) ?? null,
      usoLidoEm: config.uso_lido_em,
      usoLocal: null,
    },
  }
}
