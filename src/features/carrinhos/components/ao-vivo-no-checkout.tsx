import { ShoppingCart } from 'lucide-react'

import { formatarHaQuanto } from '@/lib/format'

import type { NoCheckoutAgora } from '../queries'
import { brl } from '../regras'

/**
 * Faixa "ao vivo": quem está no checkout da loja agora. Some quando não há ninguém. Atualiza
 * sozinha (a tela escuta os avisos da Shopify em tempo real). Quem ficar 10 min parado sai daqui
 * e entra na lista "Para recuperar".
 */
export function AoVivoNoCheckout({ pessoas, total }: { pessoas: NoCheckoutAgora[]; total: number }) {
  if (pessoas.length === 0) return null
  return (
    <section aria-label="No checkout agora" className="mb-5 overflow-hidden rounded-cartao border border-sucesso/25 bg-sucesso-50/50 lg:mb-6">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 pt-3 pb-2 lg:px-5">
        <span className="relative flex size-2.5" aria-hidden>
          <span className="absolute inline-flex size-full animate-ping rounded-full bg-sucesso opacity-60" />
          <span className="relative inline-flex size-2.5 rounded-full bg-sucesso" />
        </span>
        <p className="text-[14px] font-semibold">
          Ao vivo: {pessoas.length === 1 ? '1 pessoa no checkout agora' : `${pessoas.length} pessoas no checkout agora`}
          <span className="font-normal text-suave"> · {brl(total)} em jogo</span>
        </p>
        <p className="w-full text-[12px] text-suave sm:ml-auto sm:w-auto">Se parar por 10 minutos, entra na lista para recuperar.</p>
      </header>
      <ul className="flex gap-2 overflow-x-auto px-4 pb-3 [scrollbar-width:none] lg:px-5">
        {pessoas.map((p) => (
          <li key={p.id} className="flex min-w-[220px] shrink-0 items-center gap-3 rounded-xl bg-superficie px-3 py-2 ring-1 ring-linha">
            {p.foto ? (
              // eslint-disable-next-line @next/next/no-img-element -- foto do CDN da Shopify, já no tamanho certo
              <img src={p.foto} alt="" width={36} height={36} className="size-9 shrink-0 rounded-lg bg-white object-contain ring-1 ring-linha" />
            ) : (
              <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-papel text-sutil ring-1 ring-linha" aria-hidden>
                <ShoppingCart className="size-4" />
              </span>
            )}
            <span className="min-w-0">
              <span className="block truncate text-[13px] font-semibold">
                {p.nome?.split(' ')[0] || 'Cliente'} · <span className="tipo-dado">{brl(p.total)}</span>
              </span>
              <span className="block truncate text-[12px] text-suave">
                {p.resumo} · {formatarHaQuanto(p.atividadeEm)}
              </span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}
