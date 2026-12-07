'use client'

import { Beer, Route, Search, X } from 'lucide-react'
import Link from 'next/link'
import { useMemo, useRef, useState } from 'react'

import { classesControle } from '@/components/form/fields'
import { Button } from '@/components/ui/button'
import { formatarNumero } from '@/lib/format'
import { cn } from '@/lib/utils'

export type CervejaParaRastrear = { id: string; nome: string; sku: string; foto_url: string | null; estoque_olist: number | null }

const semAcento = (texto: string) => texto.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

/**
 * Botão "Rastrear estoque" da tela de Lotes e validades: abre uma caixa para escolher a cerveja
 * (por nome ou SKU) e abre o rastreio dela por cima da lista (/lotes?rastrear={id}, mantendo a
 * busca e o filtro da lista em `parametros`).
 */
export function EscolherCervejaRastreio({ cervejas, parametros }: { cervejas: CervejaParaRastrear[]; parametros: string }) {
  const janela = useRef<HTMLDialogElement>(null)
  const campo = useRef<HTMLInputElement>(null)
  const [busca, setBusca] = useState('')

  const encontradas = useMemo(() => {
    const palavras = semAcento(busca).split(/\s+/).filter(Boolean)
    const lista = palavras.length ? cervejas.filter((c) => palavras.every((p) => semAcento(`${c.nome} ${c.sku}`).includes(p))) : cervejas
    return lista.slice(0, 60)
  }, [busca, cervejas])

  function abrir() {
    setBusca('')
    janela.current?.showModal()
    requestAnimationFrame(() => campo.current?.focus())
  }

  return (
    <>
      <Button tamanho="md" onClick={abrir} title="Algo não bate? Veja o caminho de uma cerveja desde o último balanço">
        <Route aria-hidden /> Rastrear estoque
      </Button>
      <dialog
        ref={janela}
        aria-label="Rastrear estoque: escolha a cerveja"
        onClick={(e) => e.target === e.currentTarget && janela.current?.close()}
        className="m-auto max-h-[min(80dvh,720px)] w-[min(520px,calc(100vw-16px))] overflow-hidden rounded-cartao bg-superficie p-0 text-ink shadow-flutuante backdrop:bg-ink/50"
      >
        <div className="flex max-h-[min(80dvh,720px)] flex-col">
          <div className="border-b border-linha p-4">
            <div className="mb-3 flex items-start justify-between gap-3">
              <div>
                <h2 className="tipo-h3 flex items-center gap-2 text-[17px] leading-6">
                  <Route className="size-4 text-suave" aria-hidden /> Rastrear estoque
                </h2>
                <p className="mt-0.5 text-[13px] text-suave">O estoque de uma cerveja não bate? Veja tudo o que aconteceu com ela desde o último balanço.</p>
              </div>
              <Button variante="fantasma" tamanho="icone" aria-label="Fechar" onClick={() => janela.current?.close()}>
                <X aria-hidden />
              </Button>
            </div>
            <label className="relative block">
              <span className="sr-only">Buscar a cerveja por nome ou SKU</span>
              <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-sutil" aria-hidden />
              <input
                ref={campo}
                type="search"
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
                placeholder="Nome ou SKU da cerveja"
                className={cn(classesControle, 'h-11 pl-10')}
              />
            </label>
          </div>
          {encontradas.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-suave">Nenhuma cerveja do controle bate com a busca.</p>
          ) : (
            <ul className="min-h-0 flex-1 divide-y divide-linha overflow-y-auto">
              {encontradas.map((c) => (
                <li key={c.id}>
                  <Link
                    href={`/lotes?${parametros ? `${parametros}&` : ''}rastrear=${c.id}`}
                    scroll={false}
                    onClick={() => janela.current?.close()}
                    className="flex items-center gap-3 px-4 py-2.5 hover:bg-papel focus-visible:bg-papel focus-visible:outline-none"
                  >
                    <span className="grid size-9 shrink-0 place-items-center overflow-hidden rounded-lg bg-volt-50 text-volt-700">
                      {c.foto_url ? (
                        // eslint-disable-next-line @next/next/no-img-element -- imagem pública do Supabase Storage
                        <img src={c.foto_url} alt="" className="size-full object-cover" />
                      ) : (
                        <Beer className="size-4" aria-hidden />
                      )}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[14px] font-medium">{c.nome}</span>
                      <span className="tipo-dado block text-[12px] text-suave">SKU {c.sku}</span>
                    </span>
                    <span className="tipo-dado shrink-0 text-[12px] text-suave">
                      {c.estoque_olist === null ? '—' : `${formatarNumero(c.estoque_olist)} un.`}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      </dialog>
    </>
  )
}
