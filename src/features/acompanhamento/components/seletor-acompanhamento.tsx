'use client'

import { ChevronDown, LoaderCircle } from 'lucide-react'
import { useOptimistic, useTransition } from 'react'

import { useAvisos } from '@/components/ui/toaster'
import { cn } from '@/lib/utils'

import { definirAcompanhamento } from '../actions'
import { ETAPAS, type StatusAcompanhamento } from '../status'
import { visualDaEtapa } from '../visual'

/**
 * Etapa que o cliente vê no acompanhamento da Caixa VIP.
 * `campo`: rótulo + caixa de seleção (cabeçalho do pedido).
 * `etapa`: pílula com a cor e o ícone da etapa, para bater o olho nas listas.
 */
export function SeletorAcompanhamento({
  id,
  status,
  variante = 'campo',
  className,
}: {
  id: string
  status: string | null
  variante?: 'campo' | 'etapa'
  className?: string
}) {
  const [pendente, iniciar] = useTransition()
  const [atual, exibir] = useOptimistic(status)
  const avisar = useAvisos()

  function mudar(valor: string) {
    if (!valor) return
    iniciar(async () => {
      exibir(valor)
      const r = await definirAcompanhamento(id, valor as StatusAcompanhamento)
      if (r.mensagem) avisar(r.mensagem, r.ok === false ? 'erro' : 'sucesso')
    })
  }

  const opcoes = (
    <>
      <option value="" disabled>
        Selecione o status
      </option>
      {ETAPAS.map((etapa) => (
        <option key={etapa.id} value={etapa.id}>
          {etapa.titulo}
        </option>
      ))}
    </>
  )

  if (variante === 'etapa') {
    const etapa = ETAPAS.find((e) => e.id === atual)
    const visual = visualDaEtapa(etapa?.id)
    const Icone = visual.icone
    return (
      <label
        title={etapa ? `O cliente vê: ${etapa.titulo}` : 'Escolha a etapa que o cliente vê no acompanhamento'}
        className={cn(
          'relative flex h-10 w-full items-center gap-2 rounded-xl px-3 text-[13px] font-semibold ring-1 ring-inset lg:h-9',
          'focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-volt-600',
          visual.fundo,
          visual.contorno,
          !etapa && 'text-suave',
          className,
        )}
      >
        {pendente ? (
          <LoaderCircle className="size-4 shrink-0 animate-spin text-suave" aria-hidden />
        ) : (
          <Icone className={cn('size-4 shrink-0', visual.tinta)} aria-hidden />
        )}
        <span className="min-w-0 flex-1 truncate">{etapa?.curto ?? 'Definir etapa'}</span>
        <ChevronDown className="size-3.5 shrink-0 text-suave" aria-hidden />
        <select
          aria-label="Acompanhamento do cliente"
          value={atual ?? ''}
          disabled={pendente}
          onChange={(e) => mudar(e.target.value)}
          className="absolute inset-0 w-full cursor-pointer opacity-0 disabled:cursor-wait"
        >
          {opcoes}
        </select>
      </label>
    )
  }

  return (
    <label className={cn('flex flex-col gap-1 text-[13px] font-semibold text-suave', className)}>
      Acompanhamento do cliente
      <select
        aria-label="Acompanhamento do cliente"
        value={atual ?? ''}
        disabled={pendente}
        onChange={(e) => mudar(e.target.value)}
        className="h-11 rounded-xl border border-linha bg-superficie px-3 text-sm text-ink"
      >
        {opcoes}
      </select>
    </label>
  )
}
