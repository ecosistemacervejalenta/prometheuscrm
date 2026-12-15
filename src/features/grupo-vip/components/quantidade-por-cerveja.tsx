import { ListaMobile } from '@/components/ui/lista-mobile'
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table'
import { formatarMoeda, formatarNumero } from '@/lib/format'
import type { LinhaResumo } from '../resumo'

export function QuantidadePorCerveja({ resumo, totais }: {
  resumo: LinhaResumo[]
  totais: { pedidos: number; unidades: number }
}) {
  const valor = resumo.reduce((s, l) => s + l.total, 0)
  return (
    <>
      <ListaMobile>
        {resumo.map((linha) => (
          <li key={linha.chave} className="flex items-center gap-3 px-4 py-3">
            <div className="min-w-0 flex-1">
              <p className="truncate text-[15px] font-semibold">{linha.descricao}</p>
              <p className="tipo-dado text-[12px] text-suave">
                {linha.pedidos} pedido(s) · {formatarMoeda(linha.total)}
              </p>
            </div>
            <p className="tipo-numero shrink-0 text-[24px] leading-none">{formatarNumero(linha.quantidade)}</p>
          </li>
        ))}
        <li className="flex items-center gap-3 bg-papel px-4 py-3">
          <p className="flex-1 font-semibold">Total</p>
          <p className="tipo-dado text-[13px] text-suave">{formatarMoeda(valor)}</p>
          <p className="tipo-numero text-[24px] leading-none">{formatarNumero(totais.unidades)}</p>
        </li>
      </ListaMobile>
      <Table somenteDesktop>
        <THead>
          <TR>
            <TH>Cerveja / modelo</TH>
            <TH className="text-right">Quantidade</TH>
            <TH className="text-right">Pedidos</TH>
            <TH className="text-right">Total</TH>
          </TR>
        </THead>
        <TBody>
          {resumo.map((linha) => (
            <TR key={linha.chave}>
              <TD className="font-semibold">{linha.descricao}</TD>
              <TD className="tipo-numero text-right text-lg">{formatarNumero(linha.quantidade)}</TD>
              <TD className="tipo-dado text-right text-suave">{linha.pedidos}</TD>
              <TD className="tipo-dado text-right">{formatarMoeda(linha.total)}</TD>
            </TR>
          ))}
          <TR className="bg-papel print:bg-transparent">
            <TD className="font-semibold">Total</TD>
            <TD className="tipo-numero text-right text-lg">{formatarNumero(totais.unidades)}</TD>
            <TD className="tipo-dado text-right">{totais.pedidos}</TD>
            <TD className="tipo-dado text-right font-semibold">
              {formatarMoeda(valor)}
            </TD>
          </TR>
        </TBody>
      </Table>
    </>
  )
}
