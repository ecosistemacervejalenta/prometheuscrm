import type { Metadata } from 'next'
import { notFound } from 'next/navigation'

import { PageHeader } from '@/components/ui/page-header'
import { salvarProspecto } from '@/features/influenciadores/prospeccao/actions'
import { FormularioProspecto } from '@/features/influenciadores/prospeccao/components/formularios'
import { equipeDaProspeccao, listasDaProspeccao, obterProspecto } from '@/features/influenciadores/prospeccao/queries'
import { nomeDoPerfil } from '@/features/influenciadores/prospeccao/rotulos'

export const metadata: Metadata = { title: 'Editar perfil da prospecção' }

export default async function PaginaEditarProspecto({ params }: PageProps<'/influenciadores/prospeccao/[id]/editar'>) {
  const { id } = await params
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound()

  const [p, equipe, listas] = await Promise.all([obterProspecto(id), equipeDaProspeccao(), listasDaProspeccao()])
  if (!p?.id) notFound()
  const voltar = `/influenciadores/prospeccao/${id}`

  return (
    <>
      <PageHeader titulo={`Editar ${nomeDoPerfil({ nome: p.nome, instagram: p.instagram })}`} voltar={{ href: voltar, rotulo: 'Voltar ao perfil' }} />
      <FormularioProspecto
        acao={salvarProspecto.bind(null, id)}
        prospecto={p}
        listas={listas}
        equipe={equipe}
        voltar={voltar}
      />
    </>
  )
}
