import Link from 'next/link'
import {
  CalendarClock,
  CircleCheck,
  CircleX,
  ExternalLink,
  HandCoins,
  Hourglass,
  Lock,
  Megaphone,
  MessageCircleReply,
  PackageCheck,
  RotateCcw,
  ShieldCheck,
  Trash2,
  Truck,
  Undo2,
  type LucideIcon,
} from 'lucide-react'

import { ActionButton } from '@/components/ui/action-button'
import { ButtonExternal } from '@/components/ui/button'
import { formatarData, formatarDataHora, formatarRelativo } from '@/lib/format'
import type { Tom } from '@/lib/rotulos'
import { cn } from '@/lib/utils'

import { conferirCaso, excluirCasoManual, reabrirCaso } from '../actions'
import { brl } from '../calculo'
import type { DesfechoDoCaso, TipoDeCaso } from '../casos'
import { casoEmAberto, chamadaDoCaso, DESFECHO_DO_CASO, dinheiroEmTexto, ordenarPendencias, produtoEmTexto, TIPO_DE_CASO, valorEmJogo, vezDoCaso } from '../casos-rotulos'
import type { CasoMlNaTela } from '../queries'
import { linkDaVendaNoMl } from '../rotulos'
import { AcoesEDetalhes } from './acoes-e-detalhes'
import { ConferirCaso } from './conferir-caso'

/** Um ícone por situação: dá para correr o olho na lista sem ler tudo. */
const SIMBOLO: Record<string, LucideIcon> = {
  responder: MessageCircleReply,
  conferir_produto: PackageCheck,
  conferir_credito: HandCoins,
  analise_ml: Megaphone,
  sem_cobertura: Megaphone,
  dinheiro_retido: Lock,
  dinheiro_a_liberar: CalendarClock,
  produto_voltando: Truck,
  ml_cobriu: ShieldCheck,
  venda_mantida: CircleCheck,
  venda_desfeita: Undo2,
  reembolso_parcial: Undo2,
  perda: CircleX,
  conferido: CircleCheck,
  em_andamento: Hourglass,
}

const COR_DO_SIMBOLO: Partial<Record<Tom, string>> = {
  perigo: 'bg-perigo-50 text-perigo',
  alerta: 'bg-alerta-50 text-alerta',
  sucesso: 'bg-sucesso-50 text-sucesso',
}
const TEXTO_DO_TOM: Partial<Record<Tom, string>> = { perigo: 'text-perigo', sucesso: 'text-sucesso', alerta: 'text-alerta' }

const RESPONSAVEL: Record<string, string> = { seller: 'a loja', buyer: 'o comprador', mediator: 'o Mercado Livre' }

function Situacao({ rotulo, titulo, detalhe, tom }: { rotulo: string; titulo: string; detalhe: string | null; tom: Tom }) {
  return (
    <div className="min-w-0 rounded-xl bg-papel/70 px-3 py-2.5">
      <dt className="tipo-rotulo text-suave">{rotulo}</dt>
      <dd className={cn('mt-1 text-[14px] leading-5 font-semibold', TEXTO_DO_TOM[tom])}>{titulo}</dd>
      {detalhe && <dd className="mt-0.5 text-[13px] leading-5 text-suave">{detalhe}</dd>}
    </div>
  )
}

/** "há 12 dias" / "hoje" / "ontem" */
const haQuanto = (iso: string) => {
  const r = formatarRelativo(iso)
  return r === 'hoje' || r === 'ontem' ? r : `há ${r}`
}

