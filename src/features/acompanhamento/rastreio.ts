/** Histórico do rastreio informado pela equipe em cada pedido. */
export const TIPO_RASTREIO = 'rastreio_caixa'

export function normalizarRastreio(valor: string): string | null {
  const texto = valor.trim()
  if (!texto || texto.length > 2048) return null
  const candidato = /^[a-z0-9.-]+\.[a-z]{2,}(?:[/:?#]|$)/i.test(texto) ? `https://${texto}` : texto
  if (/^https?:\/\//i.test(candidato)) {
    try {
      const url = new URL(candidato)
      if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return null
      return url.href
    } catch { return null }
  }
  // Código da transportadora, sem inventar uma página de consulta.
  return /^[a-z0-9_-]{3,100}$/i.test(texto) ? texto : null
}

export function rastreioDaAtividade(dados: unknown): string | null {
  if (!dados || typeof dados !== 'object' || Array.isArray(dados) || !('valor' in dados) || typeof dados.valor !== 'string') return null
  return normalizarRastreio(dados.valor)
}

export function linkDoRastreio(valor: string): string | null {
  const normalizado = normalizarRastreio(valor)
  return normalizado && /^https?:\/\//i.test(normalizado) ? normalizado : null
}
