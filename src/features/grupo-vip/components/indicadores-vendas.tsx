import { formatarMoeda, formatarNumero } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { totaisDosPedidos } from '../resumo'

export function IndicadoresVendas({ totais, porPreVenda }: {
  totais: ReturnType<typeof totaisDosPedidos>
  porPreVenda: boolean
}) {
  const indicadores = [
    {
      rotulo: 'Pedidos',
      valor: formatarNumero(totais.pedidos),
      detalhe: `${formatarNumero(totais.unidades)} garrafas / latas`,
    },
    {
      rotulo: 'Faturado',
      valor: formatarMoeda(totais.faturado),
      detalhe: porPreVenda ? 'Só itens da pré-venda' : 'Inclui frete',
    },
    {
      rotulo: 'Recebido',
      valor: formatarMoeda(totais.recebido),
      detalhe: totais.pagos === 1 ? '1 pedido pago' : `${totais.pagos} pedidos pagos`,
      cor: 'text-sucesso',
    },
    {
      rotulo: 'A receber',
      valor: formatarMoeda(totais.aReceber),
      detalhe: totais.emAberto === 1 ? '1 pedido não pago' : `${totais.emAberto} pedidos não pagos`,
      cor: totais.emAberto ? 'text-perigo' : 'text-suave',
    },
  ]

  return (
    <dl aria-live="polite" className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3 print:grid-cols-4">
      {indicadores.map(({ rotulo, valor, detalhe, cor }) => (
        <div key={rotulo} className="@container rounded-cartao border border-linha bg-superficie px-3 py-3 shadow-cartao xl:px-5 xl:py-4 print:shadow-none">
          <dt className="tipo-rotulo text-suave">{rotulo}</dt>
          <dd className="tipo-numero my-1 text-[clamp(14px,13cqw,30px)] leading-tight wrap-anywhere">{valor}</dd>
          <dd className={cn('text-xs font-medium', cor ?? 'text-suave')}>{detalhe}</dd>
        </div>
      ))}
    </dl>
  )
}
