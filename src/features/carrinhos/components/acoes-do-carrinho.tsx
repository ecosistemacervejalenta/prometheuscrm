'use client'

import { Ban, Mail, MessageCircle, MessagesSquare, Undo2 } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'

import { classesControle } from '@/components/form/fields'
import { Button, ButtonLink } from '@/components/ui/button'
import { useAvisos } from '@/components/ui/toaster'
import { JanelaConfirmacao } from '@/features/email/components/janela-confirmacao'
import { cn } from '@/lib/utils'

import { chamarNoWhatsapp, enviarEmailAoCarrinho, marcarCarrinho } from '../actions'

export type CarrinhoDasAcoes = {
  id: string
  nome: string
  status: 'aberto' | 'recuperado' | 'perdido' | 'substituido' | 'ignorado' | 'concluido'
  /** Tem número e o WhatsApp não disse que ele é inválido. */
  temWhatsapp: boolean
  email: string | null
  conversaAtendimentoId: string | null
}

/**
 * Botões de um carrinho. `modo`:
 *   principal   — o botão da linha: chamar no WhatsApp (ou ver a conversa já aberta); sem WhatsApp, enviar e-mail;
 *   secundarias — dentro de "Ver detalhes": o outro canal e tirar da régua / devolver.
 * Tudo aqui é envio À MÃO: vale mesmo com as rotinas desligadas, e pede confirmação antes de sair.
 */
