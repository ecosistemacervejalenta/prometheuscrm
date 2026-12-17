'use client'

import { Check } from 'lucide-react'
import { useState, useTransition, type FormEvent } from 'react'

import { Button } from '@/components/ui/button'
import { useAvisos } from '@/components/ui/toaster'
import { cn } from '@/lib/utils'

import { salvarCpfDoCliente } from '../actions'

/** "52998224725" → "529.982.247-25" enquanto digita. */
function mascara(texto: string) {
  const d = texto.replace(/\D/g, '').slice(0, 11)
  return d
    .replace(/^(\d{3})(\d)/, '$1.$2')
    .replace(/^(\d{3})\.(\d{3})(\d)/, '$1.$2.$3')
    .replace(/^(\d{3})\.(\d{3})\.(\d{3})(\d)/, '$1.$2.$3-$4')
}

/** CPF do cliente para a nota: grava no cadastro (fica para as próximas). Sem pedido = da página do cliente ou do Atendimento. */
export function CampoCpf({ pedidoId = null, clienteId, className }: { pedidoId?: string | null; clienteId: string; className?: string }) {
  const [texto, setTexto] = useState('')
  const [pendente, iniciar] = useTransition()
  const avisar = useAvisos()

  function salvar(evento: FormEvent) {
    evento.preventDefault()
    iniciar(async () => {
      const r = await salvarCpfDoCliente(pedidoId, clienteId, texto)
      if (r.mensagem) avisar(r.mensagem, r.ok === false ? 'erro' : 'sucesso')
      if (r.ok !== false) setTexto('')
    })
  }

  return (
    <form onSubmit={salvar} className={cn('flex items-center gap-1.5', className)}>
      <input
        value={texto}
        onChange={(e) => setTexto(mascara(e.target.value))}
        inputMode="numeric"
        autoComplete="off"
        placeholder="000.000.000-00"
        aria-label="CPF do cliente"
        className="tipo-dado h-9 min-w-0 flex-1 rounded-lg border border-linha bg-superficie px-2.5 text-[13px] outline-none focus:border-ink focus:ring-4 focus:ring-volt/25 lg:h-8"
      />
      <Button type="submit" tamanho="sm" carregando={pendente} disabled={texto.replace(/\D/g, '').length !== 11}>
        <Check /> Salvar CPF
      </Button>
    </form>
  )
}
