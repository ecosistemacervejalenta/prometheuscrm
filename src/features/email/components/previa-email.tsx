'use client'

import { Mail, Maximize2, Monitor, Smartphone, X } from 'lucide-react'
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'

import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

import { paraPrevia } from '../variaveis'

type Modo = 'computador' | 'celular'

const MODOS: Array<{ id: Modo; rotulo: string; Icone: typeof Monitor }> = [
  { id: 'computador', rotulo: 'Computador', Icone: Monitor },
  { id: 'celular', rotulo: 'Celular', Icone: Smartphone },
]

/** Largura de desenho de cada modo (o MJML gera 600 px; celular = 375 px). */
const LARGURA: Record<Modo, number> = { computador: 600, celular: 375 }

/** Links da prévia abrem em outra aba (dentro do quadro, a loja recusaria abrir). */
function comLinksEmNovaAba(html: string): string {
  const base = '<base target="_blank">'
  return /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, (m) => `${m}${base}`) : `${base}${html}`
}

function SeletorModo({ modo, aoMudar }: { modo: Modo; aoMudar: (modo: Modo) => void }) {
  return (
    <div role="group" aria-label="Tamanho da tela" className="inline-flex rounded-xl border border-linha bg-superficie p-1">
      {MODOS.map(({ id, rotulo, Icone }) => (
        <button
          key={id}
          type="button"
          aria-pressed={modo === id}
          onClick={() => aoMudar(id)}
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
  )
}

/**
 * O e-mail desenhado na largura do modo (Computador: 600 px ou o espaço livre, se for maior;
 * Celular: 375 px) e REDUZIDO para caber quando o espaço é menor — a coluna da campanha tem ~320 px
 * e cortava o e-mail. A altura acompanha o conteúdo (medida no corpo do quadro, sem a redução).
 */
function QuadroEmail({ documento, modo, alturaMinima }: { documento: string; modo: Modo; alturaMinima: number }) {
  const area = useRef<HTMLDivElement>(null)
  const quadro = useRef<HTMLIFrameElement>(null)
  const [disponivel, setDisponivel] = useState<number | null>(null)
  const [altura, setAltura] = useState(alturaMinima)

  // Largura livre: muda com a janela, com a coluna da página e ao abrir a janela "tamanho real".
  useEffect(() => {
    const el = area.current
    if (!el) return
    const observador = new ResizeObserver(([entrada]) => setDisponivel(Math.floor(entrada.contentRect.width)))
    observador.observe(el)
    return () => observador.disconnect()
  }, [])

  const larguraDesenho = modo === 'celular' ? LARGURA.celular : Math.max(LARGURA.computador, disponivel ?? 0)
  const escala = disponivel ? Math.min(1, disponivel / larguraDesenho) : 1

  const medir = useCallback(() => {
    const corpo = quadro.current?.contentDocument?.body
    if (!corpo) return
    setAltura(Math.max(alturaMinima, Math.ceil(corpo.scrollHeight) + 4))
  }, [alturaMinima])

  // Mudou a largura do desenho: o texto quebra diferente, então mede de novo depois de desenhar.
  useEffect(() => {
    const quadroAnimacao = requestAnimationFrame(() => medir())
    return () => cancelAnimationFrame(quadroAnimacao)
  }, [larguraDesenho, medir])

  return (
    <div ref={area} className="w-full overflow-hidden">
      <div
        className="relative mx-auto overflow-hidden rounded-lg bg-white shadow-cartao"
        style={{ width: Math.round(larguraDesenho * escala), height: Math.round(altura * escala) }}
      >
        <iframe
          ref={quadro}
          title="Prévia do e-mail"
          srcDoc={documento}
          sandbox="allow-same-origin allow-popups"
          onLoad={medir}
          className="absolute top-0 left-0 origin-top-left border-0 bg-white"
          style={{ width: larguraDesenho, height: altura, transform: escala < 1 ? `scale(${escala})` : undefined }}
        />
      </div>
      {escala < 1 && (
        <p className="mt-2 text-center text-xs text-suave">Reduzida a {Math.round(escala * 100)}% para caber aqui.</p>
      )}
    </div>
  )
}

/** Janela com o e-mail no tamanho real (rolagem só na vertical). Esc, "Fechar" ou clique fora fecham. */
function JanelaTamanhoReal({
  aberta,
  aoFechar,
  documento,
  modo,
  aoMudarModo,
  alturaMinima,
}: {
  aberta: boolean
  aoFechar: () => void
  documento: string
  modo: Modo
  aoMudarModo: (modo: Modo) => void
  alturaMinima: number
}) {
  const janela = useRef<HTMLDialogElement>(null)
  const id = useId()

  useEffect(() => {
    const d = janela.current
    if (!d) return
    if (aberta && !d.open) d.showModal()
    if (!aberta && d.open) d.close()
  }, [aberta])

  return (
    <dialog
      ref={janela}
      aria-labelledby={id}
      onClose={() => aberta && aoFechar()}
      // O conteúdo ocupa a janela inteira: clique no próprio <dialog> é clique no fundo escuro.
      onClick={(e) => {
        if (e.target === e.currentTarget) aoFechar()
      }}
      className="m-auto h-[calc(100dvh-32px)] max-h-none w-[min(760px,calc(100vw-32px))] max-w-none flex-col overflow-hidden rounded-cartao bg-superficie p-0 text-ink shadow-flutuante backdrop:bg-ink/50 open:flex"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-linha px-5 py-3">
        <h2 id={id} className="tipo-h3">
          Prévia em tamanho real
        </h2>
        <div className="flex items-center gap-2">
          <SeletorModo modo={modo} aoMudar={aoMudarModo} />
          <Button variante="fantasma" tamanho="icone" aria-label="Fechar" onClick={aoFechar}>
            <X aria-hidden />
          </Button>
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto bg-papel p-3 sm:p-6">
        {aberta && <QuadroEmail documento={documento} modo={modo} alturaMinima={alturaMinima} />}
      </div>
    </dialog>
  )
}

/**
 * Prévia de um e-mail como o cliente vê: nome de exemplo, rodapé da empresa e o link de
 * descadastro desativado (paraPrevia). Alterna Computador e Celular; numa coluna estreita o e-mail
 * aparece inteiro, reduzido, e "Ver em tamanho real" abre a janela para ler. O quadro não roda
 * scripts (sandbox sem allow-scripts); links abrem em outra aba, ainda dentro do sandbox (sem
 * allow-popups-to-escape-sandbox).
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
  const [ampliada, setAmpliada] = useState(false)

  const documento = useMemo(
    () => comLinksEmNovaAba(paraPrevia(html, rodapeEmpresa, primeiroNome)),
    [html, rodapeEmpresa, primeiroNome],
  )
  const temHtml = html.trim() !== ''

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <SeletorModo modo={modo} aoMudar={setModo} />
        {temHtml && (
          <Button variante="secundario" tamanho="sm" onClick={() => setAmpliada(true)}>
            <Maximize2 aria-hidden />
            Ver em tamanho real
          </Button>
        )}
      </div>

      {temHtml ? (
        <div className="rounded-xl bg-papel p-3 sm:p-4">
          <QuadroEmail documento={documento} modo={modo} alturaMinima={alturaMinima} />
        </div>
      ) : (
        <div className="flex flex-col items-center justify-center gap-2 rounded-xl bg-papel px-6 py-12 text-center text-sm text-suave" style={{ minHeight: alturaMinima / 2 }}>
          <Mail className="size-6 text-sutil" aria-hidden />
          Este layout ainda não tem HTML. Abra no editor e salve para ver a prévia.
        </div>
      )}

      {temHtml && (
        <JanelaTamanhoReal
          aberta={ampliada}
          aoFechar={() => setAmpliada(false)}
          documento={documento}
          modo={modo}
          aoMudarModo={setModo}
          alturaMinima={alturaMinima}
        />
      )}
    </div>
  )
}
