'use client'

import Link from 'next/link'
import { ChevronDown, Pencil, Plus, RotateCcw, Trash2, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { ActionForm, SubmitButton, useFormulario, type AcaoFormulario } from '@/components/form/action-form'
import { Field, Input } from '@/components/form/fields'
import { ActionButton } from '@/components/ui/action-button'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { useAvisos } from '@/components/ui/toaster'
import { formatarData, formatarNumero } from '@/lib/format'
import { cn } from '@/lib/utils'

import { editarLote, excluirLote } from '../actions'
import type { AvisoDoLote, ComoZerou, LoteDaCerveja, ZerouOLote } from '../queries'
import { MAX_LOTES_POR_VEZ } from '../schema'
import { SituacaoDoAviso } from './avisos-grupo'
import { SeloValidade } from './selo-validade'

const un = (n: number) => `${formatarNumero(n)} un.`

/** O aviso do formulário: de onde vem a quantidade em cada caso. */
function TextoDaQuantidade({ temLotes, estoque, semLote }: { temLotes: boolean; estoque: number | null; semLote: number | null }) {
  if (estoque === null) {
    return <>A Olist não informou o estoque desta cerveja, então informe a quantidade de cada lote.</>
  }
  if (!temLotes) {
    return (
      <>
        Com um lote só, preencha apenas lote e validade: ele recebe as {un(estoque)} da Olist. Com mais de um lote, informe quanto é de cada um
        (por exemplo, 10 de um e 20 de outro); um deles pode ficar em branco e recebe o restante.
      </>
    )
  }
  if (semLote) {
    return (
      <>
        Há <strong>{un(semLote)}</strong> na Olist ainda sem lote. Deixe a quantidade em branco para o lote novo receber todas, ou informe quanto é de
        cada lote.
      </>
    )
  }
  return (
    <>
      Todas as {un(estoque)} da Olist já estão nos lotes. Se chegou mercadoria ou a contagem não bate, use o Balanço de estoque: ele manda o número
      contado para a Olist.
    </>
  )
}

/**
 * Cadastro de um ou vários lotes de uma vez: cada linha é lote + quantidade + validade, "Outro
 * lote" abre mais uma linha e tudo é salvo junto. Quantidade em branco = as unidades da Olist
 * que ainda não estão em lote nenhum (só uma linha pode ficar em branco).
 * `acao`: adicionarLotes (cerveja do controle) ou cadastrarCervejaComLotes (prévia da busca: a
 * cerveja só entra no controle ao salvar).
 */
export function FormularioNovosLotes({
  acao,
  temLotes,
  estoqueOlist,
  semLote,
  temVendidos = false,
  foco = false,
}: {
  acao: AcaoFormulario
  temLotes: boolean
  estoqueOlist: number | null
  /** Unidades da Olist ainda sem lote (null = não dá para saber). */
  semLote: number | null
  /** A cerveja tem lote vendido (0 un.): digitar o código dele de novo reaproveita o lote. */
  temVendidos?: boolean
  foco?: boolean
}) {
  const avisar = useAvisos()
  const proxima = useRef(1)
  const [linhas, setLinhas] = useState([0])
  /** Linha recém-aberta por "Outro lote": o cursor já vai para ela. */
  const [nova, setNova] = useState<number | null>(null)
  const varias = linhas.length > 1
  const podeFicarEmBranco = estoqueOlist !== null && semLote !== null

  function abrirLinha() {
    const id = proxima.current++
    setLinhas((atuais) => [...atuais, id])
    setNova(id)
  }

  return (
    <ActionForm
      action={acao}
      limparAoConcluir
      mostrarSucesso={false}
      aoConcluir={(estado) => {
        // Volta para uma linha só, em branco.
        setLinhas([proxima.current++])
        setNova(null)
        if (estado.mensagem) avisar(estado.mensagem)
      }}
      classeMensagem="mb-3"
      className="px-4 pb-4 lg:px-5"
    >
      <div className="space-y-3 sm:space-y-2">
        {linhas.map((id, i) => (
          // No celular o lote ocupa a linha inteira e quantidade + validade ficam embaixo.
          <div
            key={id}
            className={cn(
              'grid items-start gap-2 sm:gap-3',
              i > 0 && 'border-t border-linha pt-3 sm:border-0 sm:pt-0',
              varias
                ? 'grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)_40px] sm:grid-cols-[minmax(0,1fr)_120px_180px_40px]'
                : 'grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)] sm:grid-cols-[minmax(0,1fr)_120px_180px]',
            )}
          >
            <Field label={i === 0 ? 'Lote' : `Lote ${i + 1}`} name={`lotes.${i}.lote`} rotuloOculto={i > 0} className="col-span-full sm:col-span-1">
              <Input
                name={`lotes.${i}.lote`}
                maxLength={60}
                placeholder="Ex.: L2411A"
                autoComplete="off"
                spellCheck={false}
                autoFocus={id === nova || (foco && i === 0 && nova === null)}
                className="tipo-dado"
              />
            </Field>
            <Field label={i === 0 ? 'Quantidade' : `Quantidade do lote ${i + 1}`} name={`lotes.${i}.quantidade`} rotuloOculto={i > 0}>
              <Input
                name={`lotes.${i}.quantidade`}
                inputMode="numeric"
                maxLength={9}
                placeholder={podeFicarEmBranco ? 'Restante' : 'Unidades'}
                autoComplete="off"
                className="tipo-dado"
              />
            </Field>
            <Field label={i === 0 ? 'Validade' : `Validade do lote ${i + 1}`} name={`lotes.${i}.validade`} rotuloOculto={i > 0}>
              <Input name={`lotes.${i}.validade`} type="date" min="2000-01-01" max="2100-12-31" />
            </Field>
            {varias && (
              <Button
                tamanho="icone"
                variante="fantasma"
                className={i === 0 ? 'mt-[28px] lg:mt-[30px]' : 'mt-0.5 lg:mt-1'}
                onClick={() => setLinhas((atuais) => atuais.filter((linha) => linha !== id))}
                title="Tirar esta linha"
                aria-label={`Tirar a linha ${i + 1}`}
              >
                <X />
              </Button>
            )}
          </div>
        ))}
      </div>
      <Alert tom="info" titulo="Quantidade" className="mt-3">
        <TextoDaQuantidade temLotes={temLotes} estoque={estoqueOlist} semLote={semLote} />{' '}
        {temVendidos && 'Chegou cerveja de um lote que já vendeu? Digite o mesmo código: o lote vendido é reaproveitado. '}
        Salvar aqui não muda nada na Olist. Depois, cada venda na Olist baixa sozinha do lote que vence primeiro.
      </Alert>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <Button variante="secundario" onClick={abrirLinha} disabled={linhas.length >= MAX_LOTES_POR_VEZ}>
          <Plus /> Outro lote
        </Button>
        <SubmitButton>{varias ? `Salvar ${linhas.length} lotes` : 'Salvar lote'}</SubmitButton>
      </div>
    </ActionForm>
  )
}

/** `aviso`: o último aviso do lote no grupo (se houver), com a tratativa. */
export function LinhaLote({ lote, aviso }: { lote: LoteDaCerveja; aviso?: AvisoDoLote }) {
  const [editando, setEditando] = useState(false)

  if (editando) {
    return (
      <li className="px-4 py-3 lg:px-5">
        <ActionForm action={editarLote.bind(null, lote.id)} aoConcluir={() => setEditando(false)} mostrarSucesso={false} classeMensagem="mb-3">
          <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)] items-start gap-2 sm:grid-cols-[minmax(0,1fr)_120px_180px_auto] sm:gap-3">
            <Field label="Lote" name="lote" className="col-span-full sm:col-span-1">
              <Input name="lote" defaultValue={lote.lote} maxLength={60} autoComplete="off" spellCheck={false} autoFocus className="tipo-dado" />
            </Field>
            <Field label="Quantidade" name="quantidade" obrigatorio>
              <Input name="quantidade" defaultValue={lote.quantidade ?? ''} inputMode="numeric" maxLength={9} placeholder="Unidades" autoComplete="off" className="tipo-dado" />
            </Field>
            <Field label="Validade" name="validade">
              <Input name="validade" type="date" defaultValue={lote.validade} min="2000-01-01" max="2100-12-31" />
            </Field>
            <div className="col-span-full flex gap-1.5 sm:col-span-1 sm:mt-[26px]">
              <SubmitButton variante="escuro">Salvar</SubmitButton>
              <Button variante="fantasma" onClick={() => setEditando(false)}>
                Cancelar
              </Button>
            </div>
          </div>
        </ActionForm>
      </li>
    )
  }

  return (
    <li className={cn('flex min-h-[60px] flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 lg:px-5', lote.quantidade === 0 && 'opacity-60')}>
      <div className="min-w-0 flex-1">
        <p className="tipo-dado truncate text-[15px] font-semibold">{lote.lote}</p>
        <p className="mt-0.5 text-[13px] text-suave">Validade {formatarData(lote.validade)}</p>
        {aviso && <SituacaoDoAviso aviso={aviso} />}
      </div>
      {/* Larguras fixas a partir do tablet: quantidade e selo ficam alinhados em coluna entre as linhas. */}
      <div className="shrink-0 sm:w-32 sm:text-right">
        {lote.quantidade === null ? (
          <button type="button" onClick={() => setEditando(true)} className="text-[13px] font-semibold text-alerta underline underline-offset-2">
            Informar quantidade
          </button>
        ) : (
          <p className="tipo-dado">{un(lote.quantidade)}</p>
        )}
        {lote.quantidade === 0 && <p className="text-[11px] leading-4 text-suave">esgotado</p>}
      </div>
      <span className="flex shrink-0 sm:w-44">
        <SeloValidade validade={lote.validade} />
      </span>
      <div className="flex shrink-0 gap-1.5">
        <Button tamanho="sm" variante="secundario" onClick={() => setEditando(true)} title="Editar" aria-label={`Editar o lote ${lote.lote}`}>
          <Pencil />
        </Button>
        <ActionButton
          acao={excluirLote.bind(null, lote.id)}
          titulo={`Excluir o lote ${lote.lote}`}
          confirmar={
            lote.quantidade
              ? `Excluir o lote ${lote.lote}? As ${lote.quantidade} un. dele passam a contar como "sem lote".`
              : `Excluir o lote ${lote.lote}?`
          }
        >
          <Trash2 />
        </ActionButton>
      </div>
    </li>
  )
}

