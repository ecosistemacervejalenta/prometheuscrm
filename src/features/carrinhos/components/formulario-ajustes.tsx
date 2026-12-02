'use client'

import { ActionForm, SubmitButton } from '@/components/form/action-form'
import { Field, Input, Textarea } from '@/components/form/fields'
import { formatarWhatsapp } from '@/lib/format'

import { salvarAjustes } from '../actions'
import type { ConfigCarrinho } from '../queries'

/** Contatos de teste, horário de silêncio e validade do carrinho. Só administrador salva. */
export function FormularioAjustes({ config, ehAdmin }: { config: ConfigCarrinho; ehAdmin: boolean }) {
  return (
    <ActionForm action={salvarAjustes} classeMensagem="mb-4">
      <fieldset disabled={!ehAdmin} className="grid gap-4 sm:grid-cols-6">
        <Field label="E-mails de teste" name="emails_teste" className="sm:col-span-3" dica="Separados por vírgula. Com o modo de teste ligado, só eles recebem os e-mails automáticos.">
          <Textarea name="emails_teste" rows={2} defaultValue={config.emails_teste.join(', ')} placeholder="voce@exemplo.com" />
        </Field>
        <Field label="WhatsApps de teste" name="whatsapps_teste" className="sm:col-span-3" dica="Com DDD, separados por vírgula. Use o mesmo número no checkout de teste.">
          <Textarea name="whatsapps_teste" rows={2} defaultValue={config.whatsapps_teste.map((n) => formatarWhatsapp(n)).join(', ')} placeholder="(11) 99999-9999" />
        </Field>
        <Field label="Silêncio: não enviar a partir de" name="silencio_inicio" className="sm:col-span-2">
          <Input name="silencio_inicio" type="time" defaultValue={config.silencio_inicio.slice(0, 5)} />
        </Field>
        <Field label="…até" name="silencio_fim" className="sm:col-span-2" dica="Horário de Brasília. O que vencer de noite sai de manhã. Iguais = sem silêncio.">
          <Input name="silencio_fim" type="time" defaultValue={config.silencio_fim.slice(0, 5)} />
        </Field>
        <Field label="Carrinho vira “perdido” depois de" name="validade_dias" className="sm:col-span-2" dica="Dias parado sem compra (1 a 60).">
          <Input name="validade_dias" type="number" inputMode="numeric" min={1} max={60} defaultValue={config.validade_dias} />
        </Field>
        <div className="sm:col-span-6">{ehAdmin ? <SubmitButton variante="escuro">Salvar ajustes</SubmitButton> : <p className="text-[13px] text-suave">Só administradores mudam os ajustes.</p>}</div>
      </fieldset>
    </ActionForm>
  )
}
