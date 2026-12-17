import { Badge } from '@/components/ui/badge'

import type { NotaNaLista } from '../olist-corpo'

/**
 * Selo da nota do Grupo VIP na lista de Pedidos e no pedido. "Liberado p/ envio" = a nota foi
 * emitida na Olist (a conta autoriza na SEFAZ na hora): falta só a etiqueta do Olist Envios.
 */
export function SeloNota({ nota, completo = false }: { nota: NotaNaLista | null | undefined; completo?: boolean }) {
  if (!nota) return null
  switch (nota.tipo) {
    case 'liberado':
      return (
        <span title={nota.numero ? `Nota nº ${nota.numero} emitida na Olist` : 'Nota emitida na Olist'}>
          <Badge tom="sucesso" ponto>
            {completo ? `Nota${nota.numero ? ` ${nota.numero}` : ''} emitida · liberado para envio` : 'Liberado p/ envio'}
          </Badge>
        </span>
      )
    case 'gerando':
      return <Badge tom="alerta">Gerando nota…</Badge>
    case 'erro':
      return (
        <span title={nota.erro}>
          <Badge tom="perigo">Erro na nota</Badge>
        </span>
      )
    case 'bloqueado':
      return <Badge>{nota.motivo}</Badge>
    case 'pronto':
      return <Badge>Sem nota</Badge>
  }
}
