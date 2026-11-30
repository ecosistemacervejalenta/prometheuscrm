import type { ReactNode } from 'react'

/**
 * Moldura da página pública de descadastro, com a marca do Cerveja Lenta (sempre "o Cerveja
 * Lenta"). Sem nada do CRM: quem vê é o cliente que recebeu o e-mail.
 */

export const LOGO_CERVEJA_LENTA =
  'https://cdn.shopify.com/s/files/1/0656/8355/4379/files/LOGO_CERVEJA_LENTA_MARKET_b8e4b0dd-e1ef-4de5-bdb9-9b7ff7f908b2.png?v=1786993905&width=200'

export function MolduraDescadastro({ children }: { children: ReactNode }) {
  return (
    <main className="flex min-h-dvh flex-col items-center bg-papel px-4 py-10 sm:py-16">
      <div className="w-full max-w-md">
        <div className="mb-8 flex justify-center">
          <span className="rounded-2xl bg-white px-5 py-3 shadow-cartao ring-1 ring-linha">
            {/* eslint-disable-next-line @next/next/no-img-element -- logo público da loja (CDN da Shopify) */}
            <img src={LOGO_CERVEJA_LENTA} alt="Cerveja Lenta" width={200} height={80} className="h-auto w-[160px] object-contain" />
          </span>
        </div>
        <section className="rounded-3xl bg-superficie p-6 shadow-cartao ring-1 ring-linha sm:p-8">{children}</section>
        <p className="mt-6 text-center text-[13px] leading-5 text-suave">Cerveja Lenta · e-mails de novidades e ofertas</p>
      </div>
    </main>
  )
}

export function LinkInvalido() {
  return (
    <div className="space-y-3 text-center">
      <h1 className="tipo-h3 text-balance">Este link não é válido</h1>
      <p className="text-[16px] leading-7 text-ink/80">
        Não conseguimos confirmar este pedido. Se quiser parar de receber nossos e-mails, use o link do e-mail mais recente ou
        responda a ele pedindo para sair.
      </p>
    </div>
  )
}
