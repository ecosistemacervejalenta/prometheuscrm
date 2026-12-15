'use client'

import { Check, Copy, ExternalLink } from 'lucide-react'
import { useState } from 'react'

import { formatarDataHora, formatarMoeda } from '@/lib/format'
import type { comprovantesMercadoPago } from '../comprovantes'

export function ConsultaMercadoPago({ pagamento, varios }: {
  pagamento: ReturnType<typeof comprovantesMercadoPago>[number]
  varios: boolean
}) {
  const [aviso, avisar] = useState('')
  const { href, id, tipo, valor, pagoEm } = pagamento

  async function copiar() {
    try {
      await navigator.clipboard.writeText(id)
      avisar('Copiado')
    } catch {
      avisar('Selecione e copie o código')
    }
    setTimeout(() => avisar(''), 3000)
  }

  return (
    <div className="flex min-w-0 flex-col items-start gap-0.5 print:hidden">
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        title="Abrir Atividade no Mercado Pago em outra aba"
        className="inline-flex min-h-6 items-center gap-1 rounded-lg border border-linha px-2 text-xs font-semibold hover:bg-papel"
      >
        Mercado Pago{varios && ` · ${formatarMoeda(valor)}`}
        <ExternalLink className="size-3 shrink-0" aria-hidden />
      </a>
      <div className="flex max-w-full flex-wrap items-center gap-x-1 text-[11px] leading-4 text-suave">
        <span className="tipo-dado text-[11px] wrap-anywhere select-all">{id}</span>
        <button
          type="button"
          onClick={copiar}
          aria-label={`Copiar código de ${tipo.toLowerCase()} ${id}`}
          title="Copiar código para buscar no Mercado Pago"
          className="inline-flex min-h-6 min-w-6 items-center justify-center gap-1 rounded hover:bg-papel hover:text-ink"
        >
          {aviso === 'Copiado' ? <Check className="size-3.5 text-sucesso" aria-hidden /> : <Copy className="size-3.5" aria-hidden />}
          <span aria-live="polite">{aviso}</span>
        </button>
      </div>
      {pagoEm && <span className="text-[11px] leading-4 text-suave">{formatarDataHora(pagoEm)}</span>}
    </div>
  )
}
