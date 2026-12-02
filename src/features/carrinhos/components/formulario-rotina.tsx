'use client'

import { Mail, MessageCircle, Send, Trash2 } from 'lucide-react'
import { useMemo, useRef, useState, type ReactNode } from 'react'

import { ActionForm, SubmitButton } from '@/components/form/action-form'
import { classesControle, Field, FormActions, FormSection, Input, MoneyInput, Select } from '@/components/form/fields'
import { ActionButton } from '@/components/ui/action-button'
import { ButtonLink } from '@/components/ui/button'
import { CORES_CERVEJA_LENTA, LOGO_CERVEJA_LENTA, URL_LOJA } from '@/features/email/base-template'
import { valorParaInput } from '@/lib/format'
import { cn } from '@/lib/utils'

import { enviarTesteDaRotina, excluirRotina, salvarRotina } from '../actions'
import type { AmostraDeCarrinho, RotinaCarrinho } from '../queries'
import { htmlDoEmailDoCarrinho, MODELOS, montarMensagem, VARIAVEIS_DO_CARRINHO, type CanalDoCarrinho } from '../regras'
import { esperaParaFormulario } from '../schema'

const LINK_DE_EXEMPLO = 'https://prometheuscrm.com.br/c/exemplo'

/** *negrito* do WhatsApp → <strong>. */
function textoDoWhatsapp(texto: string): ReactNode[] {
  return texto.split(/(\*[^*\n]+\*)/g).map((parte, i) => (/^\*[^*\n]+\*$/.test(parte) ? <strong key={i}>{parte.slice(1, -1)}</strong> : parte))
}

/**
 * Criar ou editar uma rotina da régua, com a prévia da mensagem ao lado (com um carrinho de
 * verdade da loja, quando há). A rotina nova nasce desligada.
 */
