import 'server-only'

/**
 * Servidor do e-mail marketing (Resend). As telas e as rotas chamam pelo contrato em
 * ../servico.ts (mesmas assinaturas); cada parte mora num arquivo:
 *   regras.ts        — regras puras (token, assinaturas, eventos, cota, segments) — testadas em `npm run test:email`;
 *   resend.ts        — cliente HTTP do Resend (ritmo, 429, erros em português);
 *   credenciais.ts   — segredos do Vault, remetente (EMAIL_REMETENTE) e o contexto de envio;
 *   conexao.ts       — conferir a chave/domínio, uso (cota) e o webhook do Resend;
 *   descadastro.ts   — link de descadastro assinado (página e um clique);
 *   transacional.ts  — e-mail transacional e o e-mail de teste;
 *   campanhas.ts     — campanhas (segment temporário + Broadcast);
 *   rotinas.ts       — fila das rotinas e o "Executar agora";
 *   trava.ts         — trava da rodada (cron e "Executar agora" nunca juntos);
 *   limpeza.ts       — contatos que saem do Resend;
 *   shopify.ts       — consentimento da Shopify (webhook e conferência);
 *   webhooks.ts      — webhooks recebidos (Resend e Shopify);
 *   rodada.ts        — a rodada do cron.
 */

export { verificarResend, atualizarUsoResend, ligarWebhookResend } from './conexao'
export { enviarTesteEmail } from './transacional'
export { processarEmail } from './rodada'
export { enviarItensManuais, type PorqueCampanha, type ResultadoManual } from './rotinas'
export { ligarConsentimentoShopify, sincronizarConsentimentoShopify } from './shopify'
export { linkDescadastro, lerTokenDescadastro, descadastrarPeloToken } from './descadastro'
export { receberWebhookResend, receberConsentimentoShopify, lerCorpoLimitado, CORPO_GRANDE_DEMAIS } from './webhooks'
