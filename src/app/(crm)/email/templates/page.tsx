import type { Metadata } from 'next'
import Link from 'next/link'
import { LayoutTemplate, Plus } from 'lucide-react'

import { ActionButton } from '@/components/ui/action-button'
import { Alert } from '@/components/ui/alert'
import { EmptyState } from '@/components/ui/empty-state'
import { PageHeader } from '@/components/ui/page-header'
import { criarTemplate } from '@/features/email/templates/actions'
import { ListaDeTemplates } from '@/features/email/templates/components/lista-de-templates'
import { garantirTemplateBase, listarTemplates, obterRodapeEmpresa } from '@/features/email/templates/queries'
import { ROTULO_VARIAVEL } from '@/features/email/variaveis'
import { exigirEquipe } from '@/lib/auth'

export const metadata: Metadata = { title: 'Layouts de e-mail' }

export default async function PaginaLayoutsDeEmail() {
  await exigirEquipe()
  await garantirTemplateBase()
  const [templates, rodapeEmpresa] = await Promise.all([listarTemplates(), obterRodapeEmpresa()])
  const base = templates.find((t) => t.base)

  return (
    <>
      <PageHeader
        contexto="E-mail marketing"
        titulo="Layouts de e-mail"
        descricao="Monte o e-mail arrastando blocos. O layout é a base das campanhas e das rotinas."
        acoes={
          <>
            <ActionButton acao={criarTemplate.bind(null, 'branco')} tamanho="md" className="max-lg:hidden">
              Em branco
            </ActionButton>
            <ActionButton acao={criarTemplate.bind(null, 'base')} variante="primario" tamanho="md" className="max-lg:hidden">
              <Plus /> Novo layout
            </ActionButton>
          </>
        }
      />

      <div className="space-y-5 lg:space-y-6">
        <Alert tom="info" className="lg:hidden" titulo="O editor funciona no computador">
          Aqui você vê, duplica e exclui os layouts. Para criar e editar, abra numa tela de 1024 px ou mais.
        </Alert>

        {base && !base.html.trim() && (
          <Alert tom="alerta" titulo="O layout base ainda não está pronto para envio">
            O HTML do e-mail é gerado pelo editor.{' '}
            <Link href={`/email/templates/${base.id}`} className="font-semibold underline underline-offset-2">
              Abra o layout base
            </Link>{' '}
            e clique em Salvar uma vez.
          </Alert>
        )}

        {templates.length === 0 ? (
          <EmptyState
            icone={LayoutTemplate}
            titulo="Nenhum layout ainda"
            descricao="Comece pelo layout base do Cerveja Lenta: cabeçalho, saudação com o nome, botão e o rodapé com o descadastro."
            acao={
              <ActionButton acao={criarTemplate.bind(null, 'base')} variante="primario" tamanho="md">
                <Plus /> Novo layout
              </ActionButton>
            }
          />
        ) : (
          <ListaDeTemplates templates={templates} rodapeEmpresa={rodapeEmpresa} />
        )}

        <section className="rounded-cartao border border-linha bg-superficie px-4 py-3 text-sm text-suave lg:px-5">
          <p className="tipo-rotulo mb-1.5 text-sutil">Variáveis dos layouts</p>
          <ul className="space-y-1">
            {Object.entries(ROTULO_VARIAVEL).map(([variavel, rotulo]) => (
              <li key={variavel}>
                <code className="tipo-dado text-[13px] text-ink">{variavel}</code> — {rotulo}
              </li>
            ))}
          </ul>
          <p className="mt-2">Todo e-mail precisa do link de descadastro: sem ele o envio é bloqueado.</p>
        </section>
      </div>
    </>
  )
}
