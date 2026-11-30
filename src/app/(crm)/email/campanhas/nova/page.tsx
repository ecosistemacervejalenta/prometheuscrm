import type { Metadata } from 'next'

import { PageHeader } from '@/components/ui/page-header'
import { PaginaAssistente } from '@/features/email/components/pagina-assistente'
import { exigirEquipe } from '@/lib/auth'

export const metadata: Metadata = { title: 'Nova campanha de e-mail' }

export default async function PaginaNovaCampanhaEmail() {
  await exigirEquipe()
  return (
    <>
      <PageHeader
        titulo="Nova campanha de e-mail"
        contexto="E-mail marketing · Resend"
        voltar={{ href: '/email/campanhas', rotulo: 'Campanhas de e-mail' }}
      />
      <PaginaAssistente rascunho={null} />
    </>
  )
}
