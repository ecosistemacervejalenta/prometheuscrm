import Link from 'next/link'
import { ExternalLink, RotateCcw, Trash2 } from 'lucide-react'

import { ActionButton } from '@/components/ui/action-button'
import { Badge, Ponto } from '@/components/ui/badge'
import { ButtonExternal } from '@/components/ui/button'
import { formatarData, formatarDataHora } from '@/lib/format'
import type { Tom } from '@/lib/rotulos'
import { cn } from '@/lib/utils'

import { conferirCaso, excluirCasoManual, reabrirCaso } from '../actions'
import { brl } from '../calculo'
import type { DesfechoDoCaso, TipoDeCaso } from '../casos'
import { DESFECHO_DO_CASO, dinheiroEmTexto, pedeConferencia, pendenciaEmTexto, produtoEmTexto, TIPO_DE_CASO } from '../casos-rotulos'
import type { CasoMlNaTela } from '../queries'
import { linkDaVendaNoMl } from '../rotulos'
import { ConferirCaso } from './conferir-caso'

const TEXTO_DO_TOM: Partial<Record<Tom, string>> = { perigo: 'text-perigo', sucesso: 'text-sucesso', alerta: 'text-alerta' }

const RESPONSAVEL: Record<string, string> = { seller: 'a loja', buyer: 'o comprador', mediator: 'o Mercado Livre' }

function Situacao({ rotulo, titulo, detalhe, tom }: { rotulo: string; titulo: string; detalhe: string | null; tom: Tom }) {
  return (
    <div className="min-w-0 rounded-xl bg-papel/70 px-3 py-2.5">
      <dt className="tipo-rotulo text-suave">{rotulo}</dt>
      <dd className={cn('mt-1 text-[14px] leading-5 font-semibold', TEXTO_DO_TOM[tom])}>{titulo}</dd>
      {detalhe && <dd className="mt-0.5 text-[12px] leading-4 text-suave">{detalhe}</dd>}
    </div>
  )
}

