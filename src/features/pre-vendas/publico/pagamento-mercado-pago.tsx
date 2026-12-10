'use client'

import { CreditCard, QrCode } from 'lucide-react'
import { useCallback, useState, type ReactNode } from 'react'

import { cn } from '@/lib/utils'

import { CartaoCredito } from './cartao-credito'
import { PixMercadoPago } from './pix-mercado-pago'

type Meio = 'pix' | 'cartao'

const MEIOS: Array<{ id: Meio; rotulo: string; Icone: typeof QrCode }> = [
  { id: 'pix', rotulo: 'PIX', Icone: QrCode },
  { id: 'cartao', rotulo: 'Cartão de crédito', Icone: CreditCard },
]

/**
 * Pagamento do pedido pelo Mercado Pago. Só PIX (como sempre) ou, com o cartão ligado em
 * Configurações › Mercado Pago, o cliente escolhe entre PIX e cartão de crédito.
 */
export function PagamentoMercadoPago({
  pedidoId,
  cartao,
  reserva,
  aoMudar,
  aoAlterar,
}: {
  pedidoId: string
  /** A loja aceita cartão de crédito no link. */
  cartao: boolean
  /** Chave PIX da loja + comprovante, se o Mercado Pago falhar. */
  reserva: ReactNode
  aoMudar?: (situacao: 'pago' | 'aguardando_frete') => void
  aoAlterar?: () => void
}) {
  const [meio, setMeio] = useState<Meio>('pix')
  const [concluido, setConcluido] = useState(false)
  const mudar = useCallback(
    (situacao: 'pago' | 'aguardando_frete') => {
      setConcluido(true)
      aoMudar?.(situacao)
    },
    [aoMudar],
  )

  if (!cartao) return <PixMercadoPago pedidoId={pedidoId} reserva={reserva} aoMudar={aoMudar} />

  return (
    <div className="space-y-3">
      {!concluido && (
        <div role="tablist" aria-label="Forma de pagamento" className="grid grid-cols-2 gap-1 rounded-[20px] border border-linha bg-superficie p-1">
          {MEIOS.map(({ id, rotulo, Icone }) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={meio === id}
              onClick={() => setMeio(id)}
              className={cn(
                'flex h-12 items-center justify-center gap-2 rounded-2xl px-2 text-[15px] font-semibold transition',
                meio === id ? 'bg-ink text-white' : 'text-suave hover:bg-papel hover:text-ink',
              )}
            >
              <Icone className="size-5 shrink-0" aria-hidden /> {rotulo}
            </button>
          ))}
        </div>
      )}
      {meio === 'pix' ? (
        <PixMercadoPago pedidoId={pedidoId} reserva={reserva} aoMudar={mudar} />
      ) : (
        <CartaoCredito pedidoId={pedidoId} aoMudar={mudar} aoAlterar={aoAlterar} />
      )}
    </div>
  )
}
