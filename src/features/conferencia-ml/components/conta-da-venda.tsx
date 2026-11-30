import type { ReactNode } from 'react'

import { formatarData } from '@/lib/format'
import { cn } from '@/lib/utils'

import { brl, LOGISTICA_FLEX } from '../calculo'
import type { VendaMlComItens } from '../queries'
import { rotuloDaLogistica } from '../rotulos'
import { margemEmTexto } from './pecas'

function Linha({ sinal, rotulo, valor, dica, forte = false, cor }: { sinal?: '+' | '−' | '='; rotulo: ReactNode; valor: string; dica?: ReactNode; forte?: boolean; cor?: 'perigo' | 'sucesso' }) {
  return (
    <div className={cn('flex items-start gap-3 px-4 py-2.5 lg:px-5', forte && 'bg-papel/70')}>
      <span className="tipo-dado w-3 shrink-0 text-center text-suave" aria-hidden>
        {sinal ?? ''}
      </span>
      <div className="min-w-0 flex-1">
        <p className={cn('text-[14px] leading-5', forte && 'font-semibold')}>{rotulo}</p>
        {dica && <p className="mt-0.5 text-[12px] leading-4 text-suave">{dica}</p>}
      </div>
      <p className={cn('tipo-dado text-[14px] whitespace-nowrap', forte && 'text-[15px] font-semibold', cor === 'perigo' && 'text-perigo', cor === 'sucesso' && 'text-sucesso')}>{valor}</p>
    </div>
  )
}

