import type { Metadata } from 'next'
import { Plus, ShoppingBag } from 'lucide-react'

import { ButtonLink } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { FilterBar, FilterSelect, SearchField } from '@/components/ui/filter-bar'
import { ItemMobile, ListaMobile } from '@/components/ui/lista-mobile'
import { PageHeader } from '@/components/ui/page-header'
import { Pagination } from '@/components/ui/pagination'
import { SeloNota } from '@/features/notas/components/selo-nota'
import { notasDosPedidos } from '@/features/notas/queries'
import { CanalBadge, PagamentoBadge, StatusPedidoBadge } from '@/features/pedidos/components/selos'
import { TabelaPedidos } from '@/features/pedidos/components/tabela-pedidos'
import { listarPedidos, PEDIDOS_POR_PAGINA, type FiltroNota, type FiltroPagamento } from '@/features/pedidos/queries'
import { formatarDataCurta, formatarHora, formatarMoeda, formatarNumero, numeroPedido } from '@/lib/format'
import { CANAIS, STATUS_PEDIDO } from '@/lib/rotulos'
import { param } from '@/lib/utils'
import type { CanalVenda, StatusPedido } from '@/types'

export const metadata: Metadata = { title: 'Pedidos' }

export default async function PaginaPedidos({ searchParams }: PageProps<'/pedidos'>) {
  const busca = await searchParams
  const q = param(busca.q)
  const canal = param(busca.canal) as CanalVenda | undefined
  const pagamento = param(busca.pagamento) as FiltroPagamento | undefined
  const status = param(busca.status) as StatusPedido | undefined
  const nota = param(busca.nota) as FiltroNota | undefined
  const pagina = Math.max(1, Number(param(busca.pagina) ?? 1) || 1)

  const { pedidos, total } = await listarPedidos({
    busca: q,
    canal: canal && canal in CANAIS ? canal : undefined,
    pagamento: pagamento && ['em_aberto', 'pendente', 'cobrado', 'pago', 'estornado'].includes(pagamento) ? pagamento : undefined,
    status: status && status in STATUS_PEDIDO ? status : undefined,
    nota: nota === 'liberados' || nota === 'sem_nota' ? nota : undefined,
    pagina,
  })
  const notas = await notasDosPedidos(pedidos)

  return (
    <>
      <PageHeader
        titulo="Pedidos"
        contexto={`${formatarNumero(total)} pedido(s)`}
        acoes={
          <ButtonLink href="/pedidos/novo" variante="primario">
            <Plus /> Novo pedido
          </ButtonLink>
        }
      />
      <Card>
        <div className="border-b border-linha p-3 lg:p-4">
          <FilterBar caminho="/pedidos">
            <SearchField valor={q} placeholder="Nº do pedido ou nome do cliente" />
            <FilterSelect
              name="canal"
              valor={canal}
              rotulo="Todos os canais"
              opcoes={Object.entries(CANAIS).map(([valor, { rotulo }]) => ({ valor, rotulo }))}
            />
            <FilterSelect
              name="pagamento"
              valor={pagamento}
              rotulo="Qualquer pagamento"
              opcoes={[
                { valor: 'em_aberto', rotulo: 'Em aberto (a receber)' },
                { valor: 'pendente', rotulo: 'Pendente' },
                { valor: 'cobrado', rotulo: 'Cobrado' },
                { valor: 'pago', rotulo: 'Pago' },
                { valor: 'estornado', rotulo: 'Estornado' },
              ]}
            />
            <FilterSelect
              name="status"
              valor={status}
              rotulo="Qualquer status"
              opcoes={Object.entries(STATUS_PEDIDO).map(([valor, { rotulo }]) => ({ valor, rotulo }))}
            />
            <FilterSelect
              name="nota"
              valor={nota}
              rotulo="Qualquer nota"
              opcoes={[
                { valor: 'liberados', rotulo: 'Liberados p/ envio (nota emitida)' },
                { valor: 'sem_nota', rotulo: 'Grupo VIP pago sem nota' },
              ]}
            />
          </FilterBar>
        </div>

        {pedidos.length === 0 ? (
          <EmptyState
            icone={ShoppingBag}
            titulo="Nenhum pedido encontrado"
            descricao="Pedidos chegam pelos links de pré-venda, pela Shopify ou são lançados manualmente."
          />
        ) : (
          <>
            <ListaMobile>
              {pedidos.map((p) => (
                <ItemMobile
                  key={p.id}
                  href={`/pedidos/${p.id}`}
                  titulo={p.cliente_nome}
                  subtitulo={
                    <span className="tipo-dado text-[12px]">
                      {numeroPedido(p.numero)} · {formatarDataCurta(p.criado_em)} {formatarHora(p.criado_em)} · {p.unidades} un.
                    </span>
                  }
                  extra={
                    <div className="flex flex-wrap gap-1">
                      <CanalBadge canal={p.canal} />
                      <StatusPedidoBadge status={p.status} />
                      {p.id && notas[p.id] && notas[p.id].tipo !== 'pronto' && notas[p.id].tipo !== 'bloqueado' && <SeloNota nota={notas[p.id]} />}
                    </div>
                  }
                  fim={
                    <>
                      <p className="tipo-dado text-[14px]">{formatarMoeda(p.total)}</p>
                      <div className="mt-1"><PagamentoBadge status={p.status_pagamento} /></div>
                    </>
                  }
                />
              ))}
            </ListaMobile>
            <TabelaPedidos pedidos={pedidos} notas={notas} />
            <Pagination
              pagina={pagina}
              porPagina={PEDIDOS_POR_PAGINA}
              total={total}
              caminho="/pedidos"
              parametros={{ q, canal, pagamento, status, nota }}
            />
          </>
        )}
      </Card>
    </>
  )
}
