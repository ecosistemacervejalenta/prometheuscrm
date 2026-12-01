import Link from 'next/link'
import { ShoppingBag } from 'lucide-react'

import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table'
import { formatarDataHora, formatarHaQuanto, formatarMoeda, plural } from '@/lib/format'
import type { Tom } from '@/lib/rotulos'

import { JANELA_CONVERSAO_DIAS, PRAZO_CONFIRMAR_ENTREGA_H, ROTULO_ORIGEM_VENDA, type OrigemDaVenda, type VendaDaCampanha } from '../conversao'
import { percentualSobre } from '../rotulos'
import { vendasDaCampanhaEmail } from '../vendas'

const TOM_ORIGEM: Record<OrigemDaVenda, Tom> = { link: 'sucesso', clicou: 'volt', abriu: 'neutro', recebeu: 'neutro' }

const CABECALHO = 'Vendas da campanha'

function Numero({ rotulo, valor, detalhe }: { rotulo: string; valor: string; detalhe: string }) {
  return (
    <div className="min-w-0">
      <dt className="tipo-rotulo text-suave">{rotulo}</dt>
      <dd className="tipo-numero mt-0.5 truncate text-[24px] leading-8">{valor}</dd>
      <dd className="text-[13px] text-suave">{detalhe}</dd>
    </div>
  )
}

function Itens({ venda, confirmarAte }: { venda: VendaDaCampanha; confirmarAte: string }) {
  if (venda.itens.length === 0 && venda.cupons.length === 0 && venda.entregue) return null
  return (
    <span className="mt-0.5 block text-[12px] leading-5 text-suave">
      {venda.itens.map((i, n) => (
        <span key={n}>
          {n > 0 && ' · '}
          {i.quantidade}x {i.titulo}
          {i.doEmail && <span className="ml-1 rounded bg-sucesso-50 px-1 text-[11px] font-semibold text-sucesso">do e-mail</span>}
        </span>
      ))}
      {venda.cupons.length > 0 && (
        <span className="block">
          Cupom <span className="tipo-dado font-semibold text-ink">{venda.cupons.join(', ').toUpperCase()}</span>
        </span>
      )}
      {!venda.entregue && (
        <span className="block text-alerta">
          O Resend ainda não confirmou a entrega do e-mail. Se não confirmar até {formatarDataHora(confirmarAte)}, o pedido sai da conta.
        </span>
      )}
    </span>
  )
}

/** Enquanto a Shopify responde (a página aparece antes). */
export function EsqueletoVendasDaCampanha() {
  return (
    <Card>
      <CardHeader titulo={CABECALHO} />
      <CardContent>
        <p className="flex items-center gap-2 text-[13px] text-suave" aria-live="polite">
          <ShoppingBag className="size-4 animate-pulse" aria-hidden /> Procurando os pedidos de quem recebeu…
        </p>
      </CardContent>
    </Card>
  )
}

/**
 * Quem recebeu a campanha e comprou na loja em até 7 dias: valor, o que levou e quanto o e-mail
 * pesou na compra (pelo link, clicou, abriu, só recebeu). Calculado na hora (vendas.ts).
 */
