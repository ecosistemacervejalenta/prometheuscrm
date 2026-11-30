import Link from 'next/link'
import { Copy, PencilLine, Trash2 } from 'lucide-react'

import { ActionButton } from '@/components/ui/action-button'
import { Badge } from '@/components/ui/badge'
import { ButtonLink } from '@/components/ui/button'
import { formatarDataHora } from '@/lib/format'

import { MiniaturaEmail } from '../../components/miniatura-email'
import { temImagemEmbutida, temLinkDescadastro } from '../../variaveis'
import { duplicarTemplate, excluirTemplate } from '../actions'
import type { TemplateResumo } from '../queries'

/** Grade de cartões dos layouts: miniatura, nome, assunto sugerido, data e ações. */
export function ListaDeTemplates({ templates, rodapeEmpresa }: { templates: TemplateResumo[]; rodapeEmpresa: string | null }) {
  return (
    <ul className="grid grid-cols-[repeat(auto-fill,minmax(272px,1fr))] gap-4">
      {templates.map((template) => (
        <li key={template.id}>
          <CartaoTemplate template={template} rodapeEmpresa={rodapeEmpresa} />
        </li>
      ))}
    </ul>
  )
}

function CartaoTemplate({ template: t, rodapeEmpresa }: { template: TemplateResumo; rodapeEmpresa: string | null }) {
  const endereco = `/email/templates/${t.id}`
  const semHtml = !t.html.trim()
  const semDescadastro = !semHtml && !temLinkDescadastro(t.html)
  const comImagemEmbutida = !semHtml && temImagemEmbutida(t.html)

  return (
    <article className="flex h-full flex-col overflow-hidden rounded-cartao border border-linha bg-superficie shadow-cartao">
      <div className="relative flex justify-center bg-papel px-4 pt-4">
        <MiniaturaEmail html={t.html} rodapeEmpresa={rodapeEmpresa} className="rounded-b-none border-b-0" />
        <Link href={endereco} className="absolute inset-0" aria-label={`Abrir "${t.nome}" no editor`} />
      </div>

      <div className="flex flex-1 flex-col gap-1.5 p-4">
        <div className="flex items-start justify-between gap-2">
          <h2 className="min-w-0 text-[16px] leading-6 font-semibold break-words">
            <Link href={endereco} className="hover:underline">
              {t.nome}
            </Link>
          </h2>
          {t.base && <Badge tom="volt">Base</Badge>}
        </div>
        <p className="text-sm text-suave">
          Assunto sugerido: <span className="text-ink">{t.assunto?.trim() || '—'}</span>
        </p>
        <p className="text-[13px] text-sutil">Atualizado em {formatarDataHora(t.atualizado_em)}</p>

        {(semHtml || semDescadastro || comImagemEmbutida) && (
          <div className="flex flex-wrap gap-1.5 pt-1">
            {semHtml && <Badge tom="alerta">Abra e salve no editor para usar</Badge>}
            {semDescadastro && <Badge tom="perigo">Sem link de descadastro</Badge>}
            {comImagemEmbutida && <Badge tom="perigo">Imagem que não aparece no e-mail</Badge>}
          </div>
        )}

        <div className="mt-auto flex flex-wrap gap-2 pt-3">
          <ButtonLink href={endereco} tamanho="sm" className="max-lg:hidden">
            <PencilLine /> Editar
          </ButtonLink>
          <ActionButton acao={duplicarTemplate.bind(null, t.id)}>
            <Copy /> Duplicar
          </ActionButton>
          {!t.base && (
            <ActionButton
              acao={excluirTemplate.bind(null, t.id)}
              variante="perigo"
              confirmar={`Excluir o layout "${t.nome}"? As campanhas já enviadas não mudam.`}
            >
              <Trash2 /> Excluir
            </ActionButton>
          )}
        </div>
      </div>
    </article>
  )
}
