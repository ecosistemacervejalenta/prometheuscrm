import type { Metadata } from 'next'
import Link from 'next/link'
import { PackageCheck, RefreshCw } from 'lucide-react'

import { ActionButton } from '@/components/ui/action-button'
import { Alert } from '@/components/ui/alert'
import { Card } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { FilterBar, FilterSelect, SearchField } from '@/components/ui/filter-bar'
import { Kpi } from '@/components/ui/kpi'
import { PageHeader } from '@/components/ui/page-header'
import { Pagination } from '@/components/ui/pagination'
import { anotarCaso, sincronizarCasosAgora } from '@/features/conferencia-ml/actions'
import { brl } from '@/features/conferencia-ml/calculo'
import { TIPOS_DE_CASO, tipoDeCasoValido, visaoDeCasosValida, VISOES_DE_CASOS } from '@/features/conferencia-ml/casos-rotulos'
import { ListaDeCasos } from '@/features/conferencia-ml/components/casos'
import { FormularioCasoManual } from '@/features/conferencia-ml/components/formularios'
import { AbasConferencia } from '@/features/conferencia-ml/components/pecas'
import { SeloDaIntegracao } from '@/features/conferencia-ml/components/selo-da-integracao'
import { CASOS_POR_PAGINA, estadoDaConferencia, listarCasosMl } from '@/features/conferencia-ml/queries'
import { Recolhivel } from '@/features/configuracoes/components/blocos'
import { formatarDataHora, formatarNumero } from '@/lib/format'
import { cn, param } from '@/lib/utils'

export const metadata: Metadata = { title: 'Devoluções e estornos · Mercado Livre' }
export const maxDuration = 120

const CAMINHO = '/mercado-livre/casos'

const VAZIO: Record<string, { titulo: string; descricao: string }> = {
  acompanhar: {
    titulo: 'Nada para acompanhar agora',
    descricao: 'Quando o Mercado Livre abrir uma reclamação, uma devolução, ou um pacote for avariado, extraviado ou roubado, o caso aparece aqui sozinho.',
  },
  perdas: { titulo: 'Nenhuma perda registrada', descricao: 'Aqui entram os casos em que o dinheiro voltou para o comprador e o produto não voltou para a loja.' },
  cobertos: { titulo: 'Nenhum caso coberto ainda', descricao: 'Aqui entram os casos em que o Mercado Livre reembolsou o comprador e a loja ficou com o dinheiro da venda.' },
  conferidos: { titulo: 'Nenhum caso conferido ainda', descricao: 'Os casos que a equipe marcar como conferidos ficam guardados aqui.' },
  todos: { titulo: 'Nenhum caso ainda', descricao: 'A primeira leitura traz os casos dos últimos 4 meses.' },
}