// Lotes vendidos ------------------------------------------------------------------------------------

/** Como o lote zerou, do jeito que a equipe fala. */
const COMO_ZEROU: Record<ComoZerou, string> = { venda: 'venda', balanco: 'balanço', equipe: 'ajuste da equipe' }

/** Erro de um campo escondido (o código do lote vai oculto no formulário de reaproveitar). */
function ErroDoCampo({ name }: { name: string }) {
  const { estado } = useFormulario()
  const erro = estado.erros?.[name]?.[0]
  return erro ? <p className="mt-2 text-[13px] font-medium text-perigo">{erro}</p> : null
}

/**
 * Lotes que zeraram (venderam tudo), recolhidos embaixo da lista. Ficam guardados para consulta e
 * para REAPROVEITAR: quando chega cerveja com o mesmo lote, ele volta a ter unidades em vez de
 * virar um cadastro repetido. `destaque`: lote aberto pela aba Vendidos (o grupo já vem aberto e o
 * lote em destaque); `reaproveitar`: com o formulário já aberto.
 */
export function LotesVendidos({
  lotes,
  zeraram,
  acao,
  cervejaId,
  semLote,
  estoqueOlist,
  destaque,
  reaproveitar,
}: {
  lotes: LoteDaCerveja[]
  /** Quando cada lote zerou (pelo id do lote). */
  zeraram: Record<string, ZerouOLote>
  /** adicionarLotes da cerveja: recebe o código do lote vendido e o reaproveita. */
  acao: AcaoFormulario
  cervejaId: string
  /** Unidades da Olist ainda sem lote (null = não dá para saber). */
  semLote: number | null
  /** Estoque da cerveja na Olist (null = a Olist não informou). */
  estoqueOlist: number | null
  destaque?: string
  reaproveitar?: string
}) {
  const doGrupo = (id?: string) => (id && lotes.some((l) => l.id === id) ? id : undefined)
  const emDestaque = doGrupo(reaproveitar) ?? doGrupo(destaque)
  const [aberto, setAberto] = useState(Boolean(emDestaque))

  // Veio da aba Vendidos: leva a tela até o lote.
  useEffect(() => {
    if (emDestaque) document.getElementById(`lote-${emDestaque}`)?.scrollIntoView({ block: 'center' })
  }, [emDestaque])

  if (lotes.length === 0) return null
  // Do que zerou por último para o mais antigo.
  const ordenados = [...lotes].sort((a, b) => (zeraram[b.id]?.em ?? '').localeCompare(zeraram[a.id]?.em ?? '') || a.lote.localeCompare(b.lote))

  return (
    <details open={aberto} onToggle={(e) => setAberto(e.currentTarget.open)} className="group border-t border-linha">
      <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 hover:bg-papel/60 lg:px-5 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0 flex-1">
          <span className="block text-[14px] font-semibold">
            Lotes vendidos <span className="tipo-dado font-normal text-suave">({formatarNumero(lotes.length)})</span>
          </span>
          <span className="block text-[12px] leading-[18px] text-suave">Zeraram e ficam guardados. Chegou cerveja com o mesmo lote? Reaproveite.</span>
        </span>
        <ChevronDown className="size-4 shrink-0 text-suave transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <ul className="divide-y divide-linha border-t border-linha">
        {ordenados.map((lote) => (
          <LinhaLoteVendido
            key={lote.id}
            lote={lote}
            zerou={zeraram[lote.id]}
            acao={acao}
            cervejaId={cervejaId}
            semLote={semLote}
            estoqueOlist={estoqueOlist}
            destacado={lote.id === emDestaque}
            abrirFormulario={lote.id === doGrupo(reaproveitar)}
          />
        ))}
      </ul>
    </details>
  )
}

