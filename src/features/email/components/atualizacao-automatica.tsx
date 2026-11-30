'use client'

import { useRouter } from 'next/navigation'
import { useEffect } from 'react'

/** Recarrega a página a cada `segundos` enquanto algo está saindo (só com a aba visível). */
export function AtualizacaoAutomatica({ segundos = 10 }: { segundos?: number }) {
  const router = useRouter()
  useEffect(() => {
    const id = setInterval(() => {
      if (document.visibilityState === 'visible') router.refresh()
    }, segundos * 1000)
    return () => clearInterval(id)
  }, [router, segundos])
  return null
}
