'use client'

import { Check, Search, X } from 'lucide-react'
import { useMemo, useState } from 'react'

import { semAcento, TIPOS_DE_COLECAO } from '@/features/estilos/classificacao'
import { MAX_COLECOES } from '@/features/estilos/schema'
import { formatarNumero } from '@/lib/format'
import { cn } from '@/lib/utils'

import type { ColecaoParaEmail } from '../tipos'

type Aba = 'estilo' | 'cervejaria' | 'tema'
const ABAS = TIPOS_DE_COLECAO.filter((t): t is (typeof TIPOS_DE_COLECAO)[number] & { valor: Aba } => t.valor !== 'ignorar')

/**
 * Marcar collections da Shopify (estilos, cervejarias, temas) — mesma cara da tela Clientes ›
 * Por estilo, mas controlada pelo formulário (a de lá grava na URL).
 */
export function EscolherColecoesEmail({
  colecoes,
  marcadas,
  aoMudar,
  desabilitado = false,
  rotuloMarcadas = 'Comprou',
}: {
  colecoes: ColecaoParaEmail[]
  marcadas: string[]
  aoMudar: (ids: string[]) => void
  desabilitado?: boolean
  rotuloMarcadas?: string
}) {
  const [aba, setAba] = useState<Aba>(() => {
    const tipo = colecoes.find((c) => c.id === marcadas[0])?.tipo
    return tipo && tipo !== 'ignorar' ? tipo : 'estilo'
  })
  const [busca, setBusca] = useState('')

  const porId = useMemo(() => new Map(colecoes.map((c) => [c.id, c])), [colecoes])
  const termo = semAcento(busca)
  const visiveis = colecoes
    .filter((c) => (termo ? semAcento(c.titulo).includes(termo) : c.tipo === aba))
    .sort((a, b) => b.compradores - a.compradores || a.titulo.localeCompare(b.titulo, 'pt-BR'))
  const contagem = (tipo: Aba) => colecoes.filter((c) => c.tipo === tipo && c.compradores > 0).length

  function alternar(id: string) {
    aoMudar(marcadas.includes(id) ? marcadas.filter((m) => m !== id) : [...marcadas, id].slice(0, MAX_COLECOES))
  }

  if (colecoes.length === 0) {
    return (
      <p className="rounded-xl bg-papel px-4 py-5 text-center text-[13px] text-suave">
        As collections da loja ainda não foram lidas. Leia a loja em Clientes › Por estilo para filtrar por estilo ou cervejaria.
      </p>
    )
  }

  return (
    <fieldset disabled={desabilitado} className="min-w-0 space-y-3">
      <label className="relative block">
        <span className="sr-only">Buscar collection</span>
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-sutil" aria-hidden />
        <input
          type="search"
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          placeholder="Buscar estilo ou cervejaria (ex.: stout, dogma)"
          className="h-11 w-full rounded-xl border border-linha bg-superficie pr-3 pl-9 text-sm outline-none placeholder:text-sutil focus:border-ink focus:ring-4 focus:ring-volt/25 lg:h-10"
        />
      </label>

      {marcadas.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="tipo-rotulo mr-1 text-suave">{rotuloMarcadas}</span>
          {marcadas.map((id, i) => (
            <span key={id} className="contents">
              {i > 0 && <span className="text-xs text-suave">ou</span>}
              <button
                type="button"
                onClick={() => alternar(id)}
                className="inline-flex h-8 items-center gap-1.5 rounded-full bg-ink pr-2 pl-3 text-[13px] font-medium text-white hover:bg-ink-600"
                aria-label={`Tirar ${porId.get(id)?.titulo ?? 'collection'}`}
              >
                {porId.get(id)?.titulo ?? `Collection ${id}`}
                <X className="size-3.5" aria-hidden />
              </button>
            </span>
          ))}
          <button
            type="button"
            onClick={() => aoMudar([])}
            className="ml-1 text-[13px] font-medium text-suave underline-offset-2 hover:text-ink hover:underline"
          >
            Limpar
          </button>
        </div>
      )}

      {!termo && (
        <div className="flex gap-1 overflow-x-auto rounded-xl bg-ink/[0.06] p-1" role="tablist" aria-label="Tipo de collection">
          {ABAS.map((t) => (
            <button
              key={t.valor}
              type="button"
              role="tab"
              aria-selected={aba === t.valor}
              onClick={() => setAba(t.valor)}
              className={cn(
                'inline-flex flex-1 items-center justify-center gap-2 rounded-lg px-3 py-2 text-[13px] font-semibold whitespace-nowrap transition-colors',
                aba === t.valor ? 'bg-superficie text-ink shadow-sm' : 'text-suave hover:text-ink',
              )}
            >
              {t.plural}
              <span className="tipo-dado rounded-md bg-papel px-1.5 text-[11px] text-suave">{contagem(t.valor)}</span>
            </button>
          ))}
        </div>
      )}

      {visiveis.length === 0 ? (
        <p className="rounded-xl bg-papel px-4 py-5 text-center text-sm text-suave">
          {termo ? 'Nenhuma collection com esse nome.' : 'Nenhuma collection deste tipo.'}
        </p>
      ) : (
        <ul className="grid max-h-[300px] grid-cols-1 gap-1.5 overflow-y-auto pr-1 sm:grid-cols-2">
          {visiveis.map((c) => {
            const marcada = marcadas.includes(c.id)
            return (
              <li key={c.id}>
                <button
                  type="button"
                  onClick={() => alternar(c.id)}
                  aria-pressed={marcada}
                  className={cn(
                    'flex w-full items-center gap-2.5 rounded-xl border px-3 py-2 text-left text-sm transition-colors',
                    marcada ? 'border-ink bg-ink/[0.04]' : 'border-linha hover:border-ink/40',
                    c.compradores === 0 && !marcada && 'opacity-55',
                  )}
                >
                  <span
                    className={cn(
                      'grid size-5 shrink-0 place-items-center rounded-md border',
                      marcada ? 'border-ink bg-ink text-white' : 'border-linha bg-superficie',
                    )}
                    aria-hidden
                  >
                    {marcada && <Check className="size-3.5" />}
                  </span>
                  <span className="min-w-0 flex-1 truncate font-medium">{c.titulo}</span>
                  <span className="tipo-dado shrink-0 text-[12px] text-suave">
                    {c.compradores === 0 ? 'sem compras' : `${formatarNumero(c.compradores)} ${c.compradores === 1 ? 'cliente' : 'clientes'}`}
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </fieldset>
  )
}
