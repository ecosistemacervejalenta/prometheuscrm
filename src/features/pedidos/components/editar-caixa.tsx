'use client'

import { Check, CircleAlert, Minus, PackagePlus, Pencil, Plus } from 'lucide-react'
import { useState, useTransition, type ReactNode } from 'react'

import { Select } from '@/components/form/fields'
import { Button } from '@/components/ui/button'
import { CardHeader } from '@/components/ui/card'
import { useAvisos } from '@/components/ui/toaster'
import { formatarMoeda } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { SituacaoFrete, StatusPagamento, StatusPedido } from '@/types'

import { editarItensDaCaixa } from '../actions'
import type { PreVendaParaCaixa } from '../queries'

export type ItemDaCaixaNoCrm = {
  id: string
  descricao: string
  quantidade: number
  preco: number
  produtoId: string | null
  preVendaId: string | null
  preVendaTitulo: string | null
}

/** Valores da caixa hoje, para a prévia do que muda no frete e no pagamento. */
export type ContasDaCaixa = {
  taxaEntrega: number
  desconto: number
  frete: SituacaoFrete | null
  /** Frete calculado pelo peso (Olist Envios pela Shopify): é refeito quando as unidades mudam. */
  freteCalculado: boolean
  status: StatusPedido
  statusPagamento: StatusPagamento
  /** O que o cliente já pagou (PIX + baixa fora do PIX; caixa "paga" vale o total). */
  pago: number
}

export type EdicaoDaCaixaNoCrm = {
  pedidoId: string
  itens: ItemDaCaixaNoCrm[]
  preVendas: PreVendaParaCaixa[]
  contas: ContasDaCaixa
}

type Nova = {
  preVendaId: string
  produtoId: string
  nome: string
  preVendaTitulo: string
  preco: number
  restante: number | null
  quantidade: number
}

const limitar = (n: number) => Math.max(0, Math.min(Number.isFinite(n) ? Math.trunc(n) : 0, 999))

/**
 * Cartão "Itens" do pedido com o botão "Editar itens" (só Caixa VIP não entregue nem
 * cancelada). Fora da edição mostra a lista de sempre (children, vinda do servidor).
 */
export function ItensDaCaixa({
  titulo,
  descricao,
  edicao,
  children,
}: {
  titulo: string
  descricao: string
  edicao: EdicaoDaCaixaNoCrm | null
  children: ReactNode
}) {
  const [editando, setEditando] = useState(false)

  return (
    <>
      <CardHeader
        titulo={titulo}
        descricao={editando ? 'Mude as quantidades (0 tira a cerveja da caixa) ou acrescente cervejas.' : descricao}
        acoes={
          edicao && !editando ? (
            <Button tamanho="sm" onClick={() => setEditando(true)}>
              <Pencil /> Editar itens
            </Button>
          ) : undefined
        }
      />
      {edicao && editando ? <EditorDeItens {...edicao} aoFechar={() => setEditando(false)} /> : children}
    </>
  )
}

