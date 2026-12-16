import { EtiquetaTesteInterno, temEtiquetaTesteInterno } from '@/features/clientes/components/etiqueta-teste-interno'
import { SeletorAcompanhamento } from '@/features/acompanhamento/components/seletor-acompanhamento'
import Link from 'next/link'
import { Trash2 } from 'lucide-react'

import { ActionButton } from '@/components/ui/action-button'
import { Badge } from '@/components/ui/badge'
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table'
import { formatarCep, formatarDataCurta, formatarMoeda, formatarRelativo, formatarWhatsapp, numeroPedido, type Endereco } from '@/lib/format'
import { ConsultaMercadoPago } from '@/features/mercado-pago/components/consulta-mercado-pago'
import type { Configuracoes } from '@/types'

import { excluirPedido } from '../actions'
import { linkDeCobranca, linkDeFrete } from '../cobranca'
import type { PedidoComItens } from '../queries'
import { BotaoCobrar, BotaoDesfazerCobranca, BotaoPago } from './controles'
import { BotaoEnviarFrete, CotarFrete } from './frete'
import { CaixaBadge, FreteBadge, PagamentoBadge } from './selos'

const cepDo = (p: PedidoComItens) => formatarCep((p.endereco_entrega as Endereco | null)?.cep)

/** Caixa VIP com cervejas de mais de uma pré-venda: cada item mostra de onde veio. */
const variasPreVendas = (p: PedidoComItens) => new Set(p.pedido_itens.map((i) => i.pre_venda_id)).size > 1
const tituloDaCobranca = (p: PedidoComItens) => (variasPreVendas(p) ? 'Caixa VIP' : p.pre_vendas?.titulo)

function ItemDaLista({ item, origem }: { item: PedidoComItens['pedido_itens'][number]; origem: boolean }) {
  return (
    <>
      <span className="tipo-dado font-semibold">{item.quantidade}×</span> {item.descricao}
      {origem && item.pre_vendas?.titulo && <span className="text-suave"> · {item.pre_vendas.titulo}</span>}
    </>
  )
}

function PagamentoDaVenda({ pedido }: { pedido: PedidoComItens }) {
  return (
    <>
      <PagamentoBadge status={pedido.status_pagamento} />
      {pedido.status_pagamento === 'pago' && pedido.comprovantes.length > 0 && (
        <details className="max-w-full text-[12px] print:hidden">
          <summary className="cursor-pointer font-semibold text-volt-700">{pedido.comprovantes.length === 1 ? 'Ver pagamento' : `Ver ${pedido.comprovantes.length} pagamentos`}</summary>
          <div className="mt-2 space-y-3">{pedido.comprovantes.map((c) => (
            <ConsultaMercadoPago key={c.id} pagamento={c} varios={pedido.comprovantes.length > 1} />
          ))}</div>
        </details>
      )}
    </>
  )
}

function FreteDaVenda({ pedido }: { pedido: PedidoComItens }) {
  if (pedido.frete === 'vip') return <Badge tom="vip">Fixo {formatarMoeda(pedido.taxa_entrega)}</Badge>
  if (pedido.frete === 'cotado') return <Badge tom="neutro">Cotado {formatarMoeda(pedido.taxa_entrega)}</Badge>
  if (!pedido.frete && pedido.taxa_entrega > 0) return <Badge tom="neutro">Frete {formatarMoeda(pedido.taxa_entrega)}</Badge>
  return <FreteBadge frete={pedido.frete} />
}

/** Frete "a cotar": campo para lançar o valor. Frete cotado: atalho para enviar ao cliente. */
function AcoesFrete({ pedido, config, basePix, cartao }: { pedido: PedidoComItens; config: Configuracoes; basePix: string | null; cartao: boolean }) {
  if (pedido.frete === 'a_cotar') {
    return (
      <div className="rounded-xl bg-alerta-50 p-2.5 print:hidden">
        <p className="mb-2 text-[12px] font-semibold text-alerta">Frete a cotar{cepDo(pedido) ? ` · CEP ${cepDo(pedido)}` : ''}</p>
        <CotarFrete pedidoId={pedido.id} valor={Number(pedido.taxa_entrega)} />
      </div>
    )
  }
  if (pedido.frete === 'cotado' && pedido.status_pagamento === 'pendente' && pedido.cobrancas_enviadas === 0) {
    const href = linkDeFrete(config, {
      numero: pedido.numero,
      total: pedido.total,
      taxa_entrega: pedido.taxa_entrega,
      cliente: pedido.clientes,
      pre_venda_titulo: tituloDaCobranca(pedido),
    }, basePix && basePix + pedido.id, cartao)
    return (
      <div className="flex flex-wrap items-center gap-1.5 print:hidden">
        <BotaoEnviarFrete pedidoId={pedido.id} href={href} />
      </div>
    )
  }
  return null
}

