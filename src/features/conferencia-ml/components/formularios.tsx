'use client'

import { NotebookPen, Save } from 'lucide-react'

import { ActionForm, SubmitButton, type AcaoFormulario } from '@/components/form/action-form'
import { Checkbox, Field, Input, MoneyInput, Select, Textarea } from '@/components/form/fields'
import { valorParaInput } from '@/lib/format'
import { mascararWhatsapp } from '@/lib/whatsapp'

/** Formulários de Mercado Livre › Avisos e ajustes (só administradores salvam). */

/** Quantos números podem receber o aviso de prejuízo. */
const CAMPOS_DE_NUMERO = 4

/** "5511987654321" → "(11) 98765-4321" */
const numeroParaCampo = (numero: string | undefined) => (numero ? mascararWhatsapp(numero.replace(/^55(?=\d{10,11}$)/, '')) : '')

export function FormularioAvisos({
  acao,
  ativo,
  numeros,
  tolerancia,
  podeEditar,
}: {
  acao: AcaoFormulario
  ativo: boolean
  numeros: string[]
  /** O aviso só sai quando o prejuízo passar deste valor (em reais). */
  tolerancia: number
  podeEditar: boolean
}) {
  return (
    <ActionForm action={acao} className="space-y-4">
      <fieldset disabled={!podeEditar} className="space-y-4">
        <Checkbox
          name="aviso_ativo"
          defaultChecked={ativo}
          label="Avisar por WhatsApp quando uma venda der prejuízo"
          descricao="A mensagem sai do WhatsApp da loja assim que a venda entra, com a conta completa. Uma vez por venda."
        />
        <div className="grid gap-4 sm:grid-cols-2">
          {Array.from({ length: CAMPOS_DE_NUMERO }, (_, i) => (
            <label key={i} className="block min-w-0">
              <span className="mb-1.5 block text-[13px] font-semibold text-ink">WhatsApp {i + 1}</span>
              <Input
                id={`numero-${i}`}
                name="numeros"
                inputMode="tel"
                autoComplete="off"
                className="tipo-dado"
                placeholder="(11) 98765-4321"
                defaultValue={numeroParaCampo(numeros[i])}
              />
            </label>
          ))}
        </div>
        <p className="text-[13px] text-suave">DDD + celular. Deixe vazio o que não usar.</p>
        <Field
          label="Só avisar quando o prejuízo passar de"
          name="aviso_tolerancia"
          dica="Vale para a venda e para cada produto dela. Com R$ 0,50, um prejuízo de centavos não avisa. Use 0 para avisar qualquer centavo."
        >
          <div className="sm:max-w-[220px]">
            <MoneyInput name="aviso_tolerancia" defaultValue={valorParaInput(tolerancia)} />
          </div>
        </Field>
      </fieldset>
      {podeEditar && (
        <SubmitButton variante="escuro">
          <Save aria-hidden /> Salvar avisos
        </SubmitButton>
      )}
    </ActionForm>
  )
}

