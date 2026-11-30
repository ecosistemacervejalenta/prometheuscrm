import { AtSign } from 'lucide-react'

import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'
import type { EtapaProspeccao } from '@/types'

import { ETAPAS, resposta, situacaoDoRetorno } from '../rotulos'

/** Peças pequenas da prospecção (lista, ficha e histórico). */

export function SeloEtapa({ etapa }: { etapa: EtapaProspeccao | null }) {
  const e = ETAPAS[etapa ?? 'a_contatar']
  return <Badge tom={e.tom} ponto>{e.rotulo}</Badge>
}

export function SeloResposta({ valor }: { valor: string | null }) {
  const r = resposta(valor)
  return r ? <Badge tom={r.tom}>{r.rotulo}</Badge> : null
}

/** Data de retorno com a urgência ("Hoje", "Atrasado 2 dias"…). */
export function SeloRetorno({ data, hoje, etapa }: { data: string | null; hoje: string; etapa: EtapaProspeccao | null }) {
  if (!data) return <span className="text-sutil">—</span>
  const aberta = etapa === 'a_contatar' || etapa === 'aguardando' || etapa === 'em_conversa'
  const s = situacaoDoRetorno(data, hoje)
  return <Badge tom={aberta ? s.tom : 'neutro'}>{s.texto}</Badge>
}

/** @usuario com link para o perfil (abre em outra aba). */
export function LinkInstagram({ usuario, className }: { usuario: string | null; className?: string }) {
  if (!usuario) return null
  return (
    <a
      href={`https://www.instagram.com/${usuario}`}
      target="_blank"
      rel="noopener noreferrer"
      className={cn('inline-flex max-w-full items-center gap-1 font-medium break-all text-volt-700 hover:text-ink', className)}
    >
      <AtSign className="size-3.5 shrink-0" aria-hidden />{usuario}
    </a>
  )
}
