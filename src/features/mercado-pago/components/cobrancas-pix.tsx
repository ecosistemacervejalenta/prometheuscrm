import { Badge } from '@/components/ui/badge'
import { CopyButton } from '@/components/ui/copy-button'
import { formatarDataHora, formatarMoeda } from '@/lib/format'
import type { Tom } from '@/lib/rotulos'

import { mensagemDaRecusa } from '../api'
import type { CobrancaPix } from '../queries'

/** O motivo da recusa em português, só a primeira frase (o código do Mercado Pago fica no title). */
function motivoDaRecusa(detalhe: string | null): string {
  const [motivo] = mensagemDaRecusa(detalhe).split('. ')
  return motivo.endsWith('.') ? motivo : `${motivo}.`
}

const SITUACAO: Record<string, { rotulo: string; tom: Tom }> = {
  criando: { rotulo: 'Gerando', tom: 'neutro' },
  pendente: { rotulo: 'Aguardando', tom: 'alerta' },
  pago: { rotulo: 'Pago', tom: 'sucesso' },
  expirado: { rotulo: 'Expirou', tom: 'neutro' },
  cancelado: { rotulo: 'Cancelado', tom: 'neutro' },
  recusado: { rotulo: 'Recusado', tom: 'perigo' },
  estornado: { rotulo: 'Devolvido', tom: 'perigo' },
  erro: { rotulo: 'Erro', tom: 'perigo' },
}

const BANDEIRAS: Record<string, string> = { master: 'Mastercard', visa: 'Visa', amex: 'Amex', elo: 'Elo', hipercard: 'Hipercard' }

/** "Cartão 3x R$ 104,98" ou "PIX R$ 100,00". No cartão vale o que passou no cartão (com acréscimo). */
function titulo(c: CobrancaPix): string {
  if (c.meio !== 'cartao') return `PIX ${formatarMoeda(c.valor_pago ?? c.valor)}`
  return `Cartão ${c.parcelas && c.parcelas > 1 ? `${c.parcelas}x ` : ''}${formatarMoeda(c.valor_cobrado ?? c.valor)}`
}

function quando(c: CobrancaPix): string {
  const cartao = c.meio === 'cartao'
  if (c.status === 'pago' && c.pago_em) return `${cartao ? 'Aprovado' : 'Pago'} em ${formatarDataHora(c.pago_em)}`
  if (!cartao && c.status === 'pendente' && c.expira_em) return `Gerado em ${formatarDataHora(c.criado_em)} · vale até ${formatarDataHora(c.expira_em)}`
  return `${cartao ? 'Tentativa' : 'Gerado'} em ${formatarDataHora(c.criado_em)}`
}

/** PIX e cartões do Mercado Pago de um pedido + link de pagamento para mandar ao cliente. */
export function CobrancasPix({
  cobrancas,
  linkPagamento,
  comCartao = false,
}: {
  cobrancas: CobrancaPix[]
  linkPagamento: string | null
  /** O link também aceita cartão de crédito. */
  comCartao?: boolean
}) {
  if (!cobrancas.length && !linkPagamento) return null
  return (
    <div className="mt-4 space-y-3 border-t border-linha pt-4">
      {linkPagamento && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-papel p-3">
          <div className="min-w-0">
            <p className="tipo-rotulo text-suave">Link de pagamento ({comCartao ? 'PIX ou cartão' : 'PIX'} · Mercado Pago)</p>
            <p className="tipo-dado truncate text-[13px]">{linkPagamento}</p>
          </div>
          <CopyButton texto={linkPagamento} rotulo="Copiar link" />
        </div>
      )}
      {cobrancas.length > 0 && (
        <ul className="divide-y divide-linha rounded-xl border border-linha text-[14px]">
          {cobrancas.map((c) => {
            const cartao = c.meio === 'cartao'
            const s =
              cartao && c.status === 'pendente'
                ? { rotulo: 'Em análise', tom: 'alerta' as Tom }
                : (SITUACAO[c.status] ?? { rotulo: c.status, tom: 'neutro' as Tom })
            const dadosDoCartao = cartao && [c.bandeira && (BANDEIRAS[c.bandeira] ?? c.bandeira), c.final_cartao && `final ${c.final_cartao}`].filter(Boolean).join(' ')
            const abateOutroValor = cartao && c.valor_cobrado !== null && c.valor_cobrado !== c.valor
            return (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5">
                <div className="min-w-0">
                  <p className="tipo-dado font-semibold">{titulo(c)}</p>
                  <p className="text-[12px] text-suave">
                    {quando(c)}
                    {dadosDoCartao && ` · ${dadosDoCartao}`}
                    {c.mp_pagamento_id && ` · MP ${c.mp_pagamento_id}`}
                  </p>
                  {abateOutroValor && c.status === 'pago' && (
                    <p className="text-[12px] text-suave">Abate {formatarMoeda(c.valor)} do pedido (o restante é o acréscimo do cartão).</p>
                  )}
                  {c.status === 'erro' && c.detalhe && <p className="text-[12px] text-perigo">{c.detalhe}</p>}
                  {cartao && c.status === 'recusado' && (
                    <p className="text-[12px] text-perigo" title={c.detalhe ?? undefined}>
                      {motivoDaRecusa(c.detalhe)}
                    </p>
                  )}
                </div>
                <Badge tom={s.tom} ponto>
                  {s.rotulo}
                </Badge>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