/** A conta da venda, linha a linha: do que o comprador pagou até o que sobra depois do custo. */
export function ContaDaVenda({ venda, impostoPercentual }: { venda: VendaMlComItens; impostoPercentual: number }) {
  const n = (v: number | string | null) => Number(v ?? 0)
  const freteComprador = n(venda.frete_comprador)
  const freteTotal = n(venda.frete_total)
  const outros = n(venda.outros_ajustes)
  const logistica = rotuloDaLogistica(venda.logistica)
  const resultado = venda.resultado === null ? null : n(venda.resultado)
  const acrescimo = n(venda.pago_comprador) - n(venda.valor_produtos) - freteComprador
  const postado = ['shipped', 'delivered', 'not_delivered'].includes(venda.envio_status ?? '')

  if (venda.status !== 'paga') {
    const custo = -n(venda.liquido)
    return (
      <div className="divide-y divide-linha">
        <Linha rotulo="Produtos pedidos" valor={brl(n(venda.valor_produtos))} />
        {venda.status === 'cancelada' && n(venda.tarifas) > 0.004 && <Linha sinal="−" rotulo="Tarifas que o Mercado Livre não estornou" valor={brl(n(venda.tarifas))} />}
        {venda.status === 'cancelada' && freteTotal > 0.004 && <Linha sinal="−" rotulo="Frete que o Mercado Livre não estornou" valor={brl(freteTotal)} />}
        <Linha
          sinal="="
          forte
          rotulo={venda.status === 'cancelada' ? 'Venda cancelada' : 'Aguardando o pagamento do comprador'}
          valor={venda.status === 'cancelada' && custo > 0.004 ? brl(-custo) : '—'}
          cor={custo > 0.004 ? 'perigo' : undefined}
          dica={
            venda.status === 'cancelada'
              ? custo > 0.004
                ? 'O cancelamento deixou este custo com a loja. A venda segue em conferência: o estorno pode chegar depois.'
                : 'O dinheiro voltou para o comprador e as tarifas foram estornadas. Não entra no resultado.'
              : 'A conta é feita quando o pagamento for aprovado.'
          }
        />
      </div>
    )
  }

  return (
    <div className="divide-y divide-linha">
      <Linha
        rotulo="Produtos vendidos"
        valor={brl(n(venda.valor_produtos))}
        dica={acrescimo > 0.004 ? `O comprador pagou ${brl(n(venda.pago_comprador))}: o acréscimo de ${brl(acrescimo)} é do parcelamento e fica com o Mercado Pago.` : undefined}
      />
      {freteComprador > 0.004 && (
        <Linha sinal="+" rotulo="Frete pago pelo comprador" valor={brl(freteComprador)} dica="Entra para a loja e é repassado ao Mercado Livre junto com o frete (linha abaixo)." />
      )}
      <Linha sinal="−" rotulo="Tarifas do Mercado Livre" valor={brl(n(venda.tarifas))} dica="Tarifa de venda, custo por cobrar no Mercado Pago e taxa de recebimento." />
      {(freteTotal > 0.004 || venda.logistica === LOGISTICA_FLEX) && (
        <Linha
          sinal="−"
          rotulo={`Frete${logistica ? ` (${logistica})` : ''}`}
          valor={brl(freteTotal)}
          dica={
            freteTotal < 0.005
              ? 'Entrega Flex: o Mercado Livre não cobra frete, a entrega é por conta da loja.'
              : `${freteComprador > 0.004 ? `${brl(n(venda.frete_loja))} da loja + ${brl(freteComprador)} do comprador. ` : ''}${
                  venda.frete_descontado
                    ? 'Já descontado do pagamento pelo Mercado Livre.'
                    : postado
                      ? 'O Mercado Livre debita este frete da conta à parte: ele não aparece dentro do pagamento da venda.'
                      : 'Ainda não descontado: o Mercado Livre cobra depois da postagem. A conta já considera.'
                }`
          }
        />
      )}
      {Math.abs(outros) > 0.004 && (
        <Linha
          sinal={outros > 0 ? '−' : '+'}
          rotulo="Outros ajustes do Mercado Livre"
          valor={brl(Math.abs(outros))}
          dica="Diferença entre a conta acima e o que o Mercado Pago informa (imposto retido, reembolso parcial, bônus)."
        />
      )}
      <Linha
        sinal="="
        forte
        rotulo="Mercado Livre paga"
        valor={brl(n(venda.liquido))}
        dica={
          (venda.valores_finais
            ? `Valor final${venda.liberacao_em ? `, liberado em ${formatarData(venda.liberacao_em)}` : ''}.`
            : `Dinheiro a liberar${venda.liberacao_em ? ` em ${formatarData(venda.liberacao_em)}` : ''}.`) +
          (venda.frete_descontado || freteTotal < 0.005 ? '' : ` O Mercado Pago credita ${brl(n(venda.liquido_ml))} por esta venda; o frete sai à parte.`)
        }
      />
      <Linha
        sinal="−"
        rotulo="Custo dos produtos (Olist)"
        valor={venda.custo_produtos === null ? '—' : brl(n(venda.custo_produtos))}
        dica={venda.itens_sem_custo > 0 ? `Falta o custo de ${venda.itens_sem_custo} produto(s): veja abaixo o que corrigir.` : 'Custo congelado quando a venda foi conferida.'}
      />
      {n(venda.imposto) > 0.004 && <Linha sinal="−" rotulo={`Imposto${impostoPercentual ? ` (${impostoPercentual.toLocaleString('pt-BR')}% dos produtos)` : ''}`} valor={brl(n(venda.imposto))} />}
      {n(venda.custo_extra) > 0.004 && <Linha sinal="−" rotulo="Custo extra da venda" valor={brl(n(venda.custo_extra))} dica="Embalagem e, no Flex, a entrega (definidos em Avisos e ajustes)." />}
      <Linha
        sinal="="
        forte
        rotulo="Resultado da venda"
        valor={resultado === null ? '—' : brl(resultado)}
        cor={resultado === null ? undefined : resultado < -0.004 ? 'perigo' : 'sucesso'}
        dica={
          resultado === null
            ? 'Não dá para fechar a conta sem o custo de todos os produtos.'
            : `${margemEmTexto(venda.margem) ?? ''} do valor dos produtos${resultado < -0.004 ? ' — esta venda deu prejuízo.' : '.'}`
        }
      />
    </div>
  )
}
