import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { CircleCheck, Loader, Truck, Undo2 } from 'lucide-react'

import { Alert } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { ButtonLink } from '@/components/ui/button'
import { Card, CardHeader } from '@/components/ui/card'
import { PageHeader } from '@/components/ui/page-header'
import { nomeDoCanal, pedidoTexto, produtosDoEstoque, situacaoDoCancelamento } from '@/features/lotes/cancelamentos-texto'
import { FormularioCancelamento } from '@/features/lotes/components/formulario-cancelamento'
import { obterCancelamento, type DetalheDoCancelamento } from '@/features/lotes/queries-cancelamentos'
import { formatarData, formatarDataHora, formatarMoeda, formatarNumero } from '@/lib/format'
import type { Tom } from '@/lib/rotulos'

export const metadata: Metadata = { title: 'Pedido cancelado' }

const un = (n: number) => `${formatarNumero(n)} un.`

const ENTREGA: Record<NonNullable<DetalheDoCancelamento['aviso']>['entrega'], { rotulo: string; tom: Tom }> = {
  aguardando: { rotulo: 'Aguardando envio', tom: 'neutro' },
  na_fila: { rotulo: 'Na fila para o n8n', tom: 'neutro' },
  tentando: { rotulo: 'n8n não respondeu · tentando de novo', tom: 'alerta' },
  entregue: { rotulo: 'Entregue ao grupo', tom: 'sucesso' },
  falhou: { rotulo: 'Falhou', tom: 'perigo' },
  sem_webhook: { rotulo: 'Sem webhook do n8n', tom: 'perigo' },
}

function Itens({ caso }: { caso: DetalheDoCancelamento }) {
  if (caso.itens === null) return <p className="text-[13px] text-suave">Lendo os itens na Olist… (em até 5 min)</p>
  if (caso.itens.length === 0) return <p className="text-[13px] text-suave">A Olist não informou os itens deste pedido.</p>
  return (
    <ul className="space-y-1.5 text-[14px] leading-5">
      {caso.itens.map((i, n) => (
        <li key={n}>
          <span className="tipo-dado">{formatarNumero(i.quantidade)}×</span> {i.nome}
          {i.sku && <span className="tipo-dado text-[12px] text-sutil"> · SKU {i.sku}</span>}
          {i.componentes?.length ? (
            <ul className="mt-0.5 pl-5 text-[13px] text-suave">
              {i.componentes.map((c) => (
                <li key={c.olist_id}>
                  {un(c.quantidade)} de {c.nome ?? `produto ${c.olist_id}`}
                </li>
              ))}
            </ul>
          ) : null}
        </li>
      ))}
    </ul>
  )
}

/** Depois da decisão: o que aconteceu, quem decidiu e quando. */
function Resultado({ caso }: { caso: DetalheDoCancelamento }) {
  if (caso.status === 'devolvido') {
    const nomes = new Map(produtosDoEstoque(caso.itens ?? []).map((p) => [p.olist_id, p.nome]))
    return (
      <div className="space-y-3 px-4 pb-4 lg:px-5">
        <p className="flex items-start gap-2 text-[14px] leading-5">
          <CircleCheck className="mt-0.5 size-4 shrink-0 text-sucesso" aria-hidden />
          <span>
            <strong>Voltou ao estoque</strong> em {formatarDataHora(caso.devolvido_em)}, aprovado por {caso.pessoas.devolucao ?? 'equipe'}
            {caso.em_transito_desde ? ' (estava em trânsito)' : ''}.
          </span>
        </p>
        {caso.destinos.length > 0 && (
          <ul className="space-y-1 pl-6 text-[13px] text-suave">
            {caso.destinos.map((d) => (
              <li key={d.olist_id}>
                {un(d.quantidade)} de {d.nome} → {d.lote ? `lote ${d.lote}${d.validade ? ` (validade ${formatarData(d.validade)})` : ''}` : 'sem lote'}
              </li>
            ))}
          </ul>
        )}
        {caso.estoques.length > 0 && (
          <p className="pl-6 text-[12px] text-sutil">
            Na Olist:{' '}
            {caso.estoques
              .map((e) => `${nomes.get(e.olist_id) ?? `produto ${e.olist_id}`} ${e.antes === null ? '—' : formatarNumero(e.antes)} → ${e.depois === null ? '—' : un(e.depois)}`)
              .join('; ')}
          </p>
        )}
      </div>
    )
  }
  if (caso.status === 'sem_devolucao') {
    return (
      <div className="space-y-2 px-4 pb-4 text-[14px] leading-5 lg:px-5">
        <p>
          <strong>Não volta ao estoque</strong> — decidido por {caso.pessoas.semDevolucao ?? 'equipe'} em {formatarDataHora(caso.resolvido_em)}.
        </p>
        {caso.sem_devolucao_motivo && <p className="whitespace-pre-line text-ink/80">{caso.sem_devolucao_motivo}</p>}
        <p className="text-[13px] text-suave">O estoque na Olist ficou como estava.</p>
      </div>
    )
  }
  return (
    <p className="px-4 pb-4 text-[14px] leading-5 lg:px-5">
      O pedido voltou a valer na Olist ({formatarDataHora(caso.resolvido_em)}): o estoque continua baixado por ele, e não há nada a fazer.
    </p>
  )
}

