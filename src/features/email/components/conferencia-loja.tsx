import { CircleAlert, CircleCheck, LoaderCircle, RefreshCw, ShoppingBag } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

import { formatarPreco, situacaoDoProduto, type ConferidoNaLoja, type SituacaoDoProduto } from '../loja'

/** Resultado da conferência (o mesmo tipo da ação do servidor). */
export type ResultadoConferencia = { ok: true; produtos: ConferidoNaLoja[]; quebrados: number } | { ok: false; mensagem: string }

/** Quantos produtos estão em cada situação (para as pendências do envio). */
export function contarSituacoes(conferencia: ResultadoConferencia | null): Record<SituacaoDoProduto, number> {
  const contagem: Record<SituacaoDoProduto, number> = { ok: 0, preco_mudou: 0, esgotado: 0, fora_da_loja: 0, link_mudou: 0 }
  if (conferencia?.ok) for (const p of conferencia.produtos) contagem[situacaoDoProduto(p)]++
  return contagem
}

const preco = (valor: number | null, de: number | null) =>
  valor === null ? '—' : de !== null && de > valor ? `${formatarPreco(valor)} (de ${formatarPreco(de)})` : formatarPreco(valor)

function Situacao({ p }: { p: ConferidoNaLoja }) {
  const situacao = situacaoDoProduto(p)
  const estilo = {
    ok: 'bg-sucesso-50 text-sucesso',
    preco_mudou: 'bg-alerta-50 text-alerta',
    esgotado: 'bg-alerta-50 text-alerta',
    fora_da_loja: 'bg-perigo-50 text-perigo',
    link_mudou: 'bg-perigo-50 text-perigo',
  }[situacao]
  const texto = {
    ok: 'Preço confere',
    preco_mudou: `Mudou: agora ${p.agora ? preco(p.agora.preco, p.agora.de) : '—'}`,
    esgotado: 'Esgotado na loja',
    fora_da_loja: 'Não está mais na loja',
    link_mudou: 'Link mudou na loja',
  }[situacao]
  const Icone = situacao === 'ok' ? CircleCheck : CircleAlert
  return (
    <span className={cn('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[12px] font-semibold', estilo)}>
      <Icone className="size-3.5" aria-hidden /> {texto}
    </span>
  )
}

/**
 * "Produtos da loja" na revisão da campanha: cada produto do e-mail (HTML gravado) × a loja agora.
 * Preço mudou → botão "Atualizar preços" (grava de novo a campanha com os preços de agora).
 */
export function ConferenciaDaLoja({
  conferencia,
  aoAtualizar,
  aoConferir,
  atualizando,
  agendada,
}: {
  /** null = conferindo. */
  conferencia: ResultadoConferencia | null
  /** Grava a campanha de novo com os preços de agora. */
  aoAtualizar: () => void
  /** Confere de novo (sem gravar). */
  aoConferir: () => void
  atualizando: boolean
  agendada: boolean
}) {
  const contagem = contarSituacoes(conferencia)
  return (
    <section aria-label="Produtos da loja no e-mail" className="rounded-xl border border-linha bg-superficie p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-2 text-[14px] font-semibold">
          <ShoppingBag className="size-4 text-suave" aria-hidden /> Produtos da loja no e-mail
        </p>
        {contagem.preco_mudou > 0 ? (
          <Button tamanho="sm" onClick={aoAtualizar} carregando={atualizando}>
            <RefreshCw /> Atualizar preços
          </Button>
        ) : (
          conferencia !== null && (
            <Button tamanho="sm" variante="fantasma" onClick={aoConferir}>
              <RefreshCw /> Conferir de novo
            </Button>
          )
        )}
      </div>

      {conferencia === null ? (
        <p className="mt-2 flex items-center gap-2 text-[13px] text-suave" aria-live="polite">
          <LoaderCircle className="size-4 animate-spin" aria-hidden /> Conferindo os preços na loja…
        </p>
      ) : !conferencia.ok ? (
        <p className="mt-2 rounded-lg bg-perigo-50 px-3 py-2 text-[13px] font-medium text-perigo">
          Não deu para conferir na Shopify: {conferencia.mensagem} O envio fica travado até conferir — os preços do e-mail podem estar
          desatualizados. Use “Conferir de novo”.
        </p>
      ) : (
        <>
          <ul className="mt-2 divide-y divide-linha" aria-live="polite">
            {conferencia.produtos.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-medium">{p.titulo ?? `Produto ${p.id}`}</span>
                  <span className="block text-[12px] text-suave">No e-mail: {preco(p.precoNoEmail, p.deNoEmail)}</span>
                </span>
                <Situacao p={p} />
              </li>
            ))}
          </ul>
          {conferencia.quebrados > 0 && (
            <p className="mt-2 rounded-lg bg-perigo-50 px-3 py-2 text-[13px] font-medium text-perigo">
              {conferencia.quebrados === 1 ? 'Um preço foi editado' : `${conferencia.quebrados} preços foram editados`} à mão no layout e não dá para
              conferir. Insira o produto de novo pelo bloco da loja (em E-mail › Layouts) e avance de novo a partir da etapa 2.
            </p>
          )}
          {contagem.esgotado > 0 && (
            <p className="mt-2 text-[12px] text-suave">Esgotado não impede o envio: o cliente vê o produto e o aviso da loja.</p>
          )}
          {agendada && (
            <p className="mt-2 rounded-lg bg-alerta-50 px-3 py-2 text-[12px] font-medium text-alerta">
              Agendada: na hora marcada o CRM confere a loja de novo. Se um preço mudar, um produto sair da loja ou o link dele mudar até lá, a
              campanha NÃO sai e fica como “Falhou” com o motivo — confira a lista de campanhas perto da hora. Promoção que muda de preço na
              virada: agende depois da mudança, com os preços novos.
            </p>
          )}
        </>
      )}
    </section>
  )
}