function Caso({ caso: c }: { caso: CasoMlNaTela }) {
  const tipo = TIPO_DE_CASO[c.tipo as TipoDeCaso] ?? TIPO_DE_CASO.outro
  // Crédito prometido por fora da venda: só é "cobriu" depois que alguém confere que caiu.
  const promessaAberta = !c.conferido_em && c.pendencias.includes('conferir_credito')
  const analiseAberta = !c.conferido_em && c.pendencias.includes('analise_ml')
  const desfecho = promessaAberta
    ? { rotulo: 'Crédito prometido', tom: 'alerta' as Tom, ajuda: 'O Mercado Livre prometeu creditar a loja por fora da venda. Falta conferir se caiu.' }
    : analiseAberta
      ? { rotulo: 'Em análise no Mercado Livre', tom: 'alerta' as Tom, ajuda: 'A reclamação foi encerrada, mas o Mercado Livre ainda diz que está analisando a devolução.' }
      : (DESFECHO_DO_CASO[c.desfecho as DesfechoDoCaso] ?? DESFECHO_DO_CASO.em_andamento)
  // "Título. Texto" — o título do Mercado Livre vem sem ponto final.
  const falaDoMl = [c.titulo_ml, c.texto_ml]
    .map((t) => t?.trim())
    .filter((t): t is string => Boolean(t))
    .map((t) => (/[.!?…:]$/.test(t) ? t : `${t}.`))
    .join(' ')
  const manual = c.origem === 'manual'
  const conferido = Boolean(c.conferido_em)
  const acompanhar = !conferido && c.pendencias.length > 0
  const pendencias = c.pendencias.map((p) => pendenciaEmTexto(p, c))
  const dinheiro = dinheiroEmTexto(c)
  const produto = produtoEmTexto(c)
  const unidades = c.unidades > 1 ? ` · ${c.unidades} un.` : ''

  return (
    <li className="px-4 py-4 lg:px-5 lg:py-5">
      <div className="flex flex-wrap items-center gap-1.5">
        <Badge tom={tipo.tom}>{tipo.rotulo}</Badge>
        {conferido ? (
          <Badge tom="sucesso" ponto>
            Conferido
          </Badge>
        ) : (
          !manual && (
            <span title={desfecho.ajuda}>
              <Badge tom={desfecho.tom} ponto>
                {desfecho.rotulo}
              </Badge>
            </span>
          )
        )}
        {manual && <Badge tom="neutro">anotado à mão</Badge>}
        <span className="tipo-dado ml-auto text-[12px] whitespace-nowrap text-suave">{manual ? 'anotado' : 'aberto'} em {formatarData(c.aberto_em)}</span>
      </div>

      <p className="mt-2 text-[15px] leading-5 font-semibold break-words">{c.produtos ?? 'Produto não identificado'}</p>
      <p className="tipo-dado mt-1 text-[12px] leading-[18px] text-suave">
        {c.venda_id &&
          (c.vendaConferida ? (
            <Link href={`/mercado-livre/${c.venda_id}`} className="font-semibold text-ink hover:text-volt-700" title="Abrir a conta desta venda na conferência">
              Venda #{c.venda_id}
            </Link>
          ) : (
            <span>Venda #{c.venda_id}</span>
          ))}
        {c.venda_id && (c.comprador || !manual || c.autor?.nome) && ' · '}
        {c.comprador && `${c.comprador} · `}
        {!manual && `${brl(Number(c.valor))} em produtos${unidades}`}
        {manual && c.autor?.nome && `por ${c.autor.nome}`}
      </p>

      {acompanhar && (
        <ul className="mt-3 space-y-1.5" aria-label="O que falta">
          {pendencias.map((p, i) => (
            <li key={i} className="flex items-start gap-2 text-[14px] leading-5 font-medium">
              <Ponto tom={p.tom} className="mt-1.5 shrink-0" />
              <span>{p.texto}</span>
            </li>
          ))}
        </ul>
      )}

      {!manual && (
        <dl className="mt-3 grid gap-2 sm:grid-cols-2 sm:gap-3">
          <Situacao rotulo="Dinheiro" {...dinheiro} />
          <Situacao rotulo="Produto" {...produto} />
        </dl>
      )}

      {(c.motivo || falaDoMl) && (
        <div className="mt-3 space-y-1 border-l-2 border-linha pl-3 text-[13px] leading-5 text-suave">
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
        </div>
      )}

      {conferido && (
        <p className="mt-3 text-[13px] leading-5 text-suave">
          Conferido{c.conferente?.nome ? ` por ${c.conferente.nome}` : ''} em {formatarDataHora(c.conferido_em)}
          {c.nota ? ` — ${c.nota}` : ''}
        </p>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-2 print:hidden">
        {!conferido && <ConferirCaso acao={conferirCaso.bind(null, c.id)} destaque={acompanhar && pedeConferencia(c.pendencias)} />}
        {conferido && (
          <ActionButton acao={reabrirCaso.bind(null, c.id)} variante="fantasma" titulo="Devolve o caso para a lista para acompanhar">
            <RotateCcw aria-hidden /> Voltar para acompanhar
          </ActionButton>
        )}
        {c.venda_id && (
          <ButtonExternal href={linkDaVendaNoMl(c.venda_id)} variante="fantasma" tamanho="sm">
            <ExternalLink aria-hidden /> Abrir no Mercado Livre
          </ButtonExternal>
        )}
        {manual && (
          <ActionButton acao={excluirCasoManual.bind(null, c.id)} variante="fantasma" confirmar="Apagar este caso anotado à mão?" titulo="Apagar este caso">
            <Trash2 aria-hidden /> Apagar
          </ActionButton>
        )}
        {acompanhar && (
          <p className="min-w-0 flex-1 basis-56 text-[12px] leading-4 text-sutil">
            {pedeConferencia(c.pendencias)
              ? 'Fica na lista até alguém marcar como conferido.'
              : c.pendencias.includes('responder')
                ? 'Responda no Mercado Livre. O caso sai da lista sozinho quando ele terminar.'
                : 'Sai da lista sozinho quando o Mercado Livre resolver. Se preferir, marque como conferido.'}
          </p>
        )}
      </div>
    </li>
  )
}

/** Devoluções e estornos: um bloco por caso, com o que falta, o dinheiro, o produto e o que o Mercado Livre diz. */
export function ListaDeCasos({ casos }: { casos: CasoMlNaTela[] }) {
  return (
    <ul className="divide-y divide-linha">
      {casos.map((c) => (
        <Caso key={c.id} caso={c} />
      ))}
    </ul>
  )
}