export function FormularioRotina({ rotina, amostra }: { rotina?: RotinaCarrinho; amostra: AmostraDeCarrinho }) {
  const espera = esperaParaFormulario(rotina?.espera_minutos ?? 30)
  const [canal, setCanal] = useState<CanalDoCarrinho>(rotina?.canal ?? 'whatsapp')
  const [mensagem, setMensagem] = useState(rotina?.mensagem ?? MODELOS.whatsapp)
  const [assunto, setAssunto] = useState(rotina?.assunto ?? MODELOS.emailAssunto)
  const [titulo, setTitulo] = useState(rotina?.titulo ?? MODELOS.emailTitulo)
  const [botao, setBotao] = useState(rotina?.texto_botao ?? MODELOS.emailBotao)
  const [cupom, setCupom] = useState(rotina?.cupom ?? '')
  const campoMensagem = useRef<HTMLTextAreaElement>(null)

  const trocarCanal = (novo: CanalDoCarrinho) => {
    // Rotina nova com o texto de fábrica ainda intacto: troca pelo texto de fábrica do outro canal.
    if (!rotina && (mensagem === MODELOS.whatsapp || mensagem === MODELOS.emailMensagem)) setMensagem(novo === 'whatsapp' ? MODELOS.whatsapp : MODELOS.emailMensagem)
    setCanal(novo)
  }

  const inserir = (variavel: string) => {
    const campo = campoMensagem.current
    const inicio = campo?.selectionStart ?? mensagem.length
    const fim = campo?.selectionEnd ?? mensagem.length
    setMensagem(mensagem.slice(0, inicio) + variavel + mensagem.slice(fim))
    requestAnimationFrame(() => {
      campo?.focus()
      campo?.setSelectionRange(inicio + variavel.length, inicio + variavel.length)
    })
  }

  const dados = useMemo(() => ({ nome: amostra.nome, itens: amostra.itens, total: amostra.total, link: LINK_DE_EXEMPLO, cupom: cupom.trim() || null }), [amostra, cupom])
  const previaWhatsapp = useMemo(() => montarMensagem(mensagem || ' ', dados), [mensagem, dados])
  const previaEmail = useMemo(() => {
    if (canal !== 'email') return ''
    const html = htmlDoEmailDoCarrinho(
      {
        titulo: montarMensagem(titulo.trim() || MODELOS.emailTitulo, dados, { itensEmLinha: true }),
        mensagem: montarMensagem(mensagem || ' ', dados, { itensEmLinha: true }),
        textoBotao: botao.trim() || MODELOS.emailBotao,
        link: '#',
        itens: amostra.itens,
        imagens: amostra.imagens,
        total: amostra.total,
        cupom: cupom.trim() || null,
      },
      { logo: LOGO_CERVEJA_LENTA, urlDaLoja: URL_LOJA, cores: CORES_CERVEJA_LENTA },
    )
    return html.replace('{{rodape_empresa}}', 'Razão social · CNPJ · endereço (Configurações › E-mail)').replace('{{link_descadastro}}', '#')
  }, [canal, titulo, mensagem, botao, cupom, dados, amostra])

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_400px]">
      <ActionForm action={salvarRotina.bind(null, rotina?.id ?? null)} className="rounded-cartao border border-linha bg-superficie px-5 pt-5 shadow-cartao sm:px-6">
        <input type="hidden" name="canal" value={canal} />

        <FormSection titulo="Quando e por onde" descricao="O tempo conta a partir da última vez que o cliente mexeu no checkout.">
          <Field label="Nome da rotina" name="nome" obrigatorio className="sm:col-span-6" dica="Só a equipe vê. Ex.: WhatsApp · 30 minutos depois.">
            <Input name="nome" defaultValue={rotina?.nome ?? ''} maxLength={80} placeholder="WhatsApp · 30 minutos depois" />
          </Field>

          <div className="sm:col-span-6">
            <p className="mb-1.5 text-[13px] font-semibold">Por onde a mensagem sai</p>
            <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Canal">
              {(
                [
                  { valor: 'whatsapp', Icone: MessageCircle, titulo: 'WhatsApp da loja', texto: 'Para quem deixou telefone. A resposta do cliente cai no Atendimento.' },
                  { valor: 'email', Icone: Mail, titulo: 'E-mail', texto: 'Para quem deixou e-mail. Leva os itens, o total e o botão do carrinho.' },
                ] as const
              ).map(({ valor, Icone, titulo: nome, texto }) => (
                <button
                  key={valor}
                  type="button"
                  role="radio"
                  aria-checked={canal === valor}
                  onClick={() => trocarCanal(valor)}
                  className={cn(
                    'flex items-start gap-3 rounded-xl border px-3.5 py-3 text-left transition-colors outline-none focus-visible:ring-4 focus-visible:ring-volt/25',
                    canal === valor ? 'border-ink bg-papel' : 'border-linha hover:border-linha-forte',
                  )}
                >
                  <Icone className={cn('mt-0.5 size-4 shrink-0', valor === 'whatsapp' ? 'text-whatsapp-700' : 'text-suave')} aria-hidden />
                  <span>
                    <span className="block text-sm font-semibold">{nome}</span>
                    <span className="block text-[13px] leading-5 text-suave">{texto}</span>
                  </span>
                </button>
              ))}
            </div>
          </div>

          <Field label="Enviar depois de" name="espera_valor" obrigatorio className="sm:col-span-2">
            <Input name="espera_valor" type="number" inputMode="numeric" min={1} max={999} defaultValue={espera.valor} />
          </Field>
          <Field label="Unidade" name="espera_unidade" rotuloOculto className="sm:col-span-4 sm:pt-[26px]" dica="De 10 minutos a 30 dias de carrinho parado.">
            <Select name="espera_unidade" defaultValue={espera.unidade}>
              <option value="minutos">minutos de carrinho parado</option>
              <option value="horas">horas de carrinho parado</option>
              <option value="dias">dias de carrinho parado</option>
            </Select>
          </Field>

          {canal === 'email' && (
            <Field label="Quem recebe" name="publico" className="sm:col-span-6" dica="O WhatsApp costuma converter mais: quem deixou os dois pode receber só por lá.">
              <Select name="publico" defaultValue={rotina?.publico ?? 'todos'}>
                <option value="todos">Todos que deixaram e-mail</option>
                <option value="sem_whatsapp">Só quem não deixou WhatsApp</option>
              </Select>
            </Field>
          )}
        </FormSection>

        <FormSection titulo="Mensagem" descricao={canal === 'whatsapp' ? 'O texto inteiro que chega no WhatsApp do cliente.' : 'O e-mail já leva os itens, o total e o botão. Aqui vai o assunto e o texto de cima.'}>
          {canal === 'email' && (
            <>
              <Field label="Assunto" name="assunto" obrigatorio className="sm:col-span-6">
                <Input name="assunto" value={assunto} onChange={(e) => setAssunto(e.target.value)} maxLength={150} />
              </Field>
              <Field label="Título dentro do e-mail" name="titulo" className="sm:col-span-6">
                <Input name="titulo" value={titulo} onChange={(e) => setTitulo(e.target.value)} maxLength={120} />
              </Field>
            </>
          )}
          <Field
            label={canal === 'whatsapp' ? 'Texto' : 'Texto de abertura'}
            name="mensagem"
            obrigatorio
            className="sm:col-span-6"
            dica={canal === 'whatsapp' ? 'Precisa ter {link}. Use *asteriscos* para negrito.' : 'Um parágrafo curto. Linha em branco separa parágrafos.'}
          >
            {/* textarea direto (e não <Textarea>): precisa do ref para inserir a variável onde está o cursor. */}
            <textarea
              ref={campoMensagem}
              id="mensagem"
              name="mensagem"
              rows={canal === 'whatsapp' ? 10 : 5}
              value={mensagem}
              onChange={(e) => setMensagem(e.target.value)}
              maxLength={2000}
              className={cn(classesControle, 'py-2.5 leading-6')}
            />
          </Field>
          <div className="-mt-1 flex flex-wrap gap-1.5 sm:col-span-6">
            {VARIAVEIS_DO_CARRINHO.map((v) => (
              <button
                key={v.chave}
                type="button"
                title={v.rotulo}
                onClick={() => inserir(v.chave)}
                className="tipo-dado rounded-lg border border-linha bg-papel px-2 py-1 text-[12px] text-ink hover:border-linha-forte"
              >
                {v.chave}
              </button>
            ))}
            <span className="self-center text-[12px] text-suave">clique para inserir</span>
          </div>
          {canal === 'email' && (
            <Field label="Texto do botão" name="texto_botao" className="sm:col-span-3">
              <Input name="texto_botao" value={botao} onChange={(e) => setBotao(e.target.value)} maxLength={40} />
            </Field>
          )}
        </FormSection>

        <FormSection titulo="Opcional" descricao="Um empurrão a mais, ou um filtro para a rotina.">
          <Field label="Cupom" name="cupom" className="sm:col-span-3" dica="Código de um cupom que já existe na Shopify. O link abre o checkout com ele aplicado.">
            <Input name="cupom" value={cupom} onChange={(e) => setCupom(e.target.value.replace(/\s/g, ''))} maxLength={40} placeholder="Ex.: VOLTA5" autoCapitalize="characters" />
          </Field>
          <Field label="Só carrinhos a partir de" name="valor_minimo" className="sm:col-span-3" dica="Vazio = qualquer valor.">
            <MoneyInput name="valor_minimo" defaultValue={rotina?.valor_minimo ? valorParaInput(rotina.valor_minimo) : ''} />
          </Field>
        </FormSection>

        <FormActions>
          <ButtonLink href="/carrinhos/rotinas" variante="fantasma">
            Cancelar
          </ButtonLink>
          <SubmitButton>{rotina ? 'Salvar rotina' : 'Criar rotina (desligada)'}</SubmitButton>
        </FormActions>
      </ActionForm>

      <aside className="min-w-0 space-y-4 xl:sticky xl:top-8 xl:self-start">
        <div className="overflow-hidden rounded-cartao border border-linha bg-superficie shadow-cartao">
          <p className="tipo-rotulo border-b border-linha px-4 py-2.5 text-suave">Como o cliente vai ver</p>
          {canal === 'whatsapp' ? (
            <div className="bg-[#efeae2] p-4 escuro:bg-ink-800">
              <div className="ml-auto max-w-[92%] rounded-xl rounded-tr-sm bg-[#d9fdd3] px-3 py-2 text-[14px] leading-5 break-words whitespace-pre-wrap text-[#111b21] shadow-sm">
                {textoDoWhatsapp(previaWhatsapp)}
              </div>
            </div>
          ) : (
            <>
              <p className="border-b border-linha px-4 py-2.5 text-[13px]">
                <span className="text-suave">Assunto: </span>
                <span className="font-semibold">{montarMensagem(assunto.trim() || MODELOS.emailAssunto, dados, { itensEmLinha: true })}</span>
              </p>
              <iframe title="Prévia do e-mail" sandbox="" srcDoc={previaEmail} className="h-[560px] w-full bg-white" />
            </>
          )}
        </div>
        <p className="text-[12px] leading-4 text-suave">
          Prévia com {amostra.itens.length > 0 ? 'um carrinho de verdade da loja' : 'um carrinho de exemplo'} e o nome “{amostra.nome}”. O link real é criado para cada cliente na hora do envio.
        </p>

        {rotina && (
          <div className="flex flex-wrap gap-2">
            <ActionButton acao={enviarTesteDaRotina.bind(null, rotina.id)} titulo="Manda esta mensagem (como está salva) só para você">
              <Send aria-hidden /> Enviar teste para mim
            </ActionButton>
            <ActionButton
              acao={excluirRotina.bind(null, rotina.id)}
              variante="perigo"
              confirmar={`Excluir a rotina “${rotina.nome}”? O histórico das mensagens que ela já enviou continua nos carrinhos.`}
            >
              <Trash2 aria-hidden /> Excluir
            </ActionButton>
          </div>
        )}
      </aside>
    </div>
  )
}