export default async function PaginaCasosMl({ searchParams }: PageProps<'/mercado-livre/casos'>) {
  const busca = await searchParams
  const ver = visaoDeCasosValida(param(busca.ver))
  const tipo = tipoDeCasoValido(param(busca.tipo))
  const termo = param(busca.q)?.trim() || undefined
  const pagina = Math.max(1, Number(param(busca.pagina) ?? 1) || 1)

  const estado = await estadoDaConferencia()
  const config = estado.config
  const dados = config ? await listarCasosMl({ ver, tipo, busca: termo }, pagina) : null
  const resumo = dados?.resumo ?? null
  const lidoEm = config?.casos_sincronizado_em ?? null
  const parametros = { ver: ver === 'acompanhar' ? undefined : ver, tipo, q: termo }
  const filtrado = Boolean(tipo || termo)
  const aReceber = resumo ? resumo.retido + resumo.aLiberar + resumo.prometido : 0
  const comVisao = (v: string) => `${CAMINHO}${v === 'acompanhar' ? '' : `?ver=${v}`}`

  return (
    <>
      <PageHeader
        titulo="Devoluções e estornos"
        contexto={`Mercado Livre${lidoEm ? ` · atualizado em ${formatarDataHora(lidoEm)}` : ''}`}
        descricao={
          <>
            <p>O que o Mercado Livre ainda deve para a loja: dinheiro retido ou a liberar, produto voltando, pacote avariado, extraviado ou roubado.</p>
            <SeloDaIntegracao className="mt-3" />
          </>
        }
        acoes={
          estado.conectado &&
          dados && (
            <ActionButton acao={sincronizarCasosAgora} titulo="Lê agora as reclamações e os envios não entregues e reconfere os casos com pendência">
              <RefreshCw aria-hidden /> Atualizar agora
            </ActionButton>
          )
        }
      />
      <AbasConferencia ativa="casos" casos={estado.casosParaAcompanhar} />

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

          {resumo && (
            <div className="mb-5 grid grid-cols-2 gap-3 lg:mb-6 lg:grid-cols-4 lg:gap-4">
              <Kpi
                rotulo="Para acompanhar"
                valor={formatarNumero(resumo.paraAcompanhar)}
                detalhe={
                  resumo.paraAcompanhar === 0
                    ? 'nenhum caso pendente'
                    : resumo.responder > 0
                      ? `${formatarNumero(resumo.responder)} esperando resposta da loja`
                      : resumo.pedemConferencia > 0
                        ? `${formatarNumero(resumo.pedemConferencia)} pedem conferência da equipe`
                        : 'todos saem sozinhos quando o Mercado Livre resolver'
                }
                tendencia={resumo.responder > 0 ? 'negativa' : 'neutra'}
              />
              <Kpi
                rotulo="Dinheiro a receber"
                valor={brl(aReceber)}
                detalhe={
                  aReceber < 0.005
                    ? 'nada retido nem prometido'
                    : [
                        resumo.retido > 0.004 ? `${brl(resumo.retido)} retidos` : null,
                        resumo.aLiberar > 0.004 ? `${brl(resumo.aLiberar)} a liberar` : null,
                        resumo.prometido > 0.004 ? `${brl(resumo.prometido)} prometidos` : null,
                      ]
                        .filter(Boolean)
                        .join(' · ')
                }
              />
              <Kpi
                rotulo="Produtos para conferir"
                valor={formatarNumero(resumo.produtosParaConferir)}
                detalhe={
                  resumo.produtosVoltando > 0
                    ? `+ ${formatarNumero(resumo.produtosVoltando)} voltando para a loja`
                    : resumo.produtosParaConferir > 0
                      ? 'o Mercado Livre diz que já chegaram'
                      : 'nenhum produto voltando'
                }
                tendencia={resumo.produtosParaConferir > 0 ? 'negativa' : 'neutra'}
              />
              <Kpi
                rotulo={`Mercado Livre cobriu · ${dados.diasDoBalanco} dias`}
                valor={brl(resumo.valorCoberto)}
                detalhe={
                  `${formatarNumero(resumo.cobertos)} caso(s)` +
                  (resumo.perdas > 0 ? ` · ${formatarNumero(resumo.perdas)} perda(s), ${brl(resumo.valorPerdido)} em produtos` : ' · nenhuma perda')
                }
                tendencia={resumo.perdas > 0 ? 'negativa' : 'positiva'}
              />
            </div>
          )}

          <Card className="mb-5 lg:mb-6">
            <div className="space-y-3 border-b border-linha p-3 lg:p-4">
              <nav className="flex flex-wrap gap-1.5" aria-label="Quais casos ver">
                {VISOES_DE_CASOS.map((v) => (
                  <Link
                    key={v.valor}
                    href={comVisao(v.valor)}
                    aria-current={v.valor === ver ? 'page' : undefined}
                    className={cn(
                      'inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[13px] font-semibold whitespace-nowrap transition-colors',
                      v.valor === ver ? 'bg-ink text-white escuro:bg-ink-600' : 'bg-papel text-suave ring-1 ring-linha ring-inset hover:text-ink',
                    )}
                  >
                    {v.rotulo}
                    {v.valor === 'acompanhar' && resumo && resumo.paraAcompanhar > 0 && (
                      <span className={cn('tipo-dado text-[11px]', v.valor === ver ? 'text-white/70' : 'text-sutil')}>{resumo.paraAcompanhar}</span>
                    )}
                  </Link>
                ))}
              </nav>
              <FilterBar caminho={CAMINHO}>
                {parametros.ver && <input type="hidden" name="ver" value={ver} />}
                <SearchField valor={termo} placeholder="Nº da venda, produto ou comprador" />
                <FilterSelect name="tipo" valor={tipo} rotulo="Todos os tipos" opcoes={TIPOS_DE_CASO} />
              </FilterBar>
            </div>

            {dados.casos.length === 0 ? (
              <EmptyState
                icone={PackageCheck}
                titulo={filtrado ? 'Nenhum caso neste filtro' : VAZIO[ver].titulo}
                descricao={filtrado ? 'Mude o tipo ou a busca.' : VAZIO[ver].descricao}
              />
            ) : (
              <>
                <ListaDeCasos casos={dados.casos} />
                <Pagination pagina={pagina} porPagina={CASOS_POR_PAGINA} total={dados.total} caminho={CAMINHO} parametros={parametros} />
              </>
            )}
          </Card>

          <div className="space-y-4">
            <Recolhivel titulo="Anotar um caso à mão" descricao="Para o que o Mercado Livre prometeu por fora: atendimento, perda no centro do Full.">
              <FormularioCasoManual acao={anotarCaso} />
            </Recolhivel>

            <Recolhivel titulo="Como esta tela funciona" descricao="O que entra sozinho, o que sai sozinho e o que depende da equipe.">
              <div className="space-y-3 text-[14px] leading-6">
                <p>
                  <strong>O que entra sozinho:</strong> toda reclamação, devolução e cancelamento pedido pelo comprador (na hora em que o Mercado Livre
                  avisa) e todo pacote que não foi entregue por avaria, extravio, roubo ou retorno à loja. A leitura se repete a cada 30 minutos.
                </p>
                <p>
                  <strong>Dinheiro:</strong> o CRM lê cada pagamento no Mercado Pago. “Retido” é a mediação segurando o valor; “com a loja” é a venda
                  mantida (ou o Mercado Livre cobrindo o reembolso ao comprador); “devolvido” é o dinheiro que voltou para o comprador.
                </p>
                <p>
                  <strong>Sai da lista sozinho:</strong> quando o dinheiro retido é decidido, quando o valor a liberar é liberado e quando a devolução
                  termina. <strong>Depende da equipe:</strong> conferir se o produto devolvido chegou e em que estado; conferir se um crédito prometido
                  à parte caiu no Mercado Pago (ele entra como um lançamento solto, sem ligação com a venda, então só olhando para saber); e cobrar a
                  resposta quando o Mercado Livre encerra a reclamação dizendo que ainda está analisando a devolução.
                </p>
                <p>
                  <strong>O que não aparece sozinho:</strong> produto perdido ou avariado dentro do centro do Full e qualquer promessa feita no
                  atendimento (chat ou telefone). Para esses, use “Anotar um caso à mão”: ele entra na mesma lista e no resumo do grupo.
                </p>
                <p>
                  <strong>Resumo no grupo:</strong> uma mensagem por dia, de manhã, enquanto houver caso para acompanhar (liga e desliga em Avisos e
                  ajustes). O CRM só lê o Mercado Livre: responder reclamação continua sendo lá.
                </p>
              </div>
            </Recolhivel>
          </div>
        </>
      )}
    </>
  )
}
