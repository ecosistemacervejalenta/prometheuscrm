import { Logo } from '@/components/marca/marca'
import { numeroPedido } from '@/lib/format'
import { CANAIS, SITUACAO_FRETE } from '@/lib/rotulos'
import { cn } from '@/lib/utils'

import type { PedidoParaSeparar } from '../queries'

/** Folha de um pedido na lista de separação: letra grande, foto e quantidade de cada cerveja. */
export function FolhaDeSeparacao({ pedido: p, primeira, geradaEm }: { pedido: PedidoParaSeparar; primeira: boolean; geradaEm: string }) {
  const local = [p.cidade, p.uf].filter(Boolean).join('/')
  const info = [
    CANAIS[p.canal]?.rotulo,
    p.frete ? SITUACAO_FRETE[p.frete].rotulo : null,
    p.notaFiscal ? `NF ${p.notaFiscal}` : null,
    local || null,
  ].filter(Boolean)

  return (
    <article
      className={cn(
        'mb-8 rounded-2xl border-2 border-ink bg-white p-6 text-ink print:mb-0 print:rounded-none print:border-0 print:p-0',
        !primeira && 'quebra-antes',
      )}
    >
      <header className="flex items-start justify-between gap-6 border-b-4 border-ink pb-4">
        <div className="min-w-0">
          <p className="tipo-dado text-5xl leading-none font-bold">{numeroPedido(p.numero)}</p>
          <p className="mt-3 text-3xl leading-tight font-bold">{p.cliente}</p>
          {info.length > 0 && <p className="mt-1.5 text-lg text-suave">{info.join(' · ')}</p>}
        </div>
        <div className="shrink-0 text-right">
          <Logo variante="cor" largura={120} className="ml-auto" />
          <p className="tipo-dado mt-3 text-5xl leading-none font-bold">{p.unidades}</p>
          <p className="text-lg font-semibold">{p.unidades === 1 ? 'unidade' : 'unidades'}</p>
        </div>
      </header>

      {p.observacoes && (
        <p className="mt-4 rounded-xl border-2 border-alerta p-3 text-lg font-semibold">
          Observação: {p.observacoes}
        </p>
      )}

      {p.linhas.length === 0 ? (
        <p className="py-8 text-xl font-semibold">Este pedido não tem itens.</p>
      ) : (
        <ol className="divide-y-2 divide-linha">
          {p.linhas.map((l) => (
            <li key={l.chave} className="evitar-quebra flex items-center gap-5 py-4">
              <span className="size-9 shrink-0 rounded-md border-[3px] border-ink" aria-hidden />
              {l.foto ? (
                // eslint-disable-next-line @next/next/no-img-element -- foto do cadastro; carrega já para sair na impressão
                <img src={l.foto} alt="" width={104} height={104} loading="eager" className="size-26 shrink-0 object-contain" />
              ) : (
                <span className="grid size-26 shrink-0 place-items-center rounded-lg border-2 border-dashed border-linha text-sm text-suave">sem foto</span>
              )}
              <div className="min-w-0 flex-1">
                <p className="text-2xl leading-tight font-bold">{l.nome}</p>
                {l.detalhe && <p className="mt-1 text-base text-suave">{l.detalhe}</p>}
                {l.kit.length > 0 && (
                  <p className="mt-1 text-base">
                    <span className="font-semibold">Dentro do kit:</span> {l.kit.map((c) => `${c.quantidade}× ${c.nome}`).join(', ')}
                  </p>
                )}
              </div>
              <p className="shrink-0 text-right">
                <span className="tipo-dado block text-6xl leading-none font-bold">{l.quantidade}</span>
                <span className="block text-base font-semibold">{l.quantidade === 1 ? 'unidade' : 'unidades'}</span>
              </p>
            </li>
          ))}
        </ol>
      )}

      <footer className="evitar-quebra mt-6 grid grid-cols-2 gap-6 border-t-2 border-ink pt-5 text-lg">
        <p>Separado por: ____________________</p>
        <p>Conferido por: ____________________</p>
        <p className="col-span-2 text-sm text-suave">
          {numeroPedido(p.numero)} · {p.linhas.length} cerveja(s) diferente(s) · {p.unidades} unidade(s) · lista gerada em {geradaEm}
        </p>
      </footer>
    </article>
  )
}
