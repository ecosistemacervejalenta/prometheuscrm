'use client'

import { PackageCheck, Truck } from 'lucide-react'

import { ActionForm, SubmitButton } from '@/components/form/action-form'
import { Field, Select, Textarea } from '@/components/form/fields'
import { ActionButton } from '@/components/ui/action-button'
import { formatarData, formatarNumero } from '@/lib/format'

import { devolverAoEstoque, marcarEmTransito, marcarSemDevolucao } from '../actions-cancelamentos'
import type { StatusCancelamento } from '../cancelamentos-texto'
import type { CervejaDaDevolucao } from '../queries-cancelamentos'

const un = (n: number) => `${formatarNumero(n)} un.`

/** Para qual lote volta cada cerveja do controle (o sugerido é o lote de onde a venda saiu). */
function LotesDaDevolucao({ cervejas }: { cervejas: CervejaDaDevolucao[] }) {
  if (cervejas.length === 0) {
    return <p className="text-[13px] text-suave">Nenhum item deste pedido está no controle de lotes: só o estoque da Olist volta.</p>
  }
  return (
    <ul className="space-y-3">
      {cervejas.map((c) => (
        <li key={c.olist_id}>
          {c.lotes.length === 0 ? (
            <p className="text-[13px] leading-5">
              <strong className="font-semibold">{un(c.quantidade)} de {c.nome}</strong>
              <span className="block text-suave">Sem lote cadastrado: as unidades voltam como “sem lote”.</span>
            </p>
          ) : (
            <Field label={`${un(c.quantidade)} de ${c.nome} voltam para o lote`} name={`lote.${c.olist_id}`}>
              <Select name={`lote.${c.olist_id}`} defaultValue={c.sugerido ?? c.lotes[0].id}>
                {c.lotes.map((l) => (
                  <option key={l.id} value={l.id}>
                    {`Lote ${l.lote} · validade ${formatarData(l.validade)} · ${l.quantidade > 0 ? `${un(l.quantidade)} hoje` : 'vendido (0 un.)'}${l.id === c.sugerido ? ' · de onde saiu' : ''}`}
                  </option>
                ))}
              </Select>
            </Field>
          )}
        </li>
      ))}
    </ul>
  )
}

/**
 * Decisão sobre o estoque de um pedido cancelado: está na empresa (devolve agora), ainda em
 * trânsito (aguarda) ou não volta (com o motivo). Só "devolver" mexe na Olist, e pede confirmação.
 */
export function FormularioCancelamento({
  id,
  status,
  pedido,
  cervejas,
}: {
  id: string
  status: StatusCancelamento
  /** "Shopee · pedido 1234": vai na janela de confirmação. */
  pedido: string
  cervejas: CervejaDaDevolucao[]
}) {
  const voltou = status === 'em_transito'
  const tentarDeNovo = status === 'conferir'
  const confirmar = (dados: FormData) => {
    const resumo = cervejas.length
      ? cervejas.map((c) => `• ${un(c.quantidade)} de ${c.nome}`).join('\n')
      : '• os itens do pedido'
    const ok = window.confirm(
      `Devolver ao estoque da Olist o que saiu com o ${pedido}?\n\n${resumo}\n\nO CRM estorna o estoque deste pedido na Olist (o mesmo “estornar estoque” da tela do pedido de lá). Só confirme se o produto está fisicamente na empresa.`,
    )
    if (ok) dados.set('confirmado', 'sim')
    return ok
  }

  return (
    <div className="space-y-4">
      <ActionForm action={devolverAoEstoque.bind(null, id)} antesDeEnviar={confirmar} classeMensagem="mb-3" className="rounded-xl border border-linha p-4">
        <h3 className="flex items-center gap-2 text-[15px] font-semibold">
          <PackageCheck className="size-4 text-sucesso" aria-hidden />
          {voltou ? 'Chegou? Devolva ao estoque' : tentarDeNovo ? 'Tentar a devolução de novo' : 'Está na empresa'}
        </h3>
        <p className="mt-1 mb-3 text-[13px] text-suave">
          {voltou
            ? 'Quando o produto estiver de volta na empresa, devolva: o estoque volta na Olist e no lote.'
            : 'O produto está fisicamente aqui: o estoque volta na Olist e no lote de cada cerveja.'}
        </p>
        <LotesDaDevolucao cervejas={cervejas} />
        <div className="mt-4 flex justify-end">
          <SubmitButton>{tentarDeNovo ? 'Tentar de novo' : 'Devolver ao estoque'}</SubmitButton>
        </div>
      </ActionForm>

      {status === 'pendente' && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-linha p-4">
          <div className="min-w-0 flex-1 basis-60">
            <h3 className="flex items-center gap-2 text-[15px] font-semibold">
              <Truck className="size-4 text-shopify-700" aria-hidden />
              Ainda está em trânsito
            </h3>
            <p className="mt-1 text-[13px] text-suave">Já foi enviado e vai voltar: o pedido fica aguardando, e o estoque não muda até chegar.</p>
          </div>
          <ActionButton acao={() => marcarEmTransito(id)} tamanho="md" confirmar="Marcar este pedido como em trânsito? O estoque só volta quando alguém confirmar que chegou.">
            Marcar em trânsito
          </ActionButton>
        </div>
      )}

      <details className="group rounded-xl border border-linha">
        <summary className="cursor-pointer list-none px-4 py-3 text-[14px] font-semibold text-suave hover:text-ink">
          Não volta ao estoque (extravio, avaria, já acertado à mão)…
        </summary>
        <ActionForm action={marcarSemDevolucao.bind(null, id)} classeMensagem="mb-3" className="px-4 pb-4">
          <Field label="Por que não volta?" name="motivo" dica="Fica registrado com o seu nome; o estoque na Olist fica como está.">
            <Textarea name="motivo" rows={3} maxLength={500} placeholder="Ex.: extraviado pela transportadora; chegou avariado; estoque já acertado à mão na Olist…" />
          </Field>
          <div className="mt-3 flex justify-end">
            <SubmitButton variante="secundario">Registrar que não volta</SubmitButton>
          </div>
        </ActionForm>
      </details>
    </div>
  )
}
