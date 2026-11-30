import Link from 'next/link'

import { ItemMobile, ListaMobile } from '@/components/ui/lista-mobile'
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table'
import { formatarDataCurta, formatarHora } from '@/lib/format'

import { brl } from '../calculo'
import type { VendaMlComItens } from '../queries'
import { rotuloDaLogistica } from '../rotulos'
import { Dinheiro, margemEmTexto, SeloDeExcecao } from './pecas'

const href = (v: VendaMlComItens) => `/mercado-livre/${v.id}`

/** Itens que contam na venda: os não cancelados (ou todos, se a venda inteira foi cancelada). */
function itensDaVenda(v: VendaMlComItens) {
  const ordenados = [...v.ml_venda_itens].sort((a, b) => Number(b.valor) - Number(a.valor))
  const ativos = ordenados.filter((i) => !i.cancelado)
  return v.status === 'paga' && ativos.length ? ativos : ordenados
}

/** O produto é o nome da venda (é por ele que a equipe reconhece); o número e a data vão embaixo. */
function Venda({ v }: { v: VendaMlComItens }) {
  const [primeiro, ...resto] = itensDaVenda(v)
  const logistica = rotuloDaLogistica(v.logistica)
  return (
    <div className="min-w-0">
      <Link href={href(v)} className="block max-w-[440px] truncate font-medium hover:text-volt-700" title={primeiro?.titulo}>
        {primeiro ? (
          <>
            {primeiro.quantidade > 1 && <span className="tipo-dado text-suave">{primeiro.quantidade}x </span>}
            {primeiro.titulo}
          </>
        ) : (
          `Venda #${v.id}`
        )}
      </Link>
      <p className="tipo-dado mt-0.5 text-[11px] text-suave">
        #{v.id} · {formatarDataCurta(v.vendida_em)}, {formatarHora(v.vendida_em)}
        {logistica && ` · ${logistica}`}
        {resto.length > 0 && ` · +${resto.length} ${resto.length === 1 ? 'produto' : 'produtos'}`}
      </p>
    </div>
  )
}

function Resultado({ v }: { v: VendaMlComItens }) {
  if (v.status === 'cancelada') return Number(v.liquido) < -0.004 ? <Dinheiro valor={Number(v.liquido)} className="font-semibold" /> : <span className="text-sutil">—</span>
  if (v.resultado === null) return <span className="text-sutil">—</span>
  return (
    <div className="text-right">
      <Dinheiro valor={Number(v.resultado)} positivoVerde className="text-[14px] font-semibold" />
      {margemEmTexto(v.margem) && <p className="tipo-dado text-[11px] text-suave">{margemEmTexto(v.margem)}</p>}
    </div>
  )
}

/**
 * Vendas do Mercado Livre conferidas: tabela no desktop, lista no celular. Venda no azul não
 * leva selo: só aparece selo no que foge do normal (prejuízo, sem custo, cancelada, a conferir).
 */
export function TabelaDeVendasMl({ vendas }: { vendas: VendaMlComItens[] }) {
  return (
    <>
      <ListaMobile className="border-t-0">
        {vendas.map((v) => {
          const [primeiro, ...resto] = itensDaVenda(v)
          return (
            <ItemMobile
              key={v.id}
              href={href(v)}
              titulo={primeiro ? `${primeiro.quantidade > 1 ? `${primeiro.quantidade}x ` : ''}${primeiro.titulo}` : `Venda #${v.id}`}
              subtitulo={
                <span className="tipo-dado text-[12px]">
                  {formatarDataCurta(v.vendida_em)}, {formatarHora(v.vendida_em)}
                  {resto.length > 0 && ` · +${resto.length} ${resto.length === 1 ? 'produto' : 'produtos'}`}
                </span>
              }
              extra={
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
                  <SeloDeExcecao venda={v} />
                  {v.status === 'paga' && (
                    <p className="text-[12px] leading-[18px] text-suave tabular-nums">
                      ML paga {brl(Number(v.liquido))}
                      {v.custo_produtos !== null && v.itens_sem_custo === 0 && ` · custo ${brl(Number(v.custo_produtos))}`}
                    </p>
                  )}
                </div>
              }
              fim={<Resultado v={v} />}
            />
          )
        })}
      </ListaMobile>
      <Table somenteDesktop>
        <THead>
          <TR>
            <TH>Venda</TH>
            <TH className="text-right">Vendeu</TH>
            <TH className="text-right">Mercado Livre paga</TH>
            <TH className="text-right">Custo</TH>
            <TH className="text-right">Resultado</TH>
            <TH>
              <span className="sr-only">Situação</span>
            </TH>
          </TR>
        </THead>
        <TBody>
          {vendas.map((v) => {
            // O que o Mercado Livre desconta = o que vendeu menos o que ele paga (tarifas, frete e ajustes).
            const descontos = Number(v.valor_produtos) - Number(v.liquido)
            const comAjustes = Math.abs(Number(v.outros_ajustes)) > 0.004
            return (
              <TR key={v.id} className="hover:bg-papel/60">
                <TD className="py-3.5">
                  <Venda v={v} />
                </TD>
                <TD className="text-right">
                  <Dinheiro valor={Number(v.valor_produtos)} />
                </TD>
                <TD className="text-right">
                  {v.status === 'paga' ? (
                    <>
                      <Dinheiro valor={Number(v.liquido)} className="font-semibold" />
                      {descontos > 0.004 && (
                        <p className="tipo-dado text-[11px] whitespace-nowrap text-suave" title="O que o Mercado Livre desconta desta venda. A conta completa está na venda.">
                          − {brl(descontos)} de {comAjustes ? 'tarifas, frete e ajustes' : 'tarifas e frete'}
                        </p>
                      )}
                    </>
                  ) : (
                    <span className="text-sutil">—</span>
                  )}
                </TD>
                <TD className="text-right">
                  {/* Sem o custo de todos os produtos, o selo "Sem custo" no fim da linha já avisa. */}
                  <Dinheiro valor={v.status !== 'paga' || v.itens_sem_custo > 0 || v.custo_produtos === null ? null : Number(v.custo_produtos)} />
                </TD>
                <TD className="text-right">
                  <Resultado v={v} />
                </TD>
                <TD className="w-px whitespace-nowrap">
                  <SeloDeExcecao venda={v} />
                </TD>
              </TR>
            )
          })}
        </TBody>
      </Table>
    </>
  )
}
