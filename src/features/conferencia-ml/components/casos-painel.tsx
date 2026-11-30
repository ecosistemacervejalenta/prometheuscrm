import { PackageCheck, ShieldCheck } from 'lucide-react'

import { Card, CardHeader } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { Kpi } from '@/components/ui/kpi'
import { formatarNumero, plural } from '@/lib/format'

import { brl } from '../calculo'
import { vezDoCaso } from '../casos-rotulos'
import type { CasoMlNaTela, ResumoDosCasosMl } from '../queries'
import { ListaDeCasos } from './casos'
import { Segmentos } from './pecas'

const CAMINHO = '/mercado-livre/casos'

/** Os três números do topo: o que depende da equipe, o que só espera e quanto há para receber. */
export function ResumoDosCasos({ resumo }: { resumo: ResumoDosCasosMl }) {
  return (
    <div className="mb-5 grid grid-cols-2 gap-3 lg:mb-6 lg:grid-cols-3 lg:gap-4">
      <Kpi
        rotulo="Precisam de você"
        valor={formatarNumero(resumo.daEquipe)}
        detalhe={
          resumo.daEquipe === 0
            ? 'nada para fazer agora'
            : resumo.responder > 0
              ? `${plural(resumo.responder, 'reclamação', 'reclamações')} para responder`
              : 'para conferir ou cobrar'
        }
        tendencia={resumo.responder > 0 ? 'negativa' : 'neutra'}
      />
      <Kpi
        rotulo="Aguardando o Mercado Livre"
        valor={formatarNumero(resumo.doMercadoLivre)}
        detalhe={resumo.doMercadoLivre === 0 ? 'nenhum caso esperando' : 'saem da lista sozinhos'}
      />
      <Kpi
        className="col-span-2 lg:col-span-1"
        rotulo="Dinheiro a receber"
        valor={brl(resumo.aReceber)}
        detalhe={resumo.aReceber < 0.005 ? 'nada retido nem prometido' : `em ${plural(resumo.casosAReceber, 'caso')}: retido, a liberar ou prometido`}
      />
    </div>
  )
}

/** Em aberto × todos os casos e, ao lado, o balanço dos últimos meses (o que o Mercado Livre cobriu e as perdas). */
export function VisoesDeCasos({ ver, emAberto, resumo, dias }: { ver: 'acompanhar' | 'todos'; emAberto: number; resumo: ResumoDosCasosMl; dias: number }) {
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <Segmentos
        rotulo="Quais casos ver"
        opcoes={[
          { href: CAMINHO, rotulo: 'Em aberto', ativo: ver === 'acompanhar', contagem: emAberto },
          { href: `${CAMINHO}?ver=todos`, rotulo: 'Todos os casos', ativo: ver === 'todos' },
        ]}
      />
      {resumo.cobertos + resumo.perdas > 0 && (
        <p className="flex min-w-0 items-center gap-1.5 text-[13px] leading-5 text-suave">
          <ShieldCheck className="size-4 shrink-0 text-sucesso" aria-hidden />
          <span>
            Últimos {dias} dias: o Mercado Livre cobriu <strong className="font-semibold text-ink">{brl(resumo.valorCoberto)}</strong> em {plural(resumo.cobertos, 'caso')}
            {resumo.perdas > 0 ? (
              <span className="text-perigo">
                {' '}
                · {plural(resumo.perdas, 'perda')} ({brl(resumo.valorPerdido)} em produtos)
              </span>
            ) : (
              ' · nenhuma perda'
            )}
          </span>
        </p>
      )}
    </div>
  )
}

function Contagem({ n }: { n: number }) {
  return <span className="tipo-dado ml-2 rounded-md bg-papel px-1.5 py-0.5 text-[12px] text-suave ring-1 ring-linha ring-inset">{n}</span>
}

/**
 * Os casos em aberto em dois grupos, por de quem é a vez: primeiro o que depende da equipe
 * (responder, conferir, cobrar) e, depois, o que só espera o Mercado Livre.
 */
export function CasosEmAberto({ casos }: { casos: CasoMlNaTela[] }) {
  const daEquipe = casos.filter((c) => vezDoCaso(c.pendencias) === 'equipe')
  const doMercadoLivre = casos.filter((c) => vezDoCaso(c.pendencias) === 'mercado_livre')

  if (casos.length === 0) {
    return (
      <Card>
        <EmptyState
          icone={PackageCheck}
          titulo="Nada em aberto"
          descricao="Quando o Mercado Livre abrir uma reclamação ou devolução, ou um pacote for avariado, extraviado ou roubado, o caso aparece aqui sozinho."
        />
      </Card>
    )
  }
  return (
    <div className="space-y-5 lg:space-y-6">
      <Card>
        <CardHeader
          titulo={
            <>
              Precisa de você
              <Contagem n={daEquipe.length} />
            </>
          }
          descricao="Responder, conferir ou cobrar. Só sai da lista quando alguém resolver."
        />
        {daEquipe.length > 0 ? (
          <ListaDeCasos casos={daEquipe} className="border-t border-linha" />
        ) : (
          <p className="border-t border-linha px-4 py-4 text-[14px] text-suave lg:px-5">Nada depende de você agora.</p>
        )}
      </Card>

      {doMercadoLivre.length > 0 && (
        <Card>
          <CardHeader
            titulo={
              <>
                Aguardando o Mercado Livre
                <Contagem n={doMercadoLivre.length} />
              </>
            }
            descricao="Não precisa fazer nada: cada caso sai da lista sozinho quando o Mercado Livre resolver."
          />
          <ListaDeCasos casos={doMercadoLivre} className="border-t border-linha" />
        </Card>
      )}
    </div>
  )
}
