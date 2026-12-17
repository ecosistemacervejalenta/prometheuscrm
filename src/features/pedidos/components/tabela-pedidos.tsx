'use client'

import { CircleCheck, CircleX, Clock, FileText, LoaderCircle } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table'
import { gerarNotaNaOlist } from '@/features/notas/actions'
import { SeloNota } from '@/features/notas/components/selo-nota'
import { podeEmitirEmLote, type NotaNaLista } from '@/features/notas/olist-corpo'
import type { EstadoAcao } from '@/lib/acoes'
import { formatarDataCurta, formatarHora, formatarMoeda, numeroPedido } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { PedidoResumo } from '@/types'

import { CanalBadge, PagamentoBadge, StatusPedidoBadge } from './selos'

export type LinhaPedido = Pick<
  PedidoResumo,
  'id' | 'numero' | 'criado_em' | 'cliente_id' | 'cliente_nome' | 'pre_venda_titulo' | 'canal' | 'unidades' | 'total' | 'status_pagamento' | 'status'
>

type Resultado = { estado: 'aguardando' | 'emitindo' | 'ok' | 'erro'; mensagem?: string }
type Fase = 'selecao' | 'confirmar' | 'emitindo' | 'fim'

const caixa = 'size-4 accent-ink disabled:opacity-40'

/**
 * Tabela de Pedidos (computador) com a emissão de notas do Grupo VIP em lote: a equipe marca os
 * pedidos prontos, confirma e o CRM emite um por vez pelo mesmo caminho do botão do pedido.
 * Um erro não para os outros; no fim fica a lista de quem deu certo e o motivo de cada erro.
 */
