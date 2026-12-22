import { ArrowUpRight, ChevronDown, Crown, MapPin, Tag, Trash2, Truck } from 'lucide-react'
import Link from 'next/link'

import { ActionButton } from '@/components/ui/action-button'
import { Badge } from '@/components/ui/badge'
import { ButtonLink } from '@/components/ui/button'
import { Disclosure, DisclosurePanel, DisclosureTrigger } from '@/components/ui/disclosure'
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table'
import { SeletorAcompanhamento } from '@/features/acompanhamento/components/seletor-acompanhamento'
import { temAcompanhamento } from '@/features/acompanhamento/status'
import { visualDaEtapa } from '@/features/acompanhamento/visual'
import { EtiquetaTesteInterno, temEtiquetaTesteInterno } from '@/features/clientes/components/etiqueta-teste-interno'
import { ConsultaMercadoPago } from '@/features/mercado-pago/components/consulta-mercado-pago'
import { EtiquetaNota } from '@/features/notas/components/etiqueta-nota'
import type { NotaNaLista } from '@/features/notas/olist-corpo'
import { formatarCep, formatarDataCurta, formatarMoeda, formatarRelativo, formatarWhatsapp, numeroPedido, type Endereco } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { Configuracoes } from '@/types'

import { excluirPedido } from '../actions'
import { linkDeCobranca, linkDeFrete } from '../cobranca'
import type { PedidoComItens } from '../queries'
import { BotaoCobrar, BotaoDesfazerCobranca, BotaoPago } from './controles'
import { BotaoEnviarFrete, CotarFrete } from './frete'
import { CaixaBadge, FreteBadge, PagamentoBadge } from './selos'

const cepDo = (p: PedidoComItens) => formatarCep((p.endereco_entrega as Endereco | null)?.cep)
const unidadesDo = (p: PedidoComItens) => p.pedido_itens.reduce((total, item) => total + item.quantidade, 0)
const emAberto = (p: PedidoComItens) => p.status_pagamento === 'pendente' || p.status_pagamento === 'cobrado'
/** Etiqueta de envio ("Sua caixa chegou!") de uma venda do Grupo VIP. */
const linkEtiqueta = (p: PedidoComItens) => (p.canal === 'grupo_vip' ? `/grupo-vip/etiquetas?pedido=${p.id}` : null)

/** Caixa VIP com cervejas de mais de uma pré-venda: cada item mostra de onde veio. */
const variasPreVendas = (p: PedidoComItens) => new Set(p.pedido_itens.map((i) => i.pre_venda_id)).size > 1
const tituloDaCobranca = (p: PedidoComItens) => (variasPreVendas(p) ? 'Caixa VIP' : p.pre_vendas?.titulo)

/** Frete cotado que o cliente ainda não recebeu: falta avisar o valor pelo WhatsApp. */
const freteParaEnviar = (p: PedidoComItens) => p.frete === 'cotado' && p.status_pagamento === 'pendente' && p.cobrancas_enviadas === 0

/**
 * A nota que vale mostrar na lista. Frete VIP (fixo) é entregue pela loja e não precisa de nota:
 * ali só aparece a nota que já existe, nunca o aviso de "sem nota".
 */
function notaParaMostrar(p: PedidoComItens, nota: NotaNaLista | undefined) {
  if (!nota) return null
  if (p.frete === 'vip' && (nota.tipo === 'pronto' || nota.tipo === 'bloqueado')) return null
  return nota
}

function ItemDaLista({ item, origem }: { item: PedidoComItens['pedido_itens'][number]; origem: boolean }) {
  return (
    <>
      <span className="tipo-dado font-semibold">{item.quantidade}×</span> {item.descricao}
      {origem && item.pre_vendas?.titulo && <span className="text-suave"> · {item.pre_vendas.titulo}</span>}
    </>
  )
}

const selo = 'inline-flex h-6 max-w-full items-center gap-1 rounded-full px-2 text-xs font-semibold whitespace-nowrap'

