import type { Metadata } from 'next'

import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { PageHeader } from '@/components/ui/page-header'
import { adicionarProspectos, criarProspecto } from '@/features/influenciadores/prospeccao/actions'
import { FormularioProspecto, FormularioVariosProspectos } from '@/features/influenciadores/prospeccao/components/formularios'
import { equipeDaProspeccao, listasDaProspeccao } from '@/features/influenciadores/prospeccao/queries'

export const metadata: Metadata = { title: 'Adicionar à prospecção' }

export default async function PaginaNovoProspecto() {
  const [equipe, listas] = await Promise.all([equipeDaProspeccao(), listasDaProspeccao()])

  return (
    <>
      <PageHeader
        titulo="Adicionar à prospecção"
        descricao="Perfis que a equipe vai procurar para parcerias. Cada contato feito depois fica registrado na ficha do perfil."
        voltar={{ href: '/influenciadores/prospeccao', rotulo: 'Prospecção' }}
      />
      <div className="grid gap-5 xl:grid-cols-[1.5fr_1fr] xl:gap-6">
        <div className="min-w-0">
          <FormularioProspecto acao={criarProspecto} listas={listas} equipe={equipe} voltar="/influenciadores/prospeccao" />
        </div>
        <div className="min-w-0">
          <Card>
            <CardHeader titulo="Vários de uma vez" descricao="Cole uma lista de perfis. Quem já está na prospecção é pulado." />
            <CardContent>
              <FormularioVariosProspectos acao={adicionarProspectos} listas={listas} equipe={equipe} />
            </CardContent>
          </Card>
        </div>
      </div>
    </>
  )
}
