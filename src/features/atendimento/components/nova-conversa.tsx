'use client'

import { MessageSquarePlus, MessagesSquare, Send, X } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useId, useRef, useState, useTransition } from 'react'

import { classesControle } from '@/components/form/fields'
import { Button } from '@/components/ui/button'
import { useAvisos } from '@/components/ui/toaster'
import { cn } from '@/lib/utils'
import { mascararWhatsapp } from '@/lib/whatsapp'

import { iniciarConversa } from '../actions'

/** Aceita o número colado do WhatsApp ("+55 11 98765-4321") ou com zero na frente ("011..."). */
function mascarar(valor: string) {
  let d = valor.replace(/\D/g, '').replace(/^0+/, '')
  if (d.length > 11 && d.startsWith('55')) d = d.slice(2)
  return mascararWhatsapp(d)
}

/**
 * "Nova conversa": chama pelo WhatsApp da loja um número que ainda não escreveu (ou que já
 * conversa — aí entra na mesma conversa). Abre como ícone no topo da lista (igual ao WhatsApp Web)
 * ou como botão no painel vazio do computador.
 */
export function NovaConversa({ comoBotao = false }: { comoBotao?: boolean }) {
  const janela = useRef<HTMLDialogElement>(null)
  const id = useId()
  const router = useRouter()
  const avisar = useAvisos()
  const [numero, setNumero] = useState('')
  const [nome, setNome] = useState('')
  const [texto, setTexto] = useState('')
  const [erro, setErro] = useState<string | null>(null)
  const [acao, setAcao] = useState<'enviar' | 'abrir' | null>(null)
  const [pendente, iniciar] = useTransition()
  const numeroCompleto = numero.replace(/\D/g, '').length >= 10

  function abrirJanela() {
    setNumero('')
    setNome('')
    setTexto('')
    setErro(null)
    janela.current?.showModal()
  }

  function conversar(enviar: boolean) {
    setErro(null)
    setAcao(enviar ? 'enviar' : 'abrir')
    iniciar(async () => {
      const r = await iniciarConversa({ whatsapp: numero, nome: nome.trim() || null, texto: enviar ? texto : null })
      if (!r.atendimentoId) {
        setErro(r.mensagem ?? 'Não foi possível abrir a conversa.')
        return
      }
      // Envio que falhou fica na conversa com "Tentar de novo": abre do mesmo jeito.
      if (!r.ok) avisar(r.mensagem ?? 'A mensagem não foi enviada.', 'erro')
      else if (r.comOutro) avisar(`${r.responsavel ?? 'Outra pessoa da equipe'} já atende este cliente: a conversa continua com ela.`)
      else if (enviar) avisar('Mensagem enviada pelo WhatsApp da loja.')
      janela.current?.close()
      router.push(`/atendimento?aba=abertos&id=${r.atendimentoId}`)
    })
  }

  return (
    <>
      {comoBotao ? (
        <Button tamanho="sm" onClick={abrirJanela}>
          <MessageSquarePlus /> Nova conversa
        </Button>
      ) : (
        <button
          type="button"
          onClick={abrirJanela}
          aria-label="Nova conversa"
          title="Nova conversa: chamar um número no WhatsApp"
          className="grid size-8 shrink-0 place-items-center rounded-lg text-suave transition-colors hover:bg-ink/5 hover:text-ink"
        >
          <MessageSquarePlus className="size-4" aria-hidden />
        </button>
      )}
      <dialog
        ref={janela}
        aria-labelledby={`${id}-titulo`}
        onCancel={(e) => pendente && e.preventDefault()}
        className="m-auto w-[min(520px,calc(100vw-32px))] rounded-cartao bg-superficie p-0 text-left text-ink shadow-flutuante backdrop:bg-ink/50"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault()
            conversar(Boolean(texto.trim()))
          }}
        >
          <div className="flex items-start justify-between gap-3 border-b border-linha px-5 pt-4 pb-3.5">
            <div className="min-w-0">
              <h2 id={`${id}-titulo`} className="tipo-h3">
                Nova conversa
              </h2>
              <p className="mt-0.5 text-[13px] text-suave">Chame um cliente pelo WhatsApp de atendimento da loja.</p>
            </div>
            <Button variante="fantasma" tamanho="icone" aria-label="Fechar" disabled={pendente} onClick={() => janela.current?.close()}>
              <X aria-hidden />
            </Button>
          </div>

          <div className="space-y-3.5 px-5 py-4">
            <div className="grid gap-3.5 sm:grid-cols-2">
              <div>
                <label htmlFor={`${id}-numero`} className="mb-1.5 block text-[13px] font-semibold">
                  WhatsApp<span className="ml-0.5 text-perigo" aria-hidden>*</span>
                </label>
                <input
                  id={`${id}-numero`}
                  value={numero}
                  onChange={(e) => setNumero(mascarar(e.target.value))}
                  inputMode="tel"
                  autoComplete="off"
                  placeholder="(11) 98765-4321"
                  required
                  className={cn(classesControle, 'h-11 tipo-dado')}
                />
              </div>
              <div>
                <label htmlFor={`${id}-nome`} className="mb-1.5 block text-[13px] font-semibold">
                  Nome <span className="font-normal text-suave">(opcional)</span>
                </label>
                <input
                  id={`${id}-nome`}
                  value={nome}
                  onChange={(e) => setNome(e.target.value)}
                  maxLength={80}
                  autoComplete="off"
                  placeholder="Como aparece na lista"
                  className={cn(classesControle, 'h-11')}
                />
              </div>
            </div>
            <div>
              <label htmlFor={`${id}-texto`} className="mb-1.5 block text-[13px] font-semibold">
                Mensagem <span className="font-normal text-suave">(opcional)</span>
              </label>
              <textarea
                id={`${id}-texto`}
                value={texto}
                onChange={(e) => setTexto(e.target.value)}
                rows={5}
                maxLength={4000}
                placeholder="Olá! Aqui é da Cerveja Lenta…"
                className={cn(classesControle, 'resize-y py-2.5 leading-6')}
              />
              <p className="mt-1.5 text-[13px] text-suave">
                Sai com o seu nome em negrito no começo, como no Atendimento. Sem mensagem, a conversa só abre para você escrever lá.
              </p>
            </div>
            {erro && (
              <p role="alert" className="rounded-xl bg-perigo-50 px-3.5 py-2.5 text-[13px] font-medium text-perigo">
                {erro}
              </p>
            )}
          </div>

          <div className="flex flex-col-reverse gap-2 border-t border-linha px-5 py-3.5 sm:flex-row sm:justify-end">
            <Button
              variante="secundario"
              disabled={pendente || !numeroCompleto}
              carregando={pendente && acao === 'abrir'}
              onClick={() => conversar(false)}
            >
              <MessagesSquare /> Só abrir a conversa
            </Button>
            <Button
              type="submit"
              variante="whatsapp"
              disabled={pendente || !numeroCompleto || !texto.trim()}
              carregando={pendente && acao === 'enviar'}
            >
              <Send /> Enviar e abrir conversa
            </Button>
          </div>
        </form>
      </dialog>
    </>
  )
}
