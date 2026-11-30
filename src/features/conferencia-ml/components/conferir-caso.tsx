'use client'

import { Check } from 'lucide-react'
import { useState } from 'react'

import { ActionForm, SubmitButton, type AcaoFormulario } from '@/components/form/action-form'
import { Input } from '@/components/form/fields'
import { Button } from '@/components/ui/button'
import { useAvisos } from '@/components/ui/toaster'

/**
 * "Marcar como conferido": abre um campo para a observação (opcional) e confirma. O caso sai da
 * lista "para acompanhar"; se surgir uma pendência nova no Mercado Livre, ele volta sozinho.
 */
export function ConferirCaso({ acao, destaque }: { acao: AcaoFormulario; destaque: boolean }) {
  const [aberto, setAberto] = useState(false)
  const avisar = useAvisos()

  if (!aberto) {
    return (
      <Button type="button" variante={destaque ? 'escuro' : 'secundario'} tamanho="sm" onClick={() => setAberto(true)}>
        <Check aria-hidden /> Marcar como conferido
      </Button>
    )
  }
  return (
    <ActionForm
      action={acao}
      className="flex w-full flex-wrap items-center gap-2"
      mostrarSucesso={false}
      classeMensagem="w-full"
      aoConcluir={(estado) => {
        setAberto(false)
        if (estado.mensagem) avisar(estado.mensagem, 'sucesso')
      }}
    >
      <label className="block min-w-0 flex-1 basis-64">
        <span className="sr-only">Observação (opcional)</span>
        <Input name="nota" autoFocus autoComplete="off" maxLength={2000} placeholder="Observação (opcional): ex. o crédito caiu em 19/10" className="h-9 text-[13px] lg:h-8" />
      </label>
      <SubmitButton variante="escuro" tamanho="sm">
        <Check aria-hidden /> Confirmar
      </SubmitButton>
      <Button type="button" variante="fantasma" tamanho="sm" onClick={() => setAberto(false)}>
        Cancelar
      </Button>
    </ActionForm>
  )
}
