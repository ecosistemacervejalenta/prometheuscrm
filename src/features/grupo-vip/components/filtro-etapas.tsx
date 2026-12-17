import Link from 'next/link'

import { ETAPAS } from '@/features/acompanhamento/status'
import { VISUAL_ETAPA, VISUAL_SEM_ETAPA, type VisualEtapa } from '@/features/acompanhamento/visual'
import { cn } from '@/lib/utils'

import { linkVip, type FiltroEtapa, type FiltrosVip } from '../filtros'

function Etapa({ href, rotulo, quantidade, visual, ativa }: {
  href: string
  rotulo: string
  quantidade: number
  visual?: VisualEtapa
  ativa: boolean
}) {
  const Icone = visual?.icone
  return (
    <Link
      href={href}
      scroll={false}
      aria-current={ativa ? 'true' : undefined}
      className={cn(
        'inline-flex h-10 shrink-0 items-center gap-2 rounded-xl pr-2 pl-3 text-[13px] font-semibold whitespace-nowrap ring-1 ring-inset lg:h-9',
        ativa
          ? 'bg-ink text-white ring-ink'
          : cn('text-ink hover:brightness-95', visual ? cn(visual.fundo, visual.contorno) : 'bg-papel ring-linha', quantidade === 0 && 'opacity-55'),
      )}
    >
      {Icone && <Icone className={cn('size-4 shrink-0', !ativa && visual.tinta)} aria-hidden />}
      {rotulo}
      <span
        className={cn(
          'tipo-dado grid h-5 min-w-5 place-items-center rounded-md px-1 text-[11px] leading-none font-semibold',
          visual ? cn(visual.cheio, 'text-ink-900') : ativa ? 'bg-white/20 text-white' : 'bg-linha text-ink',
        )}
      >
        {quantidade}
      </span>
    </Link>
  )
}

/**
 * Onde estão as caixas: uma etiqueta por etapa do acompanhamento, com a mesma cor da faixa de
 * cada pedido e a quantidade. Clicar filtra a lista; clicar de novo volta a mostrar todas.
 */
export function FiltroEtapas({ filtros, contagem, total }: {
  filtros: FiltrosVip
  contagem: Record<FiltroEtapa, number>
  total: number
}) {
  const para = (etapa?: FiltroEtapa) => linkVip({ ...filtros, etapa: filtros.etapa === etapa ? undefined : etapa })
  return (
    <>
      <Etapa href={linkVip({ ...filtros, etapa: undefined })} rotulo="Todos" quantidade={total} ativa={!filtros.etapa} />
      {ETAPAS.map((e) => (
        <Etapa key={e.id} href={para(e.id)} rotulo={e.curto} quantidade={contagem[e.id]} visual={VISUAL_ETAPA[e.id]} ativa={filtros.etapa === e.id} />
      ))}
      {(contagem.sem_etapa > 0 || filtros.etapa === 'sem_etapa') && (
        <Etapa href={para('sem_etapa')} rotulo="Sem etapa" quantidade={contagem.sem_etapa} visual={VISUAL_SEM_ETAPA} ativa={filtros.etapa === 'sem_etapa'} />
      )}
    </>
  )
}
