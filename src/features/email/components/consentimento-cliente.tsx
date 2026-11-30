'use client'

import { MailCheck, MailX, X } from 'lucide-react'
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'

import { ActionForm, SubmitButton } from '@/components/form/action-form'
import { Field, Textarea } from '@/components/form/fields'
import { Button } from '@/components/ui/button'
import { useAvisos } from '@/components/ui/toaster'

import { descadastrarClienteEmail, registrarAceiteEmail } from '../actions'
import { MotivoDesabilitado } from './interruptor'

function Janela({ aberta, aoFechar, titulo, children }: { aberta: boolean; aoFechar: () => void; titulo: string; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (aberta && !d.open) d.showModal()
    if (!aberta && d.open) d.close()
  }, [aberta])
  return (
    <dialog
      ref={ref}
      aria-labelledby={id}
      onClose={() => aberta && aoFechar()}
      className="m-auto w-[min(480px,calc(100vw-32px))] rounded-cartao bg-superficie p-0 text-ink shadow-flutuante backdrop:bg-ink/50"
    >
      <div className="flex items-start justify-between gap-3 border-b border-linha px-5 pt-4 pb-3.5">
        <h2 id={id} className="tipo-h3">
          {titulo}
        </h2>
        <Button variante="fantasma" tamanho="icone" aria-label="Fechar" onClick={aoFechar}>
          <X aria-hidden />
        </Button>
      </div>
      <div className="px-5 py-4">{aberta && children}</div>
    </dialog>
  )
}

/**
 * "Registrar aceite" (a equipe diz como o cliente aceitou — obrigatório) e "Descadastrar"
 * (registrar_consentimento_email). Toda a equipe pode; o registro guarda quem fez.
 */
export function ConsentimentoCliente({
  clienteId,
  podeAceitar,
  podeDescadastrar,
  semEmail,
}: {
  clienteId: string
  podeAceitar: boolean
  podeDescadastrar: boolean
  semEmail: boolean
}) {
  const avisar = useAvisos()
  const [janela, setJanela] = useState<'aceite' | 'descadastro' | null>(null)
  const fechar = () => setJanela(null)

  return (
    <>
      <div className="flex flex-wrap gap-2">
        {podeAceitar && (
          <Button tamanho="sm" onClick={() => setJanela('aceite')} disabled={semEmail} aria-describedby={semEmail ? 'motivo-aceite-email' : undefined}>
            <MailCheck /> Registrar aceite
          </Button>
        )}
        {podeAceitar && semEmail && (
          <MotivoDesabilitado id="motivo-aceite-email" className="w-full">
            Cadastre o e-mail do cliente para registrar o aceite.
          </MotivoDesabilitado>
        )}
        {podeDescadastrar && (
          <Button tamanho="sm" variante="perigo" onClick={() => setJanela('descadastro')}>
            <MailX /> Descadastrar
          </Button>
        )}
      </div>

      <Janela aberta={janela === 'aceite'} aoFechar={fechar} titulo="Registrar que o cliente aceitou">
        <ActionForm
          action={registrarAceiteEmail}
          mostrarSucesso={false}
          aoConcluir={(e) => {
            avisar(e.mensagem ?? 'Aceite registrado.')
            fechar()
          }}
          className="space-y-4"
        >
          <input type="hidden" name="cliente_id" value={clienteId} />
          <Field label="Como o cliente aceitou?" name="nota" obrigatorio dica='Ex.: "pediu pelo WhatsApp em 27/11" ou "marcou no cadastro da pré-venda". Fica guardado com o seu nome.'>
            <Textarea name="nota" rows={3} maxLength={500} required />
          </Field>
          <p className="text-[13px] text-suave">Se o cliente tinha se descadastrado, o aceite novo desfaz o descadastro.</p>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button onClick={fechar}>Cancelar</Button>
            <SubmitButton variante="escuro">
              <MailCheck /> Registrar aceite
            </SubmitButton>
          </div>
        </ActionForm>
      </Janela>

      <Janela aberta={janela === 'descadastro'} aoFechar={fechar} titulo="Descadastrar dos e-mails?">
        <ActionForm
          action={descadastrarClienteEmail}
          mostrarSucesso={false}
          aoConcluir={(e) => {
            avisar(e.mensagem ?? 'Cliente descadastrado.')
            fechar()
          }}
          className="space-y-4"
        >
          <input type="hidden" name="cliente_id" value={clienteId} />
          <p className="text-[14px]">O cliente para de receber campanhas e rotinas de e-mail do Cerveja Lenta. Só volta com um aceite novo.</p>
          <Field label="Motivo" name="nota" dica='Opcional. Ex.: "pediu pelo WhatsApp para não receber".'>
            <Textarea name="nota" rows={2} maxLength={500} />
          </Field>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button onClick={fechar}>Cancelar</Button>
            <SubmitButton variante="perigo">
              <MailX /> Descadastrar
            </SubmitButton>
          </div>
        </ActionForm>
      </Janela>
    </>
  )
}
