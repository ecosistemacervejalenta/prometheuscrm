'use server'

import { descadastrarPeloToken } from '@/features/email/servidor'
import { mascararEmailsNoTexto } from '@/features/email/servidor/regras'
import { createAdminClient } from '@/lib/supabase/admin'

/**
 * Ação PÚBLICA da página /descadastro (sem login) — de propósito SEM exigirEquipe(): quem clica é
 * o cliente, pelo link do e-mail. A autorização é o token cifrado e autenticado (AES-256-GCM com
 * a chave do Vault): ele só descadastra o cliente/e-mail que está dentro dele, e um token
 * adulterado ou inventado é recusado. Roda com a chave secreta só para chamar descadastrar_email().
 * O descadastro acontece só aqui (POST do botão), nunca ao abrir a página: antivírus e
 * pré-visualizações abrem os links dos e-mails sozinhos.
 */

export type EstadoDescadastro = { situacao: 'inicial' | 'pronto' | 'invalido' | 'erro' }

export async function confirmarDescadastro(_anterior: EstadoDescadastro, formData: FormData): Promise<EstadoDescadastro> {
  const token = formData.get('t')
  if (typeof token !== 'string' || !token) return { situacao: 'invalido' }
  try {
    return { situacao: (await descadastrarPeloToken(createAdminClient(), token)) ? 'pronto' : 'invalido' }
  } catch (e) {
    console.error('[email] descadastro pela página', mascararEmailsNoTexto(e instanceof Error ? e.message.slice(0, 300) : String(e).slice(0, 300)))
    return { situacao: 'erro' }
  }
}
