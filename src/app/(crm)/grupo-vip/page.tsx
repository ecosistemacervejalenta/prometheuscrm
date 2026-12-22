import type { Metadata } from 'next'
import Link from 'next/link'
import { ChevronDown, Crown, Link2, PackageOpen, Plus, Printer, Send, Tag, Truck, Users } from 'lucide-react'

import { Logo } from '@/components/marca/marca'
import { Alert } from '@/components/ui/alert'
import { ButtonExternal, ButtonLink } from '@/components/ui/button'
import { Card, CardHeader } from '@/components/ui/card'
import { CopyButton } from '@/components/ui/copy-button'
import { EmptyState } from '@/components/ui/empty-state'
import { PageHeader } from '@/components/ui/page-header'
import { PrintButton } from '@/components/ui/print-button'
import { obterConfiguracoes } from '@/features/configuracoes/queries'
import { resumoCepsVip } from '@/features/frete/queries'
import { FiltroEtapas } from '@/features/grupo-vip/components/filtro-etapas'
import { FiltrosVendas } from '@/features/grupo-vip/components/filtros-vendas'
import { IndicadoresVendas } from '@/features/grupo-vip/components/indicadores-vendas'
import { QuantidadePorCerveja } from '@/features/grupo-vip/components/quantidade-por-cerveja'
import { VisoesVendas } from '@/features/grupo-vip/components/visoes-vendas'
import { etapaDoPedido, ETAPAS_DO_FILTRO, filtrosVip, FRETES, linkEtiquetas, linkVip, PAGAMENTOS, type FiltroEtapa } from '@/features/grupo-vip/filtros'
import { resumirPorCerveja, totaisDosPedidos } from '@/features/grupo-vip/resumo'
import { basePagamentoPix, cartaoNoLink } from '@/features/mercado-pago/queries'
import { notasDosPedidos } from '@/features/notas/queries'
import { TabelaCobrancas } from '@/features/pedidos/components/tabela-cobrancas'
import { pedidosComItens } from '@/features/pedidos/queries'
import { opcoesPreVendas } from '@/features/pre-vendas/queries'
import { exigirEquipe } from '@/lib/auth'
import { inicioDoDia, somarDias } from '@/lib/datas'
import { formatarData, formatarDataHora, formatarNumero } from '@/lib/format'
import { linkPreVenda } from '@/lib/url'
import { linkWhatsapp, mensagemPreVenda } from '@/lib/whatsapp'

export const metadata: Metadata = { title: 'Grupo VIP' }

