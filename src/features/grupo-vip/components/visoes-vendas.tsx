'use client'

import { Beer, ReceiptText } from 'lucide-react'
import { useState, type ReactNode } from 'react'

import { Card, CardHeader } from '@/components/ui/card'
import { cn } from '@/lib/utils'

export function VisoesVendas({ children, cervejas, atalhos, etapas }: {
  children: ReactNode
  cervejas: ReactNode
  atalhos: ReactNode
  /** Filtro por etapa do acompanhamento (vale para as duas visões). */
  etapas: ReactNode
}) {
  const [porCerveja, verPorCerveja] = useState(false)
  const botao = 'flex min-h-9 grow cursor-pointer items-center justify-center gap-1.5 rounded-lg px-3 text-[13px] font-semibold text-suave hover:text-ink aria-pressed:bg-superficie aria-pressed:text-ink aria-pressed:shadow-sm lg:min-h-7'
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2.5 rounded-t-cartao border border-b-0 border-linha bg-superficie px-3 py-3 sm:px-4 print:hidden">
        <nav aria-label="Etapa do acompanhamento" className="-mx-3 flex max-w-[calc(100%+1.5rem)] gap-1.5 overflow-x-auto px-3 sm:mx-0 sm:max-w-full sm:flex-wrap sm:overflow-visible sm:px-0">
          {etapas}
          {atalhos}
        </nav>
        <div role="group" aria-label="Como ver as vendas" className="ml-auto flex w-full rounded-xl bg-papel p-1 sm:w-auto">
          <button type="button" className={botao} aria-pressed={!porCerveja} onClick={() => verPorCerveja(false)}>
            <ReceiptText className="size-4" aria-hidden /> Pedidos
          </button>
          <button type="button" className={botao} aria-pressed={porCerveja} onClick={() => verPorCerveja(true)}>
            <Beer className="size-4" aria-hidden /> Por cerveja
          </button>
        </div>
      </div>
      {/* A impressão mantém o resumo antes da lista de separação, independentemente da aba. */}
      <div className={cn('print:block', !porCerveja && 'hidden')}>
        <Card className="evitar-quebra rounded-t-none">
          <CardHeader titulo="Quantidade por cerveja" className="hidden print:block" />
          {cervejas}
        </Card>
      </div>
      <div className={cn('print:block', porCerveja && 'hidden')}>{children}</div>
    </>
  )
}
