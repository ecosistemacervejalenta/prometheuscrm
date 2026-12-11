/**
 * Taxas que o Mercado Pago desconta da loja quando a parcela é "sem juros" para o cliente
 * (parcelado vendedor). O "sem juros" é ligado na conta do Mercado Pago e vale para todo o
 * Checkout — loja virtual e CRM juntos. No link do Grupo VIP o cliente paga os juros e a loja
 * recebe o valor integral (decisão do dono da loja, 2026-12-10): nessas parcelas o CRM cobra
 * um total que cobre a taxa.
 *
 * Fonte: Mercado Pago › Taxas e parcelas › Checkout (recebimento na hora), conferida em
 * 2026-12-10. Em centésimos de ponto percentual (452 = 4,52%) para a conta sair exata.
 * Se o Mercado Pago mudar as taxas, atualizar aqui — as parcelas com juros do cliente não
 * dependem desta tabela.
 */

/** Taxa por venda: 2x a 6x 2,99%; 7x a 18x 3,09%. */
const TAXA_POR_VENDA = (parcelas: number) => (parcelas <= 6 ? 299 : 309)

/** Taxa do parcelado vendedor, somada à taxa por venda. */
const TAXA_PARCELADO_VENDEDOR: Record<number, number> = {
  2: 452,
  3: 661,
  4: 868,
  5: 1065,
  6: 1195,
  7: 1313,
  8: 1439,
  9: 1562,
  10: 1682,
  11: 1801,
  12: 1917,
  13: 2051,
  14: 2169,
  15: 2268,
  16: 2396,
  17: 2505,
  18: 2617,
}

/** Taxa total da loja (em %) numa parcela "sem juros"; null se a tabela não conhece a parcela. */
export function taxaDaLojaSemJuros(parcelas: number): number | null {
  const parcelado = TAXA_PARCELADO_VENDEDOR[parcelas]
  return parcelado === undefined ? null : (TAXA_POR_VENDA(parcelas) + parcelado) / 100
}

/**
 * Total no cartão para a loja receber `devido` depois da taxa: devido / (1 - taxa), para cima
 * no centavo — a mesma conta de preparar_cobranca_cartao() no banco. Nunca abaixo do 1x.
 */
export function totalCobrindoTaxa(devido: number, taxa: number, minimo: number): number {
  const centavos = Math.round(devido * 100)
  const basisPoints = Math.round(taxa * 100)
  const total = Math.ceil((centavos * 10_000) / (10_000 - basisPoints) - 1e-9) / 100
  return Math.max(total, minimo)
}
