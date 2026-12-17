import type { Metadata } from 'next'
import Link from 'next/link'
import { ClipboardList, Printer } from 'lucide-react'

import { EmptyState } from '@/components/ui/empty-state'
import { PrintButton } from '@/components/ui/print-button'
import { filtrosNaUrl, lerFiltrosPedidos } from '@/features/pedidos/filtros'
import { FolhaDeSeparacao } from '@/features/pedidos/components/folha-separacao'
import { LIMITE_SEPARACAO, listarPedidos, pedidosParaSeparar } from '@/features/pedidos/queries'
import { formatarDataHora, formatarNumero } from '@/lib/format'

export const metadata: Metadata = { title: 'Lista de separação' }

/**
 * Lista de separação: uma folha por pedido para quem embala, com foto, nome e quantidade de cada
 * cerveja em letra grande. Usa os mesmos filtros da lista de Pedidos (ex.: "Liberados p/ envio").
 * Imprime ou salva em PDF pelo navegador.
 */
export default async function PaginaSeparacao({ searchParams }: PageProps<'/pedidos/separacao'>) {
  const filtros = lerFiltrosPedidos(await searchParams)
  const { q, ...resto } = filtros
  const { pedidos: lista, total } = await listarPedidos({ busca: q, ...resto, pagina: 1, limite: LIMITE_SEPARACAO })
  const pedidos = await pedidosParaSeparar(lista.flatMap((p) => (p.id ? [p.id] : [])))
  const unidades = pedidos.reduce((s, p) => s + p.unidades, 0)
  const geradaEm = formatarDataHora(new Date().toISOString())

  return (
    <>
      <header className="mb-6 flex flex-wrap items-end justify-between gap-4 print:hidden">
        <div>
          <Link href={`/pedidos${filtrosNaUrl(filtros)}`} className="text-sm font-medium text-volt-700 hover:text-ink">
            ‹ Pedidos
          </Link>
          <h1 className="tipo-h2 sm:tipo-h1">Lista de separação</h1>
          <p className="tipo-dado text-[13px] text-suave">
            {formatarNumero(pedidos.length)} pedido(s) · {formatarNumero(unidades)} unidade(s) · uma folha por pedido
          </p>
          {total > LIMITE_SEPARACAO && (
            <p className="mt-1 text-[13px] font-medium text-alerta">
              O filtro tem {formatarNumero(total)} pedidos: aqui estão os {LIMITE_SEPARACAO} mais recentes. Filtre mais para ver o resto.
            </p>
          )}
        </div>
        {pedidos.length > 0 && (
          <PrintButton variante="primario">
            <Printer /> Imprimir ou salvar PDF
          </PrintButton>
        )}
      </header>

      {pedidos.length === 0 ? (
        <EmptyState
          icone={ClipboardList}
          titulo="Nenhum pedido para separar"
          descricao="Volte para Pedidos e escolha os filtros (por exemplo, Nota › Liberados p/ envio)."
        />
      ) : (
        pedidos.map((p, i) => <FolhaDeSeparacao key={p.id} pedido={p} primeira={i === 0} geradaEm={geradaEm} />)
      )}
    </>
  )
}
