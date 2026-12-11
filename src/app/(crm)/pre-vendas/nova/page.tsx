import type { Metadata } from 'next'

import { PageHeader } from '@/components/ui/page-header'
import { obterConfiguracoes } from '@/features/configuracoes/queries'
import { statusOlist } from '@/features/olist/queries'
import { salvarPreVenda } from '@/features/pre-vendas/actions'
import { FormularioPreVenda } from '@/features/pre-vendas/components/formulario-pre-venda'
import { obterPreVendaParaEdicao } from '@/features/pre-vendas/queries'
import { opcoesProdutos, produtosPorIds } from '@/features/produtos/queries'
import { statusShopify } from '@/features/shopify/queries'
import { param } from '@/lib/utils'

export const metadata: Metadata = { title: 'Nova pré-venda' }

export default async function PaginaNovaPreVenda({ searchParams }: PageProps<'/pre-vendas/nova'>) {
  // Reaproveitar: /pre-vendas/nova?a_partir_de=<id> já vem com as cervejas e os preços daquela pré-venda.
  const origemId = param((await searchParams).a_partir_de)
  const [produtosAtivos, config, olist, shopify, origem] = await Promise.all([
    opcoesProdutos(),
    obterConfiguracoes(),
    statusOlist().catch(() => null),
    statusShopify().catch(() => null),
    origemId ? obterPreVendaParaEdicao(origemId) : null,
  ])

  // Mantém na lista as cervejas da pré-venda de origem mesmo que tenham sido desativadas depois.
  const produtos = [...produtosAtivos]
  if (origem) {
    const idsAtivos = new Set(produtosAtivos.map((p) => p.id))
    produtos.push(...(await produtosPorIds(origem.pre_venda_itens.filter((i) => !idsAtivos.has(i.produto_id)).map((i) => i.produto_id))))
  }

  return (
    <>
      <PageHeader
        titulo="Nova pré-venda"
        descricao={
          origem
            ? `Reaproveitando “${origem.titulo}”: mesmas cervejas e preços. Ajuste o que precisar; ao salvar sai um link novo, com os pedidos zerados.`
            : 'Ao salvar, o link para disparar no WhatsApp é gerado na hora.'
        }
        voltar={origem ? { href: '/pre-vendas?aba=encerradas', rotulo: 'Encerradas' } : { href: '/pre-vendas', rotulo: 'Pré-vendas' }}
      />
      <FormularioPreVenda
        // A chave refaz o formulário ao trocar de origem (o estado inicial é lido uma vez só).
        key={origem?.id ?? 'nova'}
        acao={salvarPreVenda.bind(null, null)}
        produtos={produtos}
        copiaDe={origem}
        itensIniciais={origem?.pre_venda_itens}
        nomeLoja={config.nome_loja}
        freteVip={Number(config.frete_vip_valor)}
        freteAutomatico={Boolean(shopify?.conectado)}
        olistConectado={Boolean(olist?.conectado)}
      />
    </>
  )
}
