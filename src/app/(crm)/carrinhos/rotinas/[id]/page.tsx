import type { Metadata } from 'next'
import { notFound } from 'next/navigation'

import { Alert } from '@/components/ui/alert'
import { PageHeader } from '@/components/ui/page-header'
import { FormularioRotina } from '@/features/carrinhos/components/formulario-rotina'
import { AvisoEmDesenvolvimento } from '@/features/carrinhos/components/pecas'
import { amostraDeCarrinho, obterRotina } from '@/features/carrinhos/queries'
import { exigirAdmin } from '@/lib/auth'
import { uuid } from '@/lib/validacao'

export const metadata: Metadata = { title: 'Editar rotina · Carrinhos abandonados' }
export const maxDuration = 60

export default async function PaginaEditarRotinaDoCarrinho({ params }: PageProps<'/carrinhos/rotinas/[id]'>) {
  await exigirAdmin()
  const { id } = await params
  if (!uuid.safeParse(id).success) notFound()
  const [rotina, amostra] = await Promise.all([obterRotina(id), amostraDeCarrinho()])
  if (!rotina) notFound()
  return (
    <>
      <PageHeader titulo={rotina.nome} contexto={`Carrinhos abandonados · rotina ${rotina.ligada ? 'ligada' : 'desligada'}`} voltar={{ href: '/carrinhos/rotinas', rotulo: 'Rotinas e ajustes' }} />
      <AvisoEmDesenvolvimento />
      {rotina.ligada && (
        <Alert tom="info" className="mb-5 lg:mb-6">
          Esta rotina está ligada: o que for salvo aqui vale já para os próximos envios.
        </Alert>
      )}
      <FormularioRotina rotina={rotina} amostra={amostra} />
    </>
  )
}
