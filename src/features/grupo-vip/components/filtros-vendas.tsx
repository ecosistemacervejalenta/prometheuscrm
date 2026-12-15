'use client'

import { ChevronDown, CircleDollarSign, LoaderCircle, RotateCcw, SlidersHorizontal, Truck } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useOptimistic, useState, useTransition } from 'react'

import { Card } from '@/components/ui/card'
import { cn } from '@/lib/utils'
import { filtrosVip, FRETES, linkVip, PAGAMENTOS, type FiltrosVip } from '../filtros'

const campo = 'h-10 min-w-0 w-full rounded-lg border border-linha bg-superficie px-2 text-sm font-medium'

function Opcoes<T extends string>({ titulo, icone: Icone, opcoes, atalhos, valor, selecionar }: {
  titulo: string
  icone: typeof Truck
  opcoes: Record<T, string>
  atalhos: T[]
  valor?: T
  selecionar: (valor?: T) => void
}) {
  const detalhe = valor && !atalhos.includes(valor) ? valor : undefined
  return (
    <fieldset className="min-w-0">
      <legend className="sr-only">{titulo}</legend>
      <div className="mb-1 flex items-center justify-between gap-2">
        <span className="tipo-rotulo flex items-center gap-2 text-suave">
          <Icone className="size-4" aria-hidden /> {titulo}
        </span>
        <label className={cn('relative flex min-h-8 items-center gap-1 rounded text-xs font-semibold focus-within:ring-2 focus-within:ring-volt-600', detalhe ? 'text-ink underline' : 'text-suave')}>
          {detalhe ? opcoes[detalhe] : 'Detalhar'} <ChevronDown className="size-3.5" aria-hidden />
          <select
            aria-label={`Detalhar ${titulo.toLowerCase()}`}
            className="absolute inset-0 w-full cursor-pointer opacity-0"
            value={detalhe ?? ''}
            onChange={(e) => selecionar((e.target.value || undefined) as T | undefined)}
          >
            <option value="">Todos</option>
            {(Object.keys(opcoes) as T[]).filter((v) => !atalhos.includes(v)).map((v) => (
              <option key={v} value={v}>{opcoes[v]}</option>
            ))}
          </select>
        </label>
      </div>
      <div className="flex gap-1 rounded-xl bg-papel p-1">
        {[undefined, ...atalhos].map((v) => (
          <button
            type="button"
            key={v ?? 'todos'}
            aria-pressed={valor === v}
            onClick={() => selecionar(v)}
            className={cn(
              'min-h-10 grow cursor-pointer rounded-lg px-1 text-[13px] font-semibold sm:text-sm lg:min-h-9',
              valor === v ? 'bg-ink text-white' : 'text-suave hover:bg-superficie hover:text-ink',
            )}
          >
            {v ? opcoes[v] : 'Todos'}
          </button>
        ))}
      </div>
    </fieldset>
  )
}

export function FiltrosVendas({ filtros, preVendas }: {
  filtros: FiltrosVip
  preVendas: { id: string; titulo: string }[]
}) {
  const router = useRouter()
  const [pendente, iniciar] = useTransition()
  const [atuais, exibir] = useOptimistic(filtros)
  const extras = [atuais.pre_venda, atuais.de, atuais.ate, atuais.caixa].filter(Boolean).length
  const [expandido, expandir] = useState(extras > 0)

  function aplicar(novos: Partial<FiltrosVip>) {
    const proximos = { ...atuais, ...novos }
    iniciar(() => {
      exibir(proximos)
      router.push(linkVip(proximos), { scroll: false })
    })
  }

  return (
    <Card className="mb-4 px-4 pt-2 pb-2 lg:px-5 xl:pt-3 xl:pb-4">
      <div className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
        <Opcoes titulo="Pagamento" icone={CircleDollarSign} opcoes={PAGAMENTOS} atalhos={['pago', 'em_aberto']}
          valor={atuais.pagamento} selecionar={(pagamento) => aplicar({ pagamento })} />
        <Opcoes titulo="Frete" icone={Truck} opcoes={FRETES} atalhos={['fixo_15', 'outros']}
          valor={atuais.frete} selecionar={(frete) => aplicar({ frete })} />
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-linha pt-2 xl:mt-4 xl:pt-4">
        <button type="button" aria-expanded={expandido} aria-controls="filtros-adicionais"
          onClick={() => expandir(!expandido)} className="flex min-h-10 items-center gap-2 text-[13px] font-semibold xl:hidden">
          <SlidersHorizontal className="size-4" aria-hidden />
          Mais filtros{extras > 0 && ` (${extras})`}
        </button>
        <div id="filtros-adicionais" className={cn(
          'order-last w-full min-w-0 grid-cols-2 items-center gap-2 pb-2 xl:order-none xl:grid xl:flex-1 xl:grid-cols-[minmax(0,1fr)_auto_auto_auto] xl:pb-0',
          expandido ? 'grid' : 'hidden',
        )}>
          <select aria-label="Pré-venda" value={atuais.pre_venda ?? ''} className={cn(campo, 'col-span-2 xl:col-auto')}
            onChange={(e) => aplicar({ pre_venda: e.target.value })}>
            <option value="">Todas as pré-vendas</option>
            {preVendas.map((p) => <option key={p.id} value={p.id}>{p.titulo}</option>)}
          </select>
          {(['de', 'ate'] as const).map((chave) => (
            <label key={chave} className="flex min-w-0 flex-col gap-1 xl:flex-row xl:items-center xl:gap-2">
              <span className="tipo-rotulo text-suave">{chave === 'de' ? 'De' : 'Até'}</span>
              <input className={campo} type="date" value={atuais[chave] ?? ''}
                onChange={(e) => aplicar({ [chave]: e.target.value })} />
            </label>
          ))}
          <label className="flex cursor-pointer items-center gap-2 text-[13px] font-medium xl:px-2">
            <input type="checkbox" checked={!!atuais.caixa} className="size-4 accent-ink"
              onChange={(e) => aplicar({ caixa: e.target.checked ? 'aberta' : undefined })} />
            Caixas abertas
          </label>
        </div>
        <button type="button" disabled={!Object.values(atuais).some(Boolean)}
          onClick={() => aplicar(filtrosVip({}))}
          className="flex min-h-10 cursor-pointer items-center justify-end gap-1.5 text-[13px] font-semibold hover:underline disabled:cursor-default disabled:text-sutil disabled:no-underline">
          {pendente ? <LoaderCircle aria-label="Atualizando" className="size-4 animate-spin" /> : <RotateCcw aria-hidden className="size-4" />}
          Limpar filtros
        </button>
      </div>
    </Card>
  )
}
