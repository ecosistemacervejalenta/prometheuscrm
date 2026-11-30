'use client'

import { ListPlus, Save, Send } from 'lucide-react'
import { useId, useState } from 'react'

import { ActionForm, SubmitButton, type AcaoFormulario } from '@/components/form/action-form'
import { Field, FormActions, FormSection, Input, Select, Textarea } from '@/components/form/fields'
import { ButtonLink } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { somarDias } from '@/lib/datas'
import { formatarDataPorExtenso, formatarWhatsapp } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { EtapaProspeccao, ProspectoResumo } from '@/types'

import { CANAIS, CANAIS_LISTA, ETAPAS, ETAPAS_LISTA, PRAZOS_DE_RETORNO, RESPOSTAS, RESPOSTAS_LISTA, rotuloDoPrazo, type Resposta } from '../rotulos'

type Pessoa = { id: string; nome: string }

/** Campo de texto com sugestões das listas já usadas (dá para digitar uma nova). */
function CampoLista({ listas, valor }: { listas: string[]; valor?: string | null }) {
  const id = useId()
  return (
    <>
      <Input name="lista" list={id} autoComplete="off" defaultValue={valor ?? ''} placeholder="Ex.: Curso Sopro Dourado" />
      <datalist id={id}>
        {listas.map((l) => (
          <option key={l} value={l} />
        ))}
      </datalist>
    </>
  )
}

function SeletorDeResponsavel({ equipe, valor, vazio = 'Sem responsável' }: { equipe: Pessoa[]; valor?: string | null; vazio?: string }) {
  return (
    <Select name="responsavel_id" defaultValue={valor ?? ''}>
      <option value="">{vazio}</option>
      {equipe.map((p) => (
        <option key={p.id} value={p.id}>{p.nome}</option>
      ))}
    </Select>
  )
}

// -----------------------------------------------------------------------------
// Perfil (um por vez)
// -----------------------------------------------------------------------------

export function FormularioProspecto({
  acao,
  prospecto,
  listas,
  equipe,
  voltar,
}: {
  acao: AcaoFormulario
  prospecto?: Pick<
    ProspectoResumo,
    'instagram' | 'nome' | 'seguidores' | 'whatsapp' | 'email' | 'nicho' | 'audiencia' | 'potencial' | 'lista' | 'responsavel_id' | 'observacoes'
  > | null
  listas: string[]
  equipe: Pessoa[]
  voltar: string
}) {
  return (
    <Card className="px-5 pt-6 sm:px-6">
      <ActionForm action={acao}>
        <FormSection titulo="Perfil" descricao="O Instagram não se repete: o CRM avisa se o perfil já está na prospecção.">
          <Field label="Instagram" name="instagram" className="sm:col-span-3" dica="O @ ou o link do perfil.">
            <Input
              name="instagram"
              autoComplete="off"
              spellCheck={false}
              autoFocus={!prospecto}
              defaultValue={prospecto?.instagram ? `@${prospecto.instagram}` : ''}
              placeholder="@usuario"
            />
          </Field>
          <Field label="Nome" name="nome" className="sm:col-span-3" dica="Opcional. Sem nome, aparece o @.">
            <Input name="nome" autoComplete="off" defaultValue={prospecto?.nome ?? ''} />
          </Field>
          <Field label="Seguidores" name="seguidores" className="sm:col-span-2">
            <Input name="seguidores" inputMode="decimal" autoComplete="off" defaultValue={prospecto?.seguidores ?? ''} placeholder="12,4 mil" />
          </Field>
          <Field label="WhatsApp" name="whatsapp" className="sm:col-span-2">
            <Input name="whatsapp" type="tel" defaultValue={prospecto?.whatsapp ? formatarWhatsapp(prospecto.whatsapp) : ''} placeholder="(11) 98765-4321" />
          </Field>
          <Field label="E-mail" name="email" className="sm:col-span-2">
            <Input name="email" type="email" autoComplete="off" defaultValue={prospecto?.email ?? ''} />
          </Field>
        </FormSection>

        <FormSection titulo="Para a equipe" descricao="Ajuda a decidir com quem falar primeiro e como abordar.">
          <Field label="Nicho" name="nicho" className="sm:col-span-2">
            <Input name="nicho" autoComplete="off" defaultValue={prospecto?.nicho ?? ''} placeholder="Reviews, IPA, humor…" />
          </Field>
          <Field label="Público" name="audiencia" className="sm:col-span-2">
            <Input name="audiencia" autoComplete="off" defaultValue={prospecto?.audiencia ?? ''} placeholder="Iniciantes, técnica…" />
          </Field>
          <Field label="Potencial" name="potencial" className="sm:col-span-2">
            <Input name="potencial" autoComplete="off" defaultValue={prospecto?.potencial ?? ''} placeholder="Alcance, conversão…" />
          </Field>
          <Field label="Lista" name="lista" className="sm:col-span-3" dica="De onde veio o perfil. Serve de filtro.">
            <CampoLista listas={listas} valor={prospecto?.lista} />
          </Field>
          <Field label="Responsável" name="responsavel_id" className="sm:col-span-3" dica="Vazio: quem registrar o 1º contato assume.">
            <SeletorDeResponsavel equipe={equipe} valor={prospecto?.responsavel_id} />
          </Field>
        </FormSection>

        <FormSection titulo="Anotações" descricao="Só a equipe vê.">
          <Field label="Observações" name="observacoes" className="sm:col-span-6">
            <Textarea name="observacoes" defaultValue={prospecto?.observacoes ?? ''} placeholder="Como chegou até nós, quem indicou, ideias de abordagem…" />
          </Field>
        </FormSection>

        <FormActions>
          <ButtonLink href={voltar} variante="fantasma">Cancelar</ButtonLink>
          <SubmitButton>{prospecto ? 'Salvar alterações' : 'Adicionar à prospecção'}</SubmitButton>
        </FormActions>
      </ActionForm>
    </Card>
  )
}

