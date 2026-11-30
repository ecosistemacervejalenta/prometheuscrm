'use client'

import { useActionState } from 'react'

import { confirmarDescadastro, type EstadoDescadastro } from './actions'
import { LinkInvalido } from './moldura'

const INICIAL: EstadoDescadastro = { situacao: 'inicial' }

/** Botão de confirmação do descadastro (POST → ação pública com o token cifrado). */
export function FormularioDescadastro({ token, emailMascarado }: { token: string; emailMascarado: string }) {
  const [estado, enviar, enviando] = useActionState(confirmarDescadastro, INICIAL)

  if (estado.situacao === 'pronto') {
    return (
      <div className="text-center" aria-live="polite">
        <h1 className="tipo-h3 text-balance">Pronto, você não vai mais receber e-mails do Cerveja Lenta.</h1>
      </div>
    )
  }
  if (estado.situacao === 'invalido') return <LinkInvalido />

  return (
    <form action={enviar} className="space-y-5 text-center">
      <input type="hidden" name="t" value={token} />
      <div className="space-y-3">
        <h1 className="tipo-h3 text-balance">Não quer mais receber nossos e-mails?</h1>
        <p className="text-[16px] leading-7 text-ink/80">
          Confirmando, o e-mail <strong className="font-semibold text-ink">{emailMascarado}</strong> deixa de receber as novidades e ofertas do
          Cerveja Lenta.
        </p>
      </div>
      <button
        type="submit"
        disabled={enviando}
        className="inline-flex h-14 w-full items-center justify-center rounded-2xl bg-ink px-6 text-[17px] font-semibold text-papel transition hover:opacity-90 active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50"
      >
        {enviando ? 'Só um instante…' : 'Não quero mais receber e-mails'}
      </button>
      {estado.situacao === 'erro' && (
        <p className="text-[15px] leading-6 text-perigo" aria-live="polite">
          Não deu certo agora. Tente de novo em instantes.
        </p>
      )}
    </form>
  )
}
