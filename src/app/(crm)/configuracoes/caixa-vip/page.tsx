import type { Metadata } from 'next'

import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { Pilha } from '@/features/configuracoes/components/blocos'
import { CabecalhoSecao } from '@/features/configuracoes/components/cabecalho'

export const metadata: Metadata = { title: 'Caixa VIP' }

export default function PaginaCaixaVip() {
  return <>
    <CabecalhoSecao secao="caixa-vip" />
    <Pilha estreita>
      <Card>
        <CardHeader titulo="Cancelamento de caixas" />
        <CardContent><p className="text-sm leading-6 text-suave">As caixas permanecem abertas até que um administrador do CRM decida cancelá-las manualmente. Ao cancelar, os produtos retornam ao estoque.</p></CardContent>
      </Card>
    </Pilha>
  </>
}
