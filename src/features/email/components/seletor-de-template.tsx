'use client'

import Link from 'next/link'
import { useId } from 'react'

import { Badge } from '@/components/ui/badge'
import { formatarDataHora } from '@/lib/format'
import { cn } from '@/lib/utils'

import { temLinkDescadastro } from '../variaveis'

import { MiniaturaEmail } from './miniatura-email'

type TemplateParaEscolher = { id: string; nome: string; html: string; assunto: string | null; atualizado_em: string }

/**
 * Escolha do layout (campanha, rotina): grade de cartões com miniatura. Cada cartão é uma opção
 * de rádio (setas do teclado funcionam). Avisa quando o layout não tem o link de descadastro
 * (o envio é bloqueado) ou ainda não foi salvo no editor (sem HTML).
 */
export function SeletorDeTemplate({
  templates,
  valor,
  aoEscolher,
}: {
  templates: Array<TemplateParaEscolher>
  valor: string | null
  aoEscolher: (id: string) => void
}) {
  const grupo = useId()

  if (!templates.length) {
    return (
      <p className="rounded-xl border border-dashed border-linha-forte px-4 py-6 text-center text-sm text-suave">
        Nenhum layout ainda.{' '}
        <Link href="/email/templates/novo" className="font-semibold text-volt-700 underline underline-offset-2 hover:text-ink">
          Criar um layout
        </Link>
      </p>
    )
  }

  return (
    <div role="radiogroup" aria-label="Layout do e-mail" className="grid grid-cols-[repeat(auto-fill,minmax(188px,1fr))] gap-3">
      {templates.map((t) => {
        const escolhido = valor === t.id
        const semHtml = !t.html.trim()
        return (
          <label
            key={t.id}
            className={cn(
              'group flex cursor-pointer flex-col gap-2 rounded-cartao border bg-superficie p-2.5 transition-colors',
              'has-[:focus-visible]:ring-4 has-[:focus-visible]:ring-volt/30',
              escolhido ? 'border-ink ring-1 ring-ink' : 'border-linha hover:border-linha-forte',
            )}
          >
            <input
              type="radio"
              name={grupo}
              value={t.id}
              checked={escolhido}
              onChange={() => aoEscolher(t.id)}
              className="sr-only"
            />
            <MiniaturaEmail html={t.html} largura={166} altura={208} className="mx-auto" />
            <span className="min-w-0 px-0.5">
              <span className="block truncate text-[14px] font-semibold text-ink">{t.nome}</span>
              <span className="block truncate text-[12px] text-suave">{t.assunto?.trim() || 'Sem assunto sugerido'}</span>
              <span className="block text-[12px] text-sutil">Atualizado em {formatarDataHora(t.atualizado_em)}</span>
            </span>
            {(semHtml || !temLinkDescadastro(t.html)) && (
              <span className="px-0.5">
                {semHtml ? (
                  <Badge tom="alerta">Abra e salve no editor</Badge>
                ) : (
                  <Badge tom="perigo">Sem link de descadastro</Badge>
                )}
              </span>
            )}
          </label>
        )
      })}
    </div>
  )
}
