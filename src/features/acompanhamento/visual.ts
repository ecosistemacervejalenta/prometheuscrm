import { CircleDashed, Hourglass, PackageCheck, PackageOpen, Truck, type LucideIcon } from 'lucide-react'

import type { StatusAcompanhamento } from './status'

/** Cor e ícone de uma etapa do acompanhamento: a mesma cor na faixa do pedido, no seletor e no filtro. */
export type VisualEtapa = {
  icone: LucideIcon
  /** Cor cheia (faixa lateral do pedido, contador). */
  cheio: string
  /** Fundo claro do seletor e do filtro. */
  fundo: string
  /** Cor do ícone sobre o fundo claro. */
  tinta: string
  /** Contorno do seletor e do filtro. */
  contorno: string
}

export const VISUAL_ETAPA: Record<StatusAcompanhamento, VisualEtapa> = {
  aguardando_produtos: { icone: Hourglass, cheio: 'bg-alerta', fundo: 'bg-alerta-50', tinta: 'text-alerta', contorno: 'ring-alerta/40' },
  preparando_envio: { icone: PackageOpen, cheio: 'bg-shopify', fundo: 'bg-shopify-50', tinta: 'text-shopify-700', contorno: 'ring-shopify/45' },
  enviado: { icone: Truck, cheio: 'bg-app', fundo: 'bg-app-50', tinta: 'text-app-700', contorno: 'ring-app/45' },
  recebido: { icone: PackageCheck, cheio: 'bg-sucesso', fundo: 'bg-sucesso-50', tinta: 'text-sucesso', contorno: 'ring-sucesso/40' },
}

/** Caixa VIP em que a equipe ainda não escolheu a etapa. */
export const VISUAL_SEM_ETAPA: VisualEtapa = {
  icone: CircleDashed,
  cheio: 'bg-linha-forte',
  fundo: 'bg-papel',
  tinta: 'text-suave',
  contorno: 'ring-linha-forte',
}

export function visualDaEtapa(status: StatusAcompanhamento | null | undefined): VisualEtapa {
  return status ? VISUAL_ETAPA[status] : VISUAL_SEM_ETAPA
}
