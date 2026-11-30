import type { Metadata } from 'next'
import { FilePlus2, LayoutTemplate } from 'lucide-react'

import { ActionButton } from '@/components/ui/action-button'
import { Alert } from '@/components/ui/alert'
import { Card, CardContent } from '@/components/ui/card'
import { PageHeader } from '@/components/ui/page-header'
import { criarTemplate } from '@/features/email/templates/actions'
import { garantirTemplateBase } from '@/features/email/templates/queries'
import { exigirEquipe } from '@/lib/auth'

export const metadata: Metadata = { title: 'Novo layout de e-mail' }

/**
 * Novo layout: escolhe o ponto de partida e o botão cria o layout e abre o editor. A criação é
 * feita no clique (Server Action), nunca ao abrir a página — o pré-carregamento de links não
 * cria layouts sozinho.
 */
export default async function PaginaNovoLayout() {
  await exigirEquipe()
  await garantirTemplateBase()

  return (
    <>
      <PageHeader
        contexto="E-mail marketing"
        titulo="Novo layout"
        voltar={{ href: '/email/templates', rotulo: 'Layouts de e-mail' }}
      />

      <Alert tom="info" className="mb-5 lg:hidden" titulo="O editor funciona no computador">
        Dá para criar aqui, mas para montar o e-mail abra numa tela de 1024 px ou mais.
      </Alert>

      <div className="grid gap-4 sm:grid-cols-2">
        <Card>
          <CardContent className="flex h-full flex-col gap-3 pt-5 lg:pt-6">
            <span className="grid size-11 place-items-center rounded-2xl bg-volt-50 text-volt-700">
              <LayoutTemplate className="size-5" aria-hidden />
            </span>
            <div>
              <h2 className="tipo-h3">Começar do layout base</h2>
              <p className="mt-1 text-sm text-suave">
                Cabeçalho com o logo, saudação com o nome do cliente, texto, imagem, botão e o rodapé com o descadastro. É só trocar o
                conteúdo.
              </p>
            </div>
            <div className="mt-auto pt-2">
              <ActionButton acao={criarTemplate.bind(null, 'base')} variante="primario" tamanho="md">
                Usar o layout base
              </ActionButton>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="flex h-full flex-col gap-3 pt-5 lg:pt-6">
            <span className="grid size-11 place-items-center rounded-2xl bg-papel text-suave">
              <FilePlus2 className="size-5" aria-hidden />
            </span>
            <div>
              <h2 className="tipo-h3">Começar em branco</h2>
              <p className="mt-1 text-sm text-suave">
                Uma página vazia para montar do zero com os blocos. Lembre de incluir o &quot;Rodapé do Cerveja Lenta&quot; (ou o link de
                descadastro).
              </p>
            </div>
            <div className="mt-auto pt-2">
              <ActionButton acao={criarTemplate.bind(null, 'branco')} tamanho="md">
                Começar em branco
              </ActionButton>
            </div>
          </CardContent>
        </Card>
      </div>
    </>
  )
}
