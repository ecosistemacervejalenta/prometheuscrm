'use client'

import { LoaderCircle, Users } from 'lucide-react'

import { formatarNumero, plural } from '@/lib/format'
import { cn } from '@/lib/utils'

import { bloqueioCurto } from '../rotulos'
import type { ContagemPublico as Contagem } from '../tipos'

/**
 * "N podem receber · M bloqueados (12 sem e-mail · 3 recusaram)". Mostra o público REAL; no modo
 * de teste explica para quem vai de fato.
 */
export function ContagemPublico({
  contagem,
  contando,
  erro,
  aoRecontar,
  modoTeste,
  emailsTeste,
  className,
}: {
  contagem: Contagem | null
  contando: boolean
  /** Por que não deu para contar (filtro inválido ou falha do banco). */
  erro?: string | null
  /** Botão "Contar de novo" quando a contagem falhou. */
  aoRecontar?: () => void
  modoTeste: boolean
  emailsTeste: string[]
  className?: string
}) {
  const bloqueados = contagem ? contagem.total - contagem.elegiveis : 0
  const motivos = contagem ? Object.entries(contagem.bloqueados).sort((a, b) => b[1] - a[1]) : []

  return (
    <div className={cn('rounded-xl bg-papel p-4', className)} aria-live="polite">
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <p className="flex items-center gap-2">
          {contando ? (
            <LoaderCircle className="size-4 animate-spin text-suave" aria-label="Contando" />
          ) : (
            <Users className="size-4 text-suave" aria-hidden />
          )}
          <span className="tipo-numero text-[24px] leading-7">{contagem ? formatarNumero(contagem.elegiveis) : '—'}</span>
          <span className="text-[14px] font-semibold">podem receber</span>
        </p>
        {contagem && bloqueados > 0 && (
          <p className="text-[14px] text-suave">
            <span className="tipo-dado font-semibold text-ink">{formatarNumero(bloqueados)}</span> bloqueados
          </p>
        )}
      </div>
      {contagem && motivos.length > 0 && (
        <p className="mt-1 text-[13px] text-suave">{motivos.map(([motivo, n]) => bloqueioCurto(motivo, n)).join(' · ')}</p>
      )}
      {contagem && contagem.elegiveis > 0 && (
        <p className="mt-1 text-[12px] text-sutil">
          {contagem.inscritos === contagem.elegiveis
            ? 'Todos aceitaram receber e-mail.'
            : `${plural(contagem.inscritos, 'aceitou', 'aceitaram')} receber explicitamente; os outros não recusaram.`}
        </p>
      )}
      {!contagem && !contando && (
        <p className="mt-1 text-[13px] text-perigo">
          {erro ?? 'Não foi possível contar agora.'}
          {aoRecontar && (
            <>
              {' '}
              <button type="button" onClick={aoRecontar} className="font-semibold text-ink underline underline-offset-2">
                Contar de novo
              </button>
            </>
          )}
        </p>
      )}
      {modoTeste && (
        <p className="mt-2 border-t border-linha pt-2 text-[13px] text-alerta">
          Modo de teste: o envio vai de fato só para{' '}
          {emailsTeste.length ? <span className="font-medium break-all">{emailsTeste.join(', ')}</span> : 'os e-mails de teste (nenhum cadastrado)'}.
        </p>
      )}
    </div>
  )
}
