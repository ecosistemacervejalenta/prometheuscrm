import type { Metadata } from 'next'
import { Archive, Plus, Rocket } from 'lucide-react'

import { ButtonLink } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { PageHeader } from '@/components/ui/page-header'
import { TabsLinks } from '@/components/ui/tabs'
import { CartaoPreVenda } from '@/features/pre-vendas/components/cartao-pre-venda'
import { listarPreVendasComCervejas } from '@/features/pre-vendas/queries'
import { urlDoSite } from '@/lib/url'
import { param } from '@/lib/utils'

export const metadata: Metadata = { title: 'Pré-vendas' }

export default async function PaginaPreVendas({ searchParams }: PageProps<'/pre-vendas'>) {
  const verEncerradas = param((await searchParams).aba) === 'encerradas'
  const [preVendas, site] = await Promise.all([listarPreVendasComCervejas(), urlDoSite()])

  // Encerradas saem da visão geral e ficam guardadas na aba delas (para reativar ou reaproveitar).
  const encerradas = preVendas.filter((p) => p.status_efetivo === 'encerrada')
  const emAndamento = preVendas
    .filter((p) => p.status_efetivo !== 'encerrada')
    .sort((a, b) => Number(a.status_efetivo === 'rascunho') - Number(b.status_efetivo === 'rascunho'))
  const ativas = emAndamento.filter((p) => p.status_efetivo === 'ativa').length
  const lista = verEncerradas ? encerradas : emAndamento

  return (
    <>
      <PageHeader
        titulo="Pré-vendas"
        contexto={`${ativas} ativa(s) · ${encerradas.length} encerrada(s)`}
        descricao="Crie a campanha, dispare o link no WhatsApp e acompanhe os pedidos chegando."
        acoes={
          <ButtonLink href="/pre-vendas/nova" variante="primario">
            <Plus /> Nova pré-venda
          </ButtonLink>
        }
      />

      {preVendas.length === 0 ? (
        <Card>
          <EmptyState
            icone={Rocket}
            titulo="Nenhuma pré-venda ainda"
            descricao="Monte uma campanha com as cervejas, gere o link e envie no grupo VIP. O cliente escolhe, informa o endereço uma única vez e o pedido cai aqui."
            acao={<ButtonLink href="/pre-vendas/nova" variante="primario"><Plus /> Criar a primeira</ButtonLink>}
          />
        </Card>
      ) : (
        <>
          <TabsLinks
            ativa={verEncerradas ? 'encerradas' : 'andamento'}
            abas={[
              { chave: 'andamento', href: '/pre-vendas', rotulo: 'Em andamento', contagem: emAndamento.length },
              { chave: 'encerradas', href: '/pre-vendas?aba=encerradas', rotulo: 'Encerradas', contagem: encerradas.length },
            ]}
          />

          {lista.length === 0 ? (
            <Card>
              {verEncerradas ? (
                <EmptyState
                  icone={Archive}
                  titulo="Nenhuma pré-venda encerrada"
                  descricao="Quando você encerrar uma pré-venda, ela sai da visão geral e fica guardada aqui para reativar ou reaproveitar depois."
                />
              ) : (
                <EmptyState
                  icone={Rocket}
                  titulo="Nenhuma pré-venda em andamento"
                  descricao="As encerradas estão guardadas na aba ao lado: dá para reativar uma ou reaproveitar as cervejas dela numa nova."
                  acao={<ButtonLink href="/pre-vendas/nova" variante="primario"><Plus /> Nova pré-venda</ButtonLink>}
                />
              )}
            </Card>
          ) : (
            <>
              {verEncerradas && (
                <p className="mb-4 text-sm text-suave">
                  O link destas pré-vendas não aceita pedidos. <strong className="font-semibold text-ink">Reativar</strong> volta com o mesmo link e os
                  mesmos pedidos; <strong className="font-semibold text-ink">Reaproveitar</strong> cria uma nova com as mesmas cervejas.
                </p>
              )}
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3 lg:gap-5">
                {lista.map((pv) => (
                  <CartaoPreVenda key={pv.id} pv={pv} linkPublico={`${site}/p/${pv.slug}`} />
                ))}
              </div>
            </>
          )}
        </>
      )}
    </>
  )
}
