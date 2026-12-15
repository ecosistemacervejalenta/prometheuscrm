'use client'
import { useTransition } from 'react'
import { useAvisos } from '@/components/ui/toaster'
import { definirAcompanhamento } from '../actions'
import { ETAPAS, type StatusAcompanhamento } from '../status'

export function SeletorAcompanhamento({ id, status }: { id: string; status: string | null }) {
  const [pendente, iniciar] = useTransition()
  const avisar = useAvisos()
  return <label className="flex flex-col gap-1 text-[13px] font-semibold text-suave">Acompanhamento do cliente
    <select aria-label="Acompanhamento do cliente" value={status ?? ''} disabled={pendente} className="h-11 rounded-xl border border-linha bg-superficie px-3 text-sm text-ink" onChange={(e) => {
      const valor = e.target.value as StatusAcompanhamento
      if (!valor) return
      iniciar(async () => { const r = await definirAcompanhamento(id, valor); if (r.mensagem) avisar(r.mensagem, r.ok === false ? 'erro' : 'sucesso') })
    }}>
      <option value="" disabled>Selecione o status</option>
      {ETAPAS.map((etapa) => <option key={etapa.id} value={etapa.id}>{etapa.titulo}</option>)}
    </select>
  </label>
}
