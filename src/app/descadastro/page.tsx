import type { Metadata } from 'next'

import { FormularioDescadastro } from '@/features/email/descadastro/formulario'
import { LinkInvalido, LOGO_CERVEJA_LENTA, MolduraDescadastro } from '@/features/email/descadastro/moldura'
import { lerTokenDescadastro } from '@/features/email/servidor'
import { mascararEmail } from '@/features/email/servidor/regras'
import { createAdminClient } from '@/lib/supabase/admin'

/**
 * Página PÚBLICA de descadastro dos e-mails (link {{link_descadastro}} dos e-mails transacionais;
 * o proxy libera /descadastro sem login). Abrir a página NÃO descadastra — antivírus e
 * pré-visualizações abrem os links sozinhos —, só o botão (ação com o token cifrado).
 */

export const metadata: Metadata = {
  title: { absolute: 'Não receber mais e-mails · Cerveja Lenta' },
  description: 'Pare de receber os e-mails de novidades e ofertas do Cerveja Lenta.',
  applicationName: 'Cerveja Lenta',
  icons: { icon: LOGO_CERVEJA_LENTA },
  robots: { index: false, follow: false },
}

export default async function PaginaDescadastro({ searchParams }: PageProps<'/descadastro'>) {
  const { t } = await searchParams
  const token = (Array.isArray(t) ? t[0] : t) ?? ''
  let dados: Awaited<ReturnType<typeof lerTokenDescadastro>> = null
  try {
    dados = token ? await lerTokenDescadastro(createAdminClient(), token) : null
  } catch (e) {
    console.error('[email] página de descadastro', e instanceof Error ? e.message : e)
  }

  return (
    <MolduraDescadastro>
      {dados ? <FormularioDescadastro token={token} emailMascarado={mascararEmail(dados.email)} /> : <LinkInvalido />}
    </MolduraDescadastro>
  )
}
