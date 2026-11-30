import { after, NextResponse, type NextRequest } from 'next/server'

import { processarNotificacaoMercadoLivre, type NotificacaoMercadoLivre } from '@/features/marketplaces/alertas-mercado-livre'
import { createAdminClient } from '@/lib/supabase/admin'
import { urlDoSite } from '@/lib/url'

export const maxDuration = 60

/**
 * Notificações do Mercado Livre (URL de retorno de notificações do app).
 * O Mercado Livre exige HTTP 200 em até 500 ms — senão repete e pode desligar os tópicos —,
 * então a resposta sai na hora e o trabalho roda depois, com after(): pergunta, mensagem e
 * reclamação viram alerta no grupo da equipe; venda (orders_v2) vai para a conferência de
 * vendas. Avisos de outro app são ignorados lá dentro.
 */
export async function POST(request: NextRequest) {
  const aviso = (await request.json().catch(() => null)) as NotificacaoMercadoLivre | null
  const site = await urlDoSite()
  after(async () => {
    try {
      await processarNotificacaoMercadoLivre(createAdminClient(), aviso, site)
    } catch (erro) {
      console.error('[mercado-livre] notificação não processada', aviso?.topic, aviso?.resource, erro)
    }
  })
  return NextResponse.json({ ok: true })
}
