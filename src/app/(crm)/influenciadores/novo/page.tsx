import type { Metadata } from 'next'

import { PageHeader } from '@/components/ui/page-header'
import { criarInfluenciador } from '@/features/influenciadores/actions'
import { FormularioInfluenciador } from '@/features/influenciadores/components/formularios'
import { AvisoDaShopify } from '@/features/influenciadores/components/shopify'
import { obterProspecto } from '@/features/influenciadores/prospeccao/queries'
import { integracaoDoPrograma, regrasDoPrograma } from '@/features/influenciadores/queries'
import { hojeISO } from '@/lib/datas'
import { param } from '@/lib/utils'

export const metadata: Metadata = { title: 'Novo influenciador' }

export default async function PaginaNovoInfluenciador({ searchParams }: PageProps<'/influenciadores/novo'>) {
  // Vindo da prospecção ("Cadastrar como influenciador"): o cadastro já começa com o que se sabe do perfil.
  const prospectoId = param((await searchParams).prospecto)
  const [integracao, regras, prospecto] = await Promise.all([
    integracaoDoPrograma(),
    regrasDoPrograma(),
    prospectoId && /^[0-9a-f-]{36}$/i.test(prospectoId) ? obterProspecto(prospectoId) : null,
  ])

  return (
    <>
      <PageHeader
        titulo="Novo influenciador"
        descricao={
          prospecto
            ? 'Dados trazidos da prospecção. Ao salvar, o perfil da prospecção passa a “Parceria fechada” e fica ligado a este cadastro.'
            : 'Cadastre a pessoa, escolha o cupom e a comissão. As vendas feitas com o cupom passam a ser contadas para ela.'
        }
        voltar={prospecto?.id ? { href: `/influenciadores/prospeccao/${prospecto.id}`, rotulo: 'Voltar à prospecção' } : { href: '/influenciadores/lista', rotulo: 'Influenciadores' }}
      />
      <AvisoDaShopify integracao={integracao} />
      <FormularioInfluenciador
        acao={criarInfluenciador}
        padroes={{ comissao: regras.comissao_padrao, desconto: regras.desconto_padrao, criaCupomSozinho: integracao.cupons }}
        hoje={hojeISO()}
        sugestao={prospecto ? { prospectoId: prospecto.id, nome: prospecto.nome, email: prospecto.email, whatsapp: prospecto.whatsapp, instagram: prospecto.instagram } : undefined}
      />
    </>
  )
}
