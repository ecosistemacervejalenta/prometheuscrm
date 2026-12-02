import { Construction } from 'lucide-react'

import { Kpi } from '@/components/ui/kpi'
import { TabsLinks } from '@/components/ui/tabs'
import { formatarNumero, formatarPorcentagem, plural } from '@/lib/format'

import { DIAS_DO_RESUMO, type ResumoDosCarrinhos } from '../queries'
import { brl } from '../regras'

/** Faixa fixa no topo das telas do módulo enquanto ele estiver em construção. */
export function AvisoEmDesenvolvimento() {
  return (
    <div role="status" className="mb-5 flex items-start gap-3 rounded-xl border border-alerta/30 bg-alerta-50 px-4 py-3 text-[14px] lg:mb-6">
      <Construction className="mt-0.5 size-4 shrink-0 text-alerta" aria-hidden />
      <p className="min-w-0 text-ink/85">
        <span className="font-semibold text-alerta">Tela em desenvolvimento.</span> Este módulo ainda está sendo construído: telas e números podem mudar. Nenhum lembrete sai
        sozinho enquanto as rotinas estiverem desligadas.
      </p>
    </div>
  )
}

export function AbasCarrinhos({ ativa, abertos }: { ativa: 'carrinhos' | 'emails' | 'rotinas'; abertos?: number }) {
  return (
    <TabsLinks
      ativa={ativa}
      abas={[
        { chave: 'carrinhos', href: '/carrinhos', rotulo: 'Carrinhos', contagem: abertos },
        { chave: 'emails', href: '/carrinhos/emails', rotulo: 'E-mails' },
        { chave: 'rotinas', href: '/carrinhos/rotinas', rotulo: 'Rotinas e ajustes' },
      ]}
    />
  )
}

/**
 * Os números do topo: o que há para recuperar agora e a visão geral do período (quanto ficou
 * nos carrinhos abandonados, quanto voltou e a taxa).
 */
export function ResumoCarrinhos({ resumo }: { resumo: ResumoDosCarrinhos }) {
  const taxa = resumo.noPeriodo > 0 ? resumo.recuperados / resumo.noPeriodo : 0
  return (
    <div className="mb-5 grid grid-cols-2 gap-3 lg:mb-6 lg:grid-cols-4 lg:gap-4">
      <Kpi
        rotulo="Para recuperar"
        valor={brl(resumo.valorAberto)}
        detalhe={resumo.abertos === 0 ? 'nenhum carrinho em aberto' : `em ${plural(resumo.abertos, 'carrinho')} em aberto`}
      />
      <Kpi
        rotulo={`Abandonados em ${DIAS_DO_RESUMO} dias`}
        valor={brl(resumo.valorNoPeriodo)}
        detalhe={resumo.noPeriodo === 0 ? 'nenhum carrinho no período' : `em ${plural(resumo.noPeriodo, 'carrinho')}`}
      />
      <Kpi
        rotulo={`Recuperado em ${DIAS_DO_RESUMO} dias`}
        valor={brl(resumo.valorRecuperado)}
        detalhe={
          resumo.recuperados === 0
            ? 'nenhum carrinho virou pedido ainda'
            : resumo.recuperadosComLembrete > 0
              ? `${brl(resumo.valorComLembrete)} depois de um lembrete do CRM`
              : `${plural(resumo.recuperados, 'pedido')}, todos sem lembrete`
        }
        tendencia={resumo.recuperadosComLembrete > 0 ? 'positiva' : 'neutra'}
      />
      <Kpi
        rotulo="Carrinhos que viraram pedido"
        valor={resumo.noPeriodo > 0 ? formatarPorcentagem(taxa) : '—'}
        detalhe={resumo.noPeriodo > 0 ? `${formatarNumero(resumo.recuperados)} de ${formatarNumero(resumo.noPeriodo)} nos últimos ${DIAS_DO_RESUMO} dias` : 'sem carrinhos no período'}
      />
    </div>
  )
}