/** Frete do pedido na lista: selo VIP dourado no frete fixo; nos outros, o valor (ou "a cotar"). */
function SeloFrete({ pedido }: { pedido: PedidoComItens }) {
  if (pedido.frete === 'vip') {
    return (
      <span title="Frete VIP: valor fixo, entrega pela loja" className={cn(selo, 'bg-vip font-bold text-ink-900')}>
        <Crown className="size-3.5 shrink-0" aria-hidden />
        VIP
        <span className="tipo-dado text-[11px] leading-4 font-semibold">{formatarMoeda(pedido.taxa_entrega)}</span>
      </span>
    )
  }
  if (pedido.frete === 'a_cotar') {
    return (
      <span className={cn(selo, 'bg-alerta-50 text-ink ring-1 ring-alerta/40 ring-inset')}>
        <Truck className="size-3.5 shrink-0 text-alerta" aria-hidden />
        Frete a cotar
      </span>
    )
  }
  if (pedido.frete === 'cotado' || pedido.taxa_entrega > 0) {
    return (
      <span title={pedido.frete === 'cotado' ? 'Frete cotado' : 'Frete'} className={cn(selo, 'bg-papel font-medium text-ink ring-1 ring-linha ring-inset')}>
        <Truck className="size-3.5 shrink-0 text-suave" aria-hidden />
        Frete
        <span className="tipo-dado text-[11px] leading-4 font-semibold">{formatarMoeda(pedido.taxa_entrega)}</span>
      </span>
    )
  }
  return null
}

function FreteNaImpressao({ pedido }: { pedido: PedidoComItens }) {
  if (pedido.frete === 'vip') return <Badge tom="vip">VIP · fixo {formatarMoeda(pedido.taxa_entrega)}</Badge>
  if (pedido.frete === 'cotado') return <Badge tom="neutro">Cotado {formatarMoeda(pedido.taxa_entrega)}</Badge>
  if (!pedido.frete && pedido.taxa_entrega > 0) return <Badge tom="neutro">Frete {formatarMoeda(pedido.taxa_entrega)}</Badge>
  return <FreteBadge frete={pedido.frete} />
}

/** Situação do pagamento e, numa linha miúda, quando pagou ou quantas vezes foi cobrado. */
function PagamentoDaVenda({ pedido }: { pedido: PedidoComItens }) {
  const pagoEm = pedido.comprovantes.find((c) => c.pagoEm)?.pagoEm ?? pedido.pago_em
  return (
    <>
      <PagamentoBadge status={pedido.status_pagamento} />
      {/* Quando pagou: na lista larga; no celular fica nos detalhes. */}
      {pedido.status_pagamento === 'pago' && pagoEm && (
        <p className="tipo-dado hidden text-[11px] leading-4 text-suave @4xl:block">
          {pedido.comprovantes.length > 1 ? `${pedido.comprovantes.length} pagamentos` : formatarDataCurta(pagoEm)}
        </p>
      )}
      {emAberto(pedido) && pedido.cobrancas_enviadas > 0 && (
        <p className="tipo-dado text-[11px] leading-4 text-suave">
          Cobrado {pedido.cobrancas_enviadas}× · {formatarRelativo(pedido.ultima_cobranca_em)}
        </p>
      )}
    </>
  )
}

/** Exclusão definitiva da venda (só administradores) — sai do faturamento. */
function BotaoExcluirVenda({ pedido, className }: { pedido: PedidoComItens; className?: string }) {
  return (
    <ActionButton
      acao={excluirPedido.bind(null, pedido.id, null)}
      confirmar={`Excluir a venda ${numeroPedido(pedido.numero)} de ${pedido.clientes?.nome ?? 'cliente'} (${formatarMoeda(pedido.total)})? Ela sai do faturamento e não dá para desfazer.`}
      variante="perigo"
      titulo="Excluir venda"
      className={className}
    >
      <Trash2 /> Excluir venda
    </ActionButton>
  )
}

