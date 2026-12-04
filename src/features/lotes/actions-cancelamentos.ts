'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'

import { entregarEventoAgora } from '@/features/integracoes/eventos'
import { pedirARotinaEstoque } from '@/features/olist/rotina-estoque'
import { errosDeValidacao, falha, sucesso, traduzirErro, type EstadoAcao } from '@/lib/acoes'
import { exigirEquipe } from '@/lib/auth'
import { formatarNumero } from '@/lib/format'
import { urlDoSite } from '@/lib/url'
import { formParaObjeto } from '@/lib/validacao'

import { destinosDaDevolucao, eventoDaDecisao, type DadosDoCancelamento, type DecisaoDoCancelamento } from './cancelamentos-texto'

/**
 * Lotes e validades › Cancelamentos. A equipe decide o que fazer com o estoque de um pedido
 * cancelado na Olist (a Olist não devolve mais sozinha):
 *   • devolverAoEstoque — o produto está na empresa (ou chegou): o servidor estorna o estoque do
 *     pedido na Olist e as unidades voltam ao lote escolhido. É a ÚNICA ação daqui que escreve
 *     na Olist, e só a partir do caso aprovado;
 *   • marcarEmTransito — o produto ainda não voltou: o caso fica aguardando;
 *   • marcarSemDevolucao — não volta ao estoque (extravio, avaria, acerto já feito à mão).
 * Cada decisão é confirmada no grupo da equipe (pelo n8n).
 */

type Supabase = Awaited<ReturnType<typeof exigirEquipe>>['supabase']

const CAMPOS_DO_CASO = 'id, pedido_id, numero, numero_ecommerce, canal, ecommerce, valor, data_pedido, itens, status, teste, destinos'

function atualizarTelas() {
  revalidatePath('/lotes', 'layout')
}

/** Confirmação da decisão no grupo. Se falhar, a fila de eventos tenta de novo sozinha. */
async function confirmarNoGrupo(supabase: Supabase, id: string, decisao: (caso: DadosDoCancelamento & { destinos: unknown }) => DecisaoDoCancelamento) {
  try {
    const { data: caso } = await supabase.from('lotes_cancelamentos').select(CAMPOS_DO_CASO).eq('id', id).maybeSingle()
    if (!caso) return
    const payload = eventoDaDecisao(caso as DadosDoCancelamento, decisao(caso as DadosDoCancelamento & { destinos: unknown }), await urlDoSite())
    const { data: eventoId, error } = await supabase.rpc('enfileirar_aviso_cancelamento', { p_id: id, p_tipo: 'lote.cancelamento_tratado', p_payload: payload })
    if (error) throw error
    if (eventoId) await entregarEventoAgora(eventoId)
  } catch (erro) {
    console.error('[lotes] confirmação do cancelamento no grupo', id, erro)
  }
}

const nomeDe = (perfil: { nome: string | null }) => perfil.nome?.trim() || 'equipe'

/** "Ainda está em trânsito": o caso fica aguardando o produto voltar. */
export async function marcarEmTransito(id: string): Promise<EstadoAcao> {
  const { supabase, perfil } = await exigirEquipe()
  const { error } = await supabase.rpc('marcar_cancelamento_em_transito', { p_id: id })
  if (error) return falha(traduzirErro(error))
  await confirmarNoGrupo(supabase, id, () => ({ status: 'em_transito', autor: nomeDe(perfil), quando: new Date().toISOString() }))
  atualizarTelas()
  return sucesso('Marcado como em trânsito. Quando o produto chegar, abra este pedido e devolva ao estoque.')
}

const esquemaMotivo = z.object({
  motivo: z
    .string({ error: 'Conte por que não volta ao estoque.' })
    .trim()
    .min(3, 'Conte por que não volta ao estoque.')
    .max(500, 'Use no máximo 500 caracteres.'),
})

/** "Não volta ao estoque": fecha o caso com o motivo (o estoque na Olist fica como está). */
export async function marcarSemDevolucao(id: string, _: EstadoAcao, formData: FormData): Promise<EstadoAcao> {
  const { supabase, perfil } = await exigirEquipe()
  const dados = esquemaMotivo.safeParse(formParaObjeto(formData))
  if (!dados.success) return errosDeValidacao(dados.error)
  const { error } = await supabase.rpc('marcar_cancelamento_sem_devolucao', { p_id: id, p_motivo: dados.data.motivo })
  if (error) return falha(traduzirErro(error))
  await confirmarNoGrupo(supabase, id, () => ({ status: 'sem_devolucao', autor: nomeDe(perfil), quando: new Date().toISOString(), motivo: dados.data.motivo }))
  atualizarTelas()
  return sucesso('Registrado: este pedido não volta ao estoque. Nada foi alterado na Olist.')
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

/**
 * DEVOLVER AO ESTOQUE — escreve na Olist. Registra a aprovação (quem e o lote de cada cerveja:
 * campos "lote.<id da cerveja na Olist>") e pede ao servidor que estorne o estoque do pedido na
 * Olist; com a confirmação de lá, as unidades voltam aos lotes do CRM e o grupo é avisado.
 */
export async function devolverAoEstoque(id: string, _: EstadoAcao, formData: FormData): Promise<EstadoAcao> {
  const { supabase } = await exigirEquipe()
  const objeto = formParaObjeto(formData)
  if (objeto.confirmado !== 'sim') return falha('Confirme a devolução na janela de confirmação.')
  const destinos: Record<string, string> = {}
  for (const [campo, valor] of Object.entries(objeto)) {
    const olistId = /^lote\.(\d{1,18})$/.exec(campo)?.[1]
    if (olistId && typeof valor === 'string' && UUID.test(valor)) destinos[olistId] = valor
  }

  const { error } = await supabase.rpc('iniciar_devolucao_do_cancelamento', { p_id: id, p_destinos: destinos })
  if (error) return falha(traduzirErro(error))

  const resposta = await pedirARotinaEstoque({ acao: 'lote-cancelamento', cancelamento: id })
  atualizarTelas()
  if (!('cancelamento' in resposta)) {
    // O servidor não respondeu: não dá para saber se o estorno chegou à Olist.
    const motivo = 'mensagem' in resposta ? resposta.mensagem : 'sem resposta do servidor'
    return falha(`Não deu para confirmar a devolução (${motivo}). Espere alguns minutos e recarregue a página antes de tentar de novo.`)
  }
  if (resposta.cancelamento.situacao !== 'devolvido') return falha(resposta.cancelamento.mensagem)

  const { data: caso } = await supabase.from('lotes_cancelamentos').select('destinos').eq('id', id).maybeSingle()
  const voltaram = destinosDaDevolucao(caso?.destinos)
  const frase = voltaram.length
    ? voltaram.map((d) => `${formatarNumero(d.quantidade)} un. de ${d.nome} ${d.lote ? `no lote ${d.lote}` : 'sem lote'}`).join('; ')
    : 'os itens do pedido'
  return sucesso(`Estoque devolvido na Olist: ${frase}. O grupo foi avisado.`)
}
