import type { Metadata } from 'next'
import { RefreshCw, Scale } from 'lucide-react'

import { ActionButton } from '@/components/ui/action-button'
import { Card } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { FilterBar, FilterSelect, SearchField } from '@/components/ui/filter-bar'
import { PageHeader } from '@/components/ui/page-header'
import { Pagination } from '@/components/ui/pagination'
import { sincronizarAgora } from '@/features/conferencia-ml/actions'
import { AbasConferencia, EstadoDaConferencia } from '@/features/conferencia-ml/components/pecas'
import { SeloDaIntegracao } from '@/features/conferencia-ml/components/selo-da-integracao'
import { TabelaDeVendasMl } from '@/features/conferencia-ml/components/tabela-de-vendas'
import { AJUDA_DO_FILTRO, AtencaoNasVendas, ResumoDeVendas } from '@/features/conferencia-ml/components/vendas-painel'
import { estadoDaConferencia, listarVendasMl, VENDAS_ML_POR_PAGINA } from '@/features/conferencia-ml/queries'
import { FILTROS_SITUACAO, filtroSituacaoValido, type FiltroSituacao } from '@/features/conferencia-ml/rotulos'
import { SeletorDePeriodo } from '@/features/influenciadores/components/selos'
import { intervalosDoPeriodo, PERIODOS, type ChavePeriodo } from '@/features/vendas/periodos'
import { hojeISO } from '@/lib/datas'
import { formatarHaQuanto } from '@/lib/format'
import { param } from '@/lib/utils'

export const metadata: Metadata = { title: 'Conferência de vendas · Mercado Livre' }
export const maxDuration = 120

const CAMINHO = '/mercado-livre'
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
  // Endereço da lista com (ou sem) o filtro de situação, mantendo o período.
  const comSituacao = (s?: FiltroSituacao) => {
    const texto = new URLSearchParams({ ...(parametros.periodo ? { periodo } : {}), ...(s ? { situacao: s } : {}) }).toString()
    return texto ? `${CAMINHO}?${texto}` : CAMINHO
  }
  const ajuda = situacao ? AJUDA_DO_FILTRO[situacao] : undefined

  return (
    <>
      <PageHeader
        titulo="Conferência de vendas"
        contexto={`Mercado Livre · ${descricao}${estado.config?.sincronizado_em ? ` · atualizado ${formatarHaQuanto(estado.config.sincronizado_em)}` : ''}`}
        descricao={
          <>
            <p>Quanto o Mercado Livre paga por cada venda, o custo dos produtos na Olist e o que sobra.</p>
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
      <AbasConferencia ativa="vendas" casos={estado.casosDaEquipe} />
      <EstadoDaConferencia conectado={estado.conectado} config={estado.config} />

      {resumo && (
        <>
          <div className="mb-4 flex">
            <SeletorDePeriodo ativo={periodo} caminho={CAMINHO} parametros={{ situacao, q: termo }} opcoes={OPCOES_DE_PERIODO} />
          </div>
          <ResumoDeVendas resumo={resumo} />
          <AtencaoNasVendas resumo={resumo} ativa={situacao} hrefDe={comSituacao} />
        </>
      )}

      <Card>
        <div className="border-b border-linha p-3 lg:p-4">
          <FilterBar caminho={CAMINHO}>
            {parametros.periodo && <input type="hidden" name="periodo" value={periodo} />}
            <SearchField valor={termo} placeholder="Nº da venda, produto, comprador ou sku:123" />
            <FilterSelect name="situacao" valor={situacao} rotulo="Todas as vendas" opcoes={FILTROS_SITUACAO.map((f) => ({ valor: f.valor, rotulo: f.rotulo }))} />
          </FilterBar>
          {ajuda && <p className="mt-3 rounded-xl bg-papel px-3 py-2.5 text-[13px] leading-5 text-ink/80">{ajuda}</p>}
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
            <Pagination pagina={pagina} porPagina={VENDAS_ML_POR_PAGINA} total={total} caminho={CAMINHO} parametros={parametros} />
          </>
        )}
      </Card>
    </>
  )
}
