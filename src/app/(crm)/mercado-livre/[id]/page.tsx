import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { ExternalLink, RefreshCw, RotateCcw } from 'lucide-react'

import { ActionButton } from '@/components/ui/action-button'
import { Alert } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { ButtonExternal } from '@/components/ui/button'
import { Card, CardHeader } from '@/components/ui/card'
import { PageHeader } from '@/components/ui/page-header'
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table'
import { recalcularCustoDaVenda, reconferirVenda } from '@/features/conferencia-ml/actions'
import { brl, type Cobranca } from '@/features/conferencia-ml/calculo'
import { ContaDaVenda } from '@/features/conferencia-ml/components/conta-da-venda'
import { Dinheiro, SeloSituacao } from '@/features/conferencia-ml/components/pecas'
import { estadoDaConferencia, obterVendaMl } from '@/features/conferencia-ml/queries'
import { linkDaVendaNoMl, motivoSemCusto, rotuloDaCobranca, rotuloDaLogistica, rotuloDaOrigem } from '@/features/conferencia-ml/rotulos'
import { Recolhivel } from '@/features/configuracoes/components/blocos'
import { formatarDataHora } from '@/lib/format'
import { mascararWhatsapp } from '@/lib/whatsapp'

export const metadata: Metadata = { title: 'Venda do Mercado Livre' }
export const maxDuration = 120

const STATUS_DO_AVISO = {
  enviado: { rotulo: 'Enviado', tom: 'sucesso' },
  pendente: { rotulo: 'Na fila', tom: 'alerta' },
  falhou: { rotulo: 'Falhou', tom: 'perigo' },
} as const

const numeroBonito = (numero: string) => mascararWhatsapp(numero.replace(/^55(?=\d{10,11}$)/, ''))

