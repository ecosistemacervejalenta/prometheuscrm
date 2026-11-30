import type { Metadata } from 'next'
import { PackageSearch } from 'lucide-react'

import { Card } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { PageHeader } from '@/components/ui/page-header'
import { marcaDoSku } from '@/features/conferencia-ml/calculo'
import { AbasConferencia, EstadoDaConferencia, Segmentos } from '@/features/conferencia-ml/components/pecas'
import { SeloDaIntegracao } from '@/features/conferencia-ml/components/selo-da-integracao'
import { TabelaDeProdutosMl } from '@/features/conferencia-ml/components/tabela-de-produtos'
import { estadoDaConferencia, resultadoPorProduto } from '@/features/conferencia-ml/queries'
import { SeletorDePeriodo } from '@/features/influenciadores/components/selos'
import { intervalosDoPeriodo, PERIODOS, type ChavePeriodo } from '@/features/vendas/periodos'
import { hojeISO } from '@/lib/datas'
import { param } from '@/lib/utils'

export const metadata: Metadata = { title: 'Resultado por produto · Mercado Livre' }

const CAMINHO = '/mercado-livre/produtos'
const PERIODO_PADRAO: ChavePeriodo = '30d'
const OPCOES_DE_PERIODO: ChavePeriodo[] = ['7d', '30d', '60d', 'mes', 'mes_anterior']

const VAZIO = {
  todos: { titulo: 'Nenhum produto vendido neste período', descricao: 'Os produtos aparecem aqui conforme as vendas do Mercado Livre são conferidas.' },
  vermelho: { titulo: 'Nenhum produto no vermelho', descricao: 'Neste período, todo produto com custo pagou o próprio custo.' },
  sem_custo: { titulo: 'Todos os produtos têm custo', descricao: 'Nenhum produto vendido no período está sem preço de custo na Olist.' },
}

export default async function PaginaProdutosMl({ searchParams }: PageProps<'/mercado-livre/produtos'>) {
  const busca = await searchParams
  const pedido = param(busca.periodo)
  const periodo = PERIODOS.some((p) => p.chave === pedido) ? (pedido as ChavePeriodo) : PERIODO_PADRAO
  const { atual, descricao } = intervalosDoPeriodo(periodo, hojeISO())
  const verPedido = param(busca.ver)
  const ver = verPedido === 'vermelho' || verPedido === 'sem_custo' ? verPedido : 'todos'

  const estado = await estadoDaConferencia()
  const produtos = estado.config ? await resultadoPorProduto(atual.inicio, atual.fim) : []
  const noVermelho = produtos.filter((p) => !p.sem_custo && Number(p.resultado ?? 0) < -0.004)
  const semCusto = produtos.filter((p) => p.sem_custo)
  const lista = ver === 'vermelho' ? noVermelho : ver === 'sem_custo' ? semCusto : produtos

  const periodoNaUrl: Record<string, string> = periodo === PERIODO_PADRAO ? {} : { periodo }
  const comVisao = (v: string) => {
    const texto = new URLSearchParams({ ...periodoNaUrl, ...(v === 'todos' ? {} : { ver: v }) }).toString()
    return texto ? `${CAMINHO}?${texto}` : CAMINHO
  }
  // Produto sem SKU vem agrupado pelo código do anúncio (MLB...) ou pelo título: aí a busca é pelo texto.
  const vendasDoProduto = (p: { sku: string; titulo: string }) =>
    `/mercado-livre?${new URLSearchParams({ ...periodoNaUrl, q: p.sku === p.titulo || /^MLB\d+$/i.test(p.sku) ? p.sku : marcaDoSku(p.sku) })}`

  return (
    <>
      <PageHeader
        titulo="Resultado por produto"
        contexto={`Mercado Livre · ${descricao}`}
        descricao={
          <>
            <p>Cada produto vendido no período, do que mais perde para o que mais ganha por unidade.</p>
            <SeloDaIntegracao className="mt-3" />
          </>
        }
      />
      <AbasConferencia ativa="produtos" casos={estado.casosDaEquipe} />
      <EstadoDaConferencia conectado={estado.conectado} config={estado.config} />

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <SeletorDePeriodo ativo={periodo} caminho={CAMINHO} parametros={{ ver: ver === 'todos' ? undefined : ver }} opcoes={OPCOES_DE_PERIODO} />
        <Segmentos
          rotulo="Quais produtos ver"
          opcoes={[
            { href: comVisao('todos'), rotulo: 'Todos', ativo: ver === 'todos', contagem: produtos.length },
            { href: comVisao('vermelho'), rotulo: 'No vermelho', ativo: ver === 'vermelho', contagem: noVermelho.length },
            { href: comVisao('sem_custo'), rotulo: 'Sem custo', ativo: ver === 'sem_custo', contagem: semCusto.length },
          ]}
        />
      </div>

      <Card>
        {lista.length === 0 ? (
          <EmptyState icone={PackageSearch} titulo={VAZIO[ver].titulo} descricao={VAZIO[ver].descricao} />
        ) : (
          <>
            {ver === 'sem_custo' && (
              <p className="border-b border-linha px-4 py-3 text-[13px] leading-5 text-ink/80 lg:px-5">
                Cadastre o preço de custo (ou o SKU do anúncio) na Olist e clique em “Atualizar custos da Olist”, em Avisos e ajustes: a conta das vendas é refeita.
              </p>
            )}
            <TabelaDeProdutosMl produtos={lista} vendasDoProduto={vendasDoProduto} />
          </>
        )}
      </Card>
    </>
  )
}
