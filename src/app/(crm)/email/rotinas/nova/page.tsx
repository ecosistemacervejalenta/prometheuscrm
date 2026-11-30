import type { Metadata } from 'next'

import { PageHeader } from '@/components/ui/page-header'
import { LimiteDoDiaRotinas } from '@/features/email/components/cota-do-dia'
import { FormularioRotina } from '@/features/email/components/formulario-rotina'
import { limitesDoResend } from '@/features/email/cota'
import { colecoesParaEmail, configEmail } from '@/features/email/queries'
import { listarTemplates } from '@/features/email/templates/queries'
import { exigirEquipe } from '@/lib/auth'

export const metadata: Metadata = { title: 'Nova rotina de e-mail' }

export default async function PaginaNovaRotinaEmail() {
  await exigirEquipe()
  const [templates, colecoes, config] = await Promise.all([listarTemplates(), colecoesParaEmail(), configEmail()])

  return (
    <>
      <PageHeader
        titulo="Nova rotina de e-mail"
        contexto="E-mail marketing · Resend"
        voltar={{ href: '/email/rotinas', rotulo: 'Rotinas de e-mail' }}
      />
      <LimiteDoDiaRotinas limites={limitesDoResend(config)} className="mb-5 lg:mb-6" />
      <FormularioRotina
        rotina={null}
        templates={templates.map((t) => ({ id: t.id, nome: t.nome, html: t.html, assunto: t.assunto, atualizado_em: t.atualizado_em }))}
        colecoes={colecoes}
        rodapeEmpresa={config.rodape_empresa}
      />
    </>
  )
}
