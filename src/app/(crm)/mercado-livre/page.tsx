import type { Metadata } from 'next'
import Link from 'next/link'
import { RefreshCw, Scale } from 'lucide-react'

import { ActionButton } from '@/components/ui/action-button'
import { Alert } from '@/components/ui/alert'
import { Card } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { FilterBar, FilterSelect, SearchField } from '@/components/ui/filter-bar'
import { Kpi } from '@/components/ui/kpi'
import { PageHeader } from '@/components/ui/page-header'
import { Pagination } from '@/components/ui/pagination'
import { sincronizarAgora } from '@/features/conferencia-ml/actions'
import { brl } from '@/features/conferencia-ml/calculo'
import { AbasConferencia, EstadoDaConferencia, margemEmTexto } from '@/features/conferencia-ml/components/pecas'
import { SeloDaIntegracao } from '@/features/conferencia-ml/components/selo-da-integracao'
import { TabelaDeVendasMl } from '@/features/conferencia-ml/components/tabela-de-vendas'
import { estadoDaConferencia, listarVendasMl, VENDAS_ML_POR_PAGINA } from '@/features/conferencia-ml/queries'
import { FILTROS_SITUACAO, filtroSituacaoValido } from '@/features/conferencia-ml/rotulos'
import { SeletorDePeriodo } from '@/features/influenciadores/components/selos'
import { intervalosDoPeriodo, PERIODOS, type ChavePeriodo } from '@/features/vendas/periodos'
import { hojeISO } from '@/lib/datas'
import { formatarDataHora, formatarNumero } from '@/lib/format'
import { param } from '@/lib/utils'

export const metadata: Metadata = { title: 'Conferência de vendas · Mercado Livre' }
export const maxDuration = 120

const PERIODO_PADRAO: ChavePeriodo = '30d'
const OPCOES_DE_PERIODO: ChavePeriodo[] = ['hoje', '7d', '30d', '60d', 'mes', 'mes_anterior']

