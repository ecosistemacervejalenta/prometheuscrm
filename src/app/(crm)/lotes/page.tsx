import type { Metadata } from 'next'
import Link from 'next/link'
import { BellRing, CalendarClock, PackageCheck, PackageX, RefreshCw, RotateCcw, SearchX, Send } from 'lucide-react'

import { ActionButton } from '@/components/ui/action-button'
import { Alert } from '@/components/ui/alert'
import { ButtonLink } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { FilterBar, SearchField } from '@/components/ui/filter-bar'
import { ItemMobile, ListaMobile } from '@/components/ui/lista-mobile'
import { PageHeader } from '@/components/ui/page-header'
import { Pagination } from '@/components/ui/pagination'
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table'
import { testarAvisoNoGrupo } from '@/features/lotes/actions-avisos'
import { BuscaPorCodigo } from '@/features/lotes/components/busca-por-codigo'
import { EscolherCervejaRastreio } from '@/features/lotes/components/escolher-cerveja-rastreio'
import { JanelaRastreio } from '@/features/lotes/components/janela-rastreio'
import { PainelValidades } from '@/features/lotes/components/painel-validades'
import { contarCancelamentosAbertos } from '@/features/lotes/queries-cancelamentos'
import { FREQUENCIA_LEITURA, quandoLeu, resumoLeituras } from '@/features/lotes/leitura'
import { SeloValidade } from '@/features/lotes/components/selo-validade'
import {
  cervejasSemLote,
  contarLotes,
  FILTROS_LOTES,
  filtrarLotes,
  idsDosLotesVendidos,
  listarCervejasDosLotes,
  lotesPorValidade,
  lotesVendidos,
  quandoOsLotesZeraram,
  resumoDosLotes,
  type ComoZerou,
  type FiltroLotes,
} from '@/features/lotes/queries'
import { rastrearEstoque } from '@/features/lotes/rastreio'
import { SITUACOES_VALIDADE } from '@/features/lotes/validade'
import { FotoProduto } from '@/features/produtos/components/foto-produto'
import { formatarData, formatarHaQuanto, formatarNumero } from '@/lib/format'
import { cn, param } from '@/lib/utils'

export const metadata: Metadata = { title: 'Lotes e validades' }

const POR_PAGINA = 50

const unidades = (n: number | null) => (n === null ? '—' : `${formatarNumero(n)} un.`)
const plural = (n: number, um: string, varios: string) => `${formatarNumero(n)} ${n === 1 ? um : varios}`

/** Como o lote zerou, do jeito que a equipe fala. */
const COMO_ZEROU: Record<ComoZerou, string> = { venda: 'venda', balanco: 'balanço', equipe: 'ajuste da equipe' }

/** Tela da cerveja com o lote vendido em destaque (`reaproveitar`: já com o formulário aberto). */
const linkDoLoteVendido = (cervejaId: string, loteId: string, reaproveitar = false) =>
  `/lotes/${cervejaId}?${reaproveitar ? 'reaproveitar' : 'lote'}=${loteId}#lote-${loteId}`

/** Botão redondo que liga e desliga um filtro da lista (Sem lote, Vendidos). */
function FiltroDaLista({ href, ativo, rotulo, contagem }: { href: string; ativo: boolean; rotulo: string; contagem: number }) {
  return (
    <Link
      href={href}
      scroll={false}
      aria-current={ativo ? 'true' : undefined}
      className={cn(
        'inline-flex h-9 items-center gap-2 rounded-full border px-3 text-[13px] font-semibold transition-colors',
        ativo ? 'border-ink bg-ink text-white' : 'border-linha bg-superficie hover:bg-papel',
      )}
    >
      {rotulo}
      <span className={cn('tipo-dado text-[12px]', ativo ? 'text-white/70' : 'text-suave')}>{formatarNumero(contagem)}</span>
    </Link>
  )
}

