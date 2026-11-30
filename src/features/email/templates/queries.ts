import 'server-only'

import { exigirEquipe } from '@/lib/auth'
import { createAdminClient } from '@/lib/supabase/admin'
import type { Json } from '@/types/database.types'

import { ASSUNTO_TEMPLATE_BASE, designDoTemplateBase, NOME_TEMPLATE_BASE } from '../base-template'
import { lerDesign, type DesignEmail } from '../editor/design'

/**
 * Layouts de e-mail (email_templates). As outras telas (campanhas, rotinas) usam
 * listarTemplates() para o SeletorDeTemplate.
 */

export type TemplateResumo = {
  id: string
  nome: string
  assunto: string | null
  html: string
  base: boolean
  atualizado_em: string
}

export type TemplateCompleto = TemplateResumo & { design: DesignEmail }

/** Todos os layouts: o base primeiro, depois os mais recentes. */
export async function listarTemplates(): Promise<TemplateResumo[]> {
  const { supabase } = await exigirEquipe()
  const { data, error } = await supabase
    .from('email_templates')
    .select('id, nome, assunto, html, base, atualizado_em')
    .order('base', { ascending: false })
    .order('atualizado_em', { ascending: false })
  if (error) throw error
  return data
}

/** Um layout com o design (para abrir no editor). */
export async function obterTemplate(id: string): Promise<TemplateCompleto | null> {
  const { supabase } = await exigirEquipe()
  const { data, error } = await supabase
    .from('email_templates')
    .select('id, nome, assunto, html, base, atualizado_em, design')
    .eq('id', id)
    .maybeSingle()
  if (error) throw error
  if (!data) return null
  const { design, ...resto } = data
  return { ...resto, design: lerDesign(design) }
}

/** Razão social e endereço (Configurações › E-mail), só para a prévia. */
export async function obterRodapeEmpresa(): Promise<string | null> {
  const { supabase } = await exigirEquipe()
  const { data } = await supabase.from('email_config').select('rodape_empresa').eq('id', 1).maybeSingle()
  return data?.rodape_empresa ?? null
}

/**
 * Garante que existe o layout base ("Base do Cerveja Lenta", base = true). Cria com a chave
 * secreta porque a equipe não pode gravar a coluna `base` (fora do grant de insert).
 *
 * Nasce com design = { formato, mjml } e html = '': o servidor não compila MJML, então o base só
 * fica pronto para envio depois que alguém abre no editor e salva (a lista avisa).
 */
export async function garantirTemplateBase(): Promise<void> {
  const { supabase } = await exigirEquipe()
  const { data, error } = await supabase.from('email_templates').select('id').eq('base', true).limit(1)
  if (error) throw error
  if (data.length) return

  const admin = createAdminClient()
  const { error: erroCriar } = await admin.from('email_templates').insert({
    nome: NOME_TEMPLATE_BASE,
    assunto: ASSUNTO_TEMPLATE_BASE,
    design: designDoTemplateBase() as unknown as Json,
    html: '',
    base: true,
  })
  // Sem o base a lista continua funcionando; ele é criado de novo na próxima visita.
  if (erroCriar) console.error('[email] não foi possível criar o layout base:', erroCriar.message)
}
