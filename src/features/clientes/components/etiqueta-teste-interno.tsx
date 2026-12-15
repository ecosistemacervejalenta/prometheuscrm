/** Etiqueta interna aplicada ao cadastro usado para testes de desenvolvimento. */
export const TAG_TESTE_INTERNO = 'Teste interno de dev'

export function temEtiquetaTesteInterno(tags: readonly string[] | null | undefined) {
  return tags?.includes(TAG_TESTE_INTERNO) ?? false
}

export function EtiquetaTesteInterno() {
  return <span className="inline-flex h-6 items-center gap-1.5 rounded-full bg-teste-interno px-2.5 text-xs font-semibold whitespace-nowrap text-white">
    Teste interno de dev <span aria-label="desenvolvimento" className="font-mono">{'</>'}</span>
  </span>
}
