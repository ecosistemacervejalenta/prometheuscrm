import type { Metadata } from 'next'
import { notFound } from 'next/navigation'

import { EditorEmail } from '@/features/email/editor/editor-email'
import { obterRodapeEmpresa, obterTemplate } from '@/features/email/templates/queries'
import { exigirEquipe } from '@/lib/auth'
import { param } from '@/lib/utils'

export const metadata: Metadata = { title: 'Editor de layout' }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export default async function PaginaEditorDeLayout({ params, searchParams }: PageProps<'/email/templates/[id]'>) {
  await exigirEquipe()
  const { id } = await params
  if (!UUID.test(id)) notFound()

  const [template, rodapeEmpresa, busca] = await Promise.all([obterTemplate(id), obterRodapeEmpresa(), searchParams])
  if (!template) notFound()

  return (
    <EditorEmail
      template={{
        id: template.id,
        nome: template.nome,
        assunto: template.assunto,
        base: template.base,
        html: template.html,
        design: template.design,
      }}
      rodapeEmpresa={rodapeEmpresa}
      novo={param(busca.novo) === '1'}
    />
  )
}
