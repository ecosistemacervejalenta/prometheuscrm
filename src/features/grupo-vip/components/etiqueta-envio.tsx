import { Logo } from '@/components/marca/marca'
import type { PedidoParaEtiqueta } from '@/features/pedidos/queries'
import { formatarCep, formatarWhatsapp, numeroPedido } from '@/lib/format'
import { cn } from '@/lib/utils'

/** Tamanhos da etiqueta: 10×15 cm (impressora de etiqueta) ou 4 por folha A4 (impressora comum). */
export const FORMATOS_ETIQUETA = {
  '10x15': {
    rotulo: '10 × 15 cm',
    descricao: 'impressora de etiqueta',
    porFolha: 1,
  },
  a4: {
    rotulo: 'A4 · 4 por folha',
    descricao: 'impressora comum',
    porFolha: 4,
  },
} as const

export type FormatoEtiqueta = keyof typeof FORMATOS_ETIQUETA

/** Tamanho da folha na impressão (vale só para esta página; o resto do CRM continua A4). */
export function EstiloDaFolha({ formato }: { formato: FormatoEtiqueta }) {
  const pagina = formato === 'a4' ? 'size: A4; margin: 5mm;' : 'size: 100mm 150mm; margin: 0;'
  return <style>{`@media print { @page { ${pagina} } }`}</style>
}

/**
 * Etiqueta de envio de um pedido do Grupo VIP: "Sua caixa chegou!", o cliente, o endereço completo
 * em letra grande e o remetente. Feita em preto e branco para sair igual na impressora térmica.
 */
export function EtiquetaEnvio({
  pedido: p,
  formato,
  remetente,
}: {
  pedido: PedidoParaEtiqueta
  formato: FormatoEtiqueta
  remetente: { nome: string; whatsapp: string | null }
}) {
  const e = p.endereco ?? {}
  const rua = e.logradouro?.trim() ? [e.logradouro.trim(), e.numero?.trim() || 's/n'].join(', ') : null
  const cidade = [e.cidade?.trim(), e.uf?.trim()?.toUpperCase()].filter(Boolean).join(' / ')
  const cep = formatarCep(e.cep)
  const detalhes = [
    numeroPedido(p.numero),
    p.unidades === 1 ? '1 unidade' : `${p.unidades} unidades`,
    p.notaFiscal ? `NF ${p.notaFiscal}` : null,
  ].filter(Boolean)

  return (
    <article
      className={cn(
        'evitar-quebra flex w-[100mm] flex-col overflow-hidden bg-white p-[5mm] text-black [print-color-adjust:exact]',
        formato === 'a4' ? 'h-[143mm] outline outline-dashed outline-black/40' : 'h-[150mm]',
        'shadow-sm ring-1 ring-black/15 print:shadow-none print:ring-0',
      )}
    >
      <header className="flex items-center justify-between gap-3">
        <Logo variante="mono-preto" largura={150} className="w-[38mm]" prioridade />
        <div className="text-right leading-tight">
          <p className="text-[8pt] font-bold tracking-[0.18em] uppercase">Grupo VIP</p>
          <p className="tipo-dado mt-[0.5mm] text-[15pt] leading-tight font-bold">{numeroPedido(p.numero)}</p>
        </div>
      </header>

      <div className="mt-[3mm] rounded-[2.5mm] bg-black px-[4mm] py-[3mm] text-center text-white">
        <p className="text-[24pt] leading-none font-extrabold tracking-tight">Sua caixa chegou!</p>
        <p className="mt-[1.5mm] text-[9pt] leading-snug font-medium">Obrigado por fazer parte do Grupo VIP. Saúde!</p>
      </div>

      <section className="mt-[4mm] flex min-h-0 flex-1 flex-col border-2 border-black p-[3.5mm]">
        <p className="text-[8pt] font-bold tracking-[0.18em] uppercase">Destinatário</p>
        <p className="mt-[1mm] text-[17pt] leading-[1.1] font-extrabold wrap-anywhere">{p.cliente}</p>
        <div className="mt-[2mm] space-y-[0.6mm] text-[12pt] leading-snug font-semibold wrap-anywhere">
          {rua ? <p>{rua}</p> : <p className="font-normal italic">Endereço não informado</p>}
          {e.complemento?.trim() && <p>{e.complemento.trim()}</p>}
          {e.bairro?.trim() && <p>{e.bairro.trim()}</p>}
          {cidade && <p className="uppercase">{cidade}</p>}
        </div>
        {cep && <p className="tipo-dado mt-[2mm] text-[19pt] leading-none font-extrabold">CEP {cep}</p>}
        {e.referencia?.trim() && (
          <p className="mt-[2mm] text-[9.5pt] leading-snug wrap-anywhere">
            <span className="font-bold">Referência:</span> {e.referencia.trim()}
          </p>
        )}
        {p.whatsapp && <p className="tipo-dado mt-auto pt-[2mm] text-[10.5pt] font-semibold">Tel.: {formatarWhatsapp(p.whatsapp)}</p>}
      </section>

      <footer className="mt-[3mm] space-y-[1mm] text-[8pt] leading-snug">
        <p className="wrap-anywhere">
          <span className="font-bold tracking-[0.18em] uppercase">Remetente</span> {remetente.nome}
          {remetente.whatsapp && <span className="font-mono tabular-nums"> · WhatsApp {formatarWhatsapp(remetente.whatsapp)}</span>}
        </p>
        <p className="border-t font-mono tabular-nums border-black pt-[1mm] font-semibold">{detalhes.join(' · ')}</p>
      </footer>
    </article>
  )
}
