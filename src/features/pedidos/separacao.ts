/**
 * Lista de separação: o que embalar em cada pedido. Uma linha por cerveja, em ordem de nome:
 * a mesma cerveja vinda de pré-vendas diferentes da Caixa VIP soma numa linha só, mesmo quando
 * foi cadastrada duas vezes (junta pelo nome e pelo volume).
 * Puro (sem imports) para o teste rodar no Node: npm run test:separacao.
 */

export type EntradaSeparacao = {
  /** Cadastro do produto (null = item lançado só com texto). */
  produto_id: string | null
  /** Nome do produto no cadastro (null = item lançado só com texto). */
  nome: string | null
  /** Texto do item no pedido (usado quando não há produto). */
  descricao: string | null
  quantidade: number
  foto: string | null
  cervejaria: string | null
  volume_ml: number | null
  /** Cervejas dentro do kit (já lidas do cadastro). */
  kit: { nome: string; quantidade: number }[]
}

export type LinhaDeSeparacao = {
  chave: string
  nome: string
  foto: string | null
  /** "Cervejaria · 473 ml" */
  detalhe: string | null
  quantidade: number
  kit: { nome: string; quantidade: number }[]
}

const normalizar = (texto: string) =>
  texto
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()

/** "Locals Only Brewing Co. · 473 ml" (sem as partes que faltam). */
export function detalheDaCerveja(cervejaria: string | null, volumeMl: number | null): string | null {
  const partes = [cervejaria?.trim() || null, volumeMl && volumeMl > 0 ? `${volumeMl} ml` : null].filter(Boolean)
  return partes.length ? partes.join(' · ') : null
}

export function linhasDeSeparacao(itens: EntradaSeparacao[]): LinhaDeSeparacao[] {
  const linhas = new Map<string, LinhaDeSeparacao>()
  for (const item of itens) {
    const quantidade = Number(item.quantidade)
    if (!Number.isFinite(quantidade) || quantidade <= 0) continue
    const nome = (item.nome ?? item.descricao ?? '').trim() || 'Item sem nome'
    const volume = item.volume_ml && item.volume_ml > 0 ? item.volume_ml : null
    const chave = `${normalizar(nome)}|${volume ?? ''}`
    const atual = linhas.get(chave)
    if (atual) {
      atual.quantidade += quantidade
      atual.foto ??= item.foto
      if (!atual.kit.length) atual.kit = item.kit
      continue
    }
    linhas.set(chave, {
      chave,
      nome,
      foto: item.foto,
      detalhe: detalheDaCerveja(item.cervejaria, item.volume_ml),
      quantidade,
      kit: item.kit,
    })
  }
  return [...linhas.values()].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR', { sensitivity: 'base' }))
}

export const unidadesDaSeparacao = (linhas: LinhaDeSeparacao[]) => linhas.reduce((soma, l) => soma + l.quantidade, 0)
