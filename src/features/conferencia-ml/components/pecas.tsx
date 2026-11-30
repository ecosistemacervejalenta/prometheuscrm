import Link from 'next/link'
import type { ReactNode } from 'react'

import { Alert } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { TabsLinks } from '@/components/ui/tabs'
import { formatarData, formatarDataHora } from '@/lib/format'
import { cn } from '@/lib/utils'

import { brl, type SituacaoVenda } from '../calculo'
import type { ConfigDaConferencia, VendaMl } from '../queries'
import { SITUACAO_ML } from '../rotulos'

/** Peças pequenas da conferência de vendas do Mercado Livre. */

const ABAS = [
  { chave: 'vendas', href: '/mercado-livre', rotulo: 'Vendas' },
  { chave: 'produtos', href: '/mercado-livre/produtos', rotulo: 'Por produto' },
  { chave: 'casos', href: '/mercado-livre/casos', rotulo: 'Devoluções e estornos' },
  { chave: 'ajustes', href: '/mercado-livre/ajustes', rotulo: 'Avisos e ajustes' },
] as const

/** `casos`: quantos casos de devolução e estorno estão para acompanhar (aparece na aba). */
export function AbasConferencia({ ativa, casos }: { ativa: (typeof ABAS)[number]['chave']; casos?: number | null }) {
  return <TabsLinks ativa={ativa} abas={ABAS.map((aba) => (aba.chave === 'casos' && casos ? { ...aba, contagem: casos } : { ...aba }))} />
}

/** Valor em reais; negativo em vermelho e, se `positivoVerde`, positivo em verde. */
export function Dinheiro({ valor, positivoVerde = false, className }: { valor: number | null | undefined; positivoVerde?: boolean; className?: string }) {
  if (valor === null || valor === undefined) return <span className={cn('text-sutil', className)}>—</span>
  const n = Number(valor)
  return <span className={cn('tipo-dado whitespace-nowrap', n < -0.004 && 'text-perigo', positivoVerde && n > 0.004 && 'text-sucesso', className)}>{brl(n)}</span>
}

/** −17,9% / 12,3% */
export function margemEmTexto(margem: number | null | undefined): string | null {
  if (margem === null || margem === undefined) return null
  const n = Number(margem) * 100
  // Margem de centésimos (venda no zero a zero) ganha duas casas: "−0,04%" em vez de "−0,0%".
  const casas = n !== 0 && Math.abs(n) < 0.1 ? 2 : 1
  return `${n < 0 ? '−' : ''}${Math.abs(n).toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas })}%`
}

export function SeloSituacao({ venda }: { venda: Pick<VendaMl, 'situacao' | 'itens_com_prejuizo' | 'status'> }) {
  const s = SITUACAO_ML[venda.situacao as SituacaoVenda] ?? SITUACAO_ML.pendente
  const produtoNoVermelho = venda.status === 'paga' && venda.situacao !== 'prejuizo' && venda.itens_com_prejuizo > 0
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <span title={s.ajuda}>
        <Badge tom={s.tom} ponto>
          {s.rotulo}
        </Badge>
      </span>
      {produtoNoVermelho && (
        <span title="A venda fechou no positivo, mas um produto dela não paga o próprio custo.">
          <Badge tom="perigo">produto no vermelho</Badge>
        </span>
      )}
    </span>
  )
}

/** "valor final" depois que o dinheiro foi liberado; antes disso, quando libera. */
export function SeloDoValor({ venda }: { venda: Pick<VendaMl, 'status' | 'valores_finais' | 'liberacao_em'> }) {
  if (venda.status !== 'paga') return null
  if (venda.valores_finais) return <span className="text-[11px] text-suave">valor final</span>
  return (
    <span className="text-[11px] text-suave" title="O Mercado Livre ainda não liberou o dinheiro desta venda: até lá o valor pode mudar (devolução, reclamação).">
      {venda.liberacao_em ? `libera em ${formatarData(venda.liberacao_em)}` : 'previsto'}
    </span>
  )
}

function Aviso({ tom, titulo, children }: { tom: 'info' | 'alerta' | 'erro'; titulo: string; children: ReactNode }) {
  return (
    <Alert tom={tom} titulo={titulo} className="mb-5 lg:mb-6">
      {children}
    </Alert>
  )
}

/** Avisos do topo: Mercado Livre desconectado, histórico em importação, erros da rotina e da Olist. */
export function EstadoDaConferencia({ conectado, config }: { conectado: boolean; config: ConfigDaConferencia | null }) {
  if (!config) {
    return (
      <Aviso tom="erro" titulo="Falta atualizar o banco de dados">
        A conferência do Mercado Livre precisa da atualização do banco (migration 20261129120000). Depois dela, esta tela começa a funcionar.
      </Aviso>
    )
  }
  if (!conectado) {
    return (
      <Aviso tom="alerta" titulo="O Mercado Livre não está conectado">
        Sem a conexão o CRM não lê as vendas.{' '}
        <Link href="/configuracoes/mercado-livre" className="font-semibold underline">
          Conectar em Configurações › Mercado Livre
        </Link>
        .
      </Aviso>
    )
  }
  return (
    <>
      {!config.sincronizado_em && (
        <Aviso tom="info" titulo="A primeira leitura ainda não rodou">
          A conferência roda sozinha a cada 10 minutos. Para começar agora, clique em “Sincronizar agora”.
        </Aviso>
      )}
      {config.sincronizado_em && !config.historico_concluido_em && (
        <Aviso tom="info" titulo="Importando o histórico de vendas">
          As vendas desde {formatarData(config.importar_desde)} estão sendo lidas aos poucos
          {config.historico_ate ? ` — já chegou em ${formatarData(config.historico_ate)}` : ''}. Os números do período ficam completos quando terminar.
          Vendas do histórico não disparam aviso no WhatsApp.
        </Aviso>
      )}
      {config.erro && (
        <Aviso tom="alerta" titulo="A última rodada teve um problema">
          {config.erro} <span className="text-suave">(rodada de {formatarDataHora(config.sincronizado_em)}; o CRM tenta de novo sozinho)</span>
        </Aviso>
      )}
      {config.custos_erro && (
        <Aviso tom="alerta" titulo="Não foi possível ler os custos na Olist">
          {config.custos_erro} As contas usam os custos lidos em {formatarDataHora(config.custos_lidos_em)}.
        </Aviso>
      )}
    </>
  )
}
