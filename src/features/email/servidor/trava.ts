import 'server-only'

import type { ClienteAdmin } from '../servico'
import type { ConfigEmail } from './credenciais'
import { mascararEmailsNoTexto } from './regras'

/**
 * Trava da rodada do e-mail: a rodada do cron e o "Executar agora" nunca rodam juntos.
 * Guardada em email_config.rotina_trava_ate ("travado até"):
 *   • pegar: update atômico que só passa se estiver vazia ou já vencida, gravando agora + TRAVA_MS;
 *   • soltar: no fim, limpa a trava (só se ainda for a nossa) e grava rotina_rodou_em = agora.
 * rotina_rodou_em é só "quando a última rodada terminou" (o que a tela mostra).
 * A trava (6 min) é maior que o orçamento da rodada (4 min) e que o maxDuration da rota (5 min):
 * se a função cair no meio, a trava vence sozinha logo depois.
 */

export const TRAVA_MS = 6 * 60_000

export type Trava = { config: ConfigEmail; ate: string }

export async function pegarTrava(admin: ClienteAdmin): Promise<Trava | null> {
  const agora = Date.now()
  const ate = new Date(agora + TRAVA_MS).toISOString()
  const { data, error } = await admin
    .from('email_config')
    .update({ rotina_trava_ate: ate })
    .eq('id', 1)
    .or(`rotina_trava_ate.is.null,rotina_trava_ate.lt."${new Date(agora).toISOString()}"`)
    .select('*')
    .maybeSingle()
  if (error) throw new Error(`email_config (trava): ${error.message}`)
  return data ? { config: data, ate } : null
}

/**
 * Fim da rodada: solta a trava (se ainda for a nossa) e anota a hora em que terminou. Falha aqui
 * só atrasa a próxima rodada até a trava vencer.
 */
export async function soltarTrava(admin: ClienteAdmin, trava: Trava): Promise<void> {
  const terminou = new Date().toISOString()
  const { data, error } = await admin
    .from('email_config')
    .update({ rotina_trava_ate: null, rotina_rodou_em: terminou })
    .eq('id', 1)
    .eq('rotina_trava_ate', trava.ate)
    .select('id')
  if (error) {
    console.error('[email] soltar a trava da rodada', mascararEmailsNoTexto(error.message))
    return
  }
  if (data?.length) return
  // A trava venceu e outra rodada pegou: não mexe nela, só anota que esta terminou.
  const { error: erroAnotar } = await admin.from('email_config').update({ rotina_rodou_em: terminou }).eq('id', 1)
  if (erroAnotar) console.error('[email] anotar o fim da rodada', mascararEmailsNoTexto(erroAnotar.message))
}
