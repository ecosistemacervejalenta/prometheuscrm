'use client'

import { Check, MessageCircle, Undo2 } from 'lucide-react'
import { useState, useTransition } from 'react'

import { ActionButton } from '@/components/ui/action-button'
import { Button, classesBotao, type TamanhoBotao, type VarianteBotao } from '@/components/ui/button'
import { useAvisos } from '@/components/ui/toaster'
import { FORMAS_PAGAMENTO, STATUS_PEDIDO } from '@/lib/rotulos'
import { cn } from '@/lib/utils'
import type { StatusPagamento, StatusPedido } from '@/types'

import { definirPagamento, definirStatusPedido, desfazerCobranca, registrarCobranca } from '../actions'

/**
 * Abre o WhatsApp com a mensagem de cobrança e, ao mesmo tempo, registra a
 * cobrança no CRM (o link abre direto no clique para não ser bloqueado).
 */
export function BotaoCobrar({
  pedidoId,
  href,
  tamanho = 'sm',
  rotulo = 'Cobrar',
  variante = 'whatsapp',
  className,
}: {
  pedidoId: string
  href: string | null
  tamanho?: TamanhoBotao
  rotulo?: string
  variante?: VarianteBotao
  className?: string
}) {
  const [, iniciar] = useTransition()
  const avisar = useAvisos()

  if (!href) {
    return (
      <Button tamanho={tamanho} disabled title="Cliente sem WhatsApp">
        <MessageCircle /> {rotulo}
      </Button>
    )
  }

  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={classesBotao({ variante, tamanho, className })}
      onClick={() =>
        iniciar(async () => {
          const r = await registrarCobranca(pedidoId)
          avisar(r.mensagem ?? 'Cobrança registrada.', r.ok === false ? 'erro' : 'sucesso')
        })
      }
    >
      <MessageCircle /> {rotulo}
    </a>
  )
}

/**
 * "desfazer" ao lado da contagem de cobranças: tira a última cobrança registrada (o "Cobrar"
 * foi clicado sem querer). Sem outra antes dela, o pagamento volta para pendente.
 */
export function BotaoDesfazerCobranca({ pedidoId, className }: { pedidoId: string; className?: string }) {
  const [pendente, iniciar] = useTransition()
  const avisar = useAvisos()

  return (
    <button
      type="button"
      disabled={pendente}
      title="Desfazer a última cobrança (clicou em Cobrar sem querer)"
      className={cn('inline-flex items-center gap-1 font-semibold text-volt-700 hover:text-ink disabled:opacity-50 print:hidden', className)}
      onClick={() => {
        if (!window.confirm('Desfazer a última cobrança? Use quando o “Cobrar” foi clicado sem querer.')) return
        iniciar(async () => {
          const r = await desfazerCobranca(pedidoId)
          if (r.mensagem) avisar(r.mensagem, r.ok === false ? 'erro' : 'sucesso')
        })
      }}
    >
      <Undo2 className="size-3" aria-hidden /> desfazer
    </button>
  )
}

/** Confirmação de pagamento com escolha da forma (PIX, dinheiro...). */
export function ControlePagamento({ pedidoId, status }: { pedidoId: string; status: StatusPagamento }) {
  const [forma, setForma] = useState('PIX')

  if (status === 'pago') {
    return (
      <ActionButton acao={definirPagamento.bind(null, pedidoId, 'pendente', undefined)} confirmar="Voltar o pagamento para pendente?">
        <Undo2 /> Desfazer pagamento
      </ActionButton>
    )
  }

  return (
    <div className="flex flex-wrap items-center gap-2 *:grow lg:flex-nowrap lg:*:grow-0">
      <select
        value={forma}
        onChange={(e) => setForma(e.target.value)}
        className="h-9 rounded-lg border border-linha bg-superficie px-2 text-[13px] font-medium lg:h-8"
        aria-label="Forma de pagamento"
      >
        {FORMAS_PAGAMENTO.map((f) => (
          <option key={f}>{f}</option>
        ))}
      </select>
      <ActionButton acao={definirPagamento.bind(null, pedidoId, 'pago', forma)} variante="primario">
        <Check /> Marcar como pago
      </ActionButton>
      {status === 'cobrado' && <BotaoDesfazerCobranca pedidoId={pedidoId} className="justify-center text-[13px]" />}
    </div>
  )
}

/** Atalho "Pago" para tabelas (forma PIX). */
export function BotaoPago({ pedidoId, className }: { pedidoId: string; className?: string }) {
  return (
    <ActionButton
      acao={definirPagamento.bind(null, pedidoId, 'pago', 'PIX')}
      titulo="Marcar como pago (PIX)"
      className={className}
    >
      <Check /> Pago
    </ActionButton>
  )
}

/** Avança o status operacional do pedido. */
export function SeletorStatus({ pedidoId, status, podeCancelar = true }: { pedidoId: string; status: StatusPedido; podeCancelar?: boolean }) {
  const [pendente, iniciar] = useTransition()
  const avisar = useAvisos()

  return (
    <select
      value={status}
      disabled={pendente}
      onChange={(e) => {
        const novo = e.target.value as StatusPedido
        if (novo === 'cancelado' && !window.confirm('Cancelar este pedido? Ele deixa de contar nas vendas e no estoque da pré-venda.')) return
        iniciar(async () => {
          const r = await definirStatusPedido(pedidoId, novo)
          if (r.mensagem) avisar(r.mensagem, r.ok === false ? 'erro' : 'sucesso')
        })
      }}
      className={cn('h-11 rounded-xl border border-linha bg-superficie px-3 text-sm font-semibold lg:h-10', pendente && 'opacity-60')}
      aria-label="Status do pedido"
    >
      {(Object.keys(STATUS_PEDIDO) as StatusPedido[]).map((s) => (
        <option key={s} value={s} disabled={s === 'cancelado' && !podeCancelar}>
          {STATUS_PEDIDO[s].rotulo}
        </option>
      ))}
    </select>
  )
}
