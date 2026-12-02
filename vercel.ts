import type { VercelConfig } from '@vercel/config/v1'

/**
 * Configuração do projeto na Vercel.
 * - framework: Next.js (detectado automaticamente, deixado explícito).
 * - crons: reenvio da fila de eventos (webhooks n8n) e sincronização do Olist ERP. A Vercel envia
 *   "Authorization: Bearer $CRON_SECRET" automaticamente quando CRON_SECRET existe.
 *   No plano Hobby o cron roda no máximo 1x/dia; no Pro use, por exemplo, "* /5 * * * *" (sem espaço).
 */
export const config: VercelConfig = {
  framework: 'nextjs',
  regions: ['gru1'], // São Paulo — mais perto dos clientes e do Supabase sa-east-1
  crons: [
    { path: '/api/cron/eventos', schedule: '0 9 * * *' },
    // Olist ERP: sincroniza as vendas e renova o token (o refresh vale 1 dia).
    // Seis rotinas diárias (cada uma 1x/dia, compatível com o Hobby) = a cada ~4 h.
    // A das 5h UTC (2h em Brasília) reconcilia os 13 meses inteiros.
    ...[1, 5, 9, 13, 17, 21].map((hora) => ({
      path: hora === 5 ? '/api/cron/olist?modo=completa' : `/api/cron/olist?h=${hora}`,
      schedule: `0 ${hora} * * *`,
    })),
    // WhatsApp (uazapi): reconcilia mensagens de webhooks perdidos — a cada 2 h, mesma técnica.
    ...[0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22].map((hora) => ({
      path: `/api/cron/whatsapp?h=${hora}`,
      schedule: `30 ${hora} * * *`,
    })),
    // Campanhas do WhatsApp oficial: confere análises da Meta, libera agendadas e envia a fila.
    // A cada 5 min (plano Pro); cada rodada envia por até 4 min.
    { path: '/api/cron/campanhas', schedule: '*/5 * * * *' },
    // Mercado Livre e Shopee: renova o acesso e confere as contas, 1x/dia (o refresh da Shopee vence em 30 dias).
    { path: '/api/cron/marketplaces', schedule: '20 10 * * *' },
    // Mercado Livre: confere reclamações, perguntas e mensagens que não viraram alerta no grupo (a cada 10 min).
    { path: '/api/cron/marketplaces?modo=alertas', schedule: '3,13,23,33,43,53 * * * *' },
    // Mercado Livre: conferência de vendas (quanto o ML paga × custo na Olist) e avisos de prejuízo (a cada 10 min).
    { path: '/api/cron/mercado-livre-vendas', schedule: '6,16,26,36,46,56 * * * *' },
    // Mercado Livre: devoluções e estornos (reclamações, envios não entregues) e o resumo diário no grupo (a cada 30 min).
    { path: '/api/cron/mercado-livre-vendas?modo=casos', schedule: '9,39 * * * *' },
    // Mercado Pago: confere os PIX pendentes caso algum aviso do webhook se perca (a cada 10 min).
    { path: '/api/cron/mercado-pago', schedule: '*/10 * * * *' },
    // Estoque da Olist nas pré-vendas: envia as baixas/devoluções que ficaram na fila, cancela
    // Caixas VIP vencidas sem pagamento e atualiza o estoque das pré-vendas ativas (a cada 5 min).
    { path: '/api/cron/olist-estoque', schedule: '*/5 * * * *' },
    // Influenciadores: lê na Shopify os pedidos feitos com cupom e atualiza as comissões (a cada 15 min).
    { path: '/api/cron/influenciadores', schedule: '*/15 * * * *' },
    // Clientes por estilo: lê na Shopify os pedidos (itens e comprador) e as collections (a cada 30 min).
    { path: '/api/cron/clientes-por-estilo', schedule: '7,37 * * * *' },
    // E-mail marketing (Resend): campanhas (Broadcast), fila das rotinas, limpeza de contatos e
    // consentimento da Shopify. A cada 5 min; cada rodada trabalha por até 4 min.
    { path: '/api/cron/email', schedule: '*/5 * * * *' },
    // Carrinho abandonado (Shopify): conferência dos carrinhos e pedidos e a régua de lembretes
    // (WhatsApp da loja e e-mail). A cada 5 min, fora de fase das outras rotinas.
    { path: '/api/cron/carrinhos', schedule: '2-59/5 * * * *' },
  ],
}
