import 'server-only'

import { obrigatoria } from './env'

/** Variáveis secretas — nunca importe este arquivo em componentes de cliente. */
export const envServidor = {
  get supabaseSecretKey() {
    return obrigatoria('SUPABASE_SECRET_KEY', process.env.SUPABASE_SECRET_KEY)
  },
  /** Chave da API /api/v1 (n8n, App, automações). */
  apiKey: process.env.INTEGRATIONS_API_KEY || undefined,
  /** Segredo enviado pela Vercel Cron (ou pelo n8n) para /api/cron/*. */
  cronSecret: process.env.CRON_SECRET || undefined,
  /** Segredo de assinatura dos webhooks da Shopify. */
  shopifyWebhookSecret: process.env.SHOPIFY_WEBHOOK_SECRET || undefined,
  /** Aplicativo da API v3 do Olist ERP (Menu › Configurações › Geral › Aplicativos). */
  olistClientId: process.env.OLIST_CLIENT_ID || undefined,
  olistClientSecret: process.env.OLIST_CLIENT_SECRET || undefined,
  /** WhatsApp da loja (uazapi): Server URL e token da instância (não o admin token). */
  uazapiUrl: process.env.UAZAPI_URL?.trim().replace(/\/+$/, '') || undefined,
  uazapiToken: process.env.UAZAPI_TOKEN?.trim() || undefined,
  /**
   * Mercado Pago em MODO DE TESTE (nunca em produção): credenciais de teste da aplicação, para
   * testar PIX e cartão sem cobrança real. Com as duas variáveis no .env.local, valem no lugar
   * do Access Token do Vault e da Public Key salva.
   */
  get mercadoPagoTeste() {
    if (process.env.VERCEL_ENV === 'production') return undefined
    const accessToken = process.env.MERCADO_PAGO_TESTE_ACCESS_TOKEN?.trim()
    const publicKey = process.env.MERCADO_PAGO_TESTE_PUBLIC_KEY?.trim()
    // Ex.: "2,3" — a conta de teste não tem "sem juros"; simula essas parcelas como as da conta real.
    const semJuros = (process.env.MERCADO_PAGO_TESTE_SEM_JUROS ?? '')
      .split(',')
      .map((n) => Number(n.trim()))
      .filter((n) => Number.isInteger(n) && n > 1)
    return accessToken && publicKey ? { accessToken, publicKey, semJuros } : undefined
  },
  /** Remetente do e-mail marketing (Resend), ex.: "Cerveja Lenta <novidades@news.cervejalentamarket.com.br>". */
  emailRemetente: process.env.EMAIL_REMETENTE?.trim() || undefined,
}