function Caso({ caso: c }: { caso: CasoMlNaTela }) {
  const tipo = TIPO_DE_CASO[c.tipo as TipoDeCaso] ?? TIPO_DE_CASO.outro
  const manual = c.origem === 'manual'
  const conferido = Boolean(c.conferido_em)
  const aberto = casoEmAberto(c)
  const daEquipe = aberto && vezDoCaso(c.pendencias) === 'equipe'
  const responder = aberto && c.pendencias.includes('responder')
  // Cobrar o Mercado Livre começa abrindo a venda lá; conferir termina aqui, marcando como conferido.
  const cobrar = daEquipe && !responder && ['analise_ml', 'sem_cobertura'].includes(ordenarPendencias(c.pendencias)[0])
  const chamada = chamadaDoCaso(c)
  const valor = valorEmJogo(c)
  const Simbolo = SIMBOLO[chamada.simbolo] ?? Hourglass
  const desfecho = DESFECHO_DO_CASO[c.desfecho as DesfechoDoCaso] ?? DESFECHO_DO_CASO.em_andamento
  // "Título. Texto" — o título do Mercado Livre vem sem ponto final.
  const falaDoMl = [c.titulo_ml, c.texto_ml]
    .map((t) => t?.trim())
    .filter((t): t is string => Boolean(t))
    .map((t) => (/[.!?…:]$/.test(t) ? t : `${t}.`))
    .join(' ')
  const quando = aberto || !c.encerrado_em ? `${manual ? 'anotado' : 'aberto'} ${haQuanto(c.aberto_em)}` : `encerrado em ${formatarData(c.encerrado_em)}`
  const abrirNoMl = c.venda_id ? (
    <ButtonExternal href={linkDaVendaNoMl(c.venda_id)} variante="fantasma" tamanho="sm">
      <ExternalLink aria-hidden /> Abrir no Mercado Livre
    </ButtonExternal>
  ) : null

  return (
    <li className="px-4 py-4 lg:px-5">
      <div className="flex items-start gap-3">
        <span className={cn('grid size-10 shrink-0 place-items-center rounded-xl', COR_DO_SIMBOLO[chamada.tom] ?? 'bg-papel text-suave ring-1 ring-linha ring-inset')} aria-hidden>
          <Simbolo className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[15px] leading-5 font-semibold text-balance">{chamada.texto}</p>
          {chamada.outras.length > 0 && <p className="mt-1 text-[13px] leading-5 text-suave">Também: {chamada.outras.join(' · ')}</p>}
          <p className="mt-1 text-[14px] leading-5 break-words text-ink/80">{c.produtos ?? 'Produto não identificado'}</p>
          <p className="mt-1 text-[12px] leading-[18px] text-suave">
            {tipo.rotulo}
            {manual && ' · anotado à mão'}
            {c.venda_id && (
              <>
                {' · venda '}
                <span className="tipo-dado text-[12px]">#{c.venda_id}</span>
              </>
            )}
            {' · '}
            {quando}
            {conferido && <span className="font-semibold text-sucesso"> · conferido</span>}
            {valor && (
              <span className="sm:hidden">
                {' '}
                · <span className="tipo-dado text-[12px] font-semibold text-ink">{brl(valor.valor)}</span> {valor.rotulo}
              </span>
            )}
          </p>
        </div>
        {valor && (
          <div className="hidden shrink-0 text-right sm:block">
            <p className="tipo-dado text-[15px] font-semibold whitespace-nowrap">{brl(valor.valor)}</p>
            <p className="text-[12px] leading-4 text-suave">{valor.rotulo}</p>
          </div>
        )}
      </div>

      <div className="sm:pl-[52px]">
        <AcoesEDetalhes
          acoes={
            daEquipe ? (
              <>
                {(responder || cobrar) && c.venda_id ? (
                  <>
                    <ButtonExternal href={linkDaVendaNoMl(c.venda_id)} variante="escuro" tamanho="sm">
                      <ExternalLink aria-hidden /> {responder ? 'Responder no Mercado Livre' : 'Abrir no Mercado Livre'}
                    </ButtonExternal>
                    {cobrar && <ConferirCaso acao={conferirCaso.bind(null, c.id)} destaque={false} />}
                  </>
                ) : (
                  <>
                    <ConferirCaso acao={conferirCaso.bind(null, c.id)} destaque />
                    {abrirNoMl}
                  </>
                )}
              </>
            ) : undefined
          }
        >
          <div className="space-y-3">
            {!manual && (
              <dl className="grid gap-2 sm:grid-cols-2 sm:gap-3">
                <Situacao rotulo="Dinheiro" {...dinheiroEmTexto(c)} />
                <Situacao rotulo="Produto" {...produtoEmTexto(c)} />
              </dl>
            )}

            <div className="space-y-1.5 text-[13px] leading-5 text-suave">
              {!manual && !aberto && (
                <p>
                  <span className="font-semibold text-ink">Como terminou:</span> {desfecho.ajuda}
                </p>
              )}
              {c.motivo && (
                <p>
                  <span className="font-semibold text-ink">{manual ? 'O que foi combinado:' : c.origem === 'envio' ? 'O que aconteceu:' : 'Motivo do comprador:'}</span> {c.motivo}
                </p>
              )}
              {falaDoMl && (
                <p>
                  <span className="font-semibold text-ink">Mercado Livre diz:</span> {falaDoMl}
                </p>
              )}
              {c.aberto && c.responsavel && RESPONSAVEL[c.responsavel] && (
                <p>
                  <span className="font-semibold text-ink">Próximo passo com:</span> {RESPONSAVEL[c.responsavel]}
                  {c.prazo && !c.pendencias.includes('responder') ? ` · prazo ${formatarDataHora(c.prazo)}` : ''}
                </p>
              )}
              <p>
                <span className="font-semibold text-ink">{manual ? 'Anotado' : 'Aberto'} em:</span> {formatarData(c.aberto_em)}
                {manual && c.autor?.nome && ` por ${c.autor.nome}`}
                {c.comprador && ` · comprador ${c.comprador}`}
                {!manual && ` · ${brl(Number(c.valor))} em produtos`}
                {c.unidades > 1 && ` (${c.unidades} un.)`}
              </p>
              {conferido && (
                <p>
                  <span className="font-semibold text-ink">Conferido:</span> {c.conferente?.nome ? `por ${c.conferente.nome} ` : ''}em {formatarDataHora(c.conferido_em)}
                  {c.nota ? ` — ${c.nota}` : ''}
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 print:hidden">
              {c.venda_id && c.vendaConferida && (
                <Link
                  href={`/mercado-livre/${c.venda_id}`}
                  className="inline-flex h-9 items-center rounded-lg px-3 text-[13px] font-semibold hover:bg-ink/5 lg:h-8"
                  title="Abrir a conta desta venda na conferência"
                >
                  Ver a conta da venda
                </Link>
              )}
              {(!daEquipe || responder) && abrirNoMl}
              {!conferido && (!daEquipe || responder) && <ConferirCaso acao={conferirCaso.bind(null, c.id)} destaque={false} />}
              {conferido && (
                <ActionButton acao={reabrirCaso.bind(null, c.id)} variante="fantasma" titulo="Devolve o caso para a lista em aberto">
                  <RotateCcw aria-hidden /> Reabrir o caso
                </ActionButton>
              )}
              {manual && (
                <ActionButton acao={excluirCasoManual.bind(null, c.id)} variante="fantasma" confirmar="Apagar este caso anotado à mão?" titulo="Apagar este caso">
                  <Trash2 aria-hidden /> Apagar
                </ActionButton>
              )}
            </div>
          </div>
        </AcoesEDetalhes>
      </div>
    </li>
  )
}

/**
 * Devoluções e estornos: uma linha por caso — o que falta (ou como terminou), o produto e o valor.
 * O dinheiro, o produto e o que o Mercado Livre diz ficam em "Ver detalhes".
 */
export function ListaDeCasos({ casos, className }: { casos: CasoMlNaTela[]; className?: string }) {
  return (
    <ul className={cn('divide-y divide-linha', className)}>
      {casos.map((c) => (
        <Caso key={c.id} caso={c} />
      ))}
    </ul>
  )
}
