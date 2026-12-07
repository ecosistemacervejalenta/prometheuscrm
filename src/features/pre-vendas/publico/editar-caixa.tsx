'use client'

import { Check, CircleAlert, LoaderCircle, Lock, MessageCircle, PackageOpen, Plus } from 'lucide-react'
import { useState, useTransition } from 'react'

import { formatarMoeda } from '@/lib/format'
import { cn } from '@/lib/utils'
import { linkWhatsapp } from '@/lib/whatsapp'

import { alterarMinhaCaixa } from './actions'
import { gruposDaCaixa, type CaixaPublica } from './caixa-dados'
import { Contador } from './cartao-cerveja'
import { classeBotaoGrande } from './estilos'

/** Cerveja escolhida agora no link: ainda não está na caixa, então muda só no aparelho. */
export type CervejaDeHoje = { produtoId: string; descricao: string; quantidade: number; maximo: number; preco: number }

export type CaixaAlterada = { caixa: CaixaPublica; hoje: Record<string, number> }

type Linha = {
  chave: string
  descricao: string
  quantidade: number
  preco: number
  maximo: number
  editavel: boolean
  aoDefinir: (n: number) => void
}

const entre = (n: number, maximo: number) => Math.max(0, Math.min(Number.isFinite(n) ? Math.trunc(n) : 0, maximo))

/**
 * Alterar a Caixa VIP: o cliente muda a quantidade de cada cerveja (0 = tirar), tanto das
 * que já estão na caixa quanto das que está escolhendo agora. O que já está na caixa só muda
 * com a caixa sem pagamento e a pré-venda ainda aberta; o resto aparece com cadeado e o
 * caminho é falar com a loja. Salvar grava na caixa (o banco confere limite e estoque).
 */