export default async function PaginaConferenciaMl({ searchParams }: PageProps<'/mercado-livre'>) {
  const busca = await searchParams
  const pedido = param(busca.periodo)
  const periodo = PERIODOS.some((p) => p.chave === pedido) ? (pedido as ChavePeriodo) : PERIODO_PADRAO
  const { atual, descricao } = intervalosDoPeriodo(periodo, hojeISO())
  const situacao = filtroSituacaoValido(param(busca.situacao))
  const termo = param(busca.q)?.trim() || undefined
  const pagina = Math.max(1, Number(param(busca.pagina) ?? 1) || 1)

  const estado = await estadoDaConferencia()
  const pronto = Boolean(estado.config)
  const { vendas, total, resumo } = pronto
    ? await listarVendasMl({ inicio: atual.inicio, fim: atual.fim, situacao, busca: termo }, pagina)
    : { vendas: [], total: 0, resumo: null }

  const parametros = { periodo: periodo === PERIODO_PADRAO ? undefined : periodo, situacao, q: termo }
  const filtrado = Boolean(situacao || termo)
  const comFiltro = (s: string) => `/mercado-livre?${new URLSearchParams({ ...(parametros.periodo ? { periodo } : {}), situacao: s })}`
  const margem = resumo && resumo.vendidoConferido > 0 ? resumo.resultado / resumo.vendidoConferido : null
  const descontos = resumo ? resumo.tarifas + resumo.frete : 0

  return (
    <>
      <PageHeader
        titulo="Conferência de vendas"
        contexto={`Mercado Livre · ${descricao}${estado.config?.sincronizado_em ? ` · atualizado em ${formatarDataHora(estado.config.sincronizado_em)}` : ''}`}
        descricao={
          <>
            <p>Quanto o Mercado Livre paga por cada venda, o custo dos produtos na Olist e o que sobra — direto da fonte.</p>
            <SeloDaIntegracao className="mt-3" />
          </>
        }
        acoes={
          estado.conectado &&
          pronto && (
            <ActionButton acao={sincronizarAgora} titulo="Lê agora as vendas novas e reconfere as que ainda não têm valor final">
              <RefreshCw aria-hidden /> Sincronizar agora
            </ActionButton>
          )
        }
      />
      <AbasConferencia ativa="vendas" casos={estado.casosParaAcompanhar} />
      <EstadoDaConferencia conectado={estado.conectado} config={estado.config} />

      {resumo && (
        <>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <SeletorDePeriodo ativo={periodo} caminho="/mercado-livre" parametros={{ situacao, q: termo }} opcoes={OPCOES_DE_PERIODO} />
            <p className="tipo-dado text-[12px] text-suave">
              {formatarNumero(resumo.vendas)} venda(s) paga(s) · {brl(resumo.vendido)} em produtos
              {resumo.canceladas > 0 && ` · ${formatarNumero(resumo.canceladas)} cancelada(s)`}
            </p>
          </div>

          <div className="mb-5 grid grid-cols-2 gap-3 lg:mb-6 lg:grid-cols-4 lg:gap-4">
            <Kpi
              rotulo="Mercado Livre paga"
              valor={brl(resumo.liquido)}
              detalhe={resumo.vendido > 0 ? `${brl(descontos)} de tarifas e frete (${((descontos / resumo.vendido) * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}% do vendido)` : 'sem vendas no período'}
            />
            <Kpi rotulo="Custo dos produtos" valor={brl(resumo.custo)} detalhe={`Olist · ${formatarNumero(resumo.conferidas)} venda(s) com custo completo`} />
            <Kpi
              rotulo="Resultado"
              valor={brl(resumo.resultado)}
              detalhe={margem === null ? 'sem vendas conferidas' : `${margemEmTexto(margem)} do vendido${resumo.imposto + resumo.custoExtra > 0 ? ' · já com imposto e custo extra' : ''}`}
              tendencia={resumo.resultado < 0 ? 'negativa' : resumo.resultado > 0 ? 'positiva' : 'neutra'}
            />
            <Kpi
              rotulo="Vendas com prejuízo"
              valor={formatarNumero(resumo.comPrejuizo)}
              detalhe={resumo.comPrejuizo > 0 ? `${brl(resumo.perda)} somando as que fecharam no vermelho` : 'nenhuma no período'}
              tendencia={resumo.comPrejuizo > 0 ? 'negativa' : 'positiva'}
            />
          </div>

          {resumo.semCusto > 0 && situacao !== 'sem_custo' && (
            <Alert tom="alerta" titulo={`${formatarNumero(resumo.semCusto)} venda(s) sem custo na Olist`} className="mb-5 lg:mb-6">
              Sem o preço de custo não dá para saber se a venda deu lucro ou prejuízo — e ela não avisa no WhatsApp.{' '}
              <Link href={comFiltro('sem_custo')} className="font-semibold underline">
                Ver quais são
              </Link>
              , cadastre o custo (ou o SKU) e clique em “Atualizar custos da Olist” em Avisos e ajustes.
            </Alert>
          )}
          {resumo.paraConferir > 0 && situacao !== 'revisar' && (
            <Alert tom="info" titulo={`${formatarNumero(resumo.paraConferir)} venda(s) pedem conferência à mão`} className="mb-5 lg:mb-6">
              Reembolso parcial ou coberto pelo Mercado Livre: o valor pode mudar.{' '}
              <Link href={comFiltro('revisar')} className="font-semibold underline">
                Ver as vendas
              </Link>
              .
            </Alert>
          )}
        </>
      )}

      <Card>
        <div className="border-b border-linha p-3 lg:p-4">
          <FilterBar caminho="/mercado-livre">
            {parametros.periodo && <input type="hidden" name="periodo" value={periodo} />}
            <SearchField valor={termo} placeholder="Nº da venda, produto, comprador ou sku:123" />
            <FilterSelect name="situacao" valor={situacao} rotulo="Todas as situações" opcoes={FILTROS_SITUACAO.map((f) => ({ valor: f.valor, rotulo: f.rotulo }))} />
          </FilterBar>
        </div>

        {vendas.length === 0 ? (
          <EmptyState
            icone={Scale}
            titulo={filtrado ? 'Nenhuma venda neste filtro' : 'Nenhuma venda conferida neste período'}
            descricao={
              filtrado
                ? 'Mude a situação, a busca ou o período.'
                : 'As vendas do Mercado Livre aparecem aqui sozinhas, com a conta feita, poucos segundos depois de cada venda.'
            }
          />
        ) : (
          <>
            <TabelaDeVendasMl vendas={vendas} />
            <Pagination pagina={pagina} porPagina={VENDAS_ML_POR_PAGINA} total={total} caminho="/mercado-livre" parametros={parametros} />
          </>
        )}
      </Card>
    </>
  )
}
