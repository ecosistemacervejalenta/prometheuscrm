import { ShoppingCart } from 'lucide-react'
import Link from 'next/link'

import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { formatarHaQuanto, plural } from '@/lib/format'
import type { Tom } from '@/lib/rotulos'

import { carrinhosDoCliente, type StatusCarrinho } from '../queries'
import { brl } from '../regras'

const SITUACAO: Record<StatusCarrinho, { rotulo: string; tom: Tom }> = {
  aberto: { rotulo: 'Em aberto', tom: 'alerta' },
  recuperado: { rotulo: 'Virou pedido', tom: 'sucesso' },
  perdido: { rotulo: 'Perdido', tom: 'neutro' },
  substituido: { rotulo: 'Substituído', tom: 'neutro' },
  ignorado: { rotulo: 'Fora da régua', tom: 'neutro' },
  concluido: { rotulo: 'Comprou', tom: 'sucesso' },
}

/** Ficha do cliente › os últimos checkouts que ele começou na loja e não terminou. Some quando não há nenhum. */
export async function CartaoCarrinhosCliente({ clienteId }: { clienteId: string }) {
  const carrinhos = await carrinhosDoCliente(clienteId)
  if (!carrinhos || carrinhos.length === 0) return null
  return (
    <Card>
      <CardHeader
        titulo="Carrinhos na loja"
        descricao="Checkouts que ele começou e não terminou."
        acoes={
          <Link href="/carrinhos" className="text-[13px] font-semibold text-volt-700 hover:text-ink">
            Ver todos
          </Link>
        }
      />
      <CardContent>
        <ul className="space-y-3">
          {carrinhos.map((c) => (
            <li key={c.id} className="flex items-start gap-3">
              <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg bg-papel text-suave ring-1 ring-linha" aria-hidden>
                <ShoppingCart className="size-4" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="tipo-dado text-[14px] font-semibold">{brl(c.status === 'recuperado' ? (c.valorRecuperado ?? c.total) : c.total)}</span>
                  <Badge tom={SITUACAO[c.status].tom}>{c.status === 'recuperado' && c.pedidoNumero ? `Virou o ${c.pedidoNumero}` : SITUACAO[c.status].rotulo}</Badge>
                </p>
                <p className="truncate text-[13px] text-suave">{c.resumo}</p>
                <p className="text-[12px] text-sutil">
                  {c.status === 'recuperado' ? `comprou ${formatarHaQuanto(c.recuperadoEm)}` : `parado ${formatarHaQuanto(c.atividadeEm)}`}
                  {c.enviados > 0 && ` · ${plural(c.enviados, 'lembrete')}`}
                </p>
              </div>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  )
}