/** Aberta pelo botão "Aprovar retorno" da mensagem no grupo. */
export default async function PaginaCancelamento({ params }: PageProps<'/lotes/cancelamentos/[id]'>) {
  const { id } = await params
  const caso = await obterCancelamento(id)
  if (!caso) notFound()

  const situacao = situacaoDoCancelamento(caso.status)
  const aberto = caso.status === 'pendente' || caso.status === 'em_transito' || caso.status === 'conferir'

  return (
    <>
      <PageHeader
        titulo={pedidoTexto(caso)}
        contexto="Pedido cancelado na Olist"
        voltar={{ href: '/lotes/cancelamentos', rotulo: 'Pedidos cancelados' }}
        acoes={
          <ButtonLink href="/lotes/cancelamentos" tamanho="md">
            Ver todos
          </ButtonLink>
        }
      />

      {caso.teste && (
        <Alert tom="info" titulo="Pedido de teste" className="mb-4 lg:mb-6">
          Este caso foi aberto para testar o fluxo: as mensagens no grupo saem marcadas como teste.
        </Alert>
      )}

      <div className="grid items-start gap-4 lg:grid-cols-[360px_minmax(0,1fr)] lg:gap-6">
        <Card className="p-4 lg:p-5">
          <dl className="space-y-3">
            <div>
              <dt className="tipo-rotulo text-suave">Situação</dt>
              <dd className="mt-1">
                <Badge tom={situacao.tom} ponto>
                  {situacao.rotulo}
                </Badge>
              </dd>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <dt className="tipo-rotulo text-suave">Canal</dt>
                <dd className="mt-1 text-[14px]">{nomeDoCanal(caso)}</dd>
              </div>
              <div>
                <dt className="tipo-rotulo text-suave">Pedido na Olist</dt>
                <dd className="tipo-dado mt-1 text-[14px]">{caso.numero ?? '—'}</dd>
              </div>
              <div>
                <dt className="tipo-rotulo text-suave">Nº no canal</dt>
                <dd className="tipo-dado mt-1 text-[14px] break-all">{caso.numero_ecommerce ?? '—'}</dd>
              </div>
              <div>
                <dt className="tipo-rotulo text-suave">Valor</dt>
                <dd className="tipo-dado mt-1 text-[14px]">{caso.valor === null ? '—' : formatarMoeda(caso.valor)}</dd>
              </div>
              <div>
                <dt className="tipo-rotulo text-suave">Data do pedido</dt>
                <dd className="tipo-dado mt-1 text-[14px]">{caso.data_pedido ? formatarData(caso.data_pedido) : '—'}</dd>
              </div>
              <div>
                <dt className="tipo-rotulo text-suave">Cancelamento visto</dt>
                <dd className="tipo-dado mt-1 text-[14px]">{formatarDataHora(caso.detectado_em)}</dd>
              </div>
            </div>
            <div className="border-t border-linha pt-3">
              <dt className="tipo-rotulo text-suave">Itens</dt>
              <dd className="mt-1.5">
                <Itens caso={caso} />
              </dd>
            </div>
            {caso.aviso && (
              <div className="border-t border-linha pt-3">
                <dt className="tipo-rotulo text-suave">Aviso no grupo</dt>
                <dd className="mt-1" title={caso.aviso.erro ?? undefined}>
                  <Badge tom={ENTREGA[caso.aviso.entrega].tom} ponto>
                    {ENTREGA[caso.aviso.entrega].rotulo}
                  </Badge>
                </dd>
              </div>
            )}
          </dl>
        </Card>

        <Card>
          <CardHeader
            titulo={aberto ? 'Onde está o produto?' : 'Decisão'}
            descricao={aberto ? 'O estoque deste pedido saiu na Olist e não volta sozinho. Nada muda até alguém decidir.' : undefined}
          />
          {caso.status === 'em_transito' && (
            <p className="mx-4 mb-4 flex items-start gap-2 rounded-xl bg-shopify-50 px-3 py-2.5 text-[13px] text-shopify-700 lg:mx-5">
              <Truck className="mt-0.5 size-4 shrink-0" aria-hidden />
              Em trânsito desde {formatarDataHora(caso.em_transito_desde)}, marcado por {caso.pessoas.emTransito ?? 'equipe'}. O estoque volta quando alguém confirmar que chegou.
            </p>
          )}
          {caso.erro && aberto && (
            <Alert tom={caso.status === 'conferir' ? 'erro' : 'alerta'} titulo={caso.status === 'conferir' ? 'A devolução não foi confirmada' : 'A última tentativa não deu certo'} className="mx-4 mb-4 lg:mx-5">
              {caso.erro}
            </Alert>
          )}
          {aberto ? (
            <div className="px-4 pb-4 lg:px-5">
              <FormularioCancelamento id={caso.id} status={caso.status} pedido={pedidoTexto(caso)} cervejas={caso.cervejas} />
            </div>
          ) : caso.status === 'devolvendo' ? (
            <p className="flex items-center gap-2 px-4 pb-4 text-[14px] lg:px-5">
              <Loader className="size-4 animate-spin text-suave" aria-hidden />
              Devolvendo o estoque na Olist agora… recarregue a página em instantes.
            </p>
          ) : (
            <Resultado caso={caso} />
          )}
          {!aberto && caso.status !== 'devolvendo' && caso.destinos.length === 0 && caso.status === 'devolvido' && (
            <p className="flex items-center gap-2 px-4 pb-4 text-[13px] text-suave lg:px-5">
              <Undo2 className="size-4" aria-hidden /> Nenhum item deste pedido está no controle de lotes: só o estoque da Olist voltou.
            </p>
          )}
        </Card>
      </div>
    </>
  )
}