function EditorDeItens({ pedidoId, itens, preVendas, contas, aoFechar }: EdicaoDaCaixaNoCrm & { aoFechar: () => void }) {
  const [quantidades, setQuantidades] = useState<Record<string, number>>(() => Object.fromEntries(itens.map((i) => [i.id, i.quantidade])))
  const [novas, setNovas] = useState<Nova[]>([])
  const [erro, setErro] = useState<string | null>(null)
  const [salvando, iniciar] = useTransition()
  const avisar = useAvisos()

  const qtd = (i: ItemDaCaixaNoCrm) => quantidades[i.id] ?? i.quantidade
  const mudancas = itens.flatMap((i) => (qtd(i) !== i.quantidade ? [{ itemId: i.id, quantidade: qtd(i) }] : []))
  const novasQueEntram = novas.filter((n) => n.quantidade > 0)
  const temMudanca = mudancas.length + novasQueEntram.length > 0
  const unidadesAntes = itens.reduce((s, i) => s + i.quantidade, 0)
  const unidadesDepois = itens.reduce((s, i) => s + qtd(i), 0) + novas.reduce((s, n) => s + n.quantidade, 0)
  const subtotalAntes = itens.reduce((s, i) => s + i.preco * i.quantidade, 0)
  const subtotalDepois = itens.reduce((s, i) => s + i.preco * qtd(i), 0) + novas.reduce((s, n) => s + n.preco * n.quantidade, 0)

  // Mesma regra do banco (editar_itens_caixa): primeiro o pagamento, depois o frete.
  const { frete, taxaEntrega, desconto, pago } = contas
  const totalComFreteDeHoje = Math.max(subtotalDepois + (frete === 'a_cotar' ? 0 : taxaEntrega) - desconto, 0)
  const pagamentoDepois: StatusPagamento =
    pago > 0 && contas.statusPagamento === 'pago' && totalComFreteDeHoje > pago
      ? 'pendente'
      : pago > 0 && ['pendente', 'cobrado'].includes(contas.statusPagamento) && frete !== 'a_cotar' && pago >= totalComFreteDeHoje
        ? 'pago'
        : contas.statusPagamento
  const unidadesMudaram = unidadesDepois !== unidadesAntes
  const freteRefeito =
    unidadesMudaram &&
    frete === 'cotado' &&
    contas.freteCalculado &&
    ['novo', 'confirmado'].includes(contas.status) &&
    ['pendente', 'cobrado'].includes(pagamentoDepois)
  const freteConferir = unidadesMudaram && frete === 'cotado' && !freteRefeito
  const freteAberto = frete === 'a_cotar' || freteRefeito
  const baseDepois = freteAberto ? Math.max(subtotalDepois - desconto, 0) : totalComFreteDeHoje
  const diferenca = Math.round((baseDepois - pago) * 100) / 100

  const jaNaCaixa = (preVendaId: string, produtoId: string) =>
    itens.some((i) => i.preVendaId === preVendaId && i.produtoId === produtoId) ||
    novas.some((n) => n.preVendaId === preVendaId && n.produtoId === produtoId)

  function acrescentar(valor: string) {
    const [preVendaId, produtoId] = valor.split('|')
    const pv = preVendas.find((p) => p.id === preVendaId)
    const cerveja = pv?.cervejas.find((c) => c.produtoId === produtoId)
    if (!pv || !cerveja || jaNaCaixa(pv.id, cerveja.produtoId)) return
    setNovas((atual) => [
      ...atual,
      { preVendaId: pv.id, produtoId: cerveja.produtoId, nome: cerveja.nome, preVendaTitulo: pv.titulo, preco: cerveja.preco, restante: cerveja.restante, quantidade: 1 },
    ])
  }

  // Em 0 a linha fica (dá para apagar o número e digitar outro); só não entra na caixa.
  const mudarNova = (n: Nova, quantidade: number) =>
    setNovas((atual) =>
      atual.map((x) => (x.preVendaId === n.preVendaId && x.produtoId === n.produtoId ? { ...x, quantidade: limitar(quantidade) } : x)),
    )

  function salvar() {
    setErro(null)
    if (unidadesDepois === 0) {
      setErro('A caixa precisa ter pelo menos 1 cerveja. Para desistir de tudo, mude o status do pedido para Cancelado.')
      return
    }
    iniciar(async () => {
      try {
        const r = await editarItensDaCaixa({
          pedidoId,
          itens: mudancas,
          novos: novasQueEntram.map((n) => ({ preVendaId: n.preVendaId, produtoId: n.produtoId, quantidade: n.quantidade })),
        })
        if (r.ok === false) {
          setErro(r.mensagem ?? 'Não deu para salvar. Tente de novo.')
          return
        }
        if (r.mensagem) avisar(r.mensagem)
        aoFechar()
      } catch {
        setErro('Sem conexão com o servidor. Confira a internet e tente de novo.')
      }
    })
  }

  return (
    <div>
      <ul className="divide-y divide-linha border-t border-linha">
        {itens.map((i) => {
          const q = qtd(i)
          return (
            <Linha
              key={i.id}
              descricao={i.descricao}
              detalhe={`${formatarMoeda(i.preco)} cada${i.preVendaTitulo ? ` · ${i.preVendaTitulo}` : ''}${q !== i.quantidade ? ` · era ${i.quantidade}` : ''}`}
              quantidade={q}
              preco={i.preco}
              mudou={q !== i.quantidade}
              aoDefinir={(n) => setQuantidades((atual) => ({ ...atual, [i.id]: limitar(n) }))}
            />
          )
        })}
        {novas.map((n) => (
          <Linha
            key={`${n.preVendaId}|${n.produtoId}`}
            nova
            descricao={n.nome}
            detalhe={`${formatarMoeda(n.preco)} cada · ${n.preVendaTitulo}${n.restante !== null ? ` · restam ${n.restante}` : ''}`}
            quantidade={n.quantidade}
            preco={n.preco}
            mudou
            aoDefinir={(q) => mudarNova(n, q)}
          />
        ))}
      </ul>

      {preVendas.some((pv) => pv.cervejas.length > 0) && (
        <div className="flex items-center gap-2.5 border-t border-linha px-4 py-3 lg:px-5">
          <PackagePlus className="size-4 shrink-0 text-suave" aria-hidden />
          <Select value="" onChange={(e) => acrescentar(e.target.value)} aria-label="Acrescentar cerveja à caixa" className="h-10 min-w-0 flex-1 text-[14px]">
            <option value="">Acrescentar cerveja…</option>
            {preVendas.map((pv) => (
              <optgroup key={pv.id} label={pv.aberta ? pv.titulo : `${pv.titulo} (encerrada)`}>
                {pv.cervejas.map((c) => {
                  const ja = jaNaCaixa(pv.id, c.produtoId)
                  return (
                    <option key={c.produtoId} value={`${pv.id}|${c.produtoId}`} disabled={ja || c.restante === 0}>
                      {c.nome} · {formatarMoeda(c.preco)}
                      {ja ? ' · já está na caixa' : c.restante === 0 ? ' · esgotada' : c.restante !== null ? ` · restam ${c.restante}` : ''}
                    </option>
                  )
                })}
              </optgroup>
            ))}
          </Select>
        </div>
      )}

      <dl className="space-y-1.5 border-t border-linha px-4 py-4 text-sm lg:px-5">
        <div className="flex justify-between gap-3">
          <dt className="text-suave">Cervejas · {unidadesDepois} un.</dt>
          <dd className="tipo-dado">
            {subtotalDepois !== subtotalAntes && <span className="text-suave line-through">{formatarMoeda(subtotalAntes)}</span>} {formatarMoeda(subtotalDepois)}
          </dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt className="text-suave">Frete</dt>
          <dd className="tipo-dado">{freteRefeito ? 'calculado de novo ao salvar' : frete === 'a_cotar' ? 'a cotar' : formatarMoeda(taxaEntrega)}</dd>
        </div>
        {desconto > 0 && (
          <div className="flex justify-between gap-3">
            <dt className="text-suave">Desconto</dt>
            <dd className="tipo-dado">− {formatarMoeda(desconto)}</dd>
          </div>
        )}
        <div className="flex items-baseline justify-between gap-3 pt-1">
          <dt className="font-semibold">Novo total</dt>
          <dd className="tipo-numero text-xl">
            {formatarMoeda(baseDepois)}
            {freteAberto && <span className="text-sm font-normal text-suave"> + frete</span>}
          </dd>
        </div>
        {pago > 0 && (
          <>
            <div className="flex justify-between gap-3">
              <dt className="text-suave">Já pago</dt>
              <dd className="tipo-dado">{formatarMoeda(pago)}</dd>
            </div>
            <div className={cn('flex justify-between gap-3 font-semibold', diferenca < 0 && 'text-perigo')}>
              <dt>{diferenca > 0 ? 'Falta cobrar' : diferenca < 0 ? 'Devolver ao cliente' : 'Pagamento'}</dt>
              <dd className="tipo-dado">
                {diferenca === 0 ? 'quitado' : formatarMoeda(Math.abs(diferenca))}
                {diferenca > 0 && freteAberto ? ' + frete' : ''}
              </dd>
            </div>
          </>
        )}
        {freteConferir && (
          <p className="flex items-start gap-2 pt-1 text-[13px] text-suave">
            <CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden /> O frete foi cotado para a caixa antiga: confira o valor depois de salvar.
          </p>
        )}
      </dl>

      {erro && (
        <p role="alert" className="mx-4 mb-3 flex items-start gap-2 rounded-xl bg-perigo-50 px-3.5 py-2.5 text-sm font-medium text-perigo lg:mx-5">
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden /> {erro}
        </p>
      )}

      <div className="flex flex-wrap justify-end gap-2 border-t border-linha px-4 py-3 lg:px-5">
        <Button variante="fantasma" tamanho="sm" onClick={aoFechar} disabled={salvando}>
          Cancelar
        </Button>
        <Button variante="escuro" tamanho="sm" onClick={salvar} carregando={salvando} disabled={!temMudanca}>
          <Check /> Salvar itens
        </Button>
      </div>
    </div>
  )
}