export function FormularioParametros({
  acao,
  impostoPercentual,
  custoExtraVenda,
  custoFlex,
  podeEditar,
}: {
  acao: AcaoFormulario
  impostoPercentual: number
  custoExtraVenda: number
  custoFlex: number
  podeEditar: boolean
}) {
  return (
    <ActionForm action={acao} className="space-y-4">
      <fieldset disabled={!podeEditar} className="grid gap-4 sm:grid-cols-3">
        <Field label="Imposto sobre a venda" name="imposto_percentual" dica="% do valor dos produtos (ex.: Simples). 0 = não entra.">
          <div className="relative">
            <Input
              name="imposto_percentual"
              inputMode="decimal"
              autoComplete="off"
              className="tipo-dado pr-9"
              placeholder="0"
              defaultValue={impostoPercentual ? String(impostoPercentual).replace('.', ',') : ''}
            />
            <span className="tipo-dado pointer-events-none absolute top-1/2 right-3.5 -translate-y-1/2 text-suave">%</span>
          </div>
        </Field>
        <Field label="Custo extra por venda" name="custo_extra_venda" dica="Embalagem, etiqueta, fita. 0 = não entra.">
          <MoneyInput name="custo_extra_venda" defaultValue={custoExtraVenda ? valorParaInput(custoExtraVenda) : ''} />
        </Field>
        <Field label="Entrega nas vendas Flex" name="custo_flex" dica="Quanto custa o entregador por venda Flex. 0 = não entra.">
          <MoneyInput name="custo_flex" defaultValue={custoFlex ? valorParaInput(custoFlex) : ''} />
        </Field>
      </fieldset>
      {podeEditar && (
        <div className="flex flex-wrap items-center gap-3">
          <SubmitButton variante="escuro">
            <Save aria-hidden /> Salvar parâmetros
          </SubmitButton>
          <p className="min-w-0 flex-1 basis-56 text-[13px] text-suave">Ao salvar, a conta das vendas dos últimos 90 dias é refeita com os valores novos.</p>
        </div>
      )}
    </ActionForm>
  )
}

/** Tipos que fazem sentido para um caso anotado à mão. */
const TIPOS_DO_CASO_MANUAL = [
  { valor: 'extravio', rotulo: 'Extravio' },
  { valor: 'roubo', rotulo: 'Roubo' },
  { valor: 'avaria', rotulo: 'Avaria' },
  { valor: 'devolucao', rotulo: 'Devolução' },
  { valor: 'mediacao', rotulo: 'Reclamação' },
  { valor: 'outro', rotulo: 'Outro' },
]

/** Anotar à mão uma promessa do Mercado Livre que não aparece na leitura automática. */
export function FormularioCasoManual({ acao }: { acao: AcaoFormulario }) {
  return (
    <ActionForm action={acao} className="space-y-4" limparAoConcluir>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="Produto ou assunto" name="produtos" obrigatorio className="sm:col-span-2">
          <Input name="produtos" autoComplete="off" maxLength={300} placeholder="Ex.: 12 Guinness perdidas no centro do Full" />
        </Field>
        <Field label="Tipo" name="tipo">
          <Select name="tipo" defaultValue="extravio">
            {TIPOS_DO_CASO_MANUAL.map((t) => (
              <option key={t.valor} value={t.valor}>
                {t.rotulo}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Quanto prometeram" name="valor" dica="Deixe vazio se não disseram o valor.">
          <MoneyInput name="valor" />
        </Field>
        <Field label="Prometido para" name="prazo" dica="A data que o Mercado Livre deu.">
          <Input name="prazo" type="date" />
        </Field>
        <Field label="Nº da venda" name="venda" dica="Se for de uma venda.">
          <Input name="venda" inputMode="numeric" autoComplete="off" className="tipo-dado" placeholder="2000012345678901" />
        </Field>
        <Field label="O que foi combinado" name="motivo" className="sm:col-span-2" dica="Quem atendeu, protocolo, o que disseram.">
          <Textarea name="motivo" rows={2} maxLength={1500} />
        </Field>
      </div>
      <SubmitButton variante="escuro">
        <NotebookPen aria-hidden /> Anotar caso
      </SubmitButton>
    </ActionForm>
  )
}

export function FormularioResumoDeCasos({ acao, ligado, podeEditar }: { acao: AcaoFormulario; ligado: boolean; podeEditar: boolean }) {
  return (
    <ActionForm action={acao} className="space-y-4">
      <fieldset disabled={!podeEditar}>
        <Checkbox
          name="casos_resumo_diario"
          defaultChecked={ligado}
          label="Mandar o resumo diário no grupo da equipe"
          descricao="Uma mensagem por dia, de manhã, com o que ainda falta receber ou conferir. Dia sem caso pendente não manda nada."
        />
      </fieldset>
      {podeEditar && (
        <SubmitButton variante="escuro">
          <Save aria-hidden /> Salvar
        </SubmitButton>
      )}
    </ActionForm>
  )
}
