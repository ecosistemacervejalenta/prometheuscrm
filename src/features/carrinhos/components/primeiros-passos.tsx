import { ArrowRight, Check, Plus, Radio, Settings2 } from 'lucide-react'
import Link from 'next/link'
import type { ReactNode } from 'react'

import { ActionButton } from '@/components/ui/action-button'
import { ButtonLink } from '@/components/ui/button'
import { cn } from '@/lib/utils'

import { criarReguaSugerida, ligarTempoRealDosCarrinhos } from '../actions'
import { proximoPasso, type ChavePasso, type Passo } from '../configuracao'

function Progresso({ feitos, total }: { feitos: number; total: number }) {
  return (
    <div className="flex items-center gap-3">
      <div className="h-1.5 w-28 overflow-hidden rounded-full bg-ink/10" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={feitos} aria-label="Configuração">
        <div className="h-full rounded-full bg-volt transition-[width]" style={{ width: `${(feitos / total) * 100}%` }} />
      </div>
      <span className="tipo-dado text-[12px] text-suave">
        {feitos} de {total}
      </span>
    </div>
  )
}

/** O que fazer em cada passo (só administrador). */
function AcaoDoPasso({ chave, regua }: { chave: ChavePasso; regua: number }): ReactNode {
  switch (chave) {
    case 'shopify':
      return (
        <ButtonLink href="/configuracoes/shopify" tamanho="sm" variante="escuro">
          <Settings2 aria-hidden /> Ver a conexão
        </ButtonLink>
      )
    case 'tempo_real':
      return (
        <ActionButton acao={ligarTempoRealDosCarrinhos} variante="escuro">
          <Radio aria-hidden /> Ligar tempo real
        </ActionButton>
      )
    case 'regua':
      return regua === 0 ? (
        <div className="flex flex-wrap items-center gap-2">
          <ActionButton acao={criarReguaSugerida} variante="escuro">
            <Plus aria-hidden /> Criar a régua sugerida
          </ActionButton>
          <Link href="/carrinhos/rotinas/nova" className="text-[13px] font-semibold text-volt-700 hover:text-ink">
            ou criar do zero
          </Link>
        </div>
      ) : null
    case 'teste':
      return (
        <Link href="#ajustes" className="inline-flex items-center gap-1 text-[13px] font-semibold text-volt-700 hover:text-ink">
          Cadastrar em Ajustes <ArrowRight className="size-3.5" aria-hidden />
        </Link>
      )
    case 'ligar':
    case 'valendo':
      return (
        <Link href="#automacao" className="inline-flex items-center gap-1 text-[13px] font-semibold text-volt-700 hover:text-ink">
          {chave === 'ligar' ? 'Ligar em Automação' : 'Desligar o modo de teste em Automação'} <ArrowRight className="size-3.5" aria-hidden />
        </Link>
      )
  }
}

/**
 * Guia de primeiros passos (página de rotinas): o que falta, em ordem, com a ação do próximo passo
 * à mão. Some quando tudo estiver pronto.
 */
export function PrimeirosPassos({ passos, ehAdmin, regua }: { passos: Passo[]; ehAdmin: boolean; regua: number }) {
  const proximo = proximoPasso(passos)
  if (!proximo) return null
  const feitos = passos.filter((p) => p.feito).length
  return (
    <section aria-labelledby="primeiros-passos" className="overflow-hidden rounded-cartao border border-linha bg-superficie shadow-cartao">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-linha px-4 py-3.5 lg:px-5">
        <div>
          <h2 id="primeiros-passos" className="tipo-h3 text-[16px] leading-6">
            Primeiros passos
          </h2>
          <p className="text-[13px] text-suave">Para os carrinhos começarem a voltar sozinhos.</p>
        </div>
        <Progresso feitos={feitos} total={passos.length} />
      </header>
      <ol className="grid gap-px bg-linha sm:grid-cols-2 xl:grid-cols-3">
        {passos.map((p, i) => {
          const atual = p.chave === proximo.chave
          return (
            <li key={p.chave} className={cn('flex gap-3 bg-superficie px-4 py-4 lg:px-5', atual && 'bg-volt-50/60')}>
              <span
                className={cn(
                  'grid size-7 shrink-0 place-items-center rounded-full text-[12px] font-semibold',
                  p.feito ? 'bg-sucesso text-white' : atual ? 'bg-ink text-white' : 'bg-ink/[0.07] text-suave',
                )}
                aria-hidden
              >
                {p.feito ? <Check className="size-4" /> : i + 1}
              </span>
              <div className="min-w-0">
                <p className={cn('text-[14px] font-semibold', p.feito && 'text-suave line-through decoration-ink/20')}>
                  {p.titulo}
                  <span className="sr-only">{p.feito ? ' (feito)' : atual ? ' (próximo passo)' : ''}</span>
                </p>
                {!p.feito && <p className="mt-0.5 text-[13px] leading-5 text-suave">{p.texto}</p>}
                {atual && ehAdmin && <div className="mt-2.5">{AcaoDoPasso({ chave: p.chave, regua })}</div>}
                {atual && !ehAdmin && <p className="mt-2 text-[12px] text-suave">Só administradores fazem este passo.</p>}
              </div>
            </li>
          )
        })}
      </ol>
    </section>
  )
}

/** Versão de uma linha (tela dos carrinhos): quanto falta e o próximo passo. */
export function ProgressoDaConfiguracao({ passos }: { passos: Passo[] }) {
  const proximo = proximoPasso(passos)
  if (!proximo) return null
  const feitos = passos.filter((p) => p.feito).length
  return (
    <Link
      href="/carrinhos/rotinas"
      className="group mb-5 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-linha bg-superficie px-4 py-3 shadow-cartao transition-colors hover:border-linha-forte lg:mb-6"
    >
      <Progresso feitos={feitos} total={passos.length} />
      <p className="min-w-0 flex-1 text-[14px]">
        <span className="text-suave">Próximo passo:</span> <span className="font-semibold">{proximo.titulo}</span>
      </p>
      <span className="inline-flex items-center gap-1 text-[13px] font-semibold text-volt-700 group-hover:text-ink">
        Continuar <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" aria-hidden />
      </span>
    </Link>
  )
}
