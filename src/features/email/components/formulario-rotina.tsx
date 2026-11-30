'use client'

import { Save } from 'lucide-react'
import Link from 'next/link'
import { useState } from 'react'

import { ActionForm, SubmitButton, useFormulario } from '@/components/form/action-form'
import { Field, Input } from '@/components/form/fields'
import { Alert } from '@/components/ui/alert'
import { classesBotao } from '@/components/ui/button'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { cn } from '@/lib/utils'

import { salvarRotinaEmail } from '../actions'
import { horaCurta, separarAtraso } from '../rotulos'
import { DIAS_DA_SEMANA, GATILHOS, type CondicoesRotina, type FiltroEmail, type GatilhoEmail } from '../schema'
import type { ColecaoParaEmail, TemplateParaEscolher } from '../tipos'
import { produtosNoHtml } from '../loja'
import { AVISO_IMAGEM_EMBUTIDA, temImagemEmbutida, temLinkDescadastro } from '../variaveis'
import { EscolherColecoesEmail } from './escolher-colecoes-email'
import { FiltrosPublico } from './filtros-publico'
import { PreviaEmail } from './previa-email'
import { SeletorDeTemplate } from './seletor-de-template'

export type RotinaParaEditar = {
  id: string
  nome: string
  gatilho: GatilhoEmail
  condicoes: CondicoesRotina
  template_id: string | null
  assunto: string | null
  preview_texto: string | null
  atraso_minutos: number | null
  janela_inicio: string | null
  janela_fim: string | null
  agenda_dias: number[] | null
  agenda_hora: string | null
}

const ORDEM_GATILHOS: GatilhoEmail[] = ['novo_cliente', 'primeira_compra', 'compra_concluida', 'sem_comprar', 'agenda']

/** Erro de um campo que não é um <Input> (ex.: o layout, escolhido num seletor). */
function ErroDoCampo({ nome }: { nome: string }) {
  const { estado } = useFormulario()
  const erro = estado.erros?.[nome]?.[0]
  return erro ? <p className="mt-1.5 text-[13px] font-medium text-perigo">{erro}</p> : null
}

/**
 * Formulário da rotina: gatilho (com os campos de cada um), layout e assunto, atraso, janela de
 * envio e filtros extras do público. A rotina nasce desligada; ligar é na página dela.
 */