export async function VendasDaCampanha({ campanha, entregues }: { campanha: Parameters<typeof vendasDaCampanhaEmail>[0]; entregues: number }) {
  let dados: Awaited<ReturnType<typeof vendasDaCampanhaEmail>>
  try {
    dados = await vendasDaCampanhaEmail(campanha)
  } catch (e) {
    console.error('[email] vendas da campanha', e)
    return (
      <Card>
        <CardHeader titulo={CABECALHO} />
        <CardContent>
          <p className="text-[13px] font-medium text-perigo">Não foi possível ler as vendas agora. Recarregue a página em instantes.</p>
        </CardContent>
      </Card>
    )
  }
  if (!dados) return null

  const { resumo, vendas, janela } = dados
  const periodo = janela.aberta
    ? `Contando até ${formatarDataHora(janela.ate)}.`
    : `Contou de ${formatarDataHora(janela.de)} a ${formatarDataHora(janela.ate)}.`

  return (
    <Card>
      <CardHeader
        titulo={CABECALHO}
        descricao={`Pedidos na loja de quem recebeu o e-mail, em até ${JANELA_CONVERSAO_DIAS} dias depois da entrega. ${periodo}`}
      />
      <CardContent className="space-y-4">
        <dl className="grid gap-4 rounded-xl bg-papel p-4 sm:grid-cols-3">
          <Numero
            rotulo="Vendas"
            valor={formatarMoeda(resumo.receita)}
            detalhe={`${plural(resumo.pedidos, 'pedido')} · ${plural(resumo.compradores, 'cliente')}`}
          />
          {dados.peloLink.ok ? (
            <Numero
              rotulo="Pelo link do e-mail"
              valor={formatarMoeda(resumo.receitaPeloLink)}
              detalhe={resumo.pedidosPeloLink ? `${plural(resumo.pedidosPeloLink, 'pedido')} com a campanha na Shopify` : 'nenhum pedido com a campanha na Shopify'}
            />
          ) : (
            <Numero rotulo="Pelo link do e-mail" valor="—" detalhe="não deu para medir (veja abaixo)" />
          )}
          <Numero
            rotulo="Conversão"
            valor={percentualSobre(resumo.compradoresEntregues, entregues)}
            detalhe={`${plural(resumo.compradoresEntregues, 'cliente')} de ${plural(entregues, 'entregue')} ${resumo.compradoresEntregues === 1 ? 'comprou' : 'compraram'}`}
          />
        </dl>

        {vendas.length === 0 ? (
          <p className="text-[13px] text-suave">
            {janela.aberta ? 'Ninguém que recebeu comprou ainda.' : `Ninguém que recebeu comprou nos ${JANELA_CONVERSAO_DIAS} dias depois da entrega.`}
          </p>
        ) : (
          <Table className="rounded-xl border border-linha">
            <THead>
              <TR>
                <TH>Cliente e o que levou</TH>
                <TH>Pedido</TH>
                <TH>Origem</TH>
                <TH className="text-right">Valor</TH>
              </TR>
            </THead>
            <TBody>
              {vendas.map((v) => (
                <TR key={v.pedidoId}>
                  <TD className="min-w-[220px]">
                    <Link href={`/clientes/${v.clienteId}`} className="text-[14px] font-semibold hover:text-volt-700">
                      {v.cliente ?? 'Cliente'}
                    </Link>
                    <Itens venda={v} confirmarAte={dados.confirmarEntregaAte} />
                  </TD>
                  <TD className="text-[13px] whitespace-nowrap">
                    <span className="tipo-dado font-medium">{v.numero ?? `Pedido ${v.pedidoId}`}</span>
                    <span className="block text-[12px] text-suave">{formatarDataHora(v.compradoEm)}</span>
                  </TD>
                  <TD>
                    <Badge tom={TOM_ORIGEM[v.origem]}>{ROTULO_ORIGEM_VENDA[v.origem]}</Badge>
                  </TD>
                  <TD className="tipo-dado text-right text-[14px] font-semibold whitespace-nowrap">{formatarMoeda(v.valor)}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}

        {dados.semEntrega.vendas.length > 0 && (
          <details className="rounded-lg border border-linha px-3 py-2 text-[13px] text-suave">
            <summary className="cursor-pointer font-medium hover:text-ink">
              Fora da conta: {plural(dados.semEntrega.vendas.length, 'pedido')} ({formatarMoeda(dados.semEntrega.receita)}) de quem não teve a
              entrega confirmada
            </summary>
            <p className="mt-2">
              O Resend não confirmou a entrega do e-mail a estes clientes em {PRAZO_CONFIRMAR_ENTREGA_H} h — provavelmente não receberam. Por
              isso estes pedidos não entram nas vendas nem na conversão.
            </p>
            <ul className="mt-2 space-y-1">
              {dados.semEntrega.vendas.map((v) => (
                <li key={v.pedidoId} className="flex flex-wrap justify-between gap-x-3">
                  <span>
                    <Link href={`/clientes/${v.clienteId}`} className="font-medium text-ink hover:text-volt-700">
                      {v.cliente ?? 'Cliente'}
                    </Link>{' '}
                    · <span className="tipo-dado">{v.numero ?? `Pedido ${v.pedidoId}`}</span> · {formatarDataHora(v.compradoEm)}
                  </span>
                  <span className="tipo-dado font-medium text-ink">{formatarMoeda(v.valor)}</span>
                </li>
              ))}
            </ul>
          </details>
        )}

        {!dados.peloLink.ok && (
          <p className="rounded-lg bg-alerta-50 px-3 py-2 text-[13px] font-medium text-alerta">
            {dados.peloLink.motivo} A origem de cada pedido usa só cliques e aberturas.
          </p>
        )}

        <details className="text-[13px] text-suave">
          <summary className="cursor-pointer font-medium hover:text-ink">Como cada venda é contada</summary>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            <li>
              <strong className="text-ink">Pelo link do e-mail:</strong> a Shopify guardou a campanha no pedido — o cliente chegou à loja
              clicando no e-mail. É a venda que dá para creditar ao e-mail com certeza.
            </li>
            <li>
              <strong className="text-ink">Clicou antes:</strong> clicou no e-mail e comprou depois, mas voltou à loja por outro caminho.
            </li>
            <li>
              <strong className="text-ink">Abriu antes:</strong> só abriu. Abertura engana (o Apple Mail “abre” sozinho), então pode ter
              comprado de qualquer jeito.
            </li>
            <li>
              <strong className="text-ink">Só recebeu:</strong> comprou sem abrir nem clicar.
            </li>
            <li>
              Quem teve o e-mail devolvido não entra. Quem comprou com outro cadastro ou outro e-mail, ou recebeu o e-mail encaminhado,
              também não.
            </li>
            <li>
              Sem a entrega confirmada pelo Resend em {PRAZO_CONFIRMAR_ENTREGA_H} h, o pedido sai da conta (aparece à parte, recolhido).
            </li>
            <li>Conversão = clientes com a entrega confirmada que compraram ÷ e-mails entregues.</li>
            <li>
              Os pedidos chegam da Shopify a cada 30 minutos
              {dados.pedidosLidosEm ? ` (última leitura ${formatarHaQuanto(dados.pedidosLidosEm)})` : ''}.
            </li>
          </ul>
        </details>
      </CardContent>
    </Card>
  )
}
