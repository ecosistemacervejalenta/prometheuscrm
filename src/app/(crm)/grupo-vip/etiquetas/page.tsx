import type { Metadata } from 'next'
import Link from 'next/link'
import { Printer, Tag } from 'lucide-react'

import { Alert } from '@/components/ui/alert'
import { EmptyState } from '@/components/ui/empty-state'
import { PrintButton } from '@/components/ui/print-button'
import { obterConfiguracoes } from '@/features/configuracoes/queries'
import { EstiloDaFolha, EtiquetaEnvio, FORMATOS_ETIQUETA, type FormatoEtiqueta } from '@/features/grupo-vip/components/etiqueta-envio'
import { etapaDoPedido, filtrosVip, linkEtiquetas, linkVip } from '@/features/grupo-vip/filtros'
import { faltaNoEndereco } from '@/features/notas/olist-corpo'
import { LIMITE_ETIQUETAS, pedidosComItens, pedidosParaEtiqueta } from '@/features/pedidos/queries'
import { inicioDoDia, somarDias } from '@/lib/datas'
import { formatarNumero, numeroPedido } from '@/lib/format'
import { cn, param } from '@/lib/utils'

export const metadata: Metadata = { title: 'Etiquetas de envio' }

/**
 * Etiquetas de envio do Grupo VIP: "Sua caixa chegou!", cliente e endereço completo.
 * Um pedido (`?pedido=`) ou todos os do filtro da tela do Grupo VIP. Sai em 10×15 cm (impressora
 * de etiqueta) ou 4 por folha A4; imprime ou salva em PDF pelo navegador.
 */
