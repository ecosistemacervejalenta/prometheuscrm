'use client'

import { LoaderCircle } from 'lucide-react'
import { useId, type ReactNode } from 'react'

import { cn } from '@/lib/utils'

/** Texto visível com o motivo de um interruptor desabilitado (fica logo abaixo dele). */
export function MotivoDesabilitado({ id, children, className }: { id?: string; children: ReactNode; className?: string }) {
  return (
    <span id={id} className={cn('block text-[12px] leading-4 text-suave', className)}>
      {children}
    </span>
  )
}

/**
 * Interruptor liga/desliga (role="switch"). Só desenha: quem usa decide se pede confirmação.
 * Desabilitado mostra o motivo como texto visível logo abaixo (e em `title`). Quem já desenha o
 * motivo em outro lugar (ex.: abaixo de uma linha com o rótulo) passa `motivoAbaixo={false}`.
 */
export function Interruptor({
  ligado,
  aoAlternar,
  rotulo,
  desabilitado = false,
  motivo,
  motivoAbaixo = true,
  idMotivo,
  carregando = false,
  tamanho = 'md',
}: {
  ligado: boolean
  aoAlternar: () => void
  /** Texto para leitores de tela ("Ligar a rotina Boas-vindas"). */
  rotulo: string
  desabilitado?: boolean
  /** Por que está desabilitado (ex.: "Só administradores ligam rotinas."). */
  motivo?: string
  /** false = quem usa desenha o motivo (com <MotivoDesabilitado id={idMotivo}>). */
  motivoAbaixo?: boolean
  /** id do texto do motivo desenhado fora (para aria-describedby). */
  idMotivo?: string
  carregando?: boolean
  tamanho?: 'sm' | 'md'
}) {
  const idProprio = useId()
  const mostrarMotivo = desabilitado && Boolean(motivo)
  const descritoPor = mostrarMotivo ? (motivoAbaixo ? idProprio : idMotivo) : undefined
  const botao = (
    <button
      type="button"
      role="switch"
      aria-checked={ligado}
      aria-label={rotulo}
      aria-describedby={descritoPor}
      title={desabilitado ? motivo : rotulo}
      disabled={desabilitado || carregando}
      onClick={aoAlternar}
      className={cn(
        'relative inline-flex shrink-0 items-center rounded-full transition-colors outline-none focus-visible:ring-4 focus-visible:ring-volt/30',
        'disabled:cursor-not-allowed disabled:opacity-50',
        tamanho === 'sm' ? 'h-6 w-10' : 'h-7 w-12',
        ligado ? 'bg-sucesso' : 'bg-ink/20',
      )}
    >
      <span
        className={cn(
          'grid place-items-center rounded-full bg-white shadow-sm transition-transform',
          tamanho === 'sm' ? 'size-5' : 'size-6',
          ligado ? (tamanho === 'sm' ? 'translate-x-[18px]' : 'translate-x-[22px]') : 'translate-x-0.5',
        )}
      >
        {carregando && <LoaderCircle className="size-3.5 animate-spin text-suave" aria-hidden />}
      </span>
    </button>
  )
  if (!mostrarMotivo || !motivoAbaixo) return botao
  return (
    <span className="inline-flex flex-col items-start gap-1">
      {botao}
      <MotivoDesabilitado id={idProprio}>{motivo}</MotivoDesabilitado>
    </span>
  )
}