function Linha({
  descricao,
  detalhe,
  quantidade,
  preco,
  mudou,
  nova = false,
  aoDefinir,
}: {
  descricao: string
  detalhe: string
  quantidade: number
  preco: number
  mudou: boolean
  nova?: boolean
  aoDefinir: (n: number) => void
}) {
  const fora = quantidade === 0
  return (
    <li className={cn('flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 lg:px-5', nova && 'bg-volt-50', fora && 'bg-papel')}>
      <div className="min-w-[10rem] flex-1">
        <p className={cn('text-[15px] font-medium', fora && 'text-suave line-through')}>
          {nova && <span className="mr-1.5 rounded-full bg-volt px-1.5 py-0.5 align-[1px] text-[11px] font-semibold text-ink">nova</span>}
          {descricao}
        </p>
        <p className="tipo-dado text-[12px] text-suave">{detalhe}</p>
      </div>
      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={() => aoDefinir(quantidade - 1)}
          disabled={fora}
          className="grid size-8 place-items-center rounded-lg border border-linha bg-superficie disabled:opacity-40"
          aria-label={`Menos ${descricao}`}
        >
          <Minus className="size-4" />
        </button>
        <input
          type="number"
          inputMode="numeric"
          min={0}
          max={999}
          value={quantidade}
          onChange={(e) => aoDefinir(Number(e.target.value))}
          aria-label={`Quantidade de ${descricao}`}
          className={cn(
            'tipo-dado h-8 w-12 rounded-lg border border-linha bg-superficie text-center text-[14px] outline-none focus:border-ink focus:ring-4 focus:ring-volt/25',
            '[appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none',
            mudou && 'border-ink font-semibold',
          )}
        />
        <button
          type="button"
          onClick={() => aoDefinir(quantidade + 1)}
          disabled={quantidade >= 999}
          className="grid size-8 place-items-center rounded-lg bg-ink text-white disabled:opacity-40"
          aria-label={`Mais ${descricao}`}
        >
          <Plus className="size-4" />
        </button>
      </div>
      <p className={cn('tipo-dado w-20 text-right text-[14px]', fora && 'text-suave')}>{fora ? (nova ? 'fica fora' : 'sai') : formatarMoeda(preco * quantidade)}</p>
    </li>
  )
}
