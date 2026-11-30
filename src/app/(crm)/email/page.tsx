import { redirect } from 'next/navigation'

/** /email abre as campanhas de e-mail. */
export default function PaginaEmail() {
  redirect('/email/campanhas')
}
