'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'

import { errosDeValidacao, falha, sucesso, traduzirErro, type EstadoAcao } from '@/lib/acoes'
import { exigirAdmin, exigirEquipe } from '@/lib/auth'
import { formatarData, plural } from '@/lib/format'
import { formParaObjeto } from '@/lib/validacao'

import { ETAPAS } from './rotulos'
import { esquemaContato, esquemaProspecto, esquemaSituacao, esquemaVariosProspectos, lerLinhasDeProspectos } from './schema'

/** Ações da prospecção de influenciadores (equipe; excluir perfil é só do administrador). */

const CAMINHO = '/influenciadores/prospeccao'
const idValido = (id: string) => /^[0-9a-f-]{36}$/i.test(id)

function atualizarTelas(id?: string) {
  revalidatePath(CAMINHO)
  if (id) revalidatePath(`${CAMINHO}/${id}`)
}

const JA_EXISTE = 'influenciador_prospectos_instagram_key'

function erroDoPerfil(error: { message: string; code?: string }): EstadoAcao {
  if (error.message.includes(JA_EXISTE)) {
    return { ok: false, mensagem: 'Revise os campos destacados.', erros: { instagram: ['Este Instagram já está na prospecção.'] } }
  }
  return falha(traduzirErro(error))
}

// -----------------------------------------------------------------------------
// Perfis
// -----------------------------------------------------------------------------

export async function criarProspecto(_: EstadoAcao, formData: FormData): Promise<EstadoAcao> {
  const { supabase } = await exigirEquipe()
  const dados = esquemaProspecto.safeParse(formParaObjeto(formData))
  if (!dados.success) return errosDeValidacao(dados.error)

  const { data, error } = await supabase.from('influenciador_prospectos').insert(dados.data).select('id').single()
  if (error) return erroDoPerfil(error)

  atualizarTelas()
  redirect(`${CAMINHO}/${data.id}`)
}

export async function salvarProspecto(id: string, _: EstadoAcao, formData: FormData): Promise<EstadoAcao> {
  const { supabase } = await exigirEquipe()
  if (!idValido(id)) return falha('Perfil inválido.')
  const dados = esquemaProspecto.safeParse(formParaObjeto(formData))
  if (!dados.success) return errosDeValidacao(dados.error)

  const { data, error } = await supabase.from('influenciador_prospectos').update(dados.data).eq('id', id).select('id')
  if (error) return erroDoPerfil(error)
  if (data.length === 0) return falha('Perfil não encontrado.')

  atualizarTelas(id)
  redirect(`${CAMINHO}/${id}`)
}

/** Vários perfis colados de uma vez. Quem já está na prospecção é pulado. */
export async function adicionarProspectos(_: EstadoAcao, formData: FormData): Promise<EstadoAcao> {
  const { supabase } = await exigirEquipe()
  const dados = esquemaVariosProspectos.safeParse(formParaObjeto(formData))
  if (!dados.success) return errosDeValidacao(dados.error)

  const { validos, invalidas } = lerLinhasDeProspectos(dados.data.perfis)
  if (validos.length === 0) {
    return { ok: false, mensagem: 'Revise os campos destacados.', erros: { perfis: ['Nenhuma linha tem um @ ou link de Instagram válido.'] } }
  }
  if (validos.length > 500) return { ok: false, mensagem: 'Revise os campos destacados.', erros: { perfis: ['Cole no máximo 500 perfis por vez.'] } }

  const { data: existentes, error: erroLeitura } = await supabase
    .from('influenciador_prospectos')
    .select('instagram')
    .in('instagram', validos.map((v) => v.instagram))
  if (erroLeitura) return falha(traduzirErro(erroLeitura))
  const jaEstao = new Set(existentes.map((e) => e.instagram))
  const novos = validos.filter((v) => !jaEstao.has(v.instagram))

  if (novos.length > 0) {
    // criado_em crescente mantém a ordem colada na lista.
    const agora = Date.now()
    const { error } = await supabase.from('influenciador_prospectos').insert(
      novos.map((n, i) => ({ ...n, lista: dados.data.lista, responsavel_id: dados.data.responsavel_id, criado_em: new Date(agora + i).toISOString() })),
    )
    if (error) return falha(traduzirErro(error))
  }

  atualizarTelas()
  const partes = [`${plural(novos.length, 'perfil adicionado', 'perfis adicionados')}`]
  if (jaEstao.size > 0) partes.push(`${plural(jaEstao.size, 'já estava', 'já estavam')} na prospecção`)
  if (invalidas.length > 0) partes.push(`${plural(invalidas.length, 'linha não entendida', 'linhas não entendidas')} (${invalidas.slice(0, 3).join(', ')}${invalidas.length > 3 ? '…' : ''})`)
  return novos.length > 0 ? sucesso(`${partes.join(' · ')}.`) : falha(`Nenhum perfil novo: ${partes.slice(1).join(' · ') || 'nada para adicionar'}.`)
}

