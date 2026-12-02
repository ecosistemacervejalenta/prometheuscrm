import type { Metadata } from 'next'

import { PageHeader } from '@/components/ui/page-header'
import { FormularioRotina } from '@/features/carrinhos/components/formulario-rotina'
import { AvisoEmDesenvolvimento } from '@/features/carrinhos/components/pecas'
import { amostraDeCarrinho } from '@/features/carrinhos/queries'
import { exigirAdmin } from '@/lib/auth'

export const metadata: Metadata = { title: 'Nova rotina · Carrinhos abandonados' }

export default async function PaginaNovaRotinaDoCarrinho() {
  await exigirAdmin()
  const amostra = await amostraDeCarrinho()
  return (
    <>
      <PageHeader titulo="Nova rotina" contexto="Carrinhos abandonados" descricao="A rotina nasce desligada: dá para revisar a prévia e enviar um teste antes de ligar." voltar={{ href: '/carrinhos/rotinas', rotulo: 'Rotinas e ajustes' }} />
      <AvisoEmDesenvolvimento />
      <FormularioRotina amostra={amostra} />
    </>
  )
}
