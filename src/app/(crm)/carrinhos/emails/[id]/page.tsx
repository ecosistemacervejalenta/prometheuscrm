import type { Metadata } from 'next'
import { notFound } from 'next/navigation'

import { Alert } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Card } from '@/components/ui/card'
import { PageHeader } from '@/components/ui/page-header'
import { emailParaVer } from '@/features/carrinhos/emails'
import { AvisoEmDesenvolvimento } from '@/features/carrinhos/components/pecas'
import { VisualizadorDeEmail } from '@/features/carrinhos/components/visualizador-de-email'
import { formatarDataHora, formatarHaQuanto } from '@/lib/format'
import { uuid } from '@/lib/validacao'

export const metadata: Metadata = { title: 'E-mail enviado · Carrinhos abandonados' }
export const maxDuration = 60

function Linha({ rotulo, children }: { rotulo: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-[12px] font-semibold tracking-wide text-suave uppercase">{rotulo}</dt>
      <dd className="mt-0.5 text-[15px] leading-6 break-words">{children}</dd>
    </div>
  )
}

export default async function PaginaEmailEnviado({ params }: PageProps<'/carrinhos/emails/[id]'>) {
  const { id } = await params
  if (!uuid.safeParse(id).success) notFound()
  const email = await emailParaVer(id)
  if (!email) notFound()

  const origem = email.manual ? `À mão${email.por ? `, por ${email.por}` : ''}${email.rotina ? ` · texto da rotina “${email.rotina}”` : ''}` : `Régua · ${email.rotina ?? 'rotina excluída'}`
  const contou = [email.entregue && 'entregue', email.abriu && 'abriu', email.clicou && 'clicou'].filter(Boolean).join(' · ')

  return (
    <>
      <PageHeader titulo={email.assunto ?? 'E-mail do carrinho'} contexto="Carrinhos abandonados · E-mail enviado" voltar={{ href: '/carrinhos/emails', rotulo: 'E-mails' }} />
      <AvisoEmDesenvolvimento />

      <Card className="mb-5 p-4 lg:mb-6 lg:p-5">
        <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Linha rotulo="Para">
            <span className="font-semibold">{email.cliente ?? email.para}</span>
            {email.cliente && <span className="block text-[13px] text-suave">{email.para}</span>}
          </Linha>
          <Linha rotulo={email.status === 'falhou' ? 'Tentou em' : 'Enviado em'}>
            <span className="tipo-dado">{formatarDataHora(email.quando)}</span>
            <span className="block text-[13px] text-suave">{formatarHaQuanto(email.quando)}</span>
          </Linha>
          <Linha rotulo="Origem">{origem}</Linha>
          <Linha rotulo="Situação">
            <span className="inline-flex flex-wrap items-center gap-1.5">
              {email.status === 'falhou' ? (
                <Badge tom="perigo">Não saiu</Badge>
              ) : email.problema ? (
                <Badge tom="perigo">{email.problema === 'spam' ? 'Marcado como spam' : 'Não entregue'}</Badge>
              ) : (
                <Badge tom={email.abriu || email.clicou ? 'sucesso' : 'neutro'}>{contou || 'Enviado'}</Badge>
              )}
              {email.teste && <Badge tom="alerta">Teste</Badge>}
            </span>
            {email.status === 'falhou' && email.motivo && <span className="block text-[13px] text-perigo">{email.motivo}</span>}
          </Linha>
        </dl>
      </Card>

      {email.html ? (
        <VisualizadorDeEmail html={email.html} titulo={`E-mail para ${email.cliente ?? email.para ?? 'o cliente'}`} />
      ) : (
        <Alert tom={email.status === 'falhou' ? 'info' : 'alerta'}>{email.semConteudo}</Alert>
      )}
    </>
  )
}
