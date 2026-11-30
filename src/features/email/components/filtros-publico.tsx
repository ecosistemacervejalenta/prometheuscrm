'use client'

import type { ReactNode } from 'react'

import { classesControle } from '@/components/form/fields'
import { PERIODOS } from '@/features/estilos/schema'
import { cn } from '@/lib/utils'

import { UFS } from '../rotulos'
import type { FiltroEmail } from '../schema'
import type { ColecaoParaEmail } from '../tipos'
import { EscolherColecoesEmail } from './escolher-colecoes-email'

/** Número digitado → inteiro positivo ou null (vazio = sem filtro). */
function lerInteiro(texto: string): number | null {
  const n = Math.floor(Number(texto.replace(',', '.')))
  return texto.trim() !== '' && Number.isFinite(n) && n > 0 ? n : null
}

/** Valor de um <input type="number"> (sempre com ponto decimal). */
function lerValor(texto: string): number | null {
  const n = Number(texto)
  return texto.trim() !== '' && Number.isFinite(n) && n > 0 ? n : null
}

function Campo({ id, rotulo, dica, children }: { id: string; rotulo: string; dica?: ReactNode; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="mb-1.5 block text-[13px] font-semibold text-ink">
        {rotulo}
      </label>
      {children}
      {dica && <p className="mt-1 text-[12px] text-suave">{dica}</p>}
    </div>
  )
}

function CampoDias({
  id,
  rotulo,
  valor,
  aoMudar,
  dica,
  sufixo = 'dias',
}: {
  id: string
  rotulo: string
  valor: number | null | undefined
  aoMudar: (n: number | null) => void
  dica?: ReactNode
  sufixo?: string
}) {
  return (
    <Campo id={id} rotulo={rotulo} dica={dica}>
      <div className="relative">
        <input
          id={id}
          type="number"
          inputMode="numeric"
          min={1}
          value={valor ?? ''}
          onChange={(e) => aoMudar(lerInteiro(e.target.value))}
          placeholder="—"
          className={cn(classesControle, 'tipo-dado h-11 pr-14')}
        />
        <span className="pointer-events-none absolute top-1/2 right-3.5 -translate-y-1/2 text-[13px] text-suave">{sufixo}</span>
      </div>
    </Campo>
  )
}

/**
 * Filtros do público de e-mail (campanha e rotina): estilos/cervejarias com período, clientes
 * novos, sem comprar, frequência, valor, VIP e UF. Vazio = todos os clientes que podem receber.
 * `semColecoes`: na rotina de compra concluída as collections filtram a compra (ficam no gatilho).
 */
