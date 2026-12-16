'use client'

import { useState, useTransition, type FormEvent } from 'react'
import { ExternalLink, Save, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useAvisos } from '@/components/ui/toaster'
import { salvarRastreio } from '../actions'
import { linkDoRastreio } from '../rastreio'

export function ControleRastreio({ pedidoId, rastreio }: { pedidoId: string; rastreio: string | null }) {
  const [valor, setValor] = useState(rastreio ?? '')
  const [pendente, iniciar] = useTransition()
  const avisar = useAvisos()
  const href = rastreio ? linkDoRastreio(rastreio) : null
  function salvar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault()
    iniciar(async () => {
      const resultado = await salvarRastreio(pedidoId, valor)
      if (resultado.mensagem) avisar(resultado.mensagem, resultado.ok === false ? 'erro' : 'sucesso')
    })
  }
  function remover() {
    if (!window.confirm('Remover o rastreio exibido ao cliente?')) return
    iniciar(async () => {
      const resultado = await salvarRastreio(pedidoId, null)
      if (resultado.ok) setValor('')
      if (resultado.mensagem) avisar(resultado.mensagem, resultado.ok === false ? 'erro' : 'sucesso')
    })
  }
  return <div className="space-y-4">
    <p className="text-sm leading-6 text-suave">Informe o link da transportadora ou o código de rastreio para o cliente consultar sua entrega.</p>
    <form onSubmit={salvar} className="space-y-3">
      <label htmlFor={`rastreio-${pedidoId}`} className="block text-sm font-semibold">Link ou código de rastreio</label>
      <input id={`rastreio-${pedidoId}`} type="text" inputMode="url" maxLength={2048} autoComplete="off" placeholder="https://transportadora.com.br/..." value={valor} onChange={(e) => setValor(e.target.value)} className="h-11 w-full rounded-xl border border-linha bg-superficie px-3 text-sm outline-none focus:border-ink focus:ring-4 focus:ring-volt/25" />
      <div className="flex flex-wrap items-center gap-2"><Button type="submit" tamanho="sm" carregando={pendente} disabled={!valor.trim() || valor.trim() === (rastreio ?? '')}><Save /> Salvar rastreio</Button>{rastreio && <Button type="button" tamanho="sm" variante="fantasma" disabled={pendente} onClick={remover}><Trash2 /> Remover</Button>}{href && <a className="inline-flex items-center gap-1 text-sm font-semibold text-volt-700 underline" href={href} target="_blank" rel="noopener noreferrer">Abrir link <ExternalLink className="size-3.5" aria-hidden /></a>}</div>
    </form>
  </div>
}
