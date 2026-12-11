import Link from 'next/link'
import { Beer, CopyPlus, LockOpen } from 'lucide-react'

import { ActionButton } from '@/components/ui/action-button'
import { ButtonLink } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { CopyButton } from '@/components/ui/copy-button'
import { CanalBadge, StatusPreVendaBadge } from '@/features/pedidos/components/selos'
import { alterarStatusPreVenda } from '@/features/pre-vendas/actions'
import type { CervejaDoCartao, PreVendaDaLista } from '@/features/pre-vendas/queries'
import { formatarDataCurta, formatarDataHora, formatarMoeda, plural } from '@/lib/format'
import { cn } from '@/lib/utils'

/** Quantas fotos cabem lado a lado na vitrine; o resto vira "+N". */
const FOTOS_NA_VITRINE = 3
const COLUNAS = ['', 'grid-cols-1', 'grid-cols-2', 'grid-cols-3']

/**
 * Cartão da lista de pré-vendas: vitrine com as fotos das cervejas, título e o que vendeu.
 * O cartão inteiro abre a pré-venda; os botões ficam por cima do link.
 */
export function CartaoPreVenda({ pv, linkPublico }: { pv: PreVendaDaLista; linkPublico: string }) {
  const encerrada = pv.status_efetivo === 'encerrada'
  // Selo só no que foge do normal: na lista as pré-vendas já estão separadas por aba.
  const selos = pv.status_efetivo === 'rascunho' || (pv.canal && pv.canal !== 'grupo_vip')
  const detalhe = [
    pv.cervejas.length ? plural(pv.cervejas.length, 'cerveja') : 'sem cervejas',
    encerrada ? `criada em ${formatarDataCurta(pv.criado_em)}` : pv.encerra_em ? `encerra ${formatarDataHora(pv.encerra_em)}` : null,
  ]
    .filter(Boolean)
    .join(' · ')

  return (
    <Card className="group relative flex flex-col overflow-hidden transition-shadow duration-200 focus-within:ring-2 focus-within:ring-ink/20 hover:shadow-[0_10px_30px_-12px_rgb(10_14_20/0.25)]">
      <Vitrine cervejas={pv.cervejas} />

      <div className="flex flex-1 flex-col p-4 lg:p-5">
        {selos && (
          <div className="mb-2 flex flex-wrap gap-1.5">
            {pv.status_efetivo === 'rascunho' && <StatusPreVendaBadge status="rascunho" />}
            {pv.canal !== 'grupo_vip' && <CanalBadge canal={pv.canal} />}
          </div>
        )}
        <h3 className="tipo-h3 line-clamp-2 text-[17px] leading-snug">
          <Link
            href={`/pre-vendas/${pv.id}`}
            className="outline-none after:absolute after:inset-0 after:z-0 group-hover:text-volt-700"
          >
            {pv.titulo}
          </Link>
        </h3>
        <p className="mt-1 text-[13px] text-suave">{detalhe}</p>

        <div className="mt-auto pt-4">
          <div className="flex items-end justify-between gap-3 border-t border-linha pt-4">
            <div className="min-w-0">
              <p className="tipo-numero text-xl leading-none">{formatarMoeda(pv.total_vendido).replace(',00', '')}</p>
              <p className="mt-1.5 text-[12px] text-suave">
                {plural(pv.pedidos ?? 0, 'pedido')} · {plural(pv.unidades ?? 0, 'unidade')}
              </p>
            </div>
            {!encerrada && (
              <div className="relative z-10 shrink-0">
                <CopyButton texto={linkPublico} rotulo="Copiar link" />
              </div>
            )}
          </div>
          {encerrada && (
            <div className="relative z-10 mt-3 grid grid-cols-2 gap-2">
              <ActionButton
                acao={alterarStatusPreVenda.bind(null, pv.id ?? '', 'ativa')}
                confirmar={`Reativar "${pv.titulo}"? Ela volta para a visão geral e o mesmo link aceita pedidos de novo.`}
                className="w-full"
              >
                <LockOpen /> Reativar
              </ActionButton>
              <ButtonLink href={`/pre-vendas/nova?a_partir_de=${pv.id}`} tamanho="sm" className="w-full" title="Nova pré-venda com as mesmas cervejas e preços">
                <CopyPlus /> Reaproveitar
              </ButtonLink>
            </div>
          )}
        </div>
      </div>
    </Card>
  )
}

/** Fotos das cervejas lado a lado, com o nome de cada uma por cima. */
function Vitrine({ cervejas }: { cervejas: CervejaDoCartao[] }) {
  if (cervejas.length === 0) {
    return (
      <div className="grid aspect-[2/1] place-items-center bg-volt-50 text-volt-700">
        <Beer className="size-10" aria-hidden />
      </div>
    )
  }

  // Uma cerveja só: a foto inteira no centro, com ela mesma desfocada atrás (o título já diz o nome).
  if (cervejas.length === 1) {
    const [cerveja] = cervejas
    return (
      <div className="relative aspect-[2/1] overflow-hidden bg-ink">
        {cerveja.imagem_url ? (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element -- imagens públicas do Supabase Storage */}
            <img src={cerveja.imagem_url} alt="" aria-hidden className="absolute inset-0 size-full scale-125 object-cover opacity-50 blur-2xl" />
            {/* eslint-disable-next-line @next/next/no-img-element -- imagens públicas do Supabase Storage */}
            <img
              src={cerveja.imagem_url}
              alt={cerveja.nome}
              loading="lazy"
              className="relative mx-auto aspect-square h-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
            />
          </>
        ) : (
          <div className="grid size-full place-items-center bg-volt-50 text-volt-700">
            <Beer className="size-10" aria-hidden />
          </div>
        )}
      </div>
    )
  }

  const mostradas = cervejas.slice(0, FOTOS_NA_VITRINE)
  const resto = cervejas.length - mostradas.length
  return (
    <div className={cn('relative grid aspect-[2/1] gap-0.5 bg-superficie', COLUNAS[mostradas.length])}>
      {mostradas.map((cerveja, i) => (
        <figure key={i} className="relative overflow-hidden bg-volt-50">
          {cerveja.imagem_url ? (
            // eslint-disable-next-line @next/next/no-img-element -- imagens públicas do Supabase Storage
            <img
              src={cerveja.imagem_url}
              alt={cerveja.nome}
              loading="lazy"
              className="size-full object-cover transition-transform duration-500 group-hover:scale-105"
            />
          ) : (
            <div className="grid size-full place-items-center text-volt-700">
              <Beer className="size-8" aria-hidden />
            </div>
          )}
          <figcaption className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/40 to-transparent px-2.5 pt-8 pb-2 text-[12px] leading-tight font-semibold text-white">
            <span className="line-clamp-2">{cerveja.nome}</span>
          </figcaption>
        </figure>
      ))}
      {resto > 0 && (
        <span className="absolute top-2 right-2 rounded-full bg-ink/80 px-2.5 py-1 text-[12px] font-semibold text-white backdrop-blur-sm">
          +{plural(resto, 'cerveja')}
        </span>
      )}
    </div>
  )
}
