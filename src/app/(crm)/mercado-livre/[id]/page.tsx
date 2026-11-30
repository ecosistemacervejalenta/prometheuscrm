import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { ExternalLink, RefreshCw, RotateCcw } from 'lucide-react'

import { ActionButton } from '@/components/ui/action-button'
import { Alert } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { ButtonExternal } from '@/components/ui/button'
import { Card, CardHeader } from '@/components/ui/card'
import { PageHeader } from '@/components/ui/page-header'
import { recalcularCustoDaVenda, reconferirVenda } from '@/features/conferencia-ml/actions'
import { brl, type Cobranca } from '@/features/conferencia-ml/calculo'
import { ContaDaVenda, ExplicarCadaLinha } from '@/features/conferencia-ml/components/conta-da-venda'
import { SeloSituacao } from '@/features/conferencia-ml/components/pecas'
import { ProdutosDaVenda } from '@/features/conferencia-ml/components/produtos-da-venda'
import { estadoDaConferencia, obterVendaMl } from '@/features/conferencia-ml/queries'
import { linkDaVendaNoMl, motivoSemCusto, rotuloDaCobranca, rotuloDaLogistica } from '@/features/conferencia-ml/rotulos'
import { Recolhivel } from '@/features/configuracoes/components/blocos'
import { formatarDataHora, formatarHaQuanto, plural } from '@/lib/format'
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
  // O nome da venda é o produto (o de maior valor); o número fica na linha de contexto.
  const ativos = itens.filter((i) => !i.cancelado)
  const [principal, ...outros] = [...(paga && ativos.length ? ativos : itens)].sort((a, b) => Number(b.valor) - Number(a.valor))

  return (
    <>
      <PageHeader
        voltar={{ href: '/mercado-livre', rotulo: 'Conferência de vendas' }}
        titulo={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <span className="tipo-h2">
              {principal ? `${principal.quantidade > 1 ? `${principal.quantidade}x ` : ''}${principal.titulo}` : `Venda #${venda.id}`}
              {outros.length > 0 && <span className="text-suave"> + {plural(outros.length, 'produto')}</span>}
            </span>
            <SeloSituacao venda={venda} />
          </span>
        }
        contexto={`Venda #${venda.id} · ${formatarDataHora(venda.vendida_em)}${venda.comprador ? ` · ${venda.comprador}` : ''}${logistica ? ` · ${logistica}` : ''}`}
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

      {/* grid-cols-1: sem ele, no celular a tabela de produtos alarga a página inteira. */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-6">
        <div className="group/conta self-start">
          <Card>
            <CardHeader titulo="A conta da venda" descricao="Do que foi vendido até o que sobra depois do custo." />
            <div className="border-t border-linha">
              <ContaDaVenda venda={venda} impostoPercentual={Number(estado.config?.imposto_percentual ?? 0)} />
            </div>
          </Card>
          <div className="mt-1.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 pl-1">
            <p className="tipo-dado text-[11px] text-sutil">
              Lida no Mercado Livre {formatarHaQuanto(venda.sincronizada_em)}
              {venda.pedidos.length > 1 ? ` · carrinho com ${venda.pedidos.length} pedidos` : ''}
            </p>
            {paga && <ExplicarCadaLinha />}
          </div>
        </div>

        <div className="space-y-5 lg:space-y-6">
          <Card>
            <CardHeader
              titulo="Produtos"
              descricao={paga && itens.length > 1 ? 'O frete e os ajustes são divididos entre os produtos pelo valor de cada um.' : undefined}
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
            <ProdutosDaVenda itens={itens} paga={paga} />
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
