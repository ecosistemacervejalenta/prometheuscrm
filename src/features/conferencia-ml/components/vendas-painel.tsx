import Link from 'next/link'
import { CircleCheck, TriangleAlert, X } from 'lucide-react'

import { Ponto } from '@/components/ui/badge'
import { Kpi } from '@/components/ui/kpi'
import { formatarNumero, plural } from '@/lib/format'
import type { Tom } from '@/lib/rotulos'
import { cn } from '@/lib/utils'

import { brl } from '../calculo'
import type { ResumoDoPeriodo } from '../queries'
import type { FiltroSituacao } from '../rotulos'
import { margemEmTexto } from './pecas'

/** Os quatro números do período, na ordem da conta: vendeu → o Mercado Livre paga → custo → resultado. */
export function ResumoDeVendas({ resumo }: { resumo: ResumoDoPeriodo }) {
  const descontos = resumo.vendido - resumo.liquido
  const margem = resumo.vendidoConferido > 0 ? resumo.resultado / resumo.vendidoConferido : null
  const extras = resumo.imposto + resumo.custoExtra > 0
  return (
    <div className="mb-5 grid grid-cols-2 gap-3 lg:mb-6 lg:grid-cols-4 lg:gap-4">
      <Kpi
        rotulo="Vendeu"
        valor={brl(resumo.vendido)}
        detalhe={
          resumo.vendas === 0
            ? 'sem vendas no período'
            : `${plural(resumo.vendas, 'venda paga', 'vendas pagas')}${resumo.canceladas > 0 ? ` · ${plural(resumo.canceladas, 'cancelada')}` : ''}`
        }
      />
      <Kpi
        rotulo="Mercado Livre paga"
        valor={brl(resumo.liquido)}
        detalhe={
          resumo.vendido > 0 && descontos > 0.004
            ? `− ${brl(descontos)} de tarifas e frete (${((descontos / resumo.vendido) * 100).toLocaleString('pt-BR', { maximumFractionDigits: 0 })}%)`
            : 'depois das tarifas e do frete'
        }
      />
      <Kpi
        rotulo="Custo dos produtos"
        valor={brl(resumo.custo)}
        detalhe={resumo.semCusto > 0 ? `falta o custo de ${plural(resumo.semCusto, 'venda')}` : 'preço de custo na Olist'}
      />
      <Kpi
        rotulo="Resultado"
        valor={brl(resumo.resultado)}
        detalhe={margem === null ? 'sem vendas com custo no período' : `${margemEmTexto(margem)} do vendido${extras ? ' · já com imposto e custo extra' : ''}`}
        tendencia={resumo.resultado < -0.004 ? 'negativa' : resumo.resultado > 0.004 ? 'positiva' : 'neutra'}
      />
    </div>
  )
}

type Atencao = { situacao: FiltroSituacao; quantidade: number; rotulo: string; tom: Tom }

/**
 * Uma faixa só com o que pede atenção no período (prejuízo, falta de custo, venda a conferir).
 * Cada item filtra a lista; clicar de novo no item ativo tira o filtro.
 */
export function AtencaoNasVendas({ resumo, ativa, hrefDe }: { resumo: ResumoDoPeriodo; ativa?: FiltroSituacao; hrefDe: (situacao?: FiltroSituacao) => string }) {
  const itens: Atencao[] = (
    [
      { situacao: 'prejuizo', quantidade: resumo.comPrejuizo, rotulo: resumo.comPrejuizo === 1 ? 'venda com prejuízo' : 'vendas com prejuízo', tom: 'perigo' },
      { situacao: 'sem_custo', quantidade: resumo.semCusto, rotulo: 'sem custo na Olist', tom: 'alerta' },
      { situacao: 'revisar', quantidade: resumo.paraConferir, rotulo: 'para conferir à mão', tom: 'alerta' },
    ] satisfies Atencao[]
  ).filter((i) => i.quantidade > 0)

  if (itens.length === 0) {
    if (resumo.vendas === 0) return null
    return (
      <p className="mb-5 flex items-center gap-1.5 text-[13px] text-suave lg:mb-6">
        <CircleCheck className="size-4 shrink-0 text-sucesso" aria-hidden />
        Nenhuma venda com prejuízo, sem custo ou para conferir neste período.
      </p>
    )
  }
  return (
    <div className="mb-5 flex flex-wrap items-center gap-x-4 gap-y-2.5 rounded-cartao border border-linha bg-superficie px-4 py-3 shadow-cartao lg:mb-6 lg:px-5 print:hidden">
      <p className="flex items-center gap-1.5 text-[14px] font-semibold">
        <TriangleAlert className="size-4 text-alerta" aria-hidden />
        Pedem atenção
      </p>
      <div className="flex flex-wrap gap-2">
        {itens.map((i) => {
          const selecionado = i.situacao === ativa
          return (
            <Link
              key={i.situacao}
              href={hrefDe(selecionado ? undefined : i.situacao)}
              scroll={false}
              aria-current={selecionado ? 'true' : undefined}
              title={selecionado ? 'Tirar o filtro' : 'Ver só estas vendas'}
              className={cn(
                'inline-flex h-9 items-center gap-2 rounded-full px-3 text-[13px] font-medium whitespace-nowrap transition-colors lg:h-8',
                selecionado ? 'bg-ink text-white' : 'bg-papel ring-1 ring-linha ring-inset hover:ring-linha-forte',
              )}
            >
              <Ponto tom={i.tom} />
              <span>
                <strong className="tipo-dado text-[13px] font-semibold">{formatarNumero(i.quantidade)}</strong> {i.rotulo}
                {i.situacao === 'prejuizo' && resumo.perda < -0.004 && <span className={selecionado ? 'text-white/70' : 'text-suave'}> · {brl(resumo.perda)}</span>}
              </span>
              {selecionado && <X className="size-3.5" aria-hidden />}
            </Link>
          )
        })}
      </div>
    </div>
  )
}

/** O que cada filtro mostra e o que fazer (aparece no topo da lista quando o filtro está ligado). */
export const AJUDA_DO_FILTRO: Partial<Record<FiltroSituacao, string>> = {
  prejuizo: 'Vendas em que o Mercado Livre pagou menos que o custo dos produtos — ou em que um produto do carrinho não pagou o próprio custo. Abra a venda para ver a conta.',
  sem_custo:
    'Sem o preço de custo não dá para saber se a venda deu lucro ou prejuízo, e ela não avisa no WhatsApp. Cadastre o custo (ou o SKU do anúncio) na Olist e clique em “Atualizar custos da Olist”, em Avisos e ajustes.',
  revisar: 'Reembolso parcial ou coberto pelo Mercado Livre: o valor pode mudar. Abra a venda para ver o que conferir.',
}
