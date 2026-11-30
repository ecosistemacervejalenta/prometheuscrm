import Image from 'next/image'
import { ArrowLeftRight } from 'lucide-react'

import { Icone } from '@/components/marca/marca'
import { cn } from '@/lib/utils'

/** Logotipo do Mercado Livre (o mesmo do painel "Vendas por canal"). */
const LOGO_ML = { src: '/canais/mercado-livre.png', largura: 475, altura: 122 }
const ALTURA_DO_LOGO = 20

/**
 * Prometheus e Mercado Livre trocando informações: um ponto verde vai, um azul volta.
 * Quem prefere menos movimento vê só as setas.
 */
function Troca() {
  return (
    <span aria-hidden className="flex shrink-0 items-center">
      <span className="relative block h-3.5 w-10 overflow-hidden motion-reduce:hidden">
        <span className="absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-linha-forte" />
        <span className="animar-ida absolute top-0 left-0 size-[5px] rounded-full bg-volt" />
        <span className="animar-volta absolute bottom-0 left-0 size-[5px] rounded-full bg-[#3483fa]" />
      </span>
      <ArrowLeftRight className="hidden size-3.5 text-sutil motion-reduce:block" />
    </span>
  )
}

/**
 * Selo discreto da conferência de vendas: os dois logotipos conversando e de quem é a integração.
 * O logotipo do Prometheus é sempre o desenho oficial (componente Icone), nunca texto.
 */
export function SeloDaIntegracao({ className }: { className?: string }) {
  return (
    <div
      className={cn(
        'inline-flex max-w-full flex-wrap items-center gap-x-3 gap-y-1.5 rounded-xl border border-linha bg-superficie py-1.5 pr-3 pl-2 print:hidden',
        className,
      )}
      title="O Prometheus conversa direto com o Mercado Livre, sem sistema no meio: lê vendas, pagamentos e envios e recebe os avisos na hora."
    >
      <span className="flex shrink-0 items-center gap-2">
        <Icone tamanho={20} />
        <Troca />
        <Image
          src={LOGO_ML.src}
          alt="Mercado Livre"
          width={Math.round((ALTURA_DO_LOGO * LOGO_ML.largura) / LOGO_ML.altura)}
          height={ALTURA_DO_LOGO}
          className="w-auto select-none"
          style={{ height: ALTURA_DO_LOGO }}
        />
      </span>
      <span className="text-[12px] leading-4 text-suave">
        <strong className="font-semibold text-ink">Integração nativa</strong>, direto no Mercado Livre · feita pelo time Tech
      </span>
    </div>
  )
}
