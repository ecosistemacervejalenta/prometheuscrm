'use client'

import { LoaderCircle } from 'lucide-react'

import { Alert } from '@/components/ui/alert'
import { formatarNumero, plural } from '@/lib/format'

import type { EntradaImediata } from '../tipos'

/**
 * Texto da confirmação de ligar/disparar: quantos clientes entram de imediato (sem repetir o mesmo
 * cliente entre rotinas) e, no modo de teste, quem recebe de fato.
 */
export function ResumoEntrada({
  entrada,
  contando,
  acao,
}: {
  entrada: EntradaImediata | null
  contando: boolean
  /** "ligar" (rotina ou chave geral) ou "executar" (Executar agora). */
  acao: 'ligar' | 'executar'
}) {
  if (contando || !entrada) {
    return (
      <p className="flex items-center gap-2 text-suave">
        <LoaderCircle className="size-4 animate-spin" aria-hidden /> Contando quem entra agora…
      </p>
    )
  }
  if (!entrada.ok) return <Alert tom="erro">{entrada.mensagem ?? 'Não foi possível contar agora.'}</Alert>

  const total = entrada.clientes + entrada.naFila
  return (
    <>
      <p className="rounded-xl bg-papel px-4 py-3">
        <span className="tipo-numero mr-1.5 text-[22px] leading-7">{formatarNumero(total)}</span>
        {entrada.modoTeste
          ? total === 1
            ? 'cliente bate com a regra agora.'
            : 'clientes batem com a regra agora.'
          : acao === 'executar'
            ? total === 1
              ? 'cliente recebe agora.'
              : 'clientes recebem agora.'
            : total === 1
              ? 'cliente entra na fila de imediato.'
              : 'clientes entram na fila de imediato.'}
        {entrada.naFila > 0 && (
          <span className="block text-[13px] text-suave">
            {plural(entrada.clientes, 'novo', 'novos')} das rotinas ligadas + {plural(entrada.naFila, 'que já esperava', 'que já esperavam')} na fila.
          </span>
        )}
        {(entrada.antigosNaFila ?? 0) > 0 && (
          <span className="block text-[13px] text-suave">
            {plural(entrada.antigosNaFila ?? 0, 'item de evento', 'itens de evento')} (cliente novo, compra) que esperava(m) na fila{' '}
            {entrada.antigosNaFila === 1 ? 'é pulado' : 'são pulados'}: eventos de antes de ligar não são enviados.
          </span>
        )}
        {total === 0 && acao === 'ligar' && (
          <span className="block text-[13px] text-suave">Ninguém de imediato: só o que acontecer depois de ligar (ou quem entrar na regra) recebe.</span>
        )}
        {total === 0 && acao === 'executar' && (
          <span className="block text-[13px] text-suave">Ninguém novo: quem bate com a regra já recebeu ou está bloqueado.</span>
        )}
      </p>
      {entrada.modoTeste && (
        <Alert tom="alerta" titulo="Modo de teste ligado">
          {acao === 'executar' ? (
            <>
              Só entram os e-mails de teste: {plural(entrada.deTeste, 'recebe', 'recebem')} de fato
              {entrada.emailsTeste.length ? ` (${entrada.emailsTeste.join(', ')})` : ''}. Os clientes reais ficam livres para o disparo de verdade.
            </>
          ) : (
            <>
              Só os e-mails de teste entram na fila e recebem de fato ({formatarNumero(entrada.deTeste)} destes). Os clientes reais não
              entram — e, ao sair do modo de teste, o que aconteceu antes não é enviado.
            </>
          )}
        </Alert>
      )}
    </>
  )
}
