'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { z } from 'zod'

import { falha, sucesso, traduzirErro, type EstadoAcao } from '@/lib/acoes'
import { exigirEquipe } from '@/lib/auth'
import type { Json } from '@/types/database.types'

import { designDoTemplateBase } from '../base-template'
import { FORMATO_DESIGN, MJML_EM_BRANCO } from '../editor/design'
import { normalizarVariaveis, temLinkDescadastro } from '../variaveis'

import { esquemaSalvarTemplate, LIMITE_DESIGN, MENSAGEM_LAYOUT_GRANDE, type DadosSalvarTemplate } from './schema'

/**
 * Layouts de e-mail: criar (do base ou em branco), salvar (vindo do editor), duplicar e excluir.
 * Tudo com o cliente da sessão (RLS: a equipe lê/cria/edita/exclui, menos o layout base).
 */

const CAMINHO_LISTA = '/email/templates'
const idValido = (id: unknown): id is string => z.string().uuid().safeParse(id).success

const NAO_ENCONTRADO = 'Layout não encontrado (pode ter sido excluído).'
const USADO_POR_ROTINA = 'Este layout é usado por uma rotina. Troque o layout da rotina antes de excluir.'

/** Cria um layout e abre no editor. `base`: copia o layout base atual; `branco`: começa vazio. */
export async function criarTemplate(origem: 'base' | 'branco'): Promise<EstadoAcao> {
  const { supabase } = await exigirEquipe()
  if (origem !== 'base' && origem !== 'branco') return falha('Escolha o ponto de partida do layout.')

  let design: Json = { formato: FORMATO_DESIGN, mjml: MJML_EM_BRANCO }
  let html = ''
  let assunto: string | null = null
  if (origem !== 'branco') {
    const { data: base, error } = await supabase
      .from('email_templates')
      .select('design, html, assunto')
      .eq('base', true)
      .order('criado_em')
      .limit(1)
      .maybeSingle()
    if (error) return falha(traduzirErro(error))
    design = base?.design ?? (designDoTemplateBase() as unknown as Json)
    html = base?.html ?? ''
    assunto = base?.assunto ?? null
  }

  const { data, error } = await supabase
    .from('email_templates')
    // criado_por/atualizado_por: o banco preenche com o login (fora do grant de coluna).
    .insert({ nome: 'Novo layout', assunto, design, html })
    .select('id')
    .single()
  if (error) return falha(traduzirErro(error))

  revalidatePath(CAMINHO_LISTA)
  redirect(`${CAMINHO_LISTA}/${data.id}?novo=1`)
}

/**
 * Salva o que está no editor: nome, assunto sugerido, design (para reabrir) e o HTML compilado.
 * O HTML passa por normalizarVariaveis (de novo, por garantia). Sem {{link_descadastro}} salva
 * do mesmo jeito, mas avisa: o envio fica bloqueado.
 */
export async function salvarTemplate(id: string, dados: DadosSalvarTemplate): Promise<EstadoAcao> {
  const { supabase } = await exigirEquipe()
  if (!idValido(id)) return falha(NAO_ENCONTRADO)

  const lido = esquemaSalvarTemplate.safeParse(dados)
  if (!lido.success) return falha(lido.error.issues[0]?.message ?? 'Dados inválidos.')
  const { nome, assunto, design } = lido.data
  if (JSON.stringify(design).length > LIMITE_DESIGN) return falha(MENSAGEM_LAYOUT_GRANDE)
  const html = normalizarVariaveis(lido.data.html)

  const { data, error } = await supabase
    .from('email_templates')
    .update({ nome, assunto: assunto || null, design: design as unknown as Json, html })
    .eq('id', id)
    .select('id')
  if (error) return falha(traduzirErro(error))
  if (!data.length) return falha(NAO_ENCONTRADO)

  revalidatePath(CAMINHO_LISTA)
  return sucesso(
    temLinkDescadastro(html)
      ? 'Layout salvo.'
      : 'Layout salvo, mas sem o link de descadastro: o envio fica bloqueado até você incluí-lo.',
  )
}

export async function duplicarTemplate(id: string): Promise<EstadoAcao> {
  const { supabase } = await exigirEquipe()
  if (!idValido(id)) return falha(NAO_ENCONTRADO)

  const { data: original, error: erroLer } = await supabase
    .from('email_templates')
    .select('nome, assunto, design, html')
    .eq('id', id)
    .maybeSingle()
  if (erroLer) return falha(traduzirErro(erroLer))
  if (!original) return falha(NAO_ENCONTRADO)

  const sufixo = ' (cópia)'
  const nome = `${original.nome.slice(0, 120 - sufixo.length)}${sufixo}`
  const { error } = await supabase.from('email_templates').insert({
    nome,
    assunto: original.assunto,
    design: original.design,
    html: original.html,
  })
  if (error) return falha(traduzirErro(error))

  revalidatePath(CAMINHO_LISTA)
  return sucesso(`Layout duplicado: "${nome}".`)
}

export async function excluirTemplate(id: string): Promise<EstadoAcao> {
  const { supabase } = await exigirEquipe()
  if (!idValido(id)) return falha(NAO_ENCONTRADO)

  const { data: alvo, error: erroLer } = await supabase.from('email_templates').select('base').eq('id', id).maybeSingle()
  if (erroLer) return falha(traduzirErro(erroLer))
  if (!alvo) return falha(NAO_ENCONTRADO)
  if (alvo.base) return falha('O layout base não pode ser excluído: ele é o ponto de partida dos novos layouts.')

  const { data, error } = await supabase.from('email_templates').delete().eq('id', id).select('id')
  if (error) return falha(error.code === '23503' ? USADO_POR_ROTINA : traduzirErro(error))
  if (!data.length) return falha('Não foi possível excluir este layout.')

  revalidatePath(CAMINHO_LISTA)
  return sucesso('Layout excluído.')
}
