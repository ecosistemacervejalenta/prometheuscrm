import Link from 'next/link'

import { Badge } from '@/components/ui/badge'
import { ItemMobile, ListaMobile } from '@/components/ui/lista-mobile'
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table'
import { formatarDataCurta, formatarHora } from '@/lib/format'

import { brl } from '../calculo'
import type { VendaMlComItens } from '../queries'
import { rotuloDaLogistica } from '../rotulos'
import { Dinheiro, margemEmTexto, SeloDoValor, SeloSituacao } from './pecas'

const href = (v: VendaMlComItens) => `/mercado-livre/${v.id}`

/** Itens que contam na venda: os não cancelados (ou todos, se a venda inteira foi cancelada). */
function itensDaVenda(v: VendaMlComItens) {
  const ordenados = [...v.ml_venda_itens].sort((a, b) => Number(b.valor) - Number(a.valor))
  const ativos = ordenados.filter((i) => !i.cancelado)
  return v.status === 'paga' && ativos.length ? ativos : ordenados
}

function Produtos({ v }: { v: VendaMlComItens }) {
  const itens = itensDaVenda(v)
  const [primeiro, ...resto] = itens
  if (!primeiro) return <span className="text-suave">—</span>
  return (
    <div className="min-w-0">
      <p className="max-w-[340px] truncate font-medium" title={primeiro.titulo}>
        {primeiro.quantidade > 1 && <span className="tipo-dado text-suave">{primeiro.quantidade}x </span>}
        {primeiro.titulo}
      </p>
      <p className="tipo-dado text-[11px] text-suave">
        {primeiro.sku ? `SKU ${primeiro.sku}` : 'sem SKU'}
        {resto.length > 0 && ` · +${resto.length} ${resto.length === 1 ? 'produto' : 'produtos'} (${v.unidades} un.)`}
      </p>
    </div>
  )
}

function Descontos({ v }: { v: VendaMlComItens }) {
  if (v.status !== 'paga') return <p className="text-right text-sutil">—</p>
  const outros = Number(v.outros_ajustes)
  return (
    <div className="tipo-dado text-right text-[12px] leading-[18px] whitespace-nowrap text-suave">
      <p>tarifas {brl(Number(v.tarifas))}</p>
      <p>
        frete {brl(Number(v.frete_loja))}
        {rotuloDaLogistica(v.logistica) && <span className="text-sutil"> · {rotuloDaLogistica(v.logistica)}</span>}
      </p>
      {Math.abs(outros) > 0.004 && <p>ajustes {brl(outros)}</p>}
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

/** Vendas do Mercado Livre conferidas: tabela no desktop, lista no celular. */
export function TabelaDeVendasMl({ vendas }: { vendas: VendaMlComItens[] }) {
  return (
    <>
      <ListaMobile>
        {vendas.map((v) => {
          const [primeiro, ...resto] = itensDaVenda(v)
          return (
            <ItemMobile
              key={v.id}
              href={href(v)}
              titulo={primeiro ? `${primeiro.quantidade > 1 ? `${primeiro.quantidade}x ` : ''}${primeiro.titulo}` : `Venda #${v.id}`}
              subtitulo={
                <span className="tipo-dado text-[12px]">
                  {formatarDataCurta(v.vendida_em)} {formatarHora(v.vendida_em)}
                  {resto.length > 0 && ` · +${resto.length} ${resto.length === 1 ? 'produto' : 'produtos'}`}
                </span>
              }
              extra={
                <div className="space-y-1.5">
                  <SeloSituacao venda={v} />
                  <p className="tipo-dado text-[12px] leading-[18px] text-suave">
                    vendeu {brl(Number(v.valor_produtos))}
                    {v.status === 'paga' && (
                      <>
                        {' '}
                        · ML paga {brl(Number(v.liquido))}
                        {v.custo_produtos !== null && v.itens_sem_custo === 0 && ` · custo ${brl(Number(v.custo_produtos))}`}
                      </>
                    )}
                  </p>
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
            <TH>Produtos</TH>
            <TH className="text-right">Vendeu</TH>
            <TH className="text-right">Mercado Livre desconta</TH>
            <TH className="text-right">ML paga</TH>
            <TH className="text-right">Custo (Olist)</TH>
            <TH className="text-right">Resultado</TH>
            <TH>Situação</TH>
          </TR>
        </THead>
        <TBody>
          {vendas.map((v) => (
            <TR key={v.id} className="hover:bg-papel/60">
              <TD>
                <Link href={href(v)} className="tipo-dado font-semibold hover:text-volt-700">
                  #{v.id}
                </Link>
                <p className="tipo-dado text-[11px] whitespace-nowrap text-suave">
                  {formatarDataCurta(v.vendida_em)} · {formatarHora(v.vendida_em)}
                </p>
              </TD>
              <TD>
                <Produtos v={v} />
              </TD>
              <TD className="text-right">
                <Dinheiro valor={Number(v.valor_produtos)} />
              </TD>
              <TD>
                <Descontos v={v} />
              </TD>
              <TD className="text-right">
                {v.status === 'paga' ? (
                  <>
                    <Dinheiro valor={Number(v.liquido)} className="font-semibold" />
                    <p>
                      <SeloDoValor venda={v} />
                    </p>
                  </>
                ) : (
                  <span className="text-sutil">—</span>
                )}
              </TD>
              <TD className="text-right">
                {v.status !== 'paga' ? (
                  <span className="text-sutil">—</span>
                ) : v.itens_sem_custo > 0 ? (
                  <Badge tom="alerta">falta custo</Badge>
                ) : (
                  <Dinheiro valor={v.custo_produtos === null ? null : Number(v.custo_produtos)} />
                )}
              </TD>
              <TD className="text-right">
                <Resultado v={v} />
              </TD>
              <TD>
                <SeloSituacao venda={v} />
                {v.revisar && <p className="mt-1 text-[11px] text-alerta">conferir à mão</p>}
              </TD>
            </TR>
          ))}
        </TBody>
      </Table>
    </>
  )
}