/** O que fica recolhido em cada pedido: as cervejas, o comprovante do pagamento e os atalhos. */
function DetalhesDaVenda({ pedido, podeExcluir }: { pedido: PedidoComItens; podeExcluir: boolean }) {
  const origem = variasPreVendas(pedido)
  return (
    <>
      <section>
        <h3 className="tipo-rotulo mb-1.5 text-suave">Itens · {unidadesDo(pedido)} un.</h3>
        <ul className="space-y-1 text-[13px] leading-5">
          {pedido.pedido_itens.map((item, indice) => (
            <li key={indice} className="wrap-anywhere">
              <ItemDaLista item={item} origem={origem} />
            </li>
          ))}
        </ul>
      </section>
      <section className="min-w-0">
        <h3 className="tipo-rotulo mb-1.5 text-suave">Pagamento</h3>
        {pedido.status_pagamento === 'pago' && pedido.comprovantes.length > 0 ? (
          <div className="space-y-3">
            {pedido.comprovantes.map((c) => (
              <ConsultaMercadoPago key={c.id} pagamento={c} varios={pedido.comprovantes.length > 1} />
            ))}
          </div>
        ) : pedido.status_pagamento === 'pago' ? (
          <p className="text-[13px] leading-5">Pago{pedido.pago_em ? ` em ${formatarDataCurta(pedido.pago_em)}` : ''}, sem comprovante do Mercado Pago.</p>
        ) : emAberto(pedido) ? (
          <p className="text-[13px] leading-5">
            {pedido.cobrancas_enviadas > 0
              ? `${pedido.cobrancas_enviadas} cobrança(s) · última ${formatarRelativo(pedido.ultima_cobranca_em)}`
              : 'Ainda não foi cobrado.'}
            {pedido.status_pagamento === 'cobrado' && (
              <>
                {' · '}
                <BotaoDesfazerCobranca pedidoId={pedido.id} />
              </>
            )}
          </p>
        ) : (
          <p className="text-[13px] leading-5">Pagamento estornado.</p>
        )}
      </section>
      {pedido.caixa && !temAcompanhamento(pedido) && (
        <section className="col-span-full">
          <h3 className="tipo-rotulo mb-1.5 text-suave">Acompanhamento do cliente</h3>
          <SeletorAcompanhamento id={pedido.id} status={pedido.status_acompanhamento} variante="etapa" className="max-w-56" />
        </section>
      )}
      <div className="col-span-full flex flex-wrap items-center gap-2">
        <ButtonLink href={`/pedidos/${pedido.id}`} tamanho="sm">
          Abrir pedido <ArrowUpRight />
        </ButtonLink>
        {pedido.caixa && (
          <ButtonLink href={`/pedidos/${pedido.id}#rastreio`} tamanho="sm">
            <MapPin /> Rastreio da entrega
          </ButtonLink>
        )}
        {linkEtiqueta(pedido) && (
          <ButtonLink href={linkEtiqueta(pedido) ?? ''} tamanho="sm">
            <Tag /> Etiqueta de envio
          </ButtonLink>
        )}
        {podeExcluir && <BotaoExcluirVenda pedido={pedido} className="ml-auto" />}
      </div>
    </>
  )
}

/**
 * Pedidos com as ações de cobrança (WhatsApp), frete, pagamento e acompanhamento.
 * Usada no Grupo VIP e no detalhe da pré-venda. Cada pedido é uma linha para bater o olho:
 * faixa da cor da etapa, selo VIP no frete fixo, etiqueta da nota fiscal e, na ponta, o que
 * falta fazer. Itens e comprovante ficam recolhidos. Na impressão vira um romaneio.
 */