export default async function PaginaEtiquetas({ searchParams }: PageProps<'/grupo-vip/etiquetas'>) {
  const busca = await searchParams
  const pedidoId = param(busca.pedido)
  const formato: FormatoEtiqueta = param(busca.formato) === 'a4' ? 'a4' : '10x15'
  const filtros = filtrosVip(busca)

  let ids: string[]
  if (pedidoId) {
    ids = [pedidoId]
  } else {
    const doFiltro = await pedidosComItens({
      canal: 'grupo_vip',
      preVendaId: filtros.pre_venda,
      inicio: filtros.de ? inicioDoDia(filtros.de) : undefined,
      fim: filtros.ate ? inicioDoDia(somarDias(filtros.ate, 1)) : undefined,
      pagamento: filtros.pagamento,
      frete: filtros.frete,
      caixaAberta: !!filtros.caixa,
    })
    ids = (filtros.etapa ? doFiltro.filter((p) => etapaDoPedido(p) === filtros.etapa) : doFiltro).map((p) => p.id)
  }

  const [pedidos, config] = await Promise.all([pedidosParaEtiqueta(ids), obterConfiguracoes()])
  const remetente = {
    nome: config.nome_loja || 'Prometheus',
    whatsapp: config.whatsapp_loja,
  }
  const comPendencia = pedidos.filter((p) => faltaNoEndereco(p.endereco).length > 0 || p.caixaAberta).length
  const porFolha = FORMATOS_ETIQUETA[formato].porFolha
  const folhas = Array.from({ length: Math.ceil(pedidos.length / porFolha) }, (_, i) => pedidos.slice(i * porFolha, (i + 1) * porFolha))
  const voltar = pedidoId
    ? {
        href: `/pedidos/${pedidoId}`,
        rotulo: pedidos[0] ? `Pedido ${numeroPedido(pedidos[0].numero)}` : 'Pedido',
      }
    : { href: linkVip(filtros), rotulo: 'Grupo VIP' }

  return (
    <>
      <EstiloDaFolha formato={formato} />

      <header className="mb-6 flex flex-wrap items-end justify-between gap-4 print:hidden">
        <div>
          <Link href={voltar.href} className="text-sm font-medium text-volt-700 hover:text-ink">
            ‹ {voltar.rotulo}
          </Link>
          <h1 className="tipo-h2 sm:tipo-h1">{pedidos.length === 1 ? 'Etiqueta de envio' : 'Etiquetas de envio'}</h1>
          <p className="tipo-dado text-[13px] text-suave">
            {formatarNumero(pedidos.length)} etiqueta(s)
            {!pedidoId && ' · pedidos do filtro do Grupo VIP, sem os cancelados'}
          </p>
          {ids.length > LIMITE_ETIQUETAS && (
            <p className="mt-1 text-[13px] font-medium text-alerta">
              O filtro tem {formatarNumero(ids.length)} pedidos: aqui estão os {LIMITE_ETIQUETAS} primeiros. Filtre mais para ver o resto.
            </p>
          )}
        </div>
        <div className="flex w-full flex-wrap items-center gap-2 *:grow sm:w-auto sm:*:grow-0">
          <nav aria-label="Tamanho da etiqueta" className="flex rounded-xl bg-ink/[0.06] p-1">
            {(Object.keys(FORMATOS_ETIQUETA) as FormatoEtiqueta[]).map((f) => (
              <Link
                key={f}
                href={linkEtiquetas({
                  ...filtros,
                  pedido: pedidoId,
                  formato: f === '10x15' ? undefined : f,
                })}
                replace
                scroll={false}
                aria-current={f === formato ? 'page' : undefined}
                title={FORMATOS_ETIQUETA[f].descricao}
                className={cn(
                  'flex h-9 flex-1 items-center justify-center rounded-lg px-3 text-[13px] font-semibold whitespace-nowrap',
                  f === formato ? 'bg-superficie text-ink shadow-sm' : 'text-suave hover:text-ink',
                )}
              >
                {FORMATOS_ETIQUETA[f].rotulo}
              </Link>
            ))}
          </nav>
          {pedidos.length > 0 && (
            <PrintButton variante="primario">
              <Printer /> Imprimir ou salvar PDF
            </PrintButton>
          )}
        </div>
      </header>

      {comPendencia > 0 && (
        <Alert tom="alerta" titulo={`${comPendencia} etiqueta(s) com pendência`} className="mb-6 print:hidden">
          Confira os avisos acima de cada etiqueta antes de imprimir (endereço incompleto ou caixa ainda aberta).
        </Alert>
      )}

      {pedidos.length === 0 ? (
        <EmptyState
          icone={Tag}
          titulo="Nenhum pedido para etiquetar"
          descricao={
            pedidoId
              ? 'Este pedido não existe ou foi cancelado.'
              : 'Volte ao Grupo VIP e ajuste os filtros (por exemplo, Pagamento › Pagos).'
          }
        />
      ) : (
        <div className="flex flex-wrap items-start gap-6 print:block">
          {folhas.map((folha, i) => (
            <div
              key={folha[0].id}
              className={cn(
                'contents',
                formato === 'a4' ? 'print:grid print:w-[200mm] print:grid-cols-2' : 'print:block',
                i > 0 && 'quebra-antes',
              )}
            >
              {folha.map((p) => {
                const falta = faltaNoEndereco(p.endereco)
                return (
                  <div key={p.id} className="flex flex-col gap-2">
                    {(falta.length > 0 || p.caixaAberta) && (
                      <p className="w-[100mm] rounded-lg bg-alerta-50 px-3 py-2 text-[13px] leading-snug print:hidden">
                        <Link href={`/pedidos/${p.id}`} className="font-semibold underline-offset-2 hover:underline">
                          {numeroPedido(p.numero)}
                        </Link>
                        {falta.length > 0 && <> · Endereço incompleto: falta {falta.join(', ')}.</>}
                        {p.caixaAberta && <> · Caixa VIP ainda aberta.</>}
                      </p>
                    )}
                    <EtiquetaEnvio pedido={p} formato={formato} remetente={remetente} />
                  </div>
                )
              })}
            </div>
          ))}
        </div>
      )}
    </>
  )
}