export function FiltrosPublico({
  valor,
  aoMudar,
  colecoes,
  semColecoes = false,
  desabilitado = false,
  prefixo = 'filtro',
}: {
  valor: FiltroEmail
  aoMudar: (filtro: FiltroEmail) => void
  colecoes: ColecaoParaEmail[]
  semColecoes?: boolean
  desabilitado?: boolean
  /** Prefixo dos ids dos campos (duas instâncias na mesma tela). */
  prefixo?: string
}) {
  const mudar = (parcial: Partial<FiltroEmail>) => aoMudar({ ...valor, ...parcial })
  const ufs = valor.ufs ?? []

  return (
    <fieldset disabled={desabilitado} className="min-w-0 space-y-5">
      {!semColecoes && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <p className="text-[14px] font-semibold">Estilos e cervejarias</p>
              <p className="text-[13px] text-suave">Entra quem comprou QUALQUER uma das collections marcadas.</p>
            </div>
            <select
              aria-label="Período da compra"
              value={String(valor.periodo_dias ?? '')}
              onChange={(e) => mudar({ periodo_dias: e.target.value ? Number(e.target.value) : null })}
              disabled={desabilitado || !valor.colecoes?.length}
              className="h-10 rounded-xl border border-linha bg-superficie px-3 text-sm font-medium outline-none focus:border-ink disabled:opacity-50"
            >
              {PERIODOS.map((p) => (
                <option key={p.valor} value={p.valor}>
                  {p.rotulo}
                </option>
              ))}
            </select>
          </div>
          <EscolherColecoesEmail
            colecoes={colecoes}
            marcadas={valor.colecoes ?? []}
            aoMudar={(ids) => mudar({ colecoes: ids, ...(ids.length === 0 ? { periodo_dias: null } : {}) })}
            desabilitado={desabilitado}
          />
        </div>
      )}

      <div className={cn('space-y-3', !semColecoes && 'border-t border-linha pt-5')}>
        <p className="text-[14px] font-semibold">{semColecoes ? 'Quem pode entrar' : 'Mais filtros'}</p>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          <CampoDias
            id={`${prefixo}-novos`}
            rotulo="Clientes novos"
            valor={valor.novos_dias}
            aoMudar={(n) => mudar({ novos_dias: n })}
            dica="1ª compra nos últimos X dias."
          />
          <CampoDias
            id={`${prefixo}-sem-compra`}
            rotulo="Sem comprar há"
            valor={valor.sem_compra_dias}
            aoMudar={(n) => mudar({ sem_compra_dias: n })}
            dica="Já comprou, mas nada na loja há X dias ou mais."
          />
          <CampoDias
            id={`${prefixo}-pedidos`}
            rotulo="Mínimo de pedidos"
            valor={valor.min_pedidos}
            aoMudar={(n) => mudar({ min_pedidos: n })}
            sufixo="pedidos"
            dica="Compras pagas na loja e pelo CRM."
          />
          <Campo id={`${prefixo}-gasto`} rotulo="Mínimo gasto" dica="Soma das compras pagas.">
            <div className="relative">
              <span className="tipo-dado pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-suave">R$</span>
              <input
                id={`${prefixo}-gasto`}
                type="number"
                inputMode="decimal"
                min={0}
                step="0.01"
                value={valor.min_gasto ?? ''}
                onChange={(e) => mudar({ min_gasto: lerValor(e.target.value) })}
                placeholder="—"
                className={cn(classesControle, 'tipo-dado h-11 pl-10')}
              />
            </div>
          </Campo>
          <Campo id={`${prefixo}-vip`} rotulo="Grupo VIP">
            <select
              id={`${prefixo}-vip`}
              value={valor.vip === true ? 'sim' : valor.vip === false ? 'nao' : ''}
              onChange={(e) => mudar({ vip: e.target.value === 'sim' ? true : e.target.value === 'nao' ? false : null })}
              className={cn(classesControle, 'h-11')}
            >
              <option value="">VIP e não VIP</option>
              <option value="sim">Só clientes VIP</option>
              <option value="nao">Sem os VIP</option>
            </select>
          </Campo>
        </div>

        <div>
          <p className="mb-1.5 flex items-baseline justify-between gap-2 text-[13px] font-semibold">
            Estados (UF)
            {ufs.length > 0 && (
              <button type="button" onClick={() => mudar({ ufs: [] })} className="text-[12px] font-medium text-suave hover:text-ink hover:underline">
                Todos os estados
              </button>
            )}
          </p>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Estados">
            {UFS.map((uf) => {
              const marcada = ufs.includes(uf)
              return (
                <button
                  key={uf}
                  type="button"
                  aria-pressed={marcada}
                  onClick={() => mudar({ ufs: marcada ? ufs.filter((u) => u !== uf) : [...ufs, uf] })}
                  className={cn(
                    'tipo-dado h-8 min-w-10 rounded-lg border px-2 text-[12px] font-semibold transition-colors',
                    marcada ? 'border-ink bg-ink text-white' : 'border-linha bg-superficie text-suave hover:border-ink/40 hover:text-ink',
                  )}
                >
                  {uf}
                </button>
              )
            })}
          </div>
          <p className="mt-1 text-[12px] text-suave">{ufs.length ? `Só ${ufs.join(', ')}.` : 'Nenhum marcado = todos os estados.'}</p>
        </div>
      </div>
    </fieldset>
  )
}
