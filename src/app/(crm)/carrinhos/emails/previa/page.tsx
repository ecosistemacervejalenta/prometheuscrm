import type { Metadata } from 'next'
import { notFound } from 'next/navigation'

import { Alert } from '@/components/ui/alert'
import { Card } from '@/components/ui/card'
import { PageHeader } from '@/components/ui/page-header'
import { previaDeEmailProgramado } from '@/features/carrinhos/emails'
import { AvisoEmDesenvolvimento } from '@/features/carrinhos/components/pecas'
import { VisualizadorDeEmail } from '@/features/carrinhos/components/visualizador-de-email'
import { param } from '@/lib/utils'
import { uuid } from '@/lib/validacao'

export const metadata: Metadata = { title: 'Prévia do e-mail · Carrinhos abandonados' }
export const maxDuration = 60

export default async function PaginaPreviaDoEmail({ searchParams }: PageProps<'/carrinhos/emails/previa'>) {
  const busca = await searchParams
  const carrinho = param(busca.carrinho)
  const rotina = param(busca.rotina)
  if (!uuid.safeParse(carrinho).success || !uuid.safeParse(rotina).success) notFound()
  const previa = await previaDeEmailProgramado(carrinho as string, rotina as string)
  if (!previa) notFound()

  return (
    <>
      <PageHeader titulo={previa.assunto} contexto="Carrinhos abandonados · Prévia do e-mail programado" voltar={{ href: '/carrinhos/emails?ver=programados', rotulo: 'Programados' }} />
      <AvisoEmDesenvolvimento />

      <Card className="mb-4 p-4 lg:p-5">
        <dl className="grid gap-4 sm:grid-cols-2">
          <div className="min-w-0">
            <dt className="text-[12px] font-semibold tracking-wide text-suave uppercase">Para</dt>
            <dd className="mt-0.5 text-[15px] leading-6 break-words">
              <span className="font-semibold">{previa.cliente ?? previa.para}</span>
              {previa.cliente && <span className="block text-[13px] text-suave">{previa.para}</span>}
            </dd>
          </div>
          <div className="min-w-0">
            <dt className="text-[12px] font-semibold tracking-wide text-suave uppercase">Rotina</dt>
            <dd className="mt-0.5 text-[15px] leading-6 break-words">{previa.rotina}</dd>
          </div>
        </dl>
      </Card>

      <Alert tom="info" className="mb-5 lg:mb-6">
        É como o e-mail sairia agora.{' '}
        {previa.estoqueConferido
          ? previa.tudoEsgotado
            ? 'Tudo do carrinho esgotou, então sai o aviso com outras opções no lugar do lembrete.'
            : 'O estoque já foi conferido; na hora do envio ele é conferido de novo.'
          : 'Não deu para conferir o estoque na Shopify agora; na hora do envio ele é conferido (o que tiver esgotado não é oferecido).'}{' '}
        No envio de verdade, o botão leva ao carrinho do cliente.
      </Alert>

      <VisualizadorDeEmail html={previa.html} titulo={`Prévia do e-mail para ${previa.cliente ?? previa.para}`} />
    </>
  )
}