function LinhaLoteVendido({
  lote,
  zerou,
  acao,
  cervejaId,
  semLote,
  estoqueOlist,
  destacado,
  abrirFormulario,
}: {
  lote: LoteDaCerveja
  zerou: ZerouOLote | undefined
  acao: AcaoFormulario
  cervejaId: string
  semLote: number | null
  estoqueOlist: number | null
  destacado: boolean
  abrirFormulario: boolean
}) {
  const avisar = useAvisos()
  const [reaproveitando, setReaproveitando] = useState(abrirFormulario)
  const podeFicarEmBranco = semLote !== null && semLote > 0

  return (
    <li id={`lote-${lote.id}`} className={cn('scroll-mt-24 px-4 py-3 lg:px-5', destacado && 'bg-volt-50/60')}>
      <div className="flex min-h-[36px] flex-wrap items-center gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1">
          <p className="tipo-dado truncate text-[15px] font-semibold">{lote.lote}</p>
          <p className="mt-0.5 text-[13px] text-suave">
            Validade {formatarData(lote.validade)}
            {zerou ? ` · zerou em ${formatarData(zerou.em)} (${COMO_ZEROU[zerou.como]})` : ' · zerado'}
          </p>
        </div>
        {!reaproveitando && (
          <div className="flex shrink-0 gap-1.5">
            <Button tamanho="sm" variante="secundario" onClick={() => setReaproveitando(true)} title={`Reaproveitar o lote ${lote.lote}`}>
              <RotateCcw /> Reaproveitar
            </Button>
            <ActionButton
              acao={excluirLote.bind(null, lote.id)}
              titulo={`Excluir o lote ${lote.lote}`}
              confirmar={`Excluir o lote ${lote.lote}? Ele sai dos lotes vendidos (o que já aconteceu continua no histórico do produto).`}
            >
              <Trash2 />
            </ActionButton>
          </div>
        )}
      </div>

      {reaproveitando && (
        <ActionForm
          action={acao}
          mostrarSucesso={false}
          aoConcluir={(estado) => {
            setReaproveitando(false)
            if (estado.mensagem) avisar(estado.mensagem)
          }}
          classeMensagem="mt-3"
          className="mt-3 rounded-xl border border-linha bg-papel/60 p-3"
        >
          <input type="hidden" name="lotes.0.lote" value={lote.lote} />
          <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)] items-start gap-2 sm:grid-cols-[120px_180px_auto] sm:gap-3">
            <Field label="Quantidade" name="lotes.0.quantidade">
              <Input
                name="lotes.0.quantidade"
                inputMode="numeric"
                maxLength={9}
                placeholder={podeFicarEmBranco ? 'Restante' : 'Unidades'}
                autoComplete="off"
                autoFocus
                className="tipo-dado"
              />
            </Field>
            <Field label="Validade" name="lotes.0.validade">
              <Input name="lotes.0.validade" type="date" defaultValue={lote.validade} min="2000-01-01" max="2100-12-31" />
            </Field>
            <div className="col-span-full flex gap-1.5 sm:col-span-1 sm:mt-[26px]">
              <SubmitButton variante="escuro">Reaproveitar</SubmitButton>
              <Button variante="fantasma" onClick={() => setReaproveitando(false)}>
                Cancelar
              </Button>
            </div>
          </div>
          <ErroDoCampo name="lotes.0.lote" />
          <p className="mt-2 text-[12px] leading-[18px] text-suave">
            {semLote === null ? (
              'Informe quantas unidades chegaram deste lote.'
            ) : semLote > 0 ? (
              <>
                Há <strong>{formatarNumero(semLote)} un.</strong> na Olist ainda sem lote. Em branco, o lote recebe todas.
              </>
            ) : (
              <>
                {estoqueOlist !== null && estoqueOlist <= 0
                  ? 'A Olist está com 0 un. desta cerveja.'
                  : `Todas as ${formatarNumero(estoqueOlist ?? 0)} un. da Olist já estão em lotes.`}{' '}
                Se a cerveja chegou e ainda não entrou na Olist, use o{' '}
                <Link href={`/lotes/${cervejaId}/balanco`} className="font-semibold text-ink underline underline-offset-2">
                  Balanço de estoque
                </Link>{' '}
                e informe a contagem neste lote.
              </>
            )}{' '}
            O lote volta para a lista com o mesmo histórico. Nada muda na Olist.
          </p>
        </ActionForm>
      )}
    </li>
  )
}