export function TabelaCobrancas({
  pedidos,
  config,
  notas = {},
  podeExcluir = false,
  basePix = null,
  cartao = false,
}: {
  pedidos: PedidoComItens[]
  config: Configuracoes
  /** Nota fiscal de cada pedido do Grupo VIP (por id), vinda de `notasDosPedidos`. */
  notas?: Record<string, NotaNaLista>
  podeExcluir?: boolean
  /** Início do link /pagar/ (Mercado Pago conectado): a cobrança leva o link do PIX em vez da chave. */
  basePix?: string | null
  /** O link /pagar/ também aceita cartão de crédito: a mensagem avisa o cliente. */
  cartao?: boolean
}) {
  const linkPara = (p: PedidoComItens) =>
    linkDeCobranca(config, {
      numero: p.numero,
      total: p.total,
      taxa_entrega: p.taxa_entrega,
      cliente: p.clientes,
      pre_venda_titulo: tituloDaCobranca(p),
      itens: p.pedido_itens,
    }, basePix && basePix + p.id, cartao)

  const linkDoFrete = (p: PedidoComItens) =>
    linkDeFrete(config, {
      numero: p.numero,
      total: p.total,
      taxa_entrega: p.taxa_entrega,
      cliente: p.clientes,
      pre_venda_titulo: tituloDaCobranca(p),
    }, basePix && basePix + p.id, cartao)

  return (
    <>
      <ul className="@container divide-y divide-linha border-t border-linha print:hidden">
        {pedidos.map((p) => {
          const aberto = emAberto(p)
          const nota = notaParaMostrar(p, notas[p.id])
          const temFrete = Boolean(p.frete) || p.taxa_entrega > 0
          // Etapa na linha só quando já há o que acompanhar; antes disso ela fica nos detalhes.
          const acompanha = temAcompanhamento(p)
          // Venda paga do Grupo VIP: a etiqueta de envio fica à mão na linha.
          const etiqueta = p.status_pagamento === 'pago' ? linkEtiqueta(p) : null
          const temAcao = acompanha || aberto || Boolean(etiqueta)
          const etapa = visualDaEtapa(p.status_acompanhamento)
          return (
            <li key={p.id} className="relative">
              <Disclosure>
                {/* Faixa da cor da etapa em que a caixa está. */}
                {acompanha && <span aria-hidden className={cn('absolute inset-y-2.5 left-0 w-1.5 rounded-r-full', etapa.cheio)} />}
                <div
                  className={cn(
                    'grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2.5 py-3.5 pr-3 pl-5',
                    '@4xl:grid-cols-[minmax(0,1fr)_9.5rem_6.5rem_8rem_13.5rem_2.25rem]',
                    '@6xl:grid-cols-[minmax(0,1fr)_8.5rem_9.5rem_6.5rem_8rem_13.5rem_2.25rem]',
                  )}
                >
                  {/* Quem */}
                  <div className="order-1 min-w-0 @4xl:order-none">
                    <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                      <p className="max-w-full min-w-0 truncate text-[15px] leading-5 font-semibold">{p.clientes?.nome ?? 'Cliente sem nome'}</p>
                      {p.caixa === 'aberta' && <CaixaBadge caixa={p.caixa} />}
                      {temEtiquetaTesteInterno(p.clientes?.tags) && <EtiquetaTesteInterno />}
                    </div>
                    <p className="tipo-dado mt-0.5 truncate text-[12px] leading-[18px] text-suave">
                      <Link href={`/pedidos/${p.id}`} className="font-semibold text-ink hover:text-volt-700">
                        {numeroPedido(p.numero)}
                      </Link>
                      {p.clientes?.whatsapp && <> · {formatarWhatsapp(p.clientes.whatsapp)}</>}
                    </p>
                  </div>

                  {/* Selos: numa linha só no celular; em colunas a partir de uma lista larga. */}
                  <div className="order-3 col-span-2 flex flex-wrap items-center gap-1.5 @4xl:contents">
                    {/* Entrega: frete (selo VIP) e nota fiscal */}
                    <div className="contents @4xl:flex @4xl:min-w-0 @4xl:flex-col @4xl:items-start @4xl:gap-1.5 @6xl:contents">
                      <div className="max-w-full min-w-0 empty:hidden @6xl:empty:block">{temFrete && <SeloFrete pedido={p} />}</div>
                      <div className="max-w-full min-w-0 empty:hidden @6xl:empty:block">{nota && <EtiquetaNota nota={nota} href={`/pedidos/${p.id}`} />}</div>
                    </div>
                    {/* Pagamento */}
                    <div className="contents @4xl:order-1 @4xl:flex @4xl:min-w-0 @4xl:flex-col @4xl:items-start @4xl:gap-1">
                      <PagamentoDaVenda pedido={p} />
                    </div>
                  </div>

                  {/* Total */}
                  <div className="order-2 text-right @4xl:order-none">
                    <p className="tipo-dado font-semibold whitespace-nowrap">{formatarMoeda(p.total)}</p>
                    <DisclosureTrigger
                      title="Ver os itens"
                      className="tipo-dado cursor-pointer text-[12px] leading-[18px] text-suave underline-offset-2 hover:text-ink hover:underline"
                    >
                      {unidadesDo(p)} un.
                    </DisclosureTrigger>
                  </div>

                  {/* O que falta fazer: etapa do acompanhamento, cobrança e frete */}
                  <div
                    className={cn(
                      'order-4 col-span-2 flex-col gap-1.5 @4xl:order-2 @4xl:col-span-1 @4xl:flex',
                      temAcao ? 'flex' : 'hidden',
                    )}
                  >
                    {acompanha && <SeletorAcompanhamento id={p.id} status={p.status_acompanhamento} variante="etapa" />}
                    {aberto && (
                      <div className="grid grid-cols-2 gap-1.5">
                        <BotaoCobrar pedidoId={p.id} href={linkPara(p)} className="w-full max-lg:h-11" />
                        <BotaoPago pedidoId={p.id} className="w-full max-lg:h-11" />
                      </div>
                    )}
                    {freteParaEnviar(p) && <BotaoEnviarFrete pedidoId={p.id} href={linkDoFrete(p)} variante="secundario" className="w-full max-lg:h-11 [&_svg]:text-whatsapp-700" />}
                    {((!aberto && acompanha) || etiqueta) && (
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        {!aberto && acompanha && (
                          <Link
                            href={`/pedidos/${p.id}#rastreio`}
                            className="inline-flex items-center gap-1 text-[12px] leading-4 font-semibold text-volt-700 underline-offset-2 hover:underline"
                          >
                            <MapPin className="size-3.5" aria-hidden /> Rastreio da entrega
                          </Link>
                        )}
                        {etiqueta && (
                          <Link
                            href={etiqueta}
                            className="inline-flex items-center gap-1 text-[12px] leading-4 font-semibold text-volt-700 underline-offset-2 hover:underline"
                          >
                            <Tag className="size-3.5" aria-hidden /> Etiqueta
                          </Link>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Abre os itens e o comprovante */}
                  <DisclosureTrigger
                    title="Itens e pagamento"
                    className={cn(
                      'group order-6 col-span-2 -my-1 flex min-h-9 cursor-pointer items-center justify-center gap-1.5 rounded-lg text-[13px] font-semibold text-suave hover:bg-papel hover:text-ink',
                      '@4xl:order-3 @4xl:col-span-1 @4xl:my-0 @4xl:size-9',
                    )}
                  >
                    <span className="@4xl:sr-only">Itens e pagamento</span>
                    <ChevronDown className="size-4 transition-transform group-aria-expanded:rotate-180" aria-hidden />
                  </DisclosureTrigger>

                  {/* Frete a cotar: a linha de baixo recebe o valor */}
                  {p.frete === 'a_cotar' && (
                    <div className="order-5 col-span-full flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl bg-alerta-50 px-3 py-2.5 @4xl:order-4">
                      <p className="text-[13px] font-semibold">
                        Frete a cotar{cepDo(p) ? ` · CEP ${cepDo(p)}` : ''}
                        <span className="font-normal text-suave"> — lance o valor para poder cobrar</span>
                      </p>
                      <CotarFrete pedidoId={p.id} valor={Number(p.taxa_entrega)} className="ml-auto w-full @2xl:w-72" />
                    </div>
                  )}
                </div>

                <DisclosurePanel className="grid gap-x-8 gap-y-4 border-t border-dashed border-linha-forte bg-papel/70 py-4 pr-4 pl-5 @3xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
                  <DetalhesDaVenda pedido={p} podeExcluir={podeExcluir} />
                </DisclosurePanel>
              </Disclosure>
            </li>
          )
        })}
      </ul>

      {/* Impressão: romaneio com os itens à vista e a caixa de "separado". */}
      <Table className="hidden print:block">
        <THead>
          <TR>
            <TH>Pedido / cliente</TH>
            <TH>Itens</TH>
            <TH className="text-right">Total / frete</TH>
            <TH>Pagamento</TH>
            <TH className="w-16 text-center">Separado</TH>
          </TR>
        </THead>
        <TBody>
          {pedidos.map((p) => {
            const nota = notas[p.id]
            return (
              <TR key={p.id} className="evitar-quebra">
                <TD>
                  <p className="tipo-dado text-[13px] font-semibold">{numeroPedido(p.numero)}</p>
                  <p className="font-semibold">{p.clientes?.nome}</p>
                  <p className="tipo-dado text-[12px] text-suave">{formatarWhatsapp(p.clientes?.whatsapp)}</p>
                </TD>
                <TD className="text-[13px] wrap-anywhere">
                  <ul>
                    {p.pedido_itens.map((i, indice) => (
                      <li key={indice}>
                        <ItemDaLista item={i} origem={variasPreVendas(p)} />
                      </li>
                    ))}
                  </ul>
                </TD>
                <TD className="text-right whitespace-nowrap">
                  <p className="tipo-dado">{formatarMoeda(p.total)}</p>
                  <div className="mt-1">
                    <FreteNaImpressao pedido={p} />
                  </div>
                </TD>
                <TD>
                  <div className="flex flex-col items-start gap-2">
                    <PagamentoBadge status={p.status_pagamento} />
                    <CaixaBadge caixa={p.caixa} />
                  </div>
                  {p.status_pagamento === 'pago' && p.pago_em && <p className="tipo-dado mt-1 text-[11px] text-suave">Pago em {formatarDataCurta(p.pago_em)}</p>}
                  {nota?.tipo === 'liberado' && <p className="tipo-dado mt-1 text-[11px] text-suave">Nota {nota.numero ?? 'emitida'}</p>}
                </TD>
                <TD className="text-center">
                  <span className="inline-block size-4 border border-ink" />
                </TD>
              </TR>
            )
          })}
        </TBody>
      </Table>
    </>
  )
}
