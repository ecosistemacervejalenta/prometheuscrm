'use client'

import { Beer, ReceiptText } from 'lucide-react'
import { useState, type ReactNode } from 'react'

import { Card, CardHeader } from '@/components/ui/card'
import { cn } from '@/lib/utils'

export function VisoesVendas({ children, cervejas, atalhos }: {
  children: ReactNode
  cervejas: ReactNode
  atalhos: ReactNode
}) {
  const [porCerveja, verPorCerveja] = useState(false)
  const botao = 'flex min-h-12 cursor-pointer items-center justify-center gap-2 border-b-2 border-transparent px-1 text-[13px] font-semibold text-suave hover:text-ink aria-pressed:border-ink aria-pressed:text-ink sm:px-3 sm:text-sm'
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-x-3 rounded-t-cartao border border-b-0 border-linha bg-superficie px-3 sm:px-5 print:hidden">
        <div className="flex w-full justify-around gap-2 sm:w-auto">
          <button type="button" className={botao} aria-pressed={!porCerveja} onClick={() => verPorCerveja(false)}>
            <ReceiptText className="hidden size-4 sm:block" aria-hidden /> Vendas e cobranças
          </button>
          <button type="button" className={botao} aria-pressed={porCerveja} onClick={() => verPorCerveja(true)}>
            <Beer className="hidden size-4 sm:block" aria-hidden /> Por cerveja
          </button>
        </div>
        {atalhos}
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
