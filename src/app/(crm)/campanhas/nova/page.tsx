import type { Metadata } from 'next'

import { PageHeader } from '@/components/ui/page-header'
import { NovaCampanha } from '@/features/campanhas/components/nova-campanha'
import { precoDaConexao } from '@/features/campanhas/custo'
import { conexaoMeta, listasParaCampanha, obterRascunho } from '@/features/campanhas/queries'
import { obterConfiguracoes } from '@/features/configuracoes/queries'
import { param } from '@/lib/utils'

export const metadata: Metadata = { title: 'Nova campanha' }

// As ações desta página falam com a Meta (criação do modelo, foto, verificação): até 5 min.
export const maxDuration = 300

export default async function PaginaNovaCampanha({ searchParams }: PageProps<'/campanhas/nova'>) {
  const parametros = await searchParams
  // ?rascunho=<id>: vem de "Revisar e disparar" na página de uma campanha ainda não disparada.
  const rascunhoPedido = param(parametros.rascunho)
  const [listas, config, conexao, rascunho] = await Promise.all([
    listasParaCampanha(),
    obterConfiguracoes(),
    conexaoMeta(),
    rascunhoPedido ? obterRascunho(rascunhoPedido) : null,
  ])
  // ?lista=<id>: vem de "Criar campanha com esta lista" (ex.: Clientes › Por estilo).
  const pedida = rascunho ? (rascunho.listaId ?? undefined) : param(parametros.lista)
  const listaInicial = listas.some((l) => l.id === pedida) ? pedida : undefined

  return (
    <>
      <PageHeader
        titulo={rascunho ? 'Revisar rascunho' : 'Nova campanha'}
        contexto="WhatsApp oficial · API da Meta"
        voltar={rascunho ? { href: `/campanhas/${rascunho.id}`, rotulo: rascunho.nome } : { href: '/campanhas', rotulo: 'Campanhas' }}
      />
      <NovaCampanha
        // Trocar de rascunho (ou sair dele) recomeça o formulário com os dados certos.
        key={rascunho?.id ?? 'nova'}
        listas={listas}
        listaInicial={listaInicial}
        rascunho={rascunho}
        nomeLoja={conexao.nome_verificado ?? config.nome_loja}
        limiteTier={conexao.limite_tier}
        preco={precoDaConexao(conexao)}
        bloqueio={conexao.configurado ? null : 'Conecte o WhatsApp oficial (API da Meta) para liberar o disparo.'}
      />
    </>
  )
}
