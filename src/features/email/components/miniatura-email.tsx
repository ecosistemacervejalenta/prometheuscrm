import { Mail } from 'lucide-react'

import { cn } from '@/lib/utils'

import { paraPrevia } from '../variaveis'

/** Largura de desenho do e-mail (o MJML gera 600 px). */
const LARGURA_EMAIL = 600

/**
 * Miniatura de um layout: o HTML desenhado num iframe de 600 px e reduzido. Sem scripts, sem
 * clique (quem estiver por fora — cartão, opção do seletor — recebe o clique).
 * Serve no servidor e no cliente (sem hooks).
 */
export function MiniaturaEmail({
  html,
  rodapeEmpresa,
  largura = 240,
  altura = 300,
  className,
}: {
  html: string
  rodapeEmpresa?: string | null
  largura?: number
  altura?: number
  className?: string
}) {
  const escala = largura / LARGURA_EMAIL
  return (
    <div
      className={cn('relative shrink-0 overflow-hidden rounded-lg border border-linha bg-papel', className)}
      style={{ width: largura, height: altura }}
      aria-hidden
    >
      {html.trim() ? (
        <iframe
          title="Miniatura do layout"
          srcDoc={paraPrevia(html, rodapeEmpresa)}
          sandbox=""
          loading="lazy"
          tabIndex={-1}
          className="pointer-events-none absolute top-0 left-0 origin-top-left border-0 bg-white"
          style={{ width: LARGURA_EMAIL, height: Math.ceil(altura / escala), transform: `scale(${escala})` }}
        />
      ) : (
        <div className="flex h-full flex-col items-center justify-center gap-2 px-4 text-center text-[13px] text-suave">
          <Mail className="size-6 text-sutil" aria-hidden />
          Sem prévia: abra e salve no editor.
        </div>
      )}
    </div>
  )
}
