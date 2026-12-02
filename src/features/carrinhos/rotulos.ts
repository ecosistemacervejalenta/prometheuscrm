import type { Tom } from '@/lib/rotulos'

import type { StatusEnvio } from './queries'
import type { CanalDoCarrinho } from './regras'

/** Carrinho com atividade nos últimos minutos: o cliente ainda está no checkout (mesma regra do banco: 10 min parado = abandonado). */
export const MINUTOS_NO_CHECKOUT = 10

export const ROTULO_CANAL: Record<CanalDoCarrinho, string> = { whatsapp: 'WhatsApp', email: 'E-mail' }

export const ROTULO_ENVIO: Record<StatusEnvio, { rotulo: string; tom: Tom }> = {
  enviando: { rotulo: 'Enviando', tom: 'neutro' },
  enviado: { rotulo: 'Enviado', tom: 'sucesso' },
  aguardando: { rotulo: 'Vai tentar de novo', tom: 'alerta' },
  pulado: { rotulo: 'Não enviado', tom: 'neutro' },
  falhou: { rotulo: 'Falhou', tom: 'perigo' },
}

export const noCheckoutAgora = (atividadeEm: string, agora = Date.now()) => agora - Date.parse(atividadeEm) < MINUTOS_NO_CHECKOUT * 60_000
