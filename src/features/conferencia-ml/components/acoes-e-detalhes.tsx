'use client'

import { ChevronDown } from 'lucide-react'
import { useId, useState, type ReactNode } from 'react'

import { cn } from '@/lib/utils'

/**
 * A linha de ações de um item da lista e, logo abaixo, os detalhes — que começam recolhidos.
 * A lista mostra só o que decide; o resto aparece em "Ver detalhes".
 */
export function AcoesEDetalhes({ acoes, children }: { acoes?: ReactNode; children: ReactNode }) {
  const [aberto, setAberto] = useState(false)
  const id = useId()
  return (
    <>
      <div className={cn('flex flex-wrap items-center gap-2 print:hidden', acoes ? 'mt-3' : 'mt-1')}>
        {acoes}
        <button
          type="button"
          aria-expanded={aberto}
          aria-controls={id}
          onClick={() => setAberto((v) => !v)}
          className={cn(
            'inline-flex h-9 items-center gap-1 rounded-lg px-2 text-[13px] font-semibold text-suave transition-colors hover:bg-ink/5 hover:text-ink lg:h-8',
            acoes ? 'ml-auto' : '-ml-2',
          )}
        >
          {aberto ? 'Fechar detalhes' : 'Ver detalhes'}
          <ChevronDown className={cn('size-4 transition-transform', aberto && 'rotate-180')} aria-hidden />
        </button>
      </div>
      <div id={id} className={cn('mt-3', !aberto && 'hidden print:block')}>
        {children}
      </div>
    </>
  )
}
