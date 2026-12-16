'use client'

import { useState } from 'react'
import { Check, Copy } from 'lucide-react'
import { copiarTexto } from '@/features/pre-vendas/publico/estilos'

export function CopiarCodigoRastreio({ codigo }: { codigo: string }) {
  const [aviso, setAviso] = useState('')
  async function copiar() {
    const copiado = await copiarTexto(codigo)
    setAviso(copiado ? 'Código copiado' : 'Selecione o código para copiar')
  }
  return <div className="mt-2"><div className="flex flex-wrap items-center gap-2"><span className="font-mono text-sm font-semibold break-all text-ink select-all">{codigo}</span><button type="button" onClick={copiar} aria-label="Copiar código de rastreio" className="inline-flex h-9 items-center gap-1 rounded-lg border border-linha bg-superficie px-2 text-xs font-semibold hover:bg-papel">{aviso === 'Código copiado' ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />} Copiar</button></div><p className="mt-2 text-xs text-suave">Consulte este código no site da transportadora.</p><p className="text-xs text-suave" aria-live="polite">{aviso}</p></div>
}
