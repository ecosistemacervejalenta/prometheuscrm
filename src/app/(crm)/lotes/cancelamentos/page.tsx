import type { Metadata } from 'next'
import Link from 'next/link'
import { ChevronRight, PackageCheck } from 'lucide-react'

import { Badge } from '@/components/ui/badge'
import { Card } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { PageHeader } from '@/components/ui/page-header'
import { TabsLinks } from '@/components/ui/tabs'
import { linhasDosItens, pedidoTexto, situacaoDoCancelamento } from '@/features/lotes/cancelamentos-texto'
import { listarCancelamentos, type ResumoDoCancelamento } from '@/features/lotes/queries-cancelamentos'
import { CANAIS } from '@/features/vendas/canais'
import { formatarData, formatarDataHora } from '@/lib/format'
import { param } from '@/lib/utils'

export const metadata: Metadata = { title: 'Pedidos cancelados' }

const COR_DO_CANAL = new Map<string, string>(CANAIS.map((c) => [c.id, c.cor]))

function itensResumidos(c: ResumoDoCancelamento): string {
  if (c.itens === null) return 'Lendo os itens na Olist…'
  if (c.itens.length === 0) return 'A Olist não informou os itens.'
  const linhas = linhasDosItens(c.itens)
  return linhas.length > 2 ? `${linhas.slice(0, 2).join(' · ')} · +${linhas.length - 2}` : linhas.join(' · ')
}

function quando(c: ResumoDoCancelamento): string {
  if (c.resolvido_em) return `Resolvido em ${formatarDataHora(c.resolvido_em)}`
  if (c.status === 'em_transito' && c.em_transito_desde) return `Em trânsito desde ${formatarDataHora(c.em_transito_desde)}`
  return `Cancelado · visto em ${formatarDataHora(c.detectado_em)}`
}

function Lista({ titulo, casos }: { titulo?: string; casos: ResumoDoCancelamento[] }) {
  if (casos.length === 0) return null
  return (
    <Card className="mb-4 lg:mb-6">
      {titulo && <h2 className="tipo-h3 border-b border-linha px-4 py-3 text-[15px] lg:px-5">{titulo}</h2>}
      <ul className="divide-y divide-linha">
        {casos.map((c) => {
          const situacao = situacaoDoCancelamento(c.status)
          return (
            <li key={c.id}>
              <Link href={`/lotes/cancelamentos/${c.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-papel/60 lg:px-5">
                <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: COR_DO_CANAL.get(c.canal) ?? 'var(--color-sutil)' }} aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="text-[14px] font-semibold">{pedidoTexto(c)}</span>
                    <Badge tom={situacao.tom} ponto>
                      {situacao.rotulo}
                    </Badge>
                    {c.teste && <Badge tom="neutro">Teste</Badge>}
                  </span>
                  <span className="mt-0.5 block truncate text-[13px] text-suave">{itensResumidos(c)}</span>
                  <span className="tipo-dado mt-0.5 block text-[12px] text-sutil">
                    {quando(c)}
                    {c.data_pedido ? ` · pedido de ${formatarData(c.data_pedido)}` : ''}
                  </span>
                </span>
                <ChevronRight className="size-4 shrink-0 text-sutil" aria-hidden />
              </Link>
            </li>
          )
        })}
      </ul>
    </Card>
  )
}

/** Pedidos cancelados na Olist: o que pede decisão, o que aguarda o produto voltar e o que já foi resolvido. */
export default async function PaginaCancelamentos({ searchParams }: PageProps<'/lotes/cancelamentos'>) {
  const ver = param((await searchParams).ver) === 'resolvidos' ? 'resolvidos' : 'abertos'
  const [abertos, resolvidos] = await Promise.all([listarCancelamentos('abertos'), ver === 'resolvidos' ? listarCancelamentos('resolvidos') : Promise.resolve([])])
  const decidir = abertos.filter((c) => c.status !== 'em_transito')
  const emTransito = abertos.filter((c) => c.status === 'em_transito')

  return (
    <>
      <PageHeader
        titulo="Pedidos cancelados"
        contexto={decidir.length ? `${decidir.length} aguardando decisão` : 'Lotes e validades'}
        voltar={{ href: '/lotes', rotulo: 'Lotes e validades' }}
        descricao="A Olist não devolve mais o estoque sozinha quando um pedido é cancelado. Abra o pedido e diga onde está o produto: na empresa (devolve ao estoque), em trânsito (aguarda voltar) ou se não volta."
      />

      <TabsLinks
        ativa={ver}
        abas={[
          { chave: 'abertos', href: '/lotes/cancelamentos', rotulo: 'Em aberto', contagem: abertos.length },
          { chave: 'resolvidos', href: '/lotes/cancelamentos?ver=resolvidos', rotulo: 'Resolvidos (60 dias)' },
        ]}
      />

      {ver === 'abertos' ? (
        abertos.length === 0 ? (
          <Card>
            <EmptyState
              icone={PackageCheck}
              titulo="Nenhum cancelamento em aberto"
              descricao="Quando um pedido for cancelado na Olist, ele aparece aqui e o grupo da equipe recebe o aviso."
            />
          </Card>
        ) : (
          <>
            <Lista titulo="Precisam de decisão" casos={decidir} />
            <Lista titulo="Aguardando o produto voltar" casos={emTransito} />
          </>
        )
      ) : resolvidos.length === 0 ? (
        <Card>
          <EmptyState icone={PackageCheck} titulo="Nada resolvido nos últimos 60 dias" descricao="Os pedidos aparecem aqui depois da decisão da equipe." />
        </Card>
      ) : (
        <Lista casos={resolvidos} />
      )}
    </>
  )
}