/** Exclusão definitiva da venda (só administradores) — sai do faturamento. */
function BotaoExcluirVenda({ pedido, className }: { pedido: PedidoComItens; className?: string }) {
  return (
    <ActionButton
      acao={excluirPedido.bind(null, pedido.id, null)}
      confirmar={`Excluir a venda ${numeroPedido(pedido.numero)} de ${pedido.clientes?.nome ?? 'cliente'} (${formatarMoeda(pedido.total)})? Ela sai do faturamento e não dá para desfazer.`}
      variante="fantasma"
      titulo="Excluir venda"
      className={className}
    >
      <Trash2 className="text-perigo" />
    </ActionButton>
  )
}

/**
 * Pedidos com itens + ações de cobrança (WhatsApp), frete e pagamento.
 * Usada no Grupo VIP e no detalhe da pré-venda. Na impressão vira um romaneio.
 */
export function TabelaCobrancas({
  pedidos,
  config,
  podeExcluir = false,
  basePix = null,
  cartao = false,
}: {
  pedidos: PedidoComItens[]
  config: Configuracoes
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

  return (
    <>
    {/* Celular: um cartão por pedido, com ações grandes para o polegar */}
    <ul className="divide-y divide-linha border-t border-linha lg:hidden print:hidden">
      {pedidos.map((p) => {
        const emAberto = p.status_pagamento === 'pendente' || p.status_pagamento === 'cobrado'
        return (
          <li key={p.id} className="px-4 py-4">
            <Link href={`/pedidos/${p.id}`} className="flex items-start justify-between gap-3 active:opacity-70">
              <div className="min-w-0">
                <p className="truncate text-[15px] font-semibold">{p.clientes?.nome}</p>
                <p className="tipo-dado text-[12px] text-suave">
                  {numeroPedido(p.numero)} <span className="whitespace-nowrap">· {formatarWhatsapp(p.clientes?.whatsapp)}</span>
                </p>
              </div>
              <p className="tipo-dado shrink-0 text-[15px] font-semibold">{formatarMoeda(p.total)}</p>
            </Link>
            {temEtiquetaTesteInterno(p.clientes?.tags) && <div className="mt-2"><EtiquetaTesteInterno /></div>}
            <div className="mt-2 flex flex-wrap gap-1">
              <PagamentoDaVenda pedido={p} />
              <FreteDaVenda pedido={p} />
              <CaixaBadge caixa={p.caixa} />
            </div>
            <details className="mt-3 rounded-xl bg-papel px-3 py-2 text-[13px]"><summary className="cursor-pointer font-semibold">Ver itens ({p.pedido_itens.length})</summary><ul className="mt-2 space-y-1">
              {p.pedido_itens.map((i, indice) => (
                <li key={indice} className="truncate">
                  <ItemDaLista item={i} origem={variasPreVendas(p)} />
                </li>
              ))}
            </ul></details>
            {p.cobrancas_enviadas > 0 && (
              <p className="tipo-dado mt-2 text-[11px] text-suave">
                {p.cobrancas_enviadas} cobrança(s) · última {formatarRelativo(p.ultima_cobranca_em)}
                {p.status_pagamento === 'cobrado' && (
                  <>
                    {' · '}
                    <BotaoDesfazerCobranca pedidoId={p.id} />
                  </>
                )}
              </p>
            )}
            {p.frete && p.frete !== 'vip' && (
              <div className="mt-3">
                <AcoesFrete pedido={p} config={config} basePix={basePix} cartao={cartao} />
              </div>
            )}
            {emAberto && (
              <div className="mt-3 grid grid-cols-2 gap-2">
                <BotaoCobrar pedidoId={p.id} href={linkPara(p)} tamanho="md" className="w-full" />
                <BotaoPago pedidoId={p.id} className="h-11 w-full" />
              </div>
            )}
            {p.caixa && <div className="mt-3 space-y-2"><SeletorAcompanhamento id={p.id} status={p.status_acompanhamento} /><Link className="inline-block text-sm font-semibold text-volt-700 underline" href={`/pedidos/${p.id}#rastreio`}>Rastreio da entrega</Link></div>}
            {podeExcluir && (
              <div className="mt-2 flex justify-end">
                <BotaoExcluirVenda pedido={p} />
              </div>
            )}
          </li>
        )
      })}
    </ul>

    <Table somenteDesktop className="lg:max-xl:[&_td]:px-1.5 lg:max-xl:[&_th]:px-1.5 lg:max-xl:[&_th]:tracking-normal">
      <THead>
        <TR>
          <TH>Pedido / cliente</TH>
          <TH>Itens</TH>
          <TH className="text-right">Total / frete</TH>
          <TH>Pagamento</TH>
          <TH className="text-right print:hidden">Cobrança</TH>
          <TH className="hidden w-16 text-center print:table-cell">Separado</TH>
        </TR>
      </THead>
      <TBody>
        {pedidos.map((p) => {
          const emAberto = p.status_pagamento === 'pendente' || p.status_pagamento === 'cobrado'
          const href = linkPara(p)
          return (
            <TR key={p.id} className="evitar-quebra">
              <TD>
                <Link href={`/pedidos/${p.id}`} className="tipo-dado text-[13px] font-semibold hover:text-volt-700">
                  {numeroPedido(p.numero)}
                </Link>
                <p className="font-semibold">{p.clientes?.nome}</p>
                {temEtiquetaTesteInterno(p.clientes?.tags) && <div className="mt-1 print:hidden"><EtiquetaTesteInterno /></div>}
                <p className="tipo-dado text-[12px] text-suave">{formatarWhatsapp(p.clientes?.whatsapp)}</p>
              </TD>
              <TD className="text-[13px] wrap-anywhere">
                <details className="print:hidden"><summary className="cursor-pointer font-semibold text-ink">{p.pedido_itens.reduce((total, item) => total + item.quantidade, 0)} unidades <span className="text-suave">· Ver itens</span></summary><ul className="mt-2 space-y-1">
                  {p.pedido_itens.map((i, indice) => (
                    <li key={indice}>
                      <ItemDaLista item={i} origem={variasPreVendas(p)} />
                    </li>
                  ))}
                </ul></details><ul className="hidden print:block">{p.pedido_itens.map((i, indice) => <li key={indice}><ItemDaLista item={i} origem={variasPreVendas(p)} /></li>)}</ul>
              </TD>
              <TD className="text-right whitespace-nowrap">
                <p className="tipo-dado">{formatarMoeda(p.total)}</p>
                <div className="mt-1"><FreteDaVenda pedido={p} /></div>
              </TD>
              <TD>
                <div className="flex flex-col items-start gap-2">
                  <PagamentoDaVenda pedido={p} />
                  <CaixaBadge caixa={p.caixa} />
                </div>
                {p.cobrancas_enviadas > 0 && (
                  <p className="tipo-dado mt-1 text-[11px] text-suave">
                    {p.cobrancas_enviadas}× · {formatarRelativo(p.ultima_cobranca_em)}
                    {p.status_pagamento === 'cobrado' && (
                      <>
                        {' · '}
                        <BotaoDesfazerCobranca pedidoId={p.id} />
                      </>
                    )}
                  </p>
                )}
                {p.status_pagamento === 'pago' && p.pago_em && !p.comprovantes.some((c) => c.pagoEm) && (
                  <p className="tipo-dado mt-1 text-[11px] text-suave">Pago em {formatarDataCurta(p.pago_em)}</p>
                )}
              </TD>
              <TD className="print:hidden">
                <div className="ml-auto flex max-w-60 flex-col items-end gap-2">
                  {emAberto && (
                    <div className="flex justify-end gap-1.5">
                      <BotaoCobrar pedidoId={p.id} href={href} />
                      <BotaoPago pedidoId={p.id} />
                    </div>
                  )}
                  {p.frete && p.frete !== 'vip' && <AcoesFrete pedido={p} config={config} basePix={basePix} cartao={cartao} />}
                  {p.caixa && <><SeletorAcompanhamento id={p.id} status={p.status_acompanhamento} /><Link className="text-xs font-semibold text-volt-700 underline" href={`/pedidos/${p.id}#rastreio`}>Rastreio da entrega</Link></>}
                  {podeExcluir && <BotaoExcluirVenda pedido={p} />}
                </div>
              </TD>
              <TD className="hidden text-center print:table-cell">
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
