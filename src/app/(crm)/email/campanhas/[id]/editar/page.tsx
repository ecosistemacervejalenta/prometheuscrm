import type { Metadata } from 'next'
import { notFound, redirect } from 'next/navigation'

import { PageHeader } from '@/components/ui/page-header'
import { PaginaAssistente } from '@/features/email/components/pagina-assistente'
import { obterCampanhaEmail, versaoCampanhaEmail } from '@/features/email/queries'
import { exigirEquipe } from '@/lib/auth'
import { param } from '@/lib/utils'

export const metadata: Metadata = { title: 'Editar campanha de e-mail' }

export default async function PaginaEditarCampanhaEmail({ params, searchParams }: PageProps<'/email/campanhas/[id]/editar'>) {
  await exigirEquipe()
  const { id } = await params
  // A versão é lida antes e depois do rascunho: só vale para a revisão se for a mesma (ninguém
  // salvou no meio). Senão a revisão pede para recarregar antes de enviar.
  const antes = await versaoCampanhaEmail(id)
  const campanha = await obterCampanhaEmail(id)
  if (!campanha) notFound()
  const depois = await versaoCampanhaEmail(id)
  const versao = antes && antes === depois ? antes : null
  // Confirmada (agendada, enviando, enviada…) não volta para o assistente.
  if (campanha.status !== 'rascunho') redirect(`/email/campanhas/${id}`)

  // ?etapa=2: abre direto no layout (ex.: voltou do editor de layouts). Sem layout, começa do público.
  const pedida = Number(param((await searchParams).etapa))
  const maxima = campanha.template_id && campanha.assunto ? 4 : 2
  const etapa = (pedida >= 1 && pedida <= maxima ? pedida : campanha.template_id ? 4 : 2) as 1 | 2 | 3 | 4

  return (
    <>
      <PageHeader
        titulo={campanha.nome}
        contexto="Rascunho · campanha de e-mail"
        voltar={{ href: `/email/campanhas/${id}`, rotulo: 'Campanha' }}
      />
      <PaginaAssistente
        etapa={etapa}
        rascunho={{
          id: campanha.id,
          nome: campanha.nome,
          assunto: campanha.assunto,
          preview_texto: campanha.preview_texto,
          template_id: campanha.template_id,
          html: campanha.html,
          filtro: campanha.filtro,
          publico_descricao: campanha.publico_descricao,
          teste_enviado_em: campanha.teste_enviado_em,
          teste_enviado_para: campanha.teste_enviado_para,
          versao,
        }}
      />
    </>
  )
}
