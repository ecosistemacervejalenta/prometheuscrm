import 'server-only'

import { urlDoSite } from '@/lib/url'

/**
 * Endereço do CRM que pode ir numa mensagem para o CLIENTE (link curto /c/… e descadastro).
 * Só o domínio público de produção, com https: no computador (localhost) ou num deploy de
 * prévia (protegido por login da Vercel) o cliente receberia um link que não abre — então nada
 * sai, e quem chamou avisa. null = não dá para enviar a cliente daqui.
 */
export async function baseParaCliente(): Promise<string | null> {
  try {
    const base = (await urlDoSite()).replace(/\/+$/, '')
    const url = new URL(base)
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) || url.hostname.endsWith('.localhost')
    const previa = process.env.VERCEL_ENV !== undefined && process.env.VERCEL_ENV !== 'production'
    return url.protocol === 'https:' && !local && !previa ? base : null
  } catch {
    return null
  }
}

export const SEM_ENDERECO_PUBLICO =
  'Daqui o link sairia com um endereço que o cliente não abre (computador local ou prévia). Envios para clientes só pelo CRM publicado.'
