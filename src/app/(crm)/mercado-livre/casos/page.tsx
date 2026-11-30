import type { Metadata } from 'next'
import Link from 'next/link'
import { PackageCheck, RefreshCw } from 'lucide-react'

import { ActionButton } from '@/components/ui/action-button'
import { Alert } from '@/components/ui/alert'
import { Card } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { FilterBar, FilterSelect, SearchField } from '@/components/ui/filter-bar'
import { PageHeader } from '@/components/ui/page-header'
import { Pagination } from '@/components/ui/pagination'
import { anotarCaso, sincronizarCasosAgora } from '@/features/conferencia-ml/actions'
import { RESULTADOS_DE_CASOS, TIPOS_DE_CASO, tipoDeCasoValido, visaoDeCasosValida } from '@/features/conferencia-ml/casos-rotulos'
import { ListaDeCasos } from '@/features/conferencia-ml/components/casos'
import { CasosEmAberto, ResumoDosCasos, VisoesDeCasos } from '@/features/conferencia-ml/components/casos-painel'
import { FormularioCasoManual } from '@/features/conferencia-ml/components/formularios'
import { AbasConferencia } from '@/features/conferencia-ml/components/pecas'
import { SeloDaIntegracao } from '@/features/conferencia-ml/components/selo-da-integracao'
import { CASOS_POR_PAGINA, estadoDaConferencia, LIMITE_DE_CASOS_EM_ABERTO, listarCasosMl } from '@/features/conferencia-ml/queries'
import { Recolhivel } from '@/features/configuracoes/components/blocos'
import { formatarHaQuanto } from '@/lib/format'
import { param } from '@/lib/utils'

export const metadata: Metadata = { title: 'Devoluções e estornos · Mercado Livre' }
export const maxDuration = 120

const CAMINHO = '/mercado-livre/casos'

