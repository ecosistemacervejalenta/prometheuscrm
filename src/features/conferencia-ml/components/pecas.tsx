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

/** `casos`: quantos casos de devolução e estorno dependem da equipe (aparece na aba). */
export function AbasConferencia({ ativa, casos }: { ativa: (typeof ABAS)[number]['chave']; casos?: number | null }) {
  return <TabsLinks ativa={ativa} abas={ABAS.map((aba) => (aba.chave === 'casos' && casos ? { ...aba, contagem: casos } : { ...aba }))} />
}

/** Controle segmentado por links (cada opção é um endereço): troca a visão da lista. */
export function Segmentos({ rotulo, opcoes }: { rotulo: string; opcoes: Array<{ href: string; rotulo: string; ativo: boolean; contagem?: number }> }) {
  return (
    <nav aria-label={rotulo} className="flex max-w-full overflow-x-auto rounded-xl border border-linha bg-papel p-1 [scrollbar-width:none] print:hidden">
      {opcoes.map((o) => (
        <Link
          key={o.href}
          href={o.href}
          scroll={false}
          aria-current={o.ativo ? 'page' : undefined}
          className={cn(
            'inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-semibold whitespace-nowrap transition-colors lg:flex-none',
            o.ativo ? 'bg-superficie text-ink shadow-cartao ring-1 ring-linha' : 'text-suave hover:text-ink',
          )}
        >
          {o.rotulo}
          {o.contagem !== undefined && <span className={cn('tipo-dado text-[12px]', o.ativo ? 'text-suave' : 'text-sutil')}>{o.contagem}</span>}
        </Link>
      ))}
    </nav>
  )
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

/** `semAzul`: não mostra o selo "No azul" (na lista, só o que foge do normal leva selo). */
export function SeloSituacao({ venda, semAzul = false }: { venda: Pick<VendaMl, 'situacao' | 'itens_com_prejuizo' | 'status'>; semAzul?: boolean }) {
  const s = SITUACAO_ML[venda.situacao as SituacaoVenda] ?? SITUACAO_ML.pendente
  const produtoNoVermelho = venda.status === 'paga' && venda.situacao !== 'prejuizo' && venda.itens_com_prejuizo > 0
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      {!(semAzul && venda.situacao === 'lucro') && (
        <span title={s.ajuda}>
          <Badge tom={s.tom} ponto>
            {s.rotulo}
          </Badge>
        </span>
      )}
      {produtoNoVermelho && (
        <span title="A venda fechou no positivo, mas um produto dela não paga o próprio custo.">
          <Badge tom="perigo">produto no vermelho</Badge>
        </span>
      )}
    </span>
  )
}

/**
 * Selo só para o que foge do normal na lista de vendas: prejuízo, sem custo, cancelada, aguardando
 * pagamento, produto no vermelho ou venda a conferir à mão. Venda no azul não leva selo — o
 * resultado em verde já diz.
 */
export function SeloDeExcecao({ venda }: { venda: Pick<VendaMl, 'situacao' | 'itens_com_prejuizo' | 'status' | 'revisar'> }) {
  const normal = venda.situacao === 'lucro' && venda.itens_com_prejuizo === 0
  if (normal && !venda.revisar) return null
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      {!normal && <SeloSituacao venda={venda} semAzul />}
      {venda.revisar && (
        <span title={venda.revisar}>
          <Badge tom="alerta">conferir à mão</Badge>
        </span>
      )}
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
