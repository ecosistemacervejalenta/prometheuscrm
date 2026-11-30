'use client'

import { Mail, Monitor, Smartphone } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { cn } from '@/lib/utils'

import { paraPrevia } from '../variaveis'

type Modo = 'computador' | 'celular'

const MODOS: Array<{ id: Modo; rotulo: string; Icone: typeof Monitor }> = [
  { id: 'computador', rotulo: 'Computador', Icone: Monitor },
  { id: 'celular', rotulo: 'Celular', Icone: Smartphone },
]

/** Links da prévia abrem em outra aba (dentro do quadro, a loja recusaria abrir). */
function comLinksEmNovaAba(html: string): string {
  const base = '<base target="_blank">'
  return /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, (m) => `${m}${base}`) : `${base}${html}`
}

/**
 * Prévia de um e-mail como o cliente vê: nome de exemplo, rodapé da empresa e o link de
 * descadastro desativado (paraPrevia). Alterna Computador (600 px ou mais) e Celular (375 px).
 * O quadro não roda scripts (sandbox sem allow-scripts); links abrem em outra aba, ainda dentro do
 * sandbox (sem allow-popups-to-escape-sandbox). A altura acompanha o conteúdo.
 */
export function PreviaEmail({
  html,
  rodapeEmpresa,
  primeiroNome,
  alturaMinima = 480,
}: {
  html: string
  rodapeEmpresa?: string | null
  primeiroNome?: string
  alturaMinima?: number
}) {
  const [modo, setModo] = useState<Modo>('computador')
  const [altura, setAltura] = useState(alturaMinima)
  const quadro = useRef<HTMLIFrameElement>(null)

  const documento = useMemo(
    () => comLinksEmNovaAba(paraPrevia(html, rodapeEmpresa, primeiroNome)),
    [html, rodapeEmpresa, primeiroNome],
  )

  const medir = useCallback(() => {
    const corpo = quadro.current?.contentDocument?.body
    if (!corpo) return
    setAltura(Math.max(alturaMinima, Math.ceil(corpo.scrollHeight) + 4))
  }, [alturaMinima])

  // Trocou a largura: o texto quebra diferente, então mede de novo depois de desenhar.
  useEffect(() => {
    const quadroAnimacao = requestAnimationFrame(() => medir())
    return () => cancelAnimationFrame(quadroAnimacao)
  }, [modo, medir])

  return (
    <div className="space-y-3">
      <div role="group" aria-label="Tamanho da tela" className="inline-flex rounded-xl border border-linha bg-superficie p-1">
        {MODOS.map(({ id, rotulo, Icone }) => (
          <button
            key={id}
            type="button"
            aria-pressed={modo === id}
            onClick={() => setModo(id)}
            className={cn(
              'inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-[13px] font-semibold transition-colors lg:h-8',
              modo === id ? 'bg-ink text-white' : 'text-suave hover:text-ink',
            )}
          >
            <Icone className="size-4" aria-hidden />
            {rotulo}
          </button>
        ))}
      </div>

      {html.trim() ? (
        <div className="overflow-x-auto rounded-xl bg-papel p-3 sm:p-4">
          <iframe
            ref={quadro}
            title="Prévia do e-mail"
            srcDoc={documento}
            sandbox="allow-same-origin allow-popups"
            onLoad={medir}
            className={cn(
              'mx-auto block rounded-lg border-0 bg-white shadow-cartao',
              modo === 'celular' ? 'w-[375px]' : 'w-full min-w-[600px]',
            )}
            style={{ height: altura }}
          />
        </div>
      ) : (
        <div className="flex flex-col items-center justify-center gap-2 rounded-xl bg-papel px-6 py-12 text-center text-sm text-suave" style={{ minHeight: alturaMinima / 2 }}>
          <Mail className="size-6 text-sutil" aria-hidden />
          Este layout ainda não tem HTML. Abra no editor e salve para ver a prévia.
        </div>
      )}
    </div>
  )
}
