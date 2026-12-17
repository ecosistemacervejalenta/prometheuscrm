import { FileCheck2, FileClock, FileWarning, FileX } from 'lucide-react'
import Link from 'next/link'
import type { ReactNode } from 'react'

import { cn } from '@/lib/utils'

import type { NotaNaLista } from '../olist-corpo'

const base = 'inline-flex h-6 max-w-full items-center gap-1 rounded-full px-2 text-xs font-semibold whitespace-nowrap'

/**
 * Nota fiscal do pedido do Grupo VIP, para bater o olho nas listas: cheia e verde quando a nota
 * já foi emitida na Olist; tracejada enquanto falta emitir. Com `href`, leva ao pedido (onde a
 * nota é gerada).
 */
export function EtiquetaNota({ nota, href }: { nota: NotaNaLista | null | undefined; href?: string }) {
  if (!nota) return null

  let classes: string
  let titulo: string
  let conteudo: ReactNode

  switch (nota.tipo) {
    case 'liberado':
      classes = 'bg-sucesso-50 text-ink ring-1 ring-inset ring-sucesso/40'
      titulo = `Nota${nota.numero ? ` nº ${nota.numero}` : ''} emitida na Olist · liberado para envio`
      conteudo = (
        <>
          <FileCheck2 className="size-3.5 shrink-0 text-sucesso" aria-hidden />
          Nota{nota.numero ? <span className="tipo-dado text-xs font-semibold">{nota.numero}</span> : ' emitida'}
        </>
      )
      break
    case 'gerando':
      classes = 'bg-alerta-50 text-ink ring-1 ring-inset ring-alerta/40'
      titulo = 'A nota está sendo gerada na Olist'
      conteudo = (
        <>
          <FileClock className="size-3.5 shrink-0 text-alerta" aria-hidden />
          Gerando nota…
        </>
      )
      break
    case 'erro':
      classes = 'bg-perigo-50 text-ink ring-1 ring-inset ring-perigo/40'
      titulo = nota.erro
      conteudo = (
        <>
          <FileWarning className="size-3.5 shrink-0 text-perigo" aria-hidden />
          Erro na nota
        </>
      )
      break
    case 'bloqueado':
      classes = 'border border-dashed border-linha-forte text-suave'
      titulo = `Ainda sem nota fiscal: ${nota.motivo.toLowerCase()}`
      conteudo = (
        <>
          <FileX className="size-3.5 shrink-0" aria-hidden />
          {nota.motivo === 'Sem CPF' ? 'Nota: falta CPF' : nota.motivo === 'Endereço incompleto' ? 'Nota: falta endereço' : 'Sem nota'}
        </>
      )
      break
    case 'pronto':
      classes = 'border border-dashed border-linha-forte text-suave'
      titulo = 'Pago e pronto para a nota: gere pelo pedido ou em lote na tela Pedidos'
      conteudo = (
        <>
          <FileX className="size-3.5 shrink-0" aria-hidden />
          Sem nota
        </>
      )
      break
  }

  if (!href) {
    return (
      <span title={titulo} className={cn(base, classes)}>
        {conteudo}
      </span>
    )
  }
  return (
    <Link href={href} title={titulo} className={cn(base, classes, 'hover:brightness-95')}>
      {conteudo}
    </Link>
  )
}