export function EditorDaCaixa({
  caixa,
  hoje,
  whatsappLoja,
  aoSalvar,
  aoCancelar,
  aoEscolherMais,
  aoAtualizar,
}: {
  caixa: CaixaPublica
  /** Cervejas da pré-venda de agora (só no meio da compra). */
  hoje?: { titulo: string; itens: CervejaDeHoje[] } | null
  whatsappLoja?: string | null
  aoSalvar: (r: CaixaAlterada) => void
  aoCancelar: () => void
  /** Salva e volta para a lista de cervejas da pré-venda de agora. */
  aoEscolherMais?: (r: CaixaAlterada) => void
  /** A mudança foi recusada e a caixa mudou (ex.: a pré-venda fechou): a tela passa a mostrar a de agora. */
  aoAtualizar?: (caixa: CaixaPublica) => void
}) {
  const [naCaixa, setNaCaixa] = useState<Record<string, number>>(() =>
    Object.fromEntries(caixa.itens.flatMap((i) => (i.id ? [[i.id, i.quantidade]] : []))),
  )
  const [deHoje, setDeHoje] = useState<Record<string, number>>(() => Object.fromEntries((hoje?.itens ?? []).map((i) => [i.produtoId, i.quantidade])))
  const [erro, setErro] = useState<string | null>(null)
  const [salvando, iniciar] = useTransition()

  // Cerveja com cadeado mostra sempre o que está na caixa (mesmo que o cliente tenha mexido antes de travar).
  const quantidadeDe = (i: CaixaPublica['itens'][number]) => (i.id && i.editavel ? (naCaixa[i.id] ?? i.quantidade) : i.quantidade)
  const mudancas = caixa.itens.flatMap((i) => (i.id && i.editavel && quantidadeDe(i) !== i.quantidade ? [{ itemId: i.id, quantidade: quantidadeDe(i) }] : []))
  const unidadesNaCaixa = caixa.itens.reduce((s, i) => s + quantidadeDe(i), 0)
  const precoDe = (i: CaixaPublica['itens'][number]) => (i.quantidade > 0 ? i.total / i.quantidade : 0)
  const totalCervejas =
    caixa.itens.reduce((s, i) => s + precoDe(i) * quantidadeDe(i), 0) +
    (hoje?.itens ?? []).reduce((s, i) => s + i.preco * (deHoje[i.produtoId] ?? 0), 0)
  const temTravada = caixa.itens.some((i) => !i.editavel)

  const linhaDaCaixa = (i: CaixaPublica['itens'][number], n: number): Linha => ({
    chave: i.id ?? `${i.descricao}-${n}`,
    descricao: i.descricao,
    quantidade: quantidadeDe(i),
    preco: precoDe(i),
    // Nunca obriga a baixar o que já está na caixa (ex.: o limite diminuiu depois da compra).
    maximo: Math.max(i.maximo, i.quantidade),
    editavel: i.editavel,
    aoDefinir: (q) => i.id && setNaCaixa((atual) => ({ ...atual, [i.id as string]: entre(q, Math.max(i.maximo, i.quantidade)) })),
  })

  function salvar(depois: 'voltar' | 'escolher') {
    setErro(null)
    if (mudancas.length > 0 && unidadesNaCaixa === 0) {
      return setErro('Sua caixa precisa ter pelo menos 1 cerveja. Para desistir da caixa, fale com a loja.')
    }
    iniciar(async () => {
      let nova = caixa
      if (mudancas.length > 0) {
        try {
          const r = await alterarMinhaCaixa({ pedidoId: caixa.pedidoId, itens: mudancas })
          if (!r.ok) {
            if (r.caixa) aoAtualizar?.(r.caixa)
            return setErro(r.mensagem)
          }
          if (r.caixa) nova = r.caixa
        } catch {
          return setErro('Sem conexão com a internet. Confira e tente de novo.')
        }
      }
      const resultado = { caixa: nova, hoje: deHoje }
      if (depois === 'escolher' && aoEscolherMais) aoEscolherMais(resultado)
      else aoSalvar(resultado)
    })
  }

  return (
    <div className="animar-passo">
      <section className="rounded-[24px] border border-linha bg-superficie p-5 max-[360px]:px-4">
        <div className="flex items-center justify-between gap-3">
          <h2 className="tipo-h3 flex items-center gap-2">
            <PackageOpen className="size-5 text-vip-700" aria-hidden /> Sua Caixa VIP
          </h2>
          <span className="tipo-dado text-[13px] text-suave">#PRM-{caixa.numero}</span>
        </div>
        <p className="mt-1 text-[15px] text-suave">Toque no − ou no + para mudar. Deixe em 0 para tirar a cerveja.</p>

        <div className="mt-4 space-y-5">
          {gruposDaCaixa(caixa.itens).map((g) => (
            <Grupo key={g.chave} titulo={g.titulo} linhas={g.itens.map(linhaDaCaixa)} />
          ))}
          {hoje && hoje.itens.length > 0 && (
            <Grupo
              destaque
              titulo={hoje.titulo}
              linhas={hoje.itens.map((i) => ({
                chave: i.produtoId,
                descricao: i.descricao,
                quantidade: deHoje[i.produtoId] ?? 0,
                preco: i.preco,
                maximo: i.maximo,
                editavel: true,
                aoDefinir: (q) => setDeHoje((atual) => ({ ...atual, [i.produtoId]: entre(q, i.maximo) })),
              }))}
            />
          )}
        </div>

        <p className="mt-4 flex justify-between gap-3 border-t border-linha pt-3 text-[15px] font-semibold">
          <span>Cervejas</span>
          <span className="tipo-dado">{formatarMoeda(totalCervejas)}</span>
        </p>
        <p className="mt-1 text-[13px] text-suave">O frete continua um só para a caixa inteira.</p>
      </section>

      {temTravada && (
        <div className="mt-3 flex items-start gap-2.5 rounded-2xl bg-papel p-3 text-[14px] leading-5 text-ink/80 ring-1 ring-linha">
          <Lock className="mt-0.5 size-4 shrink-0 text-suave" aria-hidden />
          <span>
            {caixa.podeAlterar
              ? 'Cervejas com cadeado são de pré-vendas que já fecharam: para mudar, fale com a loja.'
              : 'Sua caixa já tem pagamento, então o que está nela só muda falando com a loja.'}
            {whatsappLoja && (
              <a
                href={linkWhatsapp(whatsappLoja, `Oi! Quero mudar a minha Caixa VIP #PRM-${caixa.numero}.`)}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-1 flex items-center gap-1.5 font-semibold text-volt-700 hover:text-ink"
              >
                <MessageCircle className="size-4" aria-hidden /> Falar com a loja
              </a>
            )}
          </span>
        </div>
      )}

      {erro && (
        <p role="alert" className="mt-4 flex items-start gap-2 rounded-2xl bg-perigo-50 px-4 py-3 text-[15px] font-medium text-perigo">
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden /> {erro}
        </p>
      )}

      <button type="button" onClick={() => salvar('voltar')} disabled={salvando} className={classeBotaoGrande('volt', 'mt-5 w-full')}>
        {salvando ? <LoaderCircle className="animate-spin" aria-hidden /> : <Check aria-hidden />} Salvar alterações
      </button>
      {aoEscolherMais && hoje && (
        <button type="button" onClick={() => salvar('escolher')} disabled={salvando} className={classeBotaoGrande('claro', 'mt-3 w-full')}>
          <Plus aria-hidden /> Escolher outras cervejas
        </button>
      )}
      <button type="button" onClick={aoCancelar} disabled={salvando} className="mt-3 block w-full py-2 text-center text-[15px] font-semibold text-suave hover:text-ink">
        Cancelar
      </button>
    </div>
  )
}

function Grupo({ titulo, linhas, destaque = false }: { titulo: string; linhas: Linha[]; destaque?: boolean }) {
  return (
    <div className={cn(destaque && '-mx-2 rounded-2xl bg-volt-50 px-2 py-2.5 ring-1 ring-volt/40')}>
      <p className="tipo-rotulo flex flex-wrap items-center gap-x-2 text-suave">
        {destaque && <span className="rounded-full bg-volt px-2 py-0.5 text-ink">Entrando agora</span>}
        <span className="text-ink/70">{titulo}</span>
      </p>
      <ul className="mt-1 divide-y divide-linha">
        {linhas.map((l) => (
          <li key={l.chave} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5">
            <div className="min-w-[9rem] flex-1">
              <p className={cn('text-[15px] leading-5 font-semibold', l.quantidade === 0 && 'text-suave line-through')}>{l.descricao}</p>
              <p className="tipo-dado mt-0.5 text-[13px] text-suave">
                {l.quantidade === 0 ? 'sai da caixa' : `${formatarMoeda(l.preco)} cada · ${formatarMoeda(l.preco * l.quantidade)}`}
              </p>
            </div>
            {l.editavel ? (
              <div className="ml-auto">
                <Contador nome={l.descricao} quantidade={l.quantidade} maximo={l.maximo} aoDefinir={l.aoDefinir} />
              </div>
            ) : (
              <span className="ml-auto flex items-center gap-1.5 text-[15px] text-suave" title="Só muda falando com a loja">
                <Lock className="size-4" aria-hidden />
                <span className="tipo-dado font-semibold text-ink">{l.quantidade}×</span>
              </span>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}