export default async function PaginaLotes({ searchParams }: PageProps<'/lotes'>) {
  const busca = await searchParams
  const q = param(busca.q)
  const situacaoDaUrl = param(busca.situacao)
  const filtro = FILTROS_LOTES.find((f) => f === situacaoDaUrl)
  const pagina = Math.max(1, Math.floor(Number(param(busca.pagina))) || 1)

  const [cervejas, cancelamentos] = await Promise.all([listarCervejasDosLotes(), contarCancelamentosAbertos()])
  const resumo = resumoDosLotes(cervejas)
  // "Rastrear estoque" (?rastrear={cerveja}): a janela abre por cima da lista; fechar volta à lista como estava.
  const rastreada = cervejas.find((c) => c.id === param(busca.rastrear))
  const rastreio = rastreada ? await rastrearEstoque(rastreada) : null
  const parametrosDaLista = new URLSearchParams(
    Object.entries({ q, situacao: filtro, pagina: pagina > 1 ? String(pagina) : undefined }).filter((p): p is [string, string] => Boolean(p[1])),
  ).toString()
  const leituras = resumoLeituras(cervejas)

  // A lista mostra lotes (um por linha); "sem lote" mostra as cervejas que ainda não têm nenhum;
  // "vendidos", os lotes que zeraram (com quando zeraram), para reaproveitar e consultar.
  const verSemLote = filtro === 'sem_lote'
  const verVendidos = filtro === 'vendidos'
  const faixa = SITUACOES_VALIDADE.find((s) => s.chave === filtro)
  const semLote = verSemLote ? cervejasSemLote(cervejas, q) : []
  const vendidos = verVendidos ? lotesVendidos(cervejas, await quandoOsLotesZeraram(idsDosLotesVendidos(cervejas, q)), q) : []
  const lotes = verSemLote || verVendidos ? [] : filtrarLotes(lotesPorValidade(cervejas), { busca: q, situacao: faixa?.chave })
  const totalDaLista = verSemLote ? semLote.length : verVendidos ? vendidos.length : lotes.length
  const inicio = (pagina - 1) * POR_PAGINA
  const lotesDaPagina = lotes.slice(inicio, inicio + POR_PAGINA)
  const semLoteDaPagina = semLote.slice(inicio, inicio + POR_PAGINA)
  const vendidosDaPagina = vendidos.slice(inicio, inicio + POR_PAGINA)
  // Buscou um lote que já vendeu: a lista de lotes com unidades fica vazia, então aponta para os vendidos.
  const vendidosNaBusca = q && !verVendidos && !verSemLote && lotes.length === 0 ? idsDosLotesVendidos(cervejas, q).length : 0

  const tituloDaLista = verSemLote
    ? 'Sem lote · entraram na Olist e falta cadastrar o lote'
    : verVendidos
      ? 'Vendidos · lotes que zeraram'
      : faixa
        ? `${faixa.rotulo} · ${faixa.faixa.toLowerCase()}`
        : 'Todos os lotes'
  const contagem = contarLotes(lotes)
  const resumoDaLista = verSemLote
    ? `${plural(semLote.length, 'cerveja', 'cervejas')} · ${formatarNumero(resumo.unidadesSemLote)} un. sem lote`
    : verVendidos
      ? `${plural(vendidos.length, 'lote', 'lotes')} · chegou cerveja com o mesmo lote? Reaproveite.`
      : `${plural(contagem.lotes, 'lote', 'lotes')} · ${formatarNumero(contagem.unidades)} un.`
  /** Liga o filtro (ou desliga, se ele já está ligado), mantendo a busca. */
  const linkDoFiltro = (alvo: FiltroLotes) => {
    const params = new URLSearchParams()
    if (q) params.set('q', q)
    if (filtro !== alvo) params.set('situacao', alvo)
    return params.size ? `/lotes?${params}` : '/lotes'
  }

  return (
    <>
      <PageHeader
        titulo="Lotes e validades"
        acoes={
          <>
            <ButtonLink href="/lotes/cancelamentos" tamanho="md" variante={cancelamentos.decidir ? 'escuro' : undefined}>
              <PackageX /> Cancelamentos
              {cancelamentos.decidir + cancelamentos.emTransito > 0 && (
                <span className="tipo-dado rounded-md bg-volt px-1.5 text-[11px] text-ink">{cancelamentos.decidir + cancelamentos.emTransito}</span>
              )}
            </ButtonLink>
            {resumo.cervejas > 0 && (
              <EscolherCervejaRastreio
                cervejas={cervejas.map(({ id, nome, sku, foto_url, estoque_olist }) => ({ id, nome, sku, foto_url, estoque_olist }))}
                parametros={parametrosDaLista}
              />
            )}
            <ButtonLink href="/lotes/avisos" tamanho="md">
              <BellRing /> Avisos no grupo
            </ButtonLink>
            <ActionButton acao={testarAvisoNoGrupo} tamanho="md" titulo="Manda uma mensagem de teste para o grupo da equipe">
              <Send /> Testar aviso no grupo
            </ActionButton>
          </>
        }
        contexto={`${plural(resumo.cervejas, 'cerveja', 'cervejas')} · ${plural(resumo.total.lotes, 'lote', 'lotes')} · ${formatarNumero(resumo.total.unidades)} un.`}
        descricao={
          resumo.cervejas > 0 && (
            <div className="mt-1 space-y-0.5 text-[13px]">
              <p className="flex items-start gap-1.5">
                <RefreshCw className="mt-[3px] size-3.5 shrink-0" aria-hidden />
                <span>
                  Estoque da Olist atualizado em{' '}
                  <span className="font-semibold whitespace-nowrap text-ink">{leituras.ultima ? quandoLeu(leituras.ultima) : 'ainda não lido'}</span>
                </span>
              </p>
              <p className="pl-5 text-sutil">
                Atualiza sozinho {FREQUENCIA_LEITURA} e quando a Olist avisa, dentro do limite dela. As vendas baixam do lote que vence primeiro.
                {leituras.atrasadas > 0 && (
                  <span className="font-semibold text-alerta">
                    {' '}
                    {plural(leituras.atrasadas, 'cerveja', 'cervejas')} sem leitura há mais de 3 h.
                  </span>
                )}
              </p>
            </div>
          )
        }
      />

      {rastreada && rastreio && (
        <JanelaRastreio
          cerveja={{
            id: rastreada.id,
            nome: rastreada.nome,
            sku: rastreada.sku,
            foto_url: rastreada.foto_url,
            nosLotes: rastreada.nosLotes,
            temLotes: rastreada.lotes.length > 0,
          }}
          resultado={rastreio}
          fecharHref={parametrosDaLista ? `/lotes?${parametrosDaLista}` : '/lotes'}
        />
      )}

      {cancelamentos.decidir > 0 && (
        <Alert tom="alerta" titulo={`${plural(cancelamentos.decidir, 'pedido cancelado espera', 'pedidos cancelados esperam')} decisão sobre o estoque`} className="mb-4 lg:mb-6">
          O estoque não volta sozinho na Olist.{' '}
          <Link href="/lotes/cancelamentos" className="font-semibold text-ink underline">
            Diga onde está o produto
          </Link>
          .
        </Alert>
      )}

      <Card className="mb-4 p-4 lg:mb-6 lg:p-5">
        <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:items-center lg:gap-6">
          <div className="min-w-0">
            <h2 className="tipo-h3 text-[16px] leading-6">Buscar cerveja pelo código de barras ou SKU</h2>
            <p className="mt-0.5 text-sm text-suave">
              Bipe o código de barras (EAN) com o leitor ou digite o SKU: o CRM consulta a Olist e mostra foto, nome, SKU e estoque. A cerveja só entra no controle quando você salvar o lote. Nada é enviado ou alterado na Olist.
            </p>
          </div>
          <BuscaPorCodigo />
        </div>
      </Card>

      {resumo.cervejas === 0 ? (
        <Card>
          <EmptyState
            icone={CalendarClock}
            titulo="Nenhuma cerveja no controle"
            descricao="Bipe acima o código de barras de uma cerveja (ou digite o SKU) para puxá-la da Olist. Depois é só cadastrar o lote e a validade."
          />
        </Card>
      ) : (
        <>
          <PainelValidades resumo={resumo} filtro={filtro} busca={q} />

          <Card>
            <div className="flex flex-wrap items-center gap-3 border-b border-linha p-3 lg:p-4">
              <div className="min-w-0 flex-1 basis-56">
                <h2 className="tipo-h3 text-[16px] leading-6">{tituloDaLista}</h2>
                <p className="tipo-dado text-[12px] text-suave">{resumoDaLista}</p>
              </div>
              {(resumo.semLote > 0 || verSemLote) && (
                <FiltroDaLista href={linkDoFiltro('sem_lote')} ativo={verSemLote} rotulo="Sem lote" contagem={resumo.semLote} />
              )}
              {(resumo.vendidos > 0 || verVendidos) && (
                <FiltroDaLista href={linkDoFiltro('vendidos')} ativo={verVendidos} rotulo="Vendidos" contagem={resumo.vendidos} />
              )}
              <FilterBar caminho="/lotes" className="w-full lg:w-80">
                <SearchField valor={q} placeholder={verSemLote ? 'Buscar por nome ou SKU' : 'Buscar por nome, SKU ou lote'} />
                {filtro && <input type="hidden" name="situacao" value={filtro} />}
              </FilterBar>
            </div>

            {totalDaLista === 0 ? (
              <EmptyState
                icone={verVendidos && !q ? PackageCheck : SearchX}
                titulo={verSemLote ? 'Tudo com lote' : verVendidos ? 'Nenhum lote vendido' : 'Nenhum lote aqui'}
                descricao={
                  vendidosNaBusca
                    ? `Nenhum lote com unidades bate com a busca, mas ${plural(vendidosNaBusca, 'lote vendido bate', 'lotes vendidos batem')}.`
                    : q
                      ? 'Nada bate com a busca nesta faixa.'
                      : verSemLote
                        ? 'Todas as unidades da Olist estão em algum lote.'
                        : verVendidos
                          ? 'Quando um lote zerar, ele aparece aqui.'
                          : faixa
                            ? `Nenhum lote na faixa “${faixa.rotulo.toLowerCase()}” hoje.`
                            : 'Abra uma cerveja e cadastre o primeiro lote.'
                }
                acao={
                  vendidosNaBusca ? (
                    <ButtonLink href={linkDoFiltro('vendidos')}>Ver nos vendidos</ButtonLink>
                  ) : q || filtro ? (
                    <ButtonLink href="/lotes">Ver todos os lotes</ButtonLink>
                  ) : undefined
                }
              />
            ) : verVendidos ? (
              <>
                <ListaMobile>
                  {vendidosDaPagina.map((l) => (
                    <ItemMobile
                      key={l.id}
                      href={linkDoLoteVendido(l.cerveja.id, l.id)}
                      inicio={<FotoProduto url={l.cerveja.foto_url} nome={l.cerveja.nome} className="size-16" />}
                      titulo={l.cerveja.nome}
                      subtitulo={`Lote ${l.lote} · validade ${formatarData(l.validade)}`}
                      extra={
                        <span className="tipo-dado text-[12px] text-suave">
                          {l.zerou ? `Zerou em ${formatarData(l.zerou.em)} · ${COMO_ZEROU[l.zerou.como]}` : 'Zerado'}
                        </span>
                      }
                    />
                  ))}
                </ListaMobile>
                <Table somenteDesktop>
                  <THead>
                    <TR>
                      <TH>Cerveja</TH>
                      <TH>Lote</TH>
                      <TH>Validade</TH>
                      <TH>Zerou em</TH>
                      <TH className="text-right">
                        <span className="sr-only">Ações</span>
                      </TH>
                    </TR>
                  </THead>
                  <TBody>
                    {vendidosDaPagina.map((l) => (
                      <TR key={l.id} className="hover:bg-papel/60">
                        <TD>
                          <Link href={linkDoLoteVendido(l.cerveja.id, l.id)} className="flex items-center gap-3">
                            <FotoProduto url={l.cerveja.foto_url} nome={l.cerveja.nome} className="size-16" />
                            <span className="min-w-0">
                              <span className="block font-semibold">{l.cerveja.nome}</span>
                              <span className="tipo-dado block text-[12px] text-suave">SKU {l.cerveja.sku}</span>
                            </span>
                          </Link>
                        </TD>
                        <TD className="tipo-dado whitespace-nowrap">{l.lote}</TD>
                        <TD className="tipo-dado text-[13px] whitespace-nowrap text-suave">{formatarData(l.validade)}</TD>
                        <TD className="whitespace-nowrap">
                          {l.zerou ? (
                            <>
                              <span className="tipo-dado text-[13px]">{formatarData(l.zerou.em)}</span>
                              <span className="block text-[11px] leading-4 text-suave">{COMO_ZEROU[l.zerou.como]}</span>
                            </>
                          ) : (
                            <span className="text-[13px] text-suave">—</span>
                          )}
                        </TD>
                        <TD className="text-right">
                          <ButtonLink href={linkDoLoteVendido(l.cerveja.id, l.id, true)} tamanho="sm" title={`Reaproveitar o lote ${l.lote}`}>
                            <RotateCcw /> Reaproveitar
                          </ButtonLink>
                        </TD>
                      </TR>
                    ))}
                  </TBody>
                </Table>
              </>
            ) : verSemLote ? (
              <>
                <ListaMobile>
                  {semLoteDaPagina.map((c) => (
                    <ItemMobile
                      key={c.id}
                      href={`/lotes/${c.id}`}
                      inicio={<FotoProduto url={c.foto_url} nome={c.nome} className="size-16" />}
                      titulo={c.nome}
                      subtitulo={`SKU ${c.sku} · ${c.lotes.length ? `${unidades(c.semLote)} sem lote` : `${unidades(c.estoque_olist)} na Olist, nenhum lote`}`}
                    />
                  ))}
                </ListaMobile>
                <Table somenteDesktop>
                  <THead>
                    <TR>
                      <TH>Cerveja</TH>
                      <TH>SKU</TH>
                      <TH className="text-right">Estoque na Olist</TH>
                      <TH className="text-right">Sem lote</TH>
                    </TR>
                  </THead>
                  <TBody>
                    {semLoteDaPagina.map((c) => (
                      <TR key={c.id} className="hover:bg-papel/60">
                        <TD>
                          <Link href={`/lotes/${c.id}`} className="flex items-center gap-3">
                            <FotoProduto url={c.foto_url} nome={c.nome} className="size-16" />
                            <span className="font-semibold">{c.nome}</span>
                          </Link>
                        </TD>
                        <TD className="tipo-dado text-[13px] text-suave">{c.sku}</TD>
                        <TD className="text-right">
                          <span className="tipo-dado">{unidades(c.estoque_olist)}</span>
                          {c.estoque_lido_em && <span className="block text-[11px] leading-4 text-suave">{formatarHaQuanto(c.estoque_lido_em)}</span>}
                        </TD>
                        <TD className="text-right">
                          <span className="tipo-dado font-semibold text-alerta">{unidades(c.lotes.length ? c.semLote : c.estoque_olist)}</span>
                          {c.lotes.length === 0 && <span className="block text-[11px] leading-4 text-suave">nenhum lote</span>}
                        </TD>
                      </TR>
                    ))}
                  </TBody>
                </Table>
              </>
            ) : (
              <>
                <ListaMobile>
                  {lotesDaPagina.map((l) => (
                    <ItemMobile
                      key={l.id}
                      href={`/lotes/${l.cerveja.id}`}
                      inicio={<FotoProduto url={l.cerveja.foto_url} nome={l.cerveja.nome} className="size-16" />}
                      titulo={l.cerveja.nome}
                      subtitulo={`Lote ${l.lote} · ${l.quantidade === null ? 'falta a quantidade' : unidades(l.quantidade)}`}
                      extra={
                        <span className="flex flex-wrap items-center gap-2">
                          <SeloValidade validade={l.validade} />
                          <span className="tipo-dado text-[12px] text-suave">{formatarData(l.validade)}</span>
                        </span>
                      }
                    />
                  ))}
                </ListaMobile>
                <Table somenteDesktop>
                  <THead>
                    <TR>
                      <TH>Cerveja</TH>
                      <TH>Lote</TH>
                      <TH className="text-right">Quantidade</TH>
                      <TH>Validade</TH>
                      <TH>Situação</TH>
                    </TR>
                  </THead>
                  <TBody>
                    {lotesDaPagina.map((l) => (
                      <TR key={l.id} className="hover:bg-papel/60">
                        <TD>
                          <Link href={`/lotes/${l.cerveja.id}`} className="flex items-center gap-3">
                            <FotoProduto url={l.cerveja.foto_url} nome={l.cerveja.nome} className="size-16" />
                            <span className="min-w-0">
                              <span className="block font-semibold">{l.cerveja.nome}</span>
                              <span className="tipo-dado block text-[12px] text-suave">SKU {l.cerveja.sku}</span>
                            </span>
                          </Link>
                        </TD>
                        <TD className="tipo-dado whitespace-nowrap">{l.lote}</TD>
                        <TD className="text-right whitespace-nowrap">
                          {l.quantidade === null ? (
                            <span className="text-[13px] font-semibold text-alerta">Informar</span>
                          ) : (
                            <span className={cn('tipo-dado', l.quantidade === 0 && 'text-sutil')}>{unidades(l.quantidade)}</span>
                          )}
                        </TD>
                        <TD className="tipo-dado text-[13px] whitespace-nowrap text-suave">{formatarData(l.validade)}</TD>
                        <TD>
                          <SeloValidade validade={l.validade} />
                        </TD>
                      </TR>
                    ))}
                  </TBody>
                </Table>
              </>
            )}
            <Pagination pagina={pagina} porPagina={POR_PAGINA} total={totalDaLista} caminho="/lotes" parametros={{ q, situacao: filtro }} />
          </Card>
        </>
      )}
    </>
  )
}
