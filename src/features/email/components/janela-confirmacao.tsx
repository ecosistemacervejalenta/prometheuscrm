'use client'

import { X } from 'lucide-react'
import { useEffect, useId, useRef, type ReactNode } from 'react'

import { Button, type VarianteBotao } from '@/components/ui/button'

/**
 * Janela de confirmação (dialog nativo). Aberta/fechada por quem usa; o conteúdo diz o que vai
 * acontecer (ex.: quantos clientes entram de imediato) antes do clique final.
 */
export function JanelaConfirmacao({
  aberta,
  aoFechar,
  titulo,
  descricao,
  children,
  rotuloConfirmar,
  aoConfirmar,
  carregando = false,
  desabilitarConfirmar = false,
  variante = 'primario',
  rotuloCancelar = 'Cancelar',
}: {
  aberta: boolean
  aoFechar: () => void
  titulo: string
  descricao?: ReactNode
  children?: ReactNode
  rotuloConfirmar: ReactNode
  aoConfirmar?: () => void
  carregando?: boolean
  desabilitarConfirmar?: boolean
  variante?: VarianteBotao
  rotuloCancelar?: string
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
      aria-labelledby={`${id}-titulo`}
      onCancel={(e) => {
        e.preventDefault()
        if (!carregando) aoFechar()
      }}
      onClose={() => aberta && aoFechar()}
      className="m-auto w-[min(520px,calc(100vw-32px))] rounded-cartao bg-superficie p-0 text-ink shadow-flutuante backdrop:bg-ink/50"
    >
      <div className="flex items-start justify-between gap-3 border-b border-linha px-5 pt-4 pb-3.5">
        <div className="min-w-0">
          <h2 id={`${id}-titulo`} className="tipo-h3">
            {titulo}
          </h2>
          {descricao && <p className="mt-0.5 text-[13px] text-suave">{descricao}</p>}
        </div>
        <Button variante="fantasma" tamanho="icone" aria-label="Fechar" disabled={carregando} onClick={aoFechar}>
          <X aria-hidden />
        </Button>
      </div>

      {children && <div className="space-y-3 px-5 py-4 text-[14px] leading-6">{children}</div>}

      <div className="flex flex-col-reverse gap-2 border-t border-linha px-5 py-3.5 sm:flex-row sm:justify-end">
        <Button variante="secundario" disabled={carregando} onClick={aoFechar}>
          {rotuloCancelar}
        </Button>
        {aoConfirmar && (
          <Button variante={variante} carregando={carregando} disabled={desabilitarConfirmar} onClick={aoConfirmar}>
            {rotuloConfirmar}
          </Button>
        )}
      </div>
    </dialog>
  )
}