export default async function PaginaCasosMl({ searchParams }: PageProps<'/mercado-livre/casos'>) {
  const busca = await searchParams
  const { ver, resultado } = visaoDeCasosValida(param(busca.ver), param(busca.resultado))
  const tipo = tipoDeCasoValido(param(busca.tipo))
  const termo = param(busca.q)?.trim() || undefined
  const pagina = Math.max(1, Number(param(busca.pagina) ?? 1) || 1)

  const estado = await estadoDaConferencia()
  const config = estado.config
  const dados = config ? await listarCasosMl({ ver, resultado, tipo, busca: termo }, pagina) : null
  const lidoEm = config?.casos_sincronizado_em ?? null
  const filtrado = Boolean(resultado || tipo || termo)

  return (
    <>
      <PageHeader
        titulo="Devoluções e estornos"
        contexto={`Mercado Livre${lidoEm ? ` · atualizado ${formatarHaQuanto(lidoEm)}` : ''}`}
        descricao={
          <>
            <p>O que o Mercado Livre ainda deve para a loja, e o que falta a equipe fazer em cada caso.</p>
            <SeloDaIntegracao className="mt-3" />
          </>
        }
        acoes={
          estado.conectado &&
          dados && (
            <ActionButton acao={sincronizarCasosAgora} titulo="Lê agora as reclamações e os envios não entregues e reconfere os casos em aberto">
              <RefreshCw aria-hidden /> Atualizar agora
            </ActionButton>
          )
        }
      />
      <AbasConferencia ativa="casos" casos={estado.casosDaEquipe} />

      {!dados ? (
        <Alert tom="erro" titulo="Falta atualizar o banco de dados" className="mb-5 lg:mb-6">
          Esta tela precisa da atualização do banco (migration 20261130120000). Depois dela, os casos aparecem aqui sozinhos.
        </Alert>
      ) : (
        <>
          {!estado.conectado && (
            <Alert tom="alerta" titulo="O Mercado Livre não está conectado" className="mb-5 lg:mb-6">
              Sem a conexão o CRM não lê as reclamações nem os envios.{' '}
              <Link href="/configuracoes/mercado-livre" className="font-semibold underline">
                Conectar em Configurações › Mercado Livre
              </Link>
              .
            </Alert>
          )}
          {estado.conectado && !lidoEm && (
            <Alert tom="info" titulo="A primeira leitura ainda não rodou" className="mb-5 lg:mb-6">
              A leitura roda sozinha a cada 30 minutos e traz os casos dos últimos 4 meses. Para começar agora, clique em “Atualizar agora”.
            </Alert>
          )}
          {estado.conectado && lidoEm && !config?.casos_lidos_ate && (
            <Alert tom="info" titulo="Lendo o histórico de casos" className="mb-5 lg:mb-6">
              As reclamações dos últimos 4 meses estão entrando aos poucos. Os números ficam completos quando terminar.
            </Alert>
          )}
          {config?.casos_erro && (
            <Alert tom="alerta" titulo="A última leitura teve um problema" className="mb-5 lg:mb-6">
              {config.casos_erro} <span className="text-suave">(o CRM tenta de novo sozinho)</span>
            </Alert>
          )}

          <ResumoDosCasos resumo={dados.resumo} />
          <VisoesDeCasos ver={ver} emAberto={dados.resumo.daEquipe + dados.resumo.doMercadoLivre} resumo={dados.resumo} dias={dados.diasDoBalanco} />

          <div className="mb-5 lg:mb-6">
            {ver === 'acompanhar' ? (
              <>
                <CasosEmAberto casos={dados.casos} />
                {dados.total > LIMITE_DE_CASOS_EM_ABERTO && (
                  <p className="mt-3 text-[13px] text-suave">
                    Mostrando os {LIMITE_DE_CASOS_EM_ABERTO} mais urgentes de {dados.total}. Os outros aparecem conforme estes forem resolvidos, ou em “Todos os casos”.
                  </p>
                )}
              </>
            ) : (
              <Card>
                <div className="border-b border-linha p-3 lg:p-4">
                  <FilterBar caminho={CAMINHO}>
                    <input type="hidden" name="ver" value="todos" />
                    <SearchField valor={termo} placeholder="Nº da venda, produto ou comprador" />
                    <FilterSelect name="resultado" valor={resultado} rotulo="Qualquer resultado" opcoes={RESULTADOS_DE_CASOS.map((r) => ({ valor: r.valor, rotulo: r.rotulo }))} />
                    <FilterSelect name="tipo" valor={tipo} rotulo="Todos os tipos" opcoes={TIPOS_DE_CASO} />
                  </FilterBar>
                </div>
                {dados.casos.length === 0 ? (
                  <EmptyState
                    icone={PackageCheck}
                    titulo={filtrado ? 'Nenhum caso neste filtro' : 'Nenhum caso ainda'}
                    descricao={filtrado ? 'Mude o resultado, o tipo ou a busca.' : 'A primeira leitura traz os casos dos últimos 4 meses.'}
                  />
                ) : (
                  <>
                    <ListaDeCasos casos={dados.casos} />
                    <Pagination pagina={pagina} porPagina={CASOS_POR_PAGINA} total={dados.total} caminho={CAMINHO} parametros={{ ver: 'todos', resultado, tipo, q: termo }} />
                  </>
                )}
              </Card>
            )}
          </div>

          <div className="space-y-4">
            <Recolhivel titulo="Anotar um caso à mão" descricao="Para o que o Mercado Livre prometeu por fora: atendimento por chat ou telefone, perda no centro do Full.">
              <FormularioCasoManual acao={anotarCaso} />
            </Recolhivel>

            <Recolhivel titulo="Como esta tela funciona" descricao="O que entra sozinho, o que sai sozinho e o que depende da equipe.">
              <dl className="space-y-3 text-[14px] leading-6">
                <div>
                  <dt className="font-semibold">O que entra sozinho</dt>
                  <dd className="text-ink/80">
                    Reclamações, devoluções e cancelamentos pedidos pelo comprador, e pacotes não entregues por avaria, extravio, roubo ou retorno. A leitura se repete a cada 30 minutos.
                  </dd>
                </div>
                <div>
                  <dt className="font-semibold">Precisa de você</dt>
                  <dd className="text-ink/80">
                    Responder uma reclamação (no Mercado Livre), conferir se o produto devolvido chegou e em que estado, conferir se um crédito prometido caiu no Mercado Pago (ele entra como
                    lançamento solto, sem ligação com a venda) e cobrar o Mercado Livre quando ele fica de analisar e não responde. Feito isso, marque como conferido.
                  </dd>
                </div>
                <div>
                  <dt className="font-semibold">Aguardando o Mercado Livre</dt>
                  <dd className="text-ink/80">
                    Dinheiro retido numa mediação, dinheiro a liberar e produto voltando. Não há o que fazer: o caso sai da lista sozinho quando o Mercado Livre decide, libera ou entrega.
                  </dd>
                </div>
                <div>
                  <dt className="font-semibold">O que não aparece sozinho</dt>
                  <dd className="text-ink/80">
                    Produto perdido ou avariado dentro do centro do Full e promessas feitas no atendimento. Para esses, use “Anotar um caso à mão”: ele entra na mesma lista e no resumo do grupo.
                  </dd>
                </div>
                <div>
                  <dt className="font-semibold">Resumo no grupo</dt>
                  <dd className="text-ink/80">
                    Uma mensagem por dia, de manhã, enquanto houver caso em aberto (liga e desliga em Avisos e ajustes). O CRM só lê o Mercado Livre: responder reclamação continua sendo lá.
                  </dd>
                </div>
              </dl>
            </Recolhivel>
          </div>
        </>
      )}
    </>
  )
}