/** Vários perfis colados de uma vez (um por linha; colunas de planilha viram nicho, público e potencial). */
export function FormularioVariosProspectos({ acao, listas, equipe }: { acao: AcaoFormulario; listas: string[]; equipe: Pessoa[] }) {
  return (
    <ActionForm action={acao} className="space-y-4" limparAoConcluir>
      <Field
        label="Perfis"
        name="perfis"
        obrigatorio
        dica="Um por linha: @usuario, usuario ou o link. Colando de uma planilha, as colunas seguintes viram nicho, público e potencial."
      >
        <Textarea name="perfis" rows={8} spellCheck={false} className="tipo-dado text-[13px]" placeholder={'@lucervejeira\nhttps://www.instagram.com/maltenacaneca\nlupulo.do.dia;Sommelier;Técnica;Alta autoridade'} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Lista" name="lista">
          <CampoLista listas={listas} />
        </Field>
        <Field label="Responsável" name="responsavel_id">
          <SeletorDeResponsavel equipe={equipe} />
        </Field>
      </div>
      <SubmitButton variante="escuro">
        <ListPlus aria-hidden /> Adicionar todos
      </SubmitButton>
    </ActionForm>
  )
}

// -----------------------------------------------------------------------------
// Registrar contato
// -----------------------------------------------------------------------------

/** Pílulas de escolha única (rádio de verdade por baixo, para o FormData e o teclado). */
function Pilulas<T extends string | number>({
  name,
  opcoes,
  valor,
  aoEscolher,
  rotulo,
}: {
  name?: string
  opcoes: readonly T[]
  valor: T | null
  aoEscolher: (v: T) => void
  rotulo: (v: T) => string
}) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {opcoes.map((o) => {
        const ativa = o === valor
        return (
          <label
            key={String(o)}
            className={cn(
              'cursor-pointer rounded-lg px-3 py-1.5 text-[13px] font-semibold ring-1 transition-colors ring-inset has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ink',
              ativa ? 'bg-ink text-white ring-ink' : 'bg-superficie text-ink ring-linha hover:ring-linha-forte',
            )}
          >
            <input type="radio" name={name} value={String(o)} checked={ativa} onChange={() => aoEscolher(o)} className="sr-only" />
            {rotulo(o)}
          </label>
        )
      })}
    </div>
  )
}

/**
 * Contato feito: por onde, a resposta, uma nota e quando retornar.
 * A resposta sugere o retorno (dá para trocar); a etapa do perfil se ajusta sozinha.
 */
