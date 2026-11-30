'use client'

import { FlaskConical, KeyRound, Save } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useId, useState, useTransition } from 'react'

import { ActionForm, SubmitButton } from '@/components/form/action-form'
import { Field, Input, Textarea } from '@/components/form/fields'
import { Alert } from '@/components/ui/alert'
import { useAvisos } from '@/components/ui/toaster'
import { plural } from '@/lib/format'
import { cn } from '@/lib/utils'

import { definirModoTesteEmail, salvarChaveResend, salvarConfigEmail } from '../actions'
import type { ResumoSairDoTeste } from '../tipos'
import { Interruptor, MotivoDesabilitado } from './interruptor'
import { JanelaConfirmacao } from './janela-confirmacao'

/** Colar a chave da API do Resend (re_...). O servidor confere na hora. */
export function FormularioChaveResend({ conectado }: { conectado: boolean }) {
  return (
    <ActionForm action={salvarChaveResend} limparAoConcluir className="space-y-3">
      <Field
        label={conectado ? 'Trocar a chave da API' : 'Chave da API do Resend'}
        name="chave"
        dica="No Resend: API Keys › Create API Key (permissão Full access). Começa com “re_”. Fica guardada no cofre do banco."
      >
        <Input name="chave" type="password" autoComplete="off" spellCheck={false} placeholder="re_..." className="tipo-dado" />
      </Field>
      <SubmitButton variante={conectado ? 'secundario' : 'primario'}>
        <KeyRound /> {conectado ? 'Trocar e conferir' : 'Salvar e conferir'}
      </SubmitButton>
    </ActionForm>
  )
}

export type ValoresEnvio = {
  emails_teste: string[]
  quem_recebe: string
  limite_frequencia_dias: number
  reserva_testes: number
  responder_para: string | null
  rodape_empresa: string | null
}

/** Regras de envio: e-mails de teste, quem recebe, frequência das rotinas, reserva, responder para e rodapé. */
export function FormularioEnvioEmail({ valores, ehAdmin }: { valores: ValoresEnvio; ehAdmin: boolean }) {
  const [quem, setQuem] = useState(valores.quem_recebe)

  return (
    <ActionForm action={salvarConfigEmail} className="space-y-5">
      <fieldset disabled={!ehAdmin} className="min-w-0 space-y-5">
        <Field
          label="E-mails de teste"
          name="emails_teste"
          dica="Um por linha (até 10). No modo de teste, campanhas e rotinas só saem para estes endereços. O primeiro é o padrão do “Enviar teste”."
        >
          <Textarea name="emails_teste" rows={3} defaultValue={valores.emails_teste.join('\n')} placeholder={'voce@cervejalenta.com.br\nsocio@cervejalenta.com.br'} className="tipo-dado text-[14px]" />
        </Field>

        <div>
          <p className="mb-1.5 text-[13px] font-semibold">Quem recebe</p>
          <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Quem recebe">
            {(
              [
                { valor: 'nao_recusaram', titulo: 'Clientes que não recusaram', descricao: 'Todo cliente com e-mail, menos quem recusou, descadastrou, deu bounce ou marcou spam.' },
                { valor: 'inscritos', titulo: 'Só quem aceitou', descricao: 'Só quem marcou “aceito receber” na Shopify ou teve o aceite registrado pela equipe.' },
              ] as const
            ).map((o) => (
              <label
                key={o.valor}
                className={cn(
                  'flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition-colors',
                  quem === o.valor ? 'border-ink bg-ink/[0.03]' : 'border-linha hover:border-ink/40',
                )}
              >
                <input
                  type="radio"
                  name="quem_recebe"
                  value={o.valor}
                  checked={quem === o.valor}
                  onChange={() => setQuem(o.valor)}
                  className="mt-1 size-4 accent-[#0a0e14]"
                />
                <span>
                  <span className="block text-sm font-semibold">{o.titulo}</span>
                  <span className="block text-[13px] text-suave">{o.descricao}</span>
                </span>
              </label>
            ))}
          </div>
          {quem === 'nao_recusaram' && (
            <p className="mt-2 rounded-xl bg-alerta-50 px-3.5 py-2.5 text-[13px] text-ink/80">
              A política do Resend pede aceite explícito; reclamações acima de 0,08% podem suspender a conta (dividida com o Sopro Dourado).
            </p>
          )}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Limite das rotinas" name="limite_frequencia_dias" dica="No máximo 1 e-mail automático por cliente a cada X dias (0 = sem limite).">
            <Input name="limite_frequencia_dias" type="number" inputMode="numeric" min={0} max={90} defaultValue={valores.limite_frequencia_dias} className="tipo-dado" />
          </Field>
          <Field label="Reserva para testes" name="reserva_testes" dica="E-mails do dia guardados para testes (as rotinas não usam).">
            <Input name="reserva_testes" type="number" inputMode="numeric" min={0} max={100} defaultValue={valores.reserva_testes} className="tipo-dado" />
          </Field>
        </div>

        <Field label="Responder para" name="responder_para" dica="Opcional. Para onde vão as respostas dos clientes.">
          <Input name="responder_para" type="email" inputMode="email" defaultValue={valores.responder_para ?? ''} placeholder="contato@cervejalenta.com.br" />
        </Field>

        <Field
          label="Rodapé da empresa"
          name="rodape_empresa"
          dica="Razão social, CNPJ e endereço — vão no rodapé de todo e-mail ({{rodape_empresa}}). Obrigatório para sair do modo de teste."
        >
          <Textarea
            name="rodape_empresa"
            rows={3}
            maxLength={400}
            defaultValue={valores.rodape_empresa ?? ''}
            placeholder={'Cerveja Lenta Comércio de Bebidas Ltda. · CNPJ 00.000.000/0001-00\nRua Exemplo, 123 — São Paulo/SP — CEP 00000-000'}
          />
        </Field>
      </fieldset>
      {ehAdmin && (
        <SubmitButton variante="secundario">
          <Save /> Salvar regras de envio
        </SubmitButton>
      )}
    </ActionForm>
  )
}

