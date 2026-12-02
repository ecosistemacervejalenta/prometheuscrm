'use client'

import { Monitor, Smartphone } from 'lucide-react'
import { useRef, useState } from 'react'

import { cn } from '@/lib/utils'

type Tela = 'computador' | 'celular'

/**
 * O e-mail exatamente como o cliente vê, numa moldura isolada: sem scripts (sandbox) e com os
 * links desativados (o HTML já chega tratado por htmlParaVer) — clicar aqui nunca conta como
 * clique do cliente nem o descadastra. Dá para ver na largura do computador ou do celular.
 */
export function VisualizadorDeEmail({ html, titulo }: { html: string; titulo: string }) {
  const [tela, setTela] = useState<Tela>('computador')
  const [altura, setAltura] = useState(900)
  const moldura = useRef<HTMLIFrameElement>(null)

  const medir = () => {
    const doc = moldura.current?.contentDocument
    if (doc?.documentElement) setAltura(Math.max(480, doc.documentElement.scrollHeight + 8))
  }
  const trocar = (nova: Tela) => {
    setTela(nova)
    // A altura muda com a largura: mede de novo depois que a moldura se ajustar.
    requestAnimationFrame(() => requestAnimationFrame(medir))
  }

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <p className="text-[13px] text-suave">Exatamente como o cliente vê. Aqui os links ficam desativados.</p>
        <div role="group" aria-label="Largura da tela" className="flex rounded-xl border border-linha bg-papel p-1">
          {(
            [
              ['computador', 'Computador', Monitor],
              ['celular', 'Celular', Smartphone],
            ] as const
          ).map(([valor, rotulo, Icone]) => (
            <button
              key={valor}
              type="button"
              onClick={() => trocar(valor)}
              aria-pressed={tela === valor}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-semibold transition-colors',
                tela === valor ? 'bg-superficie text-ink shadow-cartao ring-1 ring-linha' : 'text-suave hover:text-ink',
              )}
            >
              <Icone className="size-4" aria-hidden /> {rotulo}
            </button>
          ))}
        </div>
      </div>
      <div className="flex justify-center rounded-2xl bg-papel p-2 lg:p-6">
        <iframe
          ref={moldura}
          title={titulo}
          srcDoc={html}
          sandbox="allow-same-origin"
          referrerPolicy="no-referrer"
          onLoad={medir}
          style={{ height: altura }}
          className={cn('w-full rounded-xl border border-linha bg-white shadow-cartao', tela === 'celular' ? 'max-w-[390px]' : 'max-w-[680px]')}
        />
      </div>
    </div>
  )
}