export default async function PaginaVendaMl({ params }: PageProps<'/mercado-livre/[id]'>) {
  const { id: bruto } = await params
  const id = /^\d{6,19}$/.test(bruto) ? Number(bruto) : NaN
  if (!Number.isSafeInteger(id)) notFound()
  const [dados, estado] = await Promise.all([obterVendaMl(id), estadoDaConferencia()])
  if (!dados) notFound()
  const { venda, avisos } = dados
  const itens = venda.ml_venda_itens
  const paga = venda.status === 'paga'
  const semCusto = paga ? itens.filter((i) => !i.cancelado && i.custo === null) : []
  const cobrancas = (venda.cobrancas ?? []) as unknown as Cobranca[]
  const logistica = rotuloDaLogistica(venda.logistica)

  return (
    <>
      <PageHeader
        voltar={{ href: '/mercado-livre', rotulo: 'Conferência de vendas' }}
        titulo={
          <span className="flex flex-wrap items-center gap-3">
            <span className="tipo-dado">Venda #{venda.id}</span>
            <SeloSituacao venda={venda} />
          </span>
        }
        contexto={`Mercado Livre · ${formatarDataHora(venda.vendida_em)}${venda.comprador ? ` · ${venda.comprador}` : ''}${logistica ? ` · ${logistica}` : ''}`}
        acoes={
          <>
            <ButtonExternal href={linkDaVendaNoMl(venda.id)} variante="secundario" tamanho="sm">
              <ExternalLink aria-hidden /> Abrir no Mercado Livre
            </ButtonExternal>
            {estado.conectado && (
              <ActionButton acao={reconferirVenda.bind(null, venda.id)} titulo="Lê esta venda de novo no Mercado Livre (o custo continua o mesmo)">
                <RefreshCw aria-hidden /> Reler no Mercado Livre
              </ActionButton>
            )}
          </>
        }
      />

      {venda.revisar && (
        <Alert tom="alerta" titulo="Confira esta venda à mão" className="mb-5 lg:mb-6">
          {venda.revisar}
        </Alert>
      )}
      {semCusto.length > 0 && (
        <Alert tom="alerta" titulo="Falta custo para fechar a conta" className="mb-5 lg:mb-6">
          <ul className="list-disc space-y-1 pl-4">
            {semCusto.map((i) => (
              <li key={i.id}>
                <strong>{i.titulo}</strong>: {motivoSemCusto(i)}
              </li>
            ))}
          </ul>
          <p className="mt-2">Depois de corrigir, clique em “Atualizar custos da Olist” em Avisos e ajustes (ou espere a próxima leitura, a cada 6 horas).</p>
        </Alert>
      )}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-6">
        <Card className="self-start">
          <CardHeader titulo="A conta da venda" descricao="Do que foi vendido até o que sobra depois do custo." />
          <div className="border-t border-linha">
            <ContaDaVenda venda={venda} impostoPercentual={Number(estado.config?.imposto_percentual ?? 0)} />
          </div>
          <p className="tipo-dado border-t border-linha px-4 py-3 text-[11px] text-sutil lg:px-5">
            Lida no Mercado Livre em {formatarDataHora(venda.sincronizada_em)}
            {venda.pedidos.length > 1 ? ` · carrinho com ${venda.pedidos.length} pedidos` : ''}
          </p>
        </Card>

        <div className="space-y-5 lg:space-y-6">
          <Card>
            <CardHeader
              titulo="Produtos"
              descricao={paga ? 'O frete e os ajustes são divididos entre os produtos pelo valor de cada um.' : undefined}
              acoes={
                paga && estado.conectado ? (
                  <ActionButton
                    acao={recalcularCustoDaVenda.bind(null, venda.id)}
                    variante="fantasma"
                    confirmar="Trocar o custo congelado desta venda pelo custo de hoje na Olist?"
                    titulo="Use depois de corrigir o preço de custo na Olist"
                  >
                    <RotateCcw aria-hidden /> Usar o custo de hoje
                  </ActionButton>
                ) : undefined
              }
            />
            <Table>
              <THead>
                <TR>
                  <TH>Produto</TH>
                  <TH className="text-right">Vendeu</TH>
                  <TH className="text-right">Tarifa</TH>
                  <TH className="text-right">Frete</TH>
                  <TH className="text-right">Custo</TH>
                  <TH className="text-right">Resultado</TH>
                </TR>
              </THead>
              <TBody>
                {itens.map((i) => {
                  const fora = paga && i.cancelado
                  const outros = Number(i.outros) + Number(i.imposto) + Number(i.custo_extra)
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
                      <TD className="text-right">{fora || !paga ? <span className="text-sutil">—</span> : <Dinheiro valor={Number(i.tarifa)} />}</TD>
                      <TD className="text-right">
                        {fora || !paga ? (
                          <span className="text-sutil">—</span>
                        ) : (
                          <>
                            <Dinheiro valor={Number(i.frete)} />
                            {Math.abs(outros) > 0.004 && <p className="tipo-dado text-[11px] text-suave">+ {brl(outros)} outros</p>}
                          </>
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
                              {i.quantidade > 1 ? `${brl(Number(i.custo_unitario))} un.` : (rotuloDaOrigem(i.custo_origem) ?? '')}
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
          </Card>

          {avisos.length > 0 && (
            <Card>
              <CardHeader titulo="Avisos de prejuízo" descricao="Mensagens mandadas pelo WhatsApp da loja por causa desta venda." />
              <ul className="divide-y divide-linha border-t border-linha">
                {avisos.map((a) => {
                  const s = STATUS_DO_AVISO[a.status as keyof typeof STATUS_DO_AVISO] ?? STATUS_DO_AVISO.pendente
                  return (
                    <li key={a.id} className="flex flex-wrap items-center gap-3 px-4 py-3 lg:px-5">
                      <span className="tipo-dado min-w-0 flex-1 text-[14px]">{numeroBonito(a.numero)}</span>
                      <span className="tipo-dado text-[11px] text-suave">{formatarDataHora(a.enviado_em ?? a.criado_em)}</span>
                      <span title={a.erro ?? undefined}>
                        <Badge tom={s.tom} ponto>
                          {s.rotulo}
                        </Badge>
                      </span>
                    </li>
                  )
                })}
              </ul>
            </Card>
          )}

          {cobrancas.length > 0 && (
            <Recolhivel titulo="Cobranças no Mercado Pago" descricao="O extrato de cada pagamento desta venda, como o Mercado Pago informa.">
              <ul className="divide-y divide-linha text-[14px]">
                {cobrancas.map((c, n) => (
                  <li key={n} className="flex items-baseline gap-3 py-2">
                    <span className="min-w-0 flex-1">
                      {rotuloDaCobranca(c)}
                      <span className="tipo-dado ml-2 text-[11px] text-sutil">pagamento {c.pagamento}</span>
                    </span>
                    <span className="tipo-dado whitespace-nowrap">
                      {c.credito ? '+' : '−'} {brl(c.valor)}
                    </span>
                  </li>
                ))}
              </ul>
            </Recolhivel>
          )}
        </div>
      </div>
    </>
  )
}