const MOTIVO_MODO_TESTE = 'Só administradores mudam o modo de teste.'

/**
 * Modo de teste: ligar é direto; desligar pede confirmação ("vão para clientes reais"), com os
 * números do que está esperando (campanhas agendadas e fila das rotinas).
 * O banco só deixa desligar com o Resend conferido e o rodapé preenchido.
 */
export function ModoTesteEmail({
  ligado,
  ehAdmin,
  pendencias,
  resumo,
}: {
  ligado: boolean
  ehAdmin: boolean
  /** O que falta para sair do modo de teste (mostrado na confirmação). */
  pendencias: string[]
  /** Campanhas agendadas e itens na fila agora (null = não deu para ler). */
  resumo: ResumoSairDoTeste | null
}) {
  const router = useRouter()
  const avisar = useAvisos()
  const [aberta, setAberta] = useState(false)
  const [pendente, iniciar] = useTransition()
  const idMotivo = useId()

  function definir(valor: boolean) {
    iniciar(async () => {
      try {
        const r = await definirModoTesteEmail(valor)
        avisar(r.mensagem, r.ok ? 'sucesso' : 'erro')
        if (r.ok) {
          setAberta(false)
          router.refresh()
        }
      } catch {
        avisar('A conexão falhou. Tente de novo.', 'erro')
      }
    })
  }

  return (
    <>
      <span className="inline-flex flex-col items-start gap-1">
        <span className="inline-flex items-center gap-2.5">
          <Interruptor
            ligado={ligado}
            rotulo={ligado ? 'Sair do modo de teste' : 'Ligar o modo de teste'}
            desabilitado={!ehAdmin}
            motivo={MOTIVO_MODO_TESTE}
            motivoAbaixo={false}
            idMotivo={idMotivo}
            carregando={pendente && !aberta}
            aoAlternar={() => (ligado ? setAberta(true) : definir(true))}
          />
          <span className={cn('text-[13px] font-semibold', ligado ? 'text-alerta' : 'text-sucesso')}>{ligado ? 'Ligado' : 'Desligado'}</span>
        </span>
        {!ehAdmin && <MotivoDesabilitado id={idMotivo}>{MOTIVO_MODO_TESTE}</MotivoDesabilitado>}
      </span>
      <JanelaConfirmacao
        aberta={aberta}
        aoFechar={() => setAberta(false)}
        titulo="Sair do modo de teste?"
        rotuloConfirmar={
          <>
            <FlaskConical /> Sair do modo de teste
          </>
        }
        variante="perigo"
        aoConfirmar={() => definir(false)}
        carregando={pendente}
        desabilitarConfirmar={pendencias.length > 0}
      >
        <p className="font-semibold">A partir de agora campanhas e rotinas vão para clientes reais.</p>
        {resumo ? (
          <ul className="space-y-1.5 rounded-xl bg-papel px-4 py-3 text-[13px]">
            {resumo.agendadasEmTeste > 0 && (
              <li>
                <strong>{plural(resumo.agendadasEmTeste, 'campanha agendada', 'campanhas agendadas')} em teste</strong>{' '}
                {resumo.agendadasEmTeste === 1 ? 'continua' : 'continuam'} em teste: só os e-mails de teste recebem. Para mandar aos clientes,
                cancele e confirme de novo depois de sair do teste.
              </li>
            )}
            {resumo.agendadasReais > 0 && (
              <li>
                <strong>{plural(resumo.agendadasReais, 'campanha agendada', 'campanhas agendadas')} fora do teste</strong>:{' '}
                {resumo.agendadasReais === 1 ? 'vai' : 'vão'} para os clientes reais na hora marcada.
              </li>
            )}
            {resumo.agendadasEmTeste + resumo.agendadasReais === 0 && <li>Nenhuma campanha agendada.</li>}
            <li>
              {resumo.pendentesFila > 0 ? (
                <>
                  <strong>{plural(resumo.pendentesFila, 'e-mail esperando', 'e-mails esperando')}</strong> na fila das rotinas: saem para quem
                  está neles. Para não sair nada, use “Parar toda a fila” em E-mail › Rotinas.
                </>
              ) : (
                'Nenhum e-mail esperando na fila das rotinas.'
              )}
            </li>
          </ul>
        ) : (
          <Alert tom="alerta">Não deu para ler agora quantas campanhas estão agendadas e quantos itens esperam na fila. Confira em E-mail antes de sair do teste.</Alert>
        )}
        <p className="text-[13px] text-suave">
          Eventos de antes desta mudança não são enviados: clientes novos e compras que aconteceram durante o teste não disparam as rotinas
          depois. Só conta o que acontecer a partir de agora. Dá para voltar ao modo de teste a qualquer hora.
        </p>
        {pendencias.length > 0 && (
          <Alert tom="alerta" titulo="Antes de sair do modo de teste">
            <ul className="mt-0.5 space-y-0.5">
              {pendencias.map((p) => (
                <li key={p}>• {p}</li>
              ))}
            </ul>
          </Alert>
        )}
      </JanelaConfirmacao>
    </>
  )
}