export function AcoesDoCarrinho({
  carrinho,
  modo,
  modeloWhatsapp,
  rotinasDeEmail,
  whatsappPronto,
  emailPronto,
}: {
  carrinho: CarrinhoDasAcoes
  modo: 'principal' | 'secundarias'
  /** Texto que abre na janela do WhatsApp (o da primeira rotina de WhatsApp, ou o padrão). */
  modeloWhatsapp: string
  rotinasDeEmail: Array<{ id: string; nome: string }>
  whatsappPronto: boolean
  emailPronto: boolean
}) {
  const router = useRouter()
  const avisar = useAvisos()
  const [janela, setJanela] = useState<'whatsapp' | 'email' | null>(null)
  const [texto, setTexto] = useState(modeloWhatsapp)
  const [rotina, setRotina] = useState('')
  const [erro, setErro] = useState<string | null>(null)
  const [pendente, iniciar] = useTransition()

  if (carrinho.status === 'recuperado' || carrinho.status === 'concluido') return null
  const podeWhatsapp = carrinho.temWhatsapp && whatsappPronto
  const podeEmail = Boolean(carrinho.email) && emailPronto
  const fechar = () => {
    if (pendente) return
    setJanela(null)
    setErro(null)
  }

  const botaoWhatsapp = carrinho.conversaAtendimentoId ? (
    <ButtonLink href={`/atendimento?id=${carrinho.conversaAtendimentoId}`} tamanho="sm" variante="secundario">
      <MessagesSquare aria-hidden /> Ver conversa
    </ButtonLink>
  ) : podeWhatsapp ? (
    <Button tamanho="sm" variante={modo === 'principal' ? 'whatsapp' : 'secundario'} onClick={() => setJanela('whatsapp')}>
      <MessageCircle aria-hidden /> Chamar no WhatsApp
    </Button>
  ) : null
  const botaoEmail = podeEmail ? (
    <Button tamanho="sm" variante="secundario" onClick={() => setJanela('email')}>
      <Mail aria-hidden /> Enviar e-mail
    </Button>
  ) : null

  const marcar = (acao: 'ignorar' | 'reabrir') =>
    iniciar(async () => {
      const r = await marcarCarrinho(carrinho.id, acao)
      avisar(r.mensagem ?? (r.ok ? 'Feito.' : 'Não foi possível.'), r.ok ? 'sucesso' : 'erro')
      router.refresh()
    })

  return (
    <>
      {modo === 'principal' ? (
        (botaoWhatsapp ?? botaoEmail)
      ) : (
        <div className="flex flex-wrap gap-2">
          {/* O outro canal: na linha já está o WhatsApp (quando há); aqui fica o e-mail. */}
          {(botaoWhatsapp ? botaoEmail : null) ?? null}
          {carrinho.conversaAtendimentoId && podeWhatsapp && (
            <Button tamanho="sm" variante="secundario" onClick={() => setJanela('whatsapp')}>
              <MessageCircle aria-hidden /> Mandar outra mensagem
            </Button>
          )}
          {carrinho.status === 'aberto' && (
            <Button tamanho="sm" variante="fantasma" carregando={pendente && !janela} onClick={() => marcar('ignorar')} title="Tira este carrinho da régua: ele não recebe mais lembretes automáticos">
              <Ban aria-hidden /> Não insistir
            </Button>
          )}
          {(carrinho.status === 'ignorado' || carrinho.status === 'perdido') && (
            <Button tamanho="sm" variante="fantasma" carregando={pendente && !janela} onClick={() => marcar('reabrir')}>
              <Undo2 aria-hidden /> Devolver à lista
            </Button>
          )}
        </div>
      )}

      {janela === 'whatsapp' && (
      <JanelaConfirmacao
        aberta
        aoFechar={fechar}
        titulo={`Chamar ${carrinho.nome} no WhatsApp`}
        descricao="Sai agora pelo WhatsApp da loja, assinada como no Atendimento. Se a conversa ainda não tem responsável, ela fica com você."
        rotuloConfirmar="Enviar e abrir conversa"
        variante="whatsapp"
        carregando={pendente}
        desabilitarConfirmar={texto.trim().length < 5}
        aoConfirmar={() =>
          iniciar(async () => {
            setErro(null)
            const r = await chamarNoWhatsapp(carrinho.id, texto)
            if (r.ok && r.atendimentoId) {
              avisar(r.mensagem ?? 'Mensagem enviada.')
              router.push(`/atendimento?id=${r.atendimentoId}`)
              return
            }
            setErro(r.mensagem ?? 'Não foi possível enviar.')
            router.refresh()
          })
        }
      >
        <label className="block">
          <span className="mb-1.5 block text-[13px] font-semibold">Mensagem</span>
          <textarea value={texto} onChange={(e) => setTexto(e.target.value)} rows={9} maxLength={3500} className={cn(classesControle, 'py-2.5 leading-6')} />
        </label>
        <p className="text-[13px] text-suave">
          <code className="tipo-dado">{'{link}'}</code> vira o link que abre o carrinho do cliente; <code className="tipo-dado">{'{nome}'}</code> e{' '}
          <code className="tipo-dado">{'{itens}'}</code> também são trocados na hora. O estoque é conferido na Shopify antes de sair:{' '}
          <code className="tipo-dado">{'{itens}'}</code> leva só o que ainda tem, o que esgotou vira um aviso com outras opções e, se tudo esgotou, sai esse aviso no lugar do
          carrinho.
        </p>
        {erro && <p className="rounded-lg bg-perigo-50 px-3 py-2 text-[13px] font-medium text-perigo">{erro}</p>}
      </JanelaConfirmacao>
      )}

      {janela === 'email' && (
      <JanelaConfirmacao
        aberta
        aoFechar={fechar}
        titulo={`Enviar e-mail para ${carrinho.nome}`}
        descricao={carrinho.email ?? undefined}
        rotuloConfirmar="Enviar e-mail agora"
        carregando={pendente}
        aoConfirmar={() =>
          iniciar(async () => {
            setErro(null)
            const r = await enviarEmailAoCarrinho(carrinho.id, rotina || null)
            if (r.ok) {
              avisar(r.mensagem ?? 'E-mail enviado.')
              setJanela(null)
            } else setErro(r.mensagem ?? 'Não foi possível enviar.')
            router.refresh()
          })
        }
      >
        <p>
          O e-mail leva a lista do que ficou no carrinho, o total e o botão que abre o checkout. O estoque é conferido na Shopify antes de sair: o que esgotou aparece como
          esgotado (fora do total), com o convite para outras opções.
        </p>
        {rotinasDeEmail.length > 0 && (
          <label className="block">
            <span className="mb-1.5 block text-[13px] font-semibold">Texto do e-mail</span>
            <select value={rotina} onChange={(e) => setRotina(e.target.value)} className={cn(classesControle, 'h-11')}>
              <option value="">Texto padrão</option>
              {rotinasDeEmail.map((r) => (
                <option key={r.id} value={r.id}>
                  Da rotina “{r.nome}”
                </option>
              ))}
            </select>
          </label>
        )}
        {erro && <p className="rounded-lg bg-perigo-50 px-3 py-2 text-[13px] font-medium text-perigo">{erro}</p>}
      </JanelaConfirmacao>
      )}
    </>
  )
}