export function FormularioContato({ acao, hoje, canalInicial = 'instagram' }: { acao: AcaoFormulario; hoje: string; canalInicial?: string }) {
  const [resposta, setResposta] = useState<Resposta | null>(null)
  const [retorno, setRetorno] = useState('')
  const [retornoEscolhido, setRetornoEscolhido] = useState(false)
  const [outroDia, setOutroDia] = useState(false)

  const prazoAtual = retorno ? PRAZOS_DE_RETORNO.find((d) => d > 0 && somarDias(hoje, d) === retorno) ?? null : 0

  const escolherResposta = (r: Resposta) => {
    setResposta(r)
    if (!retornoEscolhido) {
      const dias = RESPOSTAS[r].retorno
      setRetorno(dias ? somarDias(hoje, dias) : '')
    }
  }

  const limpar = () => {
    setResposta(null)
    setRetorno('')
    setRetornoEscolhido(false)
    setOutroDia(false)
  }

  return (
    <ActionForm action={acao} className="space-y-4" limparAoConcluir aoConcluir={limpar} classeMensagem="mb-4">
      <Field label="Resposta" name="resposta" obrigatorio>
        <Pilulas name="resposta" opcoes={RESPOSTAS_LISTA} valor={resposta} aoEscolher={escolherResposta} rotulo={(r) => RESPOSTAS[r].rotulo} />
      </Field>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Por onde" name="canal" obrigatorio>
          <Select name="canal" defaultValue={canalInicial}>
            {CANAIS_LISTA.map((c) => (
              <option key={c} value={c}>{CANAIS[c]}</option>
            ))}
          </Select>
        </Field>
        {outroDia ? (
          <Field label="Quando foi" name="feito_em">
            <Input name="feito_em" type="date" max={hoje} defaultValue={hoje} />
          </Field>
        ) : (
          <div className="flex items-end pb-2.5">
            <button type="button" onClick={() => setOutroDia(true)} className="text-[13px] font-semibold text-volt-700 hover:text-ink">
              Foi em outro dia?
            </button>
          </div>
        )}
      </div>

      <Field label="Nota sobre o contato" name="nota">
        <Textarea name="nota" rows={3} placeholder="O que foi dito, valores, combinados, quem atendeu…" />
      </Field>

      <Field
        label="Retornar em"
        name="retornar_em"
        dica={retorno ? `Lembrete para ${formatarDataPorExtenso(retorno).toLowerCase()}.` : 'Sem retorno marcado.'}
      >
        <div className="flex flex-wrap items-center gap-2">
          <Pilulas
            opcoes={PRAZOS_DE_RETORNO}
            valor={prazoAtual}
            aoEscolher={(d) => {
              setRetornoEscolhido(true)
              setRetorno(d === 0 ? '' : somarDias(hoje, d))
            }}
            rotulo={rotuloDoPrazo}
          />
          <Input
            name="retornar_em"
            type="date"
            min={hoje}
            value={retorno}
            onChange={(e) => {
              setRetornoEscolhido(true)
              setRetorno(e.target.value)
            }}
            aria-label="Data do retorno"
            className="h-9 w-auto min-w-[150px] text-[14px]"
          />
        </div>
      </Field>

      <SubmitButton>
        <Send aria-hidden /> Registrar contato
      </SubmitButton>
    </ActionForm>
  )
}

// -----------------------------------------------------------------------------
// Situação (à mão)
// -----------------------------------------------------------------------------

export function FormularioSituacao({
  acao,
  etapa,
  responsavelId,
  retornarEm,
  equipe,
  hoje,
}: {
  acao: AcaoFormulario
  etapa: EtapaProspeccao
  responsavelId: string | null
  retornarEm: string | null
  equipe: Pessoa[]
  hoje: string
}) {
  const [retorno, setRetorno] = useState(retornarEm ?? '')
  return (
    <ActionForm action={acao} className="space-y-4" classeMensagem="mb-4">
      <Field label="Etapa" name="etapa">
        <Select name="etapa" defaultValue={etapa}>
          {ETAPAS_LISTA.map((e) => (
            <option key={e} value={e}>{ETAPAS[e].rotulo}</option>
          ))}
        </Select>
      </Field>
      <Field label="Responsável" name="responsavel_id">
        <SeletorDeResponsavel equipe={equipe} valor={responsavelId} />
      </Field>
      <Field label="Retornar em" name="retornar_em">
        <div className="flex items-center gap-2">
          <Input name="retornar_em" type="date" min={retorno && retorno < hoje ? undefined : hoje} value={retorno} onChange={(e) => setRetorno(e.target.value)} />
          {retorno && (
            <button type="button" onClick={() => setRetorno('')} className="shrink-0 text-[13px] font-semibold text-suave hover:text-ink">
              Limpar
            </button>
          )}
        </div>
      </Field>
      <SubmitButton variante="escuro" tamanho="sm">
        <Save aria-hidden /> Salvar situação
      </SubmitButton>
    </ActionForm>
  )
}
