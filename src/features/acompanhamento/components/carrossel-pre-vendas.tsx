'use client'

import { useRef, useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, ArrowRight, Beer } from 'lucide-react'
import { formatarData } from '@/lib/format'

export type PreVendaAtiva = { titulo: string; slug: string; previsao: string | null; imagem: string | null }

function FotoDaPreVenda({ venda }: { venda: PreVendaAtiva }) {
  const [falhou, setFalhou] = useState(false)
  return <div className="relative grid aspect-[4/3] place-items-center overflow-hidden bg-papel">
    {venda.imagem && !falhou ? (
      // eslint-disable-next-line @next/next/no-img-element -- fotos públicas do catálogo, também vindas de fornecedores
      <img src={venda.imagem} alt="" loading="lazy" onError={() => setFalhou(true)} className="h-full w-full object-contain transition-transform duration-300 group-hover:scale-105" />
    ) : <Beer className="size-14 text-suave/50" strokeWidth={1.2} aria-hidden />}
    <span className="absolute top-3 left-3 rounded-full bg-superficie/95 px-3 py-1 text-[11px] font-bold tracking-wide text-ink shadow-sm">PRÉ-VENDA</span>
  </div>
}

export function CarrosselPreVendas({ preVendas }: { preVendas: PreVendaAtiva[] }) {
  const lista = useRef<HTMLDivElement>(null)
  const [inicio, setInicio] = useState(true)
  const [fim, setFim] = useState(false)
  function atualizar() {
    const el = lista.current
    if (!el) return
    setInicio(el.scrollLeft <= 2)
    setFim(el.scrollLeft + el.clientWidth >= el.scrollWidth - 2)
  }
  function mover(direcao: number) {
    const el = lista.current
    const cartao = el?.querySelector<HTMLElement>('[data-cartao]')
    if (el && cartao) el.scrollBy({ left: direcao * (cartao.offsetWidth + 12), behavior: 'smooth' })
  }
  return <div className="mt-6">
    <div className="mb-3 flex items-end justify-between gap-3">
      <div><p className="tipo-rotulo text-suave">Pré-vendas abertas</p><p className="mt-1 text-sm text-suave">Descubra as cervejas disponíveis</p></div>
      {preVendas.length > 1 && <div className="flex shrink-0 gap-2">
        <button type="button" aria-label="Pré-venda anterior" disabled={inicio} onClick={() => mover(-1)} className="grid size-10 place-items-center rounded-full border border-linha bg-superficie text-ink transition hover:border-ink disabled:opacity-35"><ArrowLeft className="size-4" aria-hidden /></button>
        <button type="button" aria-label="Próxima pré-venda" disabled={fim} onClick={() => mover(1)} className="grid size-10 place-items-center rounded-full bg-ink text-white transition hover:bg-ink-700 disabled:opacity-35"><ArrowRight className="size-4" aria-hidden /></button>
      </div>}
    </div>
    <div ref={lista} onScroll={atualizar} role="region" aria-label="Pré-vendas abertas" tabIndex={0} className="flex snap-x snap-mandatory gap-3 overflow-x-auto pb-3 [scrollbar-width:thin]">
      {preVendas.map((venda) => <Link data-cartao key={venda.slug} href={`/p/${encodeURIComponent(venda.slug)}`} className="group flex w-[78%] shrink-0 snap-start flex-col overflow-hidden rounded-2xl border border-linha bg-superficie transition hover:border-volt sm:w-[52%]">
        <FotoDaPreVenda venda={venda} />
        <div className="flex flex-1 flex-col p-4"><h3 className="text-[15px] leading-5 font-semibold text-ink">{venda.titulo}</h3>{venda.previsao && <p className="mt-2 text-xs text-suave">Entrega prevista {formatarData(venda.previsao)}</p>}<span className="mt-auto flex items-center gap-1 pt-4 text-sm font-semibold text-volt-700">Ver pré-venda <ArrowRight className="size-4" aria-hidden /></span></div>
      </Link>)}
    </div>
    {preVendas.length > 1 && <p className="mt-1 text-xs text-suave">Deslize para conhecer mais <span aria-hidden>→</span></p>}
  </div>
}
