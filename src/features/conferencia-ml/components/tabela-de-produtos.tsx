import Link from 'next/link'

import { Badge } from '@/components/ui/badge'
import { ItemMobile, ListaMobile } from '@/components/ui/lista-mobile'
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table'
import { formatarNumero, plural } from '@/lib/format'

import { brl } from '../calculo'
import type { ProdutoNoPeriodo } from '../queries'
import { Dinheiro, margemEmTexto } from './pecas'

const semSku = (p: ProdutoNoPeriodo) => p.sku === p.titulo || /^MLB\d+$/i.test(p.sku)

/** Resultado de cada produto no período: tabela no desktop, lista no celular. O que manda é o resultado por unidade. */
export function TabelaDeProdutosMl({ produtos, vendasDoProduto }: { produtos: ProdutoNoPeriodo[]; vendasDoProduto: (p: ProdutoNoPeriodo) => string }) {
  const linhas = produtos.map((p) => {
    const resultado = p.sem_custo || p.resultado === null ? null : Number(p.resultado)
    const unidades = Math.max(Number(p.unidades), 1)
    return { p, resultado, porUnidade: resultado === null ? null : resultado / unidades, vendido: Number(p.vendido), descontos: Number(p.tarifas) + Number(p.frete) }
  })
  return (
    <>
      <ListaMobile className="border-t-0">
        {linhas.map(({ p, porUnidade }) => (
          <ItemMobile
            key={p.sku}
            href={vendasDoProduto(p)}
            titulo={p.titulo}
            subtitulo={
              <span className="tipo-dado text-[12px]">
                {semSku(p) ? 'anúncio sem SKU' : `SKU ${p.sku}`} · {formatarNumero(p.unidades)} un.
              </span>
            }
            fim={
              porUnidade === null ? (
                <Badge tom="alerta">sem custo</Badge>
              ) : (
                <>
                  <Dinheiro valor={porUnidade} positivoVerde className="text-[14px] font-semibold" />
                  <p className="text-[11px] text-suave">por unidade</p>
                </>
              )
            }
          />
        ))}
      </ListaMobile>
      <Table somenteDesktop>
        <THead>
          <TR>
            <TH>Produto</TH>
            <TH className="text-right">Vendeu</TH>
            <TH className="text-right">Tarifas e frete</TH>
            <TH className="text-right">Resultado</TH>
            <TH className="text-right">Por unidade</TH>
          </TR>
        </THead>
        <TBody>
          {linhas.map(({ p, resultado, porUnidade, vendido, descontos }) => (
            <TR key={p.sku} className="hover:bg-papel/60">
              <TD className="py-3.5">
                <Link href={vendasDoProduto(p)} className="block max-w-[440px] truncate font-medium hover:text-volt-700" title={`${p.titulo} — ver as vendas`}>
                  {p.titulo}
                </Link>
                <p className="tipo-dado mt-0.5 flex flex-wrap items-center gap-x-2 text-[11px] text-suave">
                  <span>{semSku(p) ? 'anúncio sem SKU' : `SKU ${p.sku}`}</span>
                  {p.custo_unitario !== null && <span>custo {brl(Number(p.custo_unitario))} un.</span>}
                  {Number(p.vendas_com_prejuizo) > 0 && <span className="text-perigo">prejuízo em {plural(Number(p.vendas_com_prejuizo), 'venda')}</span>}
                </p>
              </TD>
              <TD className="text-right">
                <Dinheiro valor={vendido} />
                <p className="tipo-dado text-[11px] whitespace-nowrap text-suave">
                  {formatarNumero(p.unidades)} un. em {plural(Number(p.vendas), 'venda')}
                </p>
              </TD>
              <TD className="text-right">
                <Dinheiro valor={descontos} />
                {vendido > 0 && <p className="tipo-dado text-[11px] text-suave">{((descontos / vendido) * 100).toLocaleString('pt-BR', { maximumFractionDigits: 0 })}% do vendido</p>}
              </TD>
              <TD className="text-right">
                {resultado === null ? (
                  <Badge tom="alerta">sem custo</Badge>
                ) : (
                  <>
                    <Dinheiro valor={resultado} positivoVerde />
                    {vendido > 0 && <p className="tipo-dado text-[11px] text-suave">{margemEmTexto(resultado / vendido)}</p>}
                  </>
                )}
              </TD>
              <TD className="text-right">
                <Dinheiro valor={porUnidade} positivoVerde className="text-[14px] font-semibold" />
              </TD>
            </TR>
          ))}
        </TBody>
      </Table>
    </>
  )
}
