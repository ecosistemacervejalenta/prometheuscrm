/** Confere os dígitos verificadores de um CPF (11 dígitos) ou CNPJ (14 dígitos). Aceita com ou sem pontuação. */
export function documentoValido(numero: string): boolean {
  const d = numero.replace(/\D/g, '')
  if (d.length === 11) return cpfValido(d)
  if (d.length === 14) return cnpjValido(d)
  return false
}

function cpfValido(d: string): boolean {
  if (/^(\d)\1{10}$/.test(d)) return false
  const digito = (n: number) => {
    let soma = 0
    for (let i = 0; i < n; i++) soma += Number(d[i]) * (n + 1 - i)
    const resto = (soma * 10) % 11
    return resto === 10 ? 0 : resto
  }
  return digito(9) === Number(d[9]) && digito(10) === Number(d[10])
}

function cnpjValido(d: string): boolean {
  if (/^(\d)\1{13}$/.test(d)) return false
  const digito = (n: 12 | 13) => {
    const pesos = n === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
    const resto = pesos.reduce((soma, peso, i) => soma + peso * Number(d[i]), 0) % 11
    return resto < 2 ? 0 : 11 - resto
  }
  return digito(12) === Number(d[12]) && digito(13) === Number(d[13])
}