export async function excluirProspecto(id: string): Promise<EstadoAcao> {
  const { supabase } = await exigirAdmin()
  if (!idValido(id)) return falha('Perfil inválido.')
  const { error } = await supabase.from('influenciador_prospectos').delete().eq('id', id)
  if (error) return falha(traduzirErro(error))
  atualizarTelas()
  redirect(CAMINHO)
}

// -----------------------------------------------------------------------------
// Contatos e situação
// -----------------------------------------------------------------------------

/** Registra o contato; a etapa, o retorno e o responsável do perfil se ajustam no banco. */
export async function registrarContato(id: string, _: EstadoAcao, formData: FormData): Promise<EstadoAcao> {
  const { supabase } = await exigirEquipe()
  if (!idValido(id)) return falha('Perfil inválido.')
  const dados = esquemaContato.safeParse(formParaObjeto(formData))
  if (!dados.success) return errosDeValidacao(dados.error)

  const { canal, resposta, nota, retornar_em, feito_em } = dados.data
  const { error } = await supabase.rpc('registrar_contato_prospecto', {
    p_prospecto_id: id,
    p_canal: canal,
    p_resposta: resposta,
    p_nota: nota ?? undefined,
    p_retornar_em: retornar_em ?? undefined,
    p_feito_em: feito_em ?? undefined,
  })
  if (error) return falha(traduzirErro(error))

  atualizarTelas(id)
  return sucesso(retornar_em ? `Contato registrado. Retorno marcado para ${formatarData(retornar_em)}.` : 'Contato registrado.')
}

/** Etapa, responsável e retorno escolhidos à mão (sem registrar contato). */
export async function salvarSituacao(id: string, _: EstadoAcao, formData: FormData): Promise<EstadoAcao> {
  const { supabase } = await exigirEquipe()
  if (!idValido(id)) return falha('Perfil inválido.')
  const dados = esquemaSituacao.safeParse(formParaObjeto(formData))
  if (!dados.success) return errosDeValidacao(dados.error)

  const { data, error } = await supabase.from('influenciador_prospectos').update(dados.data).eq('id', id).select('id')
  if (error) return falha(traduzirErro(error))
  if (data.length === 0) return falha('Perfil não encontrado.')

  atualizarTelas(id)
  return sucesso(`Salvo: ${ETAPAS[dados.data.etapa].rotulo.toLowerCase()}.`)
}

/** "Fico com este": quem clica vira o responsável. */
export async function assumirProspecto(id: string): Promise<EstadoAcao> {
  const { supabase, perfil } = await exigirEquipe()
  if (!idValido(id)) return falha('Perfil inválido.')
  const { error } = await supabase.from('influenciador_prospectos').update({ responsavel_id: perfil.id }).eq('id', id)
  if (error) return falha(traduzirErro(error))
  atualizarTelas(id)
  return sucesso('Agora você é o responsável por este perfil.')
}

/** Apaga um contato registrado por engano (quem registrou ou um administrador). A etapa do perfil não volta sozinha. */
export async function excluirContato(prospectoId: string, contatoId: string): Promise<EstadoAcao> {
  const { supabase } = await exigirEquipe()
  if (!idValido(prospectoId) || !idValido(contatoId)) return falha('Contato inválido.')
  const { data, error } = await supabase.from('influenciador_contatos').delete().eq('id', contatoId).eq('prospecto_id', prospectoId).select('id')
  if (error) return falha(traduzirErro(error))
  if (data.length === 0) return falha('Só quem registrou o contato ou um administrador pode apagá-lo.')
  atualizarTelas(prospectoId)
  return sucesso('Contato apagado. Se precisar, ajuste a etapa e o retorno em "Situação".')
}
