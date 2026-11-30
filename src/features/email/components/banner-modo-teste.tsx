import { FlaskConical } from 'lucide-react'
import Link from 'next/link'

import { configEmail } from '../queries'

/**
 * Faixa fixa no topo das telas de e-mail enquanto o modo de teste estiver ligado: as contagens
 * mostram o público real, mas o que sai de fato vai só para os e-mails de teste.
 */
export async function BannerModoTeste({ comLink = true }: { comLink?: boolean }) {
  const config = await configEmail()
  if (!config.modo_teste) return null
  const emails = config.emails_teste.filter(Boolean)

  return (
    <div
      role="status"
      className="mb-5 flex flex-wrap items-start gap-x-3 gap-y-1 rounded-xl border border-alerta/30 bg-alerta-50 px-4 py-3 text-[14px] lg:mb-6"
    >
      <FlaskConical className="mt-0.5 size-4 shrink-0 text-alerta" aria-hidden />
      <p className="min-w-0 flex-1 text-ink/85">
        <span className="font-semibold text-alerta">Modo de teste:</span> campanhas e rotinas só saem para{' '}
        {emails.length > 0 ? (
          <span className="font-medium break-all">{emails.join(', ')}</span>
        ) : (
          <span className="font-medium">os e-mails de teste — nenhum cadastrado ainda, então nada sai</span>
        )}
        . As contagens mostram o público real.
      </p>
      {comLink && (
        <Link href="/configuracoes/email" className="text-[13px] font-semibold text-alerta underline underline-offset-2 hover:text-ink">
          Configurar
        </Link>
      )}
    </div>
  )
}
