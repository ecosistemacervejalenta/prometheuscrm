import type { Metadata } from 'next'
import Link from 'next/link'
import { PackageSearch } from 'lucide-react'

import { Badge } from '@/components/ui/badge'
import { Card } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { Kpi } from '@/components/ui/kpi'
import { PageHeader } from '@/components/ui/page-header'
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table'
import { brl, marcaDoSku } from '@/features/conferencia-ml/calculo'
import { AbasConferencia, Dinheiro, EstadoDaConferencia, margemEmTexto } from '@/features/conferencia-ml/components/pecas'
import { SeloDaIntegracao } from '@/features/conferencia-ml/components/selo-da-integracao'
import { estadoDaConferencia, resultadoPorProduto } from '@/features/conferencia-ml/queries'
import { SeletorDePeriodo } from '@/features/influenciadores/components/selos'
import { intervalosDoPeriodo, PERIODOS, type ChavePeriodo } from '@/features/vendas/periodos'
import { hojeISO } from '@/lib/datas'
import { formatarNumero } from '@/lib/format'
import { param } from '@/lib/utils'

export const metadata: Metadata = { title: 'Resultado por produto · Mercado Livre' }

const PERIODO_PADRAO: ChavePeriodo = '30d'
const OPCOES_DE_PERIODO: ChavePeriodo[] = ['7d', '30d', '60d', 'mes', 'mes_anterior']

export default async function PaginaProdutosMl({ searchParams }: PageProps<'/mercado-livre/produtos'>) {
  const busca = await searchParams
  const pedido = param(busca.periodo)
  const periodo = PERIODOS.some((p) => p.chave === pedido) ? (pedido as ChavePeriodo) : PERIODO_PADRAO
  const { atual, descricao } = intervalosDoPeriodo(periodo, hojeISO())

  const estado = await estadoDaConferencia()
  const produtos = estado.config ? await resultadoPorProduto(atual.inicio, atual.fim) : []
  const noVermelho = produtos.filter((p) => !p.sem_custo && Number(p.resultado ?? 0) < -0.004)
  const semCusto = produtos.filter((p) => p.sem_custo)
  // Produto sem SKU vem agrupado pelo código do anúncio (MLB...) ou pelo título: aí a busca é pelo texto.
  const vendas = (p: { sku: string; titulo: string }) =>
    `/mercado-livre?${new URLSearchParams({ ...(periodo === PERIODO_PADRAO ? {} : { periodo }), q: p.sku === p.titulo || /^MLB\d+$/i.test(p.sku) ? p.sku : marcaDoSku(p.sku) })}`

  return (
    <>
      <PageHeader
        titulo="Resultado por produto"
        contexto={`Mercado Livre · ${descricao}`}
        descricao={
          <>
            <p>Cada produto vendido no período, do que mais perde para o que mais ganha por unidade. O frete do carrinho é dividido entre os produtos pelo valor.</p>
            <SeloDaIntegracao className="mt-3" />
          </>
        }
      />
      <AbasConferencia ativa="produtos" casos={estado.casosParaAcompanhar} />
      <EstadoDaConferencia conectado={estado.conectado} config={estado.config} />

      <div className="mb-4">
        <SeletorDePeriodo ativo={periodo} caminho="/mercado-livre/produtos" opcoes={OPCOES_DE_PERIODO} />
      </div>
      <div className="mb-5 grid grid-cols-3 gap-3 lg:mb-6 lg:gap-4">
        <Kpi rotulo="Produtos vendidos" valor={formatarNumero(produtos.length)} detalhe="SKUs diferentes" />
        <Kpi
          rotulo="No vermelho"
          valor={formatarNumero(noVermelho.length)}
          detalhe={noVermelho.length ? `${brl(noVermelho.reduce((s, p) => s + Number(p.resultado ?? 0), 0))} no período` : 'nenhum no período'}
          tendencia={noVermelho.length ? 'negativa' : 'positiva'}
        />
        <Kpi rotulo="Sem custo" valor={formatarNumero(semCusto.length)} detalhe={semCusto.length ? 'falta custo ou SKU na Olist' : 'todos com custo'} tendencia={semCusto.length ? 'negativa' : 'neutra'} />
      </div>

      <Card>
        {produtos.length === 0 ? (
          <EmptyState icone={PackageSearch} titulo="Nenhum produto vendido neste período" descricao="Os produtos aparecem aqui conforme as vendas do Mercado Livre são conferidas." />
        ) : (
          <Table>
            <THead>
              <TR>
                <TH>Produto</TH>
                <TH className="text-right">Vendas</TH>
                <TH className="text-right">Un.</TH>
                <TH className="text-right">Vendeu</TH>
                <TH className="text-right">Tarifas + frete</TH>
                <TH className="text-right">Custo</TH>
                <TH className="text-right">Resultado</TH>
                <TH className="text-right">Por unidade</TH>
              </TR>
            </THead>
            <TBody>
              {produtos.map((p) => {
                const resultado = p.sem_custo || p.resultado === null ? null : Number(p.resultado)
                const unidades = Math.max(Number(p.unidades), 1)
                const vendido = Number(p.vendido)
                return (
                  <TR key={p.sku} className="hover:bg-papel/60">
                    <TD>
                      <Link href={vendas(p)} className="block max-w-[380px] truncate font-medium hover:text-volt-700" title={p.titulo}>
                        {p.titulo}
                      </Link>
                      <p className="tipo-dado flex flex-wrap items-center gap-x-2 text-[11px] text-suave">
                        <span>{p.sku === p.titulo || /^MLB\d+$/i.test(p.sku) ? 'anúncio sem SKU' : `SKU ${p.sku}`}</span>
                        {p.custo_unitario !== null && <span>custo {brl(Number(p.custo_unitario))} un.</span>}
                        {Number(p.vendas_com_prejuizo) > 0 && <span className="text-perigo">prejuízo em {formatarNumero(p.vendas_com_prejuizo)} venda(s)</span>}
                      </p>
                    </TD>
                    <TD className="tipo-dado text-right">{formatarNumero(p.vendas)}</TD>
                    <TD className="tipo-dado text-right">{formatarNumero(p.unidades)}</TD>
                    <TD className="text-right">
                      <Dinheiro valor={vendido} />
                    </TD>
                    <TD className="text-right">
                      <Dinheiro valor={Number(p.tarifas) + Number(p.frete)} />
                      {vendido > 0 && (
                        <p className="tipo-dado text-[11px] text-suave">
                          {(((Number(p.tarifas) + Number(p.frete)) / vendido) * 100).toLocaleString('pt-BR', { maximumFractionDigits: 0 })}% do vendido
                        </p>
                      )}
                    </TD>
                    <TD className="text-right">{p.sem_custo ? <Badge tom="alerta">sem custo</Badge> : <Dinheiro valor={p.custo === null ? null : Number(p.custo)} />}</TD>
                    <TD className="text-right">
                      <Dinheiro valor={resultado} positivoVerde className="font-semibold" />
                      {resultado !== null && vendido > 0 && <p className="tipo-dado text-[11px] text-suave">{margemEmTexto(resultado / vendido)}</p>}
                    </TD>
                    <TD className="text-right">
                      <Dinheiro valor={resultado === null ? null : resultado / unidades} positivoVerde />
                    </TD>
                  </TR>
                )
              })}
            </TBody>
          </Table>
        )}
      </Card>
    </>
  )
}
