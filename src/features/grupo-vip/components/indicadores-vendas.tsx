import { CircleCheckBig, HandCoins, ReceiptText, ShoppingBag, type LucideIcon } from 'lucide-react'

import { formatarMoeda, formatarNumero, formatarPorcentagem } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { totaisDosPedidos } from '../resumo'

type Indicador = {
  rotulo: string
  valor: string
  detalhe: string
  icone: LucideIcon
  /** Quadradinho do ícone: cor cheia + cor do ícone. */
  quadro: string
  /** Fundo do cartão: um degradê leve da cor do indicador. */
  fundo: string
  cor?: string
  /** Fração preenchida da barra (0 a 1). */
  barra?: number
}

export function IndicadoresVendas({ totais, porPreVenda }: {
  totais: ReturnType<typeof totaisDosPedidos>
  porPreVenda: boolean
}) {
  const recebido = totais.faturado > 0 ? Math.min(1, totais.recebido / totais.faturado) : 0
  const indicadores: Indicador[] = [
    {
      rotulo: 'Pedidos',
      valor: formatarNumero(totais.pedidos),
      detalhe: `${formatarNumero(totais.unidades)} garrafas / latas`,
      icone: ShoppingBag,
      quadro: 'bg-vip text-ink-900',
      fundo: 'from-vip-50',
    },
    {
      rotulo: 'Faturado',
      valor: formatarMoeda(totais.faturado),
      detalhe: porPreVenda ? 'Só itens da pré-venda' : 'Inclui frete',
      icone: ReceiptText,
      quadro: 'bg-shopify text-white',
      fundo: 'from-shopify-50',
    },
    {
      rotulo: 'Recebido',
      valor: formatarMoeda(totais.recebido),
      detalhe: `${totais.pagos === 1 ? '1 pedido pago' : `${totais.pagos} pedidos pagos`}${totais.faturado > 0 ? ` · ${formatarPorcentagem(recebido)}` : ''}`,
      icone: CircleCheckBig,
      quadro: 'bg-sucesso text-white',
      fundo: 'from-sucesso-50',
      cor: 'text-sucesso',
      barra: recebido,
    },
    {
      rotulo: 'A receber',
      valor: formatarMoeda(totais.aReceber),
      detalhe: totais.emAberto === 1 ? '1 pedido não pago' : `${totais.emAberto} pedidos não pagos`,
      icone: HandCoins,
      quadro: totais.emAberto ? 'bg-perigo text-white' : 'bg-papel text-sutil',
      fundo: totais.emAberto ? 'from-perigo-50' : 'from-superficie',
      cor: totais.emAberto ? 'text-perigo' : 'text-suave',
    },
  ]

  return (
    <dl aria-live="polite" className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3 print:grid-cols-4">
      {indicadores.map(({ rotulo, valor, detalhe, icone: Icone, quadro, fundo, cor, barra }) => (
        <div key={rotulo} className={cn('@container relative overflow-hidden rounded-cartao border border-linha bg-superficie bg-linear-to-br to-superficie to-60% px-3 py-3 shadow-cartao xl:px-5 xl:py-4 print:bg-none print:shadow-none', fundo)}>
          <dt className="tipo-rotulo flex items-center justify-between gap-2 text-suave">
            {rotulo}
            <span className={cn('grid size-7 shrink-0 place-items-center rounded-lg xl:size-8 print:hidden', quadro)}>
              <Icone className="size-4" aria-hidden />
            </span>
          </dt>
          <dd className="tipo-numero mb-1 text-[clamp(14px,13cqw,30px)] leading-tight wrap-anywhere">{valor}</dd>
          <dd className={cn('text-xs font-medium', cor ?? 'text-suave')}>
            {detalhe}
            {barra !== undefined && (
              <span aria-hidden className="absolute inset-x-0 bottom-0 h-1 bg-sucesso-50 print:hidden">
                <span className="block h-full rounded-r-full bg-sucesso" style={{ width: `${Math.round(barra * 100)}%` }} />
              </span>
            )}
          </dd>
        </div>
      ))}
    </dl>
  )
}