export function FormularioRotina({
  rotina,
  templates,
  colecoes,
  rodapeEmpresa,
  bloqueio,
}: {
  rotina: RotinaParaEditar | null
  templates: TemplateParaEscolher[]
  colecoes: ColecaoParaEmail[]
  rodapeEmpresa: string | null
  /** Texto quando a pessoa não pode editar (rotina ligada e quem vê não é administrador). */
  bloqueio?: string | null
}) {
  const [gatilho, setGatilho] = useState<GatilhoEmail>(rotina?.gatilho ?? 'novo_cliente')
  const [templateId, setTemplateId] = useState<string | null>(rotina?.template_id ?? null)
  const [assunto, setAssunto] = useState(rotina?.assunto ?? '')
  const [condicoes, setCondicoes] = useState<CondicoesRotina>(rotina?.condicoes ?? {})
  const atraso = separarAtraso(rotina?.atraso_minutos)
  const diasMarcados = rotina?.agenda_dias ?? []
  const template = templates.find((t) => t.id === templateId) ?? null
  const semDescadastro = Boolean(template) && !temLinkDescadastro(template?.html)
  const comImagemEmbutida = Boolean(template?.html?.trim()) && temImagemEmbutida(template?.html)
  const comProdutos = produtosNoHtml(template?.html).length > 0
  const evento = GATILHOS[gatilho].evento

  // Na compra concluída, as collections filtram a COMPRA (ficam no gatilho, não no público).
  const filtroPublico: FiltroEmail = gatilho === 'compra_concluida' ? { ...condicoes, colecoes: undefined, periodo_dias: undefined } : condicoes

  return (
    <ActionForm action={salvarRotinaEmail} className="space-y-5 lg:space-y-6">
      {rotina && <input type="hidden" name="id" value={rotina.id} />}
      <input type="hidden" name="template_id" value={templateId ?? ''} />
      <input type="hidden" name="condicoes" value={JSON.stringify(condicoes)} />

      {bloqueio && <Alert tom="alerta">{bloqueio}</Alert>}

      <fieldset disabled={Boolean(bloqueio)} className="min-w-0 space-y-5 lg:space-y-6">
        <Card>
          <CardHeader titulo="Rotina" descricao="Rotinas nascem desligadas. Depois de salvar, confira a prévia de quem receberia e ligue na página dela." />
          <CardContent className="space-y-5">
            <Field label="Nome da rotina" name="nome" obrigatorio dica="Só a equipe vê.">
              <Input name="nome" defaultValue={rotina?.nome ?? ''} maxLength={120} placeholder="Ex.: Boas-vindas" />
            </Field>

            <Field label="O que dispara" name="gatilho">
              <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3" role="radiogroup" aria-label="Gatilho">
                {ORDEM_GATILHOS.map((g) => (
                  <label
                    key={g}
                    className={cn(
                      'flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition-colors',
                      gatilho === g ? 'border-ink bg-ink/[0.03]' : 'border-linha hover:border-ink/40',
                    )}
                  >
                    <input
                      type="radio"
                      name="gatilho"
                      value={g}
                      checked={gatilho === g}
                      onChange={() => setGatilho(g)}
                      className="mt-1 size-4 accent-[#0a0e14]"
                    />
                    <span>
                      <span className="block text-sm font-semibold">{GATILHOS[g].rotulo}</span>
                      <span className="block text-[13px] text-suave">{GATILHOS[g].descricao}</span>
                    </span>
                  </label>
                ))}
              </div>
            </Field>
          </CardContent>
        </Card>

        <Card>
          <CardHeader titulo="Quando sai" descricao="Horário de Brasília. Fora da janela, o e-mail espera o início da próxima." />
          <CardContent className="space-y-5">
            {gatilho === 'sem_comprar' && (
              <Field label="Sem comprar há" name="dias_sem_comprar" dica="Uma vez por “sumiço”: volta a valer depois de uma nova compra.">
                <div className="relative sm:max-w-[12rem]">
                  <Input
                    name="dias_sem_comprar"
                    type="number"
                    inputMode="numeric"
                    min={1}
                    value={condicoes.dias_sem_comprar ?? ''}
                    onChange={(e) => setCondicoes({ ...condicoes, dias_sem_comprar: e.target.value ? Math.floor(Number(e.target.value)) || null : null })}
                    className="tipo-dado pr-14"
                  />
                  <span className="pointer-events-none absolute top-1/2 right-3.5 -translate-y-1/2 text-[13px] text-suave">dias</span>
                </div>
              </Field>
            )}

            {gatilho === 'compra_concluida' && (
              <div>
                <p className="text-[14px] font-semibold">Só compras com estes estilos ou cervejarias</p>
                <p className="mb-3 text-[13px] text-suave">Nada marcado = qualquer compra paga.</p>
                <EscolherColecoesEmail
                  colecoes={colecoes}
                  marcadas={condicoes.colecoes ?? []}
                  aoMudar={(ids) => setCondicoes({ ...condicoes, colecoes: ids })}
                  rotuloMarcadas="Comprou"
                  desabilitado={Boolean(bloqueio)}
                />
              </div>
            )}

            {gatilho === 'agenda' && (
              <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_10rem]">
                <Field label="Dias da semana" name="agenda_dias">
                  <div className="flex flex-wrap gap-1.5">
                    {DIAS_DA_SEMANA.map((dia, i) => (
                      <label
                        key={dia}
                        className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg border border-linha px-2.5 text-[13px] font-medium has-[:checked]:border-ink has-[:checked]:bg-ink has-[:checked]:text-white"
                      >
                        <input type="checkbox" name="agenda_dias" value={i} defaultChecked={diasMarcados.includes(i)} className="sr-only" />
                        {dia.slice(0, 3)}
                      </label>
                    ))}
                  </div>
                </Field>
                <Field label="Hora" name="agenda_hora">
                  <Input name="agenda_hora" type="time" defaultValue={horaCurta(rotina?.agenda_hora) || '10:00'} />
                </Field>
                <p className="text-[13px] text-suave sm:col-span-2">
                  Nos dias marcados, o público inteiro recebe (uma vez por dia). Passando da cota do dia, sai como campanha.
                </p>
              </div>
            )}

            {gatilho !== 'agenda' && (
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Esperar (dias)" name="atraso_dias" dica="Depois do que disparou. 0 = na hora.">
                  <Input name="atraso_dias" type="number" inputMode="numeric" min={0} max={90} defaultValue={atraso.dias} className="tipo-dado" />
                </Field>
                <Field label="e mais (horas)" name="atraso_horas">
                  <Input name="atraso_horas" type="number" inputMode="numeric" min={0} max={23} defaultValue={atraso.horas} className="tipo-dado" />
                </Field>
              </div>
            )}

            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Janela de envio: das" name="janela_inicio">
                <Input name="janela_inicio" type="time" defaultValue={horaCurta(rotina?.janela_inicio) || '09:00'} />
              </Field>
              <Field label="até" name="janela_fim">
                <Input name="janela_fim" type="time" defaultValue={horaCurta(rotina?.janela_fim) || '20:00'} />
              </Field>
            </div>

            {evento && (
              <Field
                label="“Executar agora” considera"
                name="janela_dias"
                dica="Ao disparar na mão, entram os eventos destes últimos dias (padrão 30). Ligada, a rotina só conta o que acontecer depois de ligar."
              >
                <div className="relative sm:max-w-[12rem]">
                  <Input
                    name="janela_dias"
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={365}
                    value={condicoes.janela_dias ?? ''}
                    placeholder="30"
                    onChange={(e) => setCondicoes({ ...condicoes, janela_dias: e.target.value ? Math.floor(Number(e.target.value)) || null : null })}
                    className="tipo-dado pr-24"
                  />
                  <span className="pointer-events-none absolute top-1/2 right-3.5 -translate-y-1/2 text-[13px] text-suave">últimos dias</span>
                </div>
              </Field>
            )}
          </CardContent>
        </Card>

        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,420px)] lg:gap-6">
          <Card className="min-w-0 self-start">
            <CardHeader titulo="E-mail" descricao="Layout feito em E-mail › Layouts, com o assunto e o texto de prévia desta rotina." />
            <CardContent className="space-y-4">
              <div>
                <p className="mb-1.5 text-[13px] font-semibold">
                  Layout<span className="ml-0.5 text-perigo" aria-hidden>*</span>
                </p>
                {templates.length === 0 ? (
                  <Alert tom="alerta">
                    Nenhum layout ainda. Crie em{' '}
                    <Link href="/email/templates" className="font-semibold underline underline-offset-2">
                      E-mail › Layouts
                    </Link>
                    .
                  </Alert>
                ) : (
                  <SeletorDeTemplate
                    templates={templates}
                    valor={templateId}
                    aoEscolher={(novo: string) => {
                      setTemplateId(novo)
                      const t = templates.find((x) => x.id === novo)
                      if (t?.assunto && !assunto.trim()) setAssunto(t.assunto)
                    }}
                  />
                )}
                <ErroDoCampo nome="template_id" />
                {comImagemEmbutida && (
                  <Alert tom="erro" className="mt-3" titulo="Imagem que não aparece no e-mail">
                    {AVISO_IMAGEM_EMBUTIDA} Até lá a rotina não pode ser ligada (nem usar o “Executar agora”), e uma rotina ligada não pode trocar para este layout.
                  </Alert>
                )}
                {comProdutos && (
                  <Alert tom="info" className="mt-3" titulo="Layout com produtos da loja">
                    Na rotina, o preço que sai é o de quando o produto entrou no layout (a rotina não confere a loja a cada envio). Se o preço
                    mudar, troque o produto no layout e desligue e ligue a rotina. Para preço sempre conferido, use os produtos em campanhas.
                  </Alert>
                )}
                {semDescadastro && (
                  <Alert tom="erro" className="mt-3" titulo="Falta o link de descadastro">
                    Este layout não tem {'{{link_descadastro}}'}: a rotina não pode ser ligada (nem usar o “Executar agora”) até o layout ter o
                    link.
                  </Alert>
                )}
              </div>
              <Field label="Assunto" name="assunto" obrigatorio>
                <Input name="assunto" value={assunto} onChange={(e) => setAssunto(e.target.value)} maxLength={200} placeholder="Ex.: Que bom ter você no Cerveja Lenta" />
              </Field>
              <Field label="Texto de prévia" name="preview_texto" dica="Opcional. Aparece depois do assunto, na caixa de entrada.">
                <Input name="preview_texto" defaultValue={rotina?.preview_texto ?? ''} maxLength={200} />
              </Field>
            </CardContent>
          </Card>
          <aside className="min-w-0 space-y-2 lg:sticky lg:top-8 lg:self-start">
            <p className="tipo-rotulo text-suave">Prévia</p>
            {template ? (
              <PreviaEmail html={template.html} rodapeEmpresa={rodapeEmpresa} primeiroNome="Maria" alturaMinima={480} />
            ) : (
              <p className="rounded-xl bg-papel px-4 py-10 text-center text-[13px] text-suave">Escolha um layout para ver a prévia.</p>
            )}
          </aside>
        </div>

        <Card>
          <CardHeader
            titulo="Filtros extras do público"
            descricao="Opcional: só quem bate com estes filtros recebe. Quem descadastrou, recusou ou deu bounce nunca recebe."
          />
          <CardContent>
            <FiltrosPublico
              valor={filtroPublico}
              aoMudar={(f) =>
                setCondicoes(
                  gatilho === 'compra_concluida'
                    ? { ...condicoes, ...f, colecoes: condicoes.colecoes, periodo_dias: undefined }
                    : { ...condicoes, ...f },
                )
              }
              colecoes={colecoes}
              semColecoes={gatilho === 'compra_concluida'}
              desabilitado={Boolean(bloqueio)}
              prefixo="rotina"
            />
            <ErroDoCampo nome="condicoes" />
          </CardContent>
        </Card>
      </fieldset>

      <div className="flex flex-wrap items-center justify-end gap-2 rounded-cartao border border-linha bg-superficie p-4 shadow-cartao *:grow sm:*:grow-0 lg:p-5">
        <Link href={rotina ? `/email/rotinas/${rotina.id}` : '/email/rotinas'} className={classesBotao({ variante: 'secundario' })}>
          Cancelar
        </Link>
        {!bloqueio && (
          <SubmitButton tamanho="lg">
            <Save /> Salvar rotina
          </SubmitButton>
        )}
      </div>
    </ActionForm>
  )
}