export default async function PaginaGrupoVip({ searchParams }: PageProps<'/grupo-vip'>) {
  const filtros = filtrosVip(await searchParams)
  const { pre_venda: preVendaId, de, ate, pagamento, frete, etapa } = filtros
  const caixaAberta = !!filtros.caixa
  const filtrado = Object.values(filtros).some(Boolean)

  const { supabase, perfil } = await exigirEquipe()
  const [config, preVendas, membros, pedidosDoFiltro, ceps, basePix, comCartao] = await Promise.all([
    obterConfiguracoes(),
    opcoesPreVendas('grupo_vip'),
    supabase.from('clientes').select('id', { count: 'exact', head: true }).eq('vip', true),
    pedidosComItens({
      canal: 'grupo_vip',
      preVendaId,
      inicio: de ? inicioDoDia(de) : undefined,
      fim: ate ? inicioDoDia(somarDias(ate, 1)) : undefined,
      pagamento,
      frete,
      caixaAberta,
    }),
    resumoCepsVip(),
    basePagamentoPix(),
    cartaoNoLink(),
  ])

  // A etapa do acompanhamento vem do histórico do pedido, então é filtrada aqui (as etiquetas
  // do filtro mostram quantos pedidos há em cada etapa, com os outros filtros já aplicados).
  const porEtapa = Object.fromEntries(Object.keys(ETAPAS_DO_FILTRO).map((e) => [e, 0])) as Record<FiltroEtapa, number>
  for (const p of pedidosDoFiltro) {
    const daEtapa = etapaDoPedido(p)
    if (daEtapa) porEtapa[daEtapa]++
  }
  const pedidos = etapa ? pedidosDoFiltro.filter((p) => etapaDoPedido(p) === etapa) : pedidosDoFiltro

  // Com pré-venda escolhida, contam só as cervejas dela (uma Caixa VIP junta várias pré-vendas).
  const resumo = resumirPorCerveja(pedidos, preVendaId)
  const totais = totaisDosPedidos(pedidos, preVendaId)
  const aCotar = pedidos.filter((p) => p.frete === 'a_cotar').length
  const [notas, ativas] = await Promise.all([
    notasDosPedidos(pedidos),
    Promise.all(
      preVendas
        .filter((p) => p.status_efetivo === 'ativa' && p.slug)
        .map(async (p) => {
          const link = await linkPreVenda(p.slug ?? '')
          const mensagem = mensagemPreVenda(
            config,
            { titulo: p.titulo ?? '', descricao: p.descricao, encerra_em: p.encerra_em, previsao_entrega: p.previsao_entrega },
            link,
          )
          return { id: p.id ?? '', titulo: p.titulo ?? '', link, mensagem }
        }),
    ),
  ])
  const pendenciasConfig = [
    !config.chave_pix && { texto: 'Cadastrar a chave PIX (aparece no fim do link)', href: '/configuracoes/pagamento' },
    !config.whatsapp_comprovante && { texto: 'Informar o WhatsApp que recebe os comprovantes', href: '/configuracoes/pagamento' },
    ceps.ceps_cobertos === 0 && { texto: 'Enviar a planilha de CEPs com frete fixo', href: '/configuracoes/frete' },
  ].filter((p): p is { texto: string; href: string } => Boolean(p))
  const preVendaSelecionada = preVendas.find((p) => p.id === preVendaId)
  const descricaoFiltro = [
    preVendaSelecionada ? `Pré-venda: ${preVendaSelecionada.titulo}` : 'Todas as pré-vendas do grupo',
    de || ate ? `Período: ${de ? formatarData(de) : 'início'} a ${ate ? formatarData(ate) : 'hoje'}` : null,
    pagamento ? `Pagamento: ${PAGAMENTOS[pagamento]}` : null,
    frete ? `Frete: ${FRETES[frete]}` : null,
    etapa ? `Etapa: ${ETAPAS_DO_FILTRO[etapa]}` : null,
    caixaAberta ? 'Só Caixas VIP abertas' : null,
  ]
    .filter(Boolean)
    .join(' · ')

  return (
    <>
      {/* Cabeçalho exclusivo da impressão */}
      <div className="mb-6 hidden items-center justify-between border-b border-ink pb-4 print:flex">
        <Logo variante="cor" largura={150} />
        <div className="text-right">
          <p className="tipo-h3">Relatório do Grupo VIP</p>
          <p className="text-[11px]">{descricaoFiltro}</p>
          <p className="text-[11px]">Emitido em {formatarDataHora(new Date().toISOString())}</p>
        </div>
      </div>

      <div className="print:hidden">
        <PageHeader
          contexto={`${formatarNumero(membros.count ?? 0)} membros`}
          titulo="Grupo VIP"
          acoes={
            <>
              <ButtonLink href="/clientes/grupo-vip">
                <Users /> Membros
              </ButtonLink>
              <PrintButton>
                <Printer /> Imprimir
              </PrintButton>
              {pedidos.length > 0 && (
                <ButtonLink href={linkEtiquetas(filtros)} title="Etiquetas de envio dos pedidos deste filtro">
                  <Tag /> Etiquetas de envio
                </ButtonLink>
              )}
              <ButtonLink href="/pre-vendas/nova" variante="primario">
                <Plus /> Nova pré-venda
              </ButtonLink>
            </>
          }
        />

        {pendenciasConfig.length > 0 && (
          <Alert tom="alerta" titulo="Complete a configuração do link de pré-venda" className="mb-5 lg:mb-6">
            <ul className="mt-1 space-y-0.5">
              {pendenciasConfig.map((p) => (
                <li key={p.texto}>
                  •{' '}
                  <Link href={p.href} className="font-semibold underline-offset-2 hover:underline">
                    {p.texto}
                  </Link>
                </li>
              ))}
            </ul>
          </Alert>
        )}

        {ativas.length > 0 && (
          <details className="group mb-4 rounded-cartao border border-linha bg-superficie">
            <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 text-sm font-semibold">
              <Link2 className="size-4 text-vip-700" aria-hidden />
              Links de pré-venda ({ativas.length})
              <span className="hidden truncate text-xs font-normal text-suave sm:block">Copiar ou enviar pelo WhatsApp</span>
              <ChevronDown className="ml-auto size-4 group-open:rotate-180" aria-hidden />
            </summary>
            {ativas.map((pv) => (
              <div key={pv.id} className="flex flex-wrap items-center gap-3 border-t border-linha p-4">
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-vip-50 text-vip-700">
                  <Link2 className="size-5" aria-hidden />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="tipo-rotulo text-suave">{pv.titulo}</p>
                  <a href={pv.link} target="_blank" rel="noopener noreferrer" className="tipo-dado block truncate text-[13px] font-semibold hover:text-volt-700">
                    {pv.link}
                  </a>
                </div>
                <div className="flex w-full flex-wrap gap-2 *:grow sm:w-auto sm:*:grow-0">
                  <CopyButton texto={pv.link} rotulo="Copiar link" tamanho="md" />
                  <ButtonExternal href={linkWhatsapp(null, pv.mensagem)} variante="whatsapp">
                    <Send /> Disparar no grupo
                  </ButtonExternal>
                </div>
              </div>
            ))}
          </details>
        )}

        <FiltrosVendas
          filtros={filtros}
          preVendas={preVendas.map((p) => ({ id: p.id ?? '', titulo: p.titulo ?? '' }))}
        />
      </div>

      <IndicadoresVendas totais={totais} porPreVenda={!!preVendaId} />

      {pedidosDoFiltro.length === 0 ? (
        <Card>
          <EmptyState
            icone={Crown}
            titulo={filtrado ? 'Nenhum pedido com esses filtros' : 'Nenhuma venda do Grupo VIP'}
            descricao={filtrado ? 'Altere os filtros para ver outros pedidos.' : 'Crie uma pré-venda e envie o link para o grupo.'}
            acao={filtrado && <ButtonLink href="/grupo-vip">Ver todos os pedidos</ButtonLink>}
          />
        </Card>
      ) : (
        <VisoesVendas
          etapas={<FiltroEtapas filtros={filtros} contagem={porEtapa} total={pedidosDoFiltro.length} />}
          atalhos={
            <>
              {totais.caixasAbertas > 0 && !caixaAberta && (
                <Link href={linkVip({ ...filtros, caixa: 'aberta' })} scroll={false}
                  className="flex h-10 shrink-0 items-center gap-1.5 rounded-xl border border-dashed border-vip px-3 text-[13px] font-semibold whitespace-nowrap text-vip-700 hover:bg-vip-50 lg:h-9">
                  <PackageOpen className="size-4" aria-hidden />
                  {totais.caixasAbertas === 1 ? '1 caixa aberta' : `${totais.caixasAbertas} caixas abertas`}
                </Link>
              )}
              {aCotar > 0 && frete !== 'a_cotar' && (
                <Link href={linkVip({ ...filtros, frete: 'a_cotar' })} scroll={false}
                  className="flex h-10 shrink-0 items-center gap-1.5 rounded-xl border border-dashed border-alerta px-3 text-[13px] font-semibold whitespace-nowrap text-ink hover:bg-alerta-50 lg:h-9">
                  <Truck className="size-4 text-alerta" aria-hidden />
                  {aCotar === 1 ? '1 frete a cotar' : `${aCotar} fretes a cotar`}
                </Link>
              )}
            </>
          }
          cervejas={<QuantidadePorCerveja resumo={resumo} totais={totais} />}
        >
          <Card className="quebra-antes rounded-t-none">
            <CardHeader
              titulo="Vendas e cobranças"
              className="hidden print:block"
            />
            {pedidos.length === 0 ? (
              <EmptyState
                icone={Crown}
                titulo="Nenhum pedido nesta etapa"
                descricao="Escolha outra etapa ou veja todos os pedidos."
                acao={<ButtonLink href={linkVip({ ...filtros, etapa: undefined })} scroll={false}>Ver todas as etapas</ButtonLink>}
              />
            ) : (
              <TabelaCobrancas pedidos={pedidos} config={config} notas={notas} podeExcluir={perfil.papel === 'admin'} basePix={basePix} cartao={comCartao} />
            )}
          </Card>
        </VisoesVendas>
      )}
    </>
  )
}