export function TabelaPedidos({
  pedidos,
  notas,
  emitirNota = gerarNotaNaOlist,
}: {
  pedidos: LinhaPedido[]
  notas: Record<string, NotaNaLista>
  /** Emite a nota de um pedido (padrão: o mesmo botão do pedido). */
  emitirNota?: (pedidoId: string) => Promise<EstadoAcao>
}) {
  const router = useRouter()
  const [selecionados, setSelecionados] = useState<string[]>([])
  const [fase, setFase] = useState<Fase>('selecao')
  const [fila, setFila] = useState<string[]>([])
  const [resultados, setResultados] = useState<Record<string, Resultado>>({})

  const elegiveis = pedidos.flatMap((p) => (p.id && podeEmitirEmLote(notas[p.id]) ? [p.id] : []))
  // Só vale o que continua pronto depois de a lista recarregar.
  const marcados = elegiveis.filter((id) => selecionados.includes(id))
  const comColunaNota = pedidos.some((p) => p.id && notas[p.id])
  const comSelecao = elegiveis.length > 0 || fase !== 'selecao'
  const todos = elegiveis.length > 0 && marcados.length === elegiveis.length
  const ocupado = fase === 'confirmar' || fase === 'emitindo'

  // Fechar ou recarregar a aba no meio interrompe a fila: o navegador pergunta antes.
  useEffect(() => {
    if (fase !== 'emitindo') return
    const avisar = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', avisar)
    return () => window.removeEventListener('beforeunload', avisar)
  }, [fase])

  const alternar = (id: string) => setSelecionados((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]))

  async function emitir() {
    const ordem = marcados
    setFila(ordem)
    setResultados(Object.fromEntries(ordem.map((id) => [id, { estado: 'aguardando' }])))
    setFase('emitindo')
    for (const id of ordem) {
      setResultados((r) => ({ ...r, [id]: { estado: 'emitindo' } }))
      let r: EstadoAcao
      try {
        r = await emitirNota(id)
      } catch {
        r = { ok: false, mensagem: 'O servidor não respondeu. Abra o pedido e confira se a nota saiu antes de tentar de novo.' }
      }
      const resultado: Resultado = r.ok === false ? { estado: 'erro', mensagem: r.mensagem ?? 'Não deu certo.' } : { estado: 'ok', mensagem: r.mensagem }
      setResultados((x) => ({ ...x, [id]: resultado }))
    }
    setSelecionados([])
    setFase('fim')
    router.refresh()
  }

  const fechar = () => {
    setFase('selecao')
    setFila([])
    setResultados({})
  }

  const porId = (id: string) => pedidos.find((p) => p.id === id)
  const feitos = fila.filter((id) => resultados[id]?.estado === 'ok' || resultados[id]?.estado === 'erro').length
  const certos = fila.filter((id) => resultados[id]?.estado === 'ok').length
  const erros = fila.filter((id) => resultados[id]?.estado === 'erro').length
  // No fim, os erros vêm primeiro.
  const ordemDaLista = fase === 'fim' ? [...fila].sort((a, b) => Number(resultados[b]?.estado === 'erro') - Number(resultados[a]?.estado === 'erro')) : fila

  return (
    <div className="hidden lg:block print:block">
      {fase === 'selecao' && marcados.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-linha bg-papel/60 px-5 py-3 print:hidden">
          <p className="text-sm">
            <strong className="tipo-dado">{marcados.length}</strong> pedido(s) para emitir a nota fiscal
          </p>
          <div className="flex gap-2">
            <Button variante="fantasma" tamanho="sm" onClick={() => setSelecionados([])}>
              Limpar
            </Button>
            <Button variante="escuro" tamanho="sm" onClick={() => setFase('confirmar')}>
              <FileText /> Emitir notas
            </Button>
          </div>
        </div>
      )}

      {fase === 'confirmar' && (
        <div role="alertdialog" aria-labelledby="titulo-emissao" className="space-y-3 border-b border-linha bg-papel/60 px-5 py-4 print:hidden">
          <p id="titulo-emissao" className="font-semibold">
            Emitir a nota fiscal de {marcados.length} pedido(s) na Olist?
          </p>
          <ul className="space-y-1 text-[13px]">
            {marcados.map((id) => {
              const p = porId(id)
              return (
                <li key={id} className="flex gap-2">
                  <span className="tipo-dado font-semibold">{numeroPedido(p?.numero)}</span>
                  <span className="min-w-0 truncate">{p?.cliente_nome}</span>
                  <span className="tipo-dado ml-auto">{formatarMoeda(p?.total)}</span>
                </li>
              )
            })}
          </ul>
          <p className="text-[13px] text-suave">
            A Olist autoriza cada nota na SEFAZ na hora, com o nome, o CPF e o endereço do cadastro do cliente. Para desfazer, só cancelando a nota na
            Olist. As notas saem uma por vez: se uma der erro, as outras seguem. Deixe esta tela aberta até terminar.
          </p>
          <div className="flex gap-2">
            <Button variante="primario" onClick={emitir}>
              <FileText /> Emitir {marcados.length} nota(s)
            </Button>
            <Button variante="secundario" onClick={() => setFase('selecao')}>
              Voltar
            </Button>
          </div>
        </div>
      )}

      {(fase === 'emitindo' || fase === 'fim') && (
        <div aria-live="polite" className="space-y-3 border-b border-linha bg-papel/60 px-5 py-4 print:hidden">
          <p className="font-semibold">
            {fase === 'emitindo'
              ? `Emitindo notas… ${feitos} de ${fila.length}`
              : `${certos} nota(s) emitida(s)${erros ? ` · ${erros} com erro` : ''}`}
          </p>
          <ul className="space-y-2">
            {ordemDaLista.map((id) => {
              const p = porId(id)
              const r = resultados[id]
              return (
                <li key={id} className="flex items-start gap-2 text-[13px]">
                  {r?.estado === 'ok' ? (
                    <CircleCheck className="mt-0.5 size-4 shrink-0 text-sucesso" aria-label="Emitida" />
                  ) : r?.estado === 'erro' ? (
                    <CircleX className="mt-0.5 size-4 shrink-0 text-perigo" aria-label="Erro" />
                  ) : r?.estado === 'emitindo' ? (
                    <LoaderCircle className="mt-0.5 size-4 shrink-0 animate-spin text-suave" aria-label="Emitindo" />
                  ) : (
                    <Clock className="mt-0.5 size-4 shrink-0 text-sutil" aria-label="Na fila" />
                  )}
                  <div className="min-w-0">
                    <p>
                      <Link href={`/pedidos/${id}`} className="tipo-dado font-semibold hover:text-volt-700">
                        {numeroPedido(p?.numero)}
                      </Link>{' '}
                      · {p?.cliente_nome}
                    </p>
                    {r?.mensagem && <p className={r.estado === 'erro' ? 'font-medium text-perigo' : 'text-suave'}>{r.mensagem}</p>}
                  </div>
                </li>
              )
            })}
          </ul>
          {fase === 'fim' && (
            <Button variante="secundario" tamanho="sm" onClick={fechar}>
              Fechar
            </Button>
          )}
        </div>
      )}

      <Table>
        <THead>
          <TR>
            {comSelecao && (
              <TH className="w-px print:hidden">
                <input
                  type="checkbox"
                  className={caixa}
                  checked={todos}
                  disabled={ocupado || elegiveis.length === 0}
                  onChange={() => setSelecionados(todos ? [] : elegiveis)}
                  aria-label="Selecionar todos os pedidos prontos para a nota"
                  title="Selecionar todos os prontos para a nota"
                />
              </TH>
            )}
            <TH>Pedido</TH>
            <TH>Cliente</TH>
            <TH>Canal</TH>
            <TH className="text-right">Unid.</TH>
            <TH className="text-right">Total</TH>
            <TH>Pagamento</TH>
            <TH>Status</TH>
            {comColunaNota && <TH>Nota</TH>}
          </TR>
        </THead>
        <TBody>
          {pedidos.map((p) => {
            const id = p.id ?? ''
            const nota = notas[id]
            const elegivel = elegiveis.includes(id)
            const marcado = marcados.includes(id)
            return (
              <TR key={id} className={cn('hover:bg-papel/60', marcado && 'bg-papel')}>
                {comSelecao && (
                  <TD className="w-px print:hidden">
                    {elegivel && (
                      <input
                        type="checkbox"
                        className={caixa}
                        checked={marcado}
                        disabled={ocupado}
                        onChange={() => alternar(id)}
                        aria-label={`Selecionar ${numeroPedido(p.numero)} para emitir a nota`}
                      />
                    )}
                  </TD>
                )}
                <TD>
                  <Link href={`/pedidos/${id}`} className="tipo-dado font-semibold hover:text-volt-700">
                    {numeroPedido(p.numero)}
                  </Link>
                  <p className="tipo-dado text-[11px] text-suave">
                    {formatarDataCurta(p.criado_em)} · {formatarHora(p.criado_em)}
                  </p>
                </TD>
                <TD>
                  <Link href={`/clientes/${p.cliente_id}`} className="font-medium hover:text-volt-700">
                    {p.cliente_nome}
                  </Link>
                  {p.pre_venda_titulo && <p className="text-[12px] text-suave">{p.pre_venda_titulo}</p>}
                </TD>
                <TD>
                  <CanalBadge canal={p.canal} />
                </TD>
                <TD className="tipo-dado text-right">{p.unidades}</TD>
                <TD className="tipo-dado text-right whitespace-nowrap">{formatarMoeda(p.total)}</TD>
                <TD>
                  <PagamentoBadge status={p.status_pagamento} />
                </TD>
                <TD>
                  <StatusPedidoBadge status={p.status} />
                </TD>
                {comColunaNota && (
                  <TD>
                    <SeloNota nota={nota} />
                  </TD>
                )}
              </TR>
            )
          })}
        </TBody>
      </Table>
    </div>
  )
}
