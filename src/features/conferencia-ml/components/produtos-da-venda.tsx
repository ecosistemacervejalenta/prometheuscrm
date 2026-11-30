import { Badge } from '@/components/ui/badge'
import { ItemMobile, ListaMobile } from '@/components/ui/lista-mobile'
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table'

import { brl } from '../calculo'
import type { ItemVendaMl } from '../queries'
import { rotuloDaOrigem } from '../rotulos'
import { Dinheiro } from './pecas'

/** Os produtos de uma venda, cada um com a sua parte das tarifas e do frete, o custo e o resultado. */
export function ProdutosDaVenda({ itens, paga }: { itens: ItemVendaMl[]; paga: boolean }) {
  return (
    <>
      <ListaMobile>
        {itens.map((i) => {
          const fora = paga && i.cancelado
          return (
            <ItemMobile
              key={i.id}
              className={fora ? 'opacity-60' : undefined}
              titulo={i.titulo}
              subtitulo={
                <span className="tipo-dado text-[12px]">
                  {i.sku ? `SKU ${i.sku}` : 'sem SKU'} · {i.quantidade} × {brl(Number(i.preco_unitario))}
                </span>
              }
              extra={
                fora ? (
                  <Badge tom="neutro">cancelado</Badge>
                ) : paga ? (
                  <p className="text-[12px] leading-[18px] text-suave tabular-nums">
                    tarifas e frete {brl(Number(i.tarifa) + Number(i.frete) + Number(i.outros) + Number(i.imposto) + Number(i.custo_extra))}
                    {i.custo !== null && ` · custo ${brl(Number(i.custo))}`}
                  </p>
                ) : undefined
              }
              fim={
                paga && !fora && i.custo === null ? (
                  <Badge tom="alerta">sem custo</Badge>
                ) : (
                  <Dinheiro valor={i.resultado === null ? null : Number(i.resultado)} positivoVerde className="text-[14px] font-semibold" />
                )
              }
            />
          )
        })}
      </ListaMobile>
      <Table somenteDesktop>
        <THead>
          <TR>
            <TH>Produto</TH>
            <TH className="text-right">Vendeu</TH>
            <TH className="text-right">Tarifas e frete</TH>
            <TH className="text-right">Custo</TH>
            <TH className="text-right">Resultado</TH>
          </TR>
        </THead>
        <TBody>
          {itens.map((i) => {
            const fora = paga && i.cancelado
            const outros = Number(i.outros) + Number(i.imposto) + Number(i.custo_extra)
            const descontos = Number(i.tarifa) + Number(i.frete) + outros
            return (
              <TR key={i.id} className={fora ? 'opacity-60' : undefined}>
                <TD>
                  <p className="max-w-[320px] font-medium">
                    {i.titulo}
                    {fora && (
                      <Badge className="ml-2 align-middle" tom="neutro">
                        cancelado
                      </Badge>
                    )}
                  </p>
                  <p className="tipo-dado text-[11px] text-suave">
                    {i.sku ? `SKU ${i.sku}` : 'sem SKU'} · {i.quantidade} × {brl(Number(i.preco_unitario))}
                  </p>
                </TD>
                <TD className="text-right">
                  <Dinheiro valor={Number(i.valor)} />
                </TD>
                <TD className="text-right">
                  {fora || !paga ? (
                    <span className="text-sutil">—</span>
                  ) : (
                    <span title={`Tarifa ${brl(Number(i.tarifa))} · frete ${brl(Number(i.frete))}${Math.abs(outros) > 0.004 ? ` · outros ${brl(outros)}` : ''}`}>
                      <Dinheiro valor={descontos} />
                    </span>
                  )}
                </TD>
                <TD className="text-right">
                  {i.custo === null ? (
                    paga && !fora ? (
                      <Badge tom="alerta">sem custo</Badge>
                    ) : i.custo_unitario !== null ? (
                      <span className="tipo-dado text-suave">{brl(Number(i.custo_unitario))} un.</span>
                    ) : (
                      <span className="text-sutil">—</span>
                    )
                  ) : (
                    <>
                      <Dinheiro valor={Number(i.custo)} />
                      <p className="tipo-dado text-[11px] text-suave" title={rotuloDaOrigem(i.custo_origem) ? `Olist: ${rotuloDaOrigem(i.custo_origem)}` : undefined}>
                        {i.quantidade > 1 ? `${brl(Number(i.custo_unitario))} un.` : i.custo_origem !== 'preco_custo' ? (rotuloDaOrigem(i.custo_origem) ?? '') : ''}
                      </p>
                    </>
                  )}
                </TD>
                <TD className="text-right">
                  <Dinheiro valor={i.resultado === null ? null : Number(i.resultado)} positivoVerde className="font-semibold" />
                </TD>
              </TR>
            )
          })}
        </TBody>
      </Table>
    </>
  )
}
