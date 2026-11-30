import 'server-only'

import type { SupabaseClient } from '@supabase/supabase-js'

import type { Database } from '@/types/database.types'

/**
 * E-mail marketing — CONTRATO do servidor (o que as telas e as rotas chamam).
 * Recebe sempre o cliente com a chave secreta (createAdminClient): só o servidor lê os segredos
 * do Vault (credenciais_email). Nunca importe em componente de cliente.
 *
 * Implementação: src/features/email/servidor/* (este arquivo só reexporta).
 */

export type ClienteAdmin = SupabaseClient<Database>

export type Resultado = { ok: true; mensagem?: string } | { ok: false; mensagem: string }

export type ResumoRodada = {
  ok: boolean
  campanhas: { processadas: number; enviadas: number; falharam: number; aguardando: number }
  rotinas: { varridos: number; enviados: number; pulados: number; adiados: number; falharam: number; viaCampanha: number }
  contatosRemovidos: number
  consentimentoAtualizado: number
  erros: string[]
}

export {
  /** Confere a chave do Resend (domínio e uso) e grava em email_config (resend_verificado_em, dominio, uso). */
  verificarResend,
  /** Lê o uso no Resend (GET /usage) e grava em email_config.uso. */
  atualizarUsoResend,
  /** Cria (ou recria) o webhook no Resend para `${base}/api/webhooks/resend`; o segredo vai para o Vault. */
  ligarWebhookResend,
  /** E-mail de teste (transacional) para um endereço digitado. Marca o evento como teste. */
  enviarTesteEmail,
  /** Rodada da rotina (cron): campanhas, fila das rotinas, limpeza de contatos e consentimento da Shopify. */
  processarEmail,
  /** "Executar agora": envia já os itens manuais da rotina (transacional, ou Broadcast se passar da cota). */
  enviarItensManuais,
  /** Liga o webhook de consentimento da Shopify (customers_email_marketing_consent/update). */
  ligarConsentimentoShopify,
  /** Lê agora o consentimento dos clientes na Shopify (completo = todos, senão só os alterados). */
  sincronizarConsentimentoShopify,
  /** Link de descadastro assinado de um cliente/e-mail (transacional). */
  linkDescadastro,
} from './servidor'
