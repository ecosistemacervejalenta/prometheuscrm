import 'server-only'

import { lerCredenciais } from '@/features/email/servidor/credenciais'
import { clienteResend } from '@/features/email/servidor/resend'
import { paraTransacional } from '@/features/email/variaveis'
import { exigirEquipe } from '@/lib/auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { urlDoSite } from '@/lib/url'

import type { ConfigCarrinho } from './queries'
import { emailsPrevistos, htmlParaVer, linkCurto, primeiroNomeDoCliente, type CanalDoCarrinho, type EmailPrevisto } from './regras'
import { estoqueDoCarrinho, htmlDoEmail, htmlNoResend, imagensDoCarrinho } from './servidor/envio'

/**
 * Aba E-mails do carrinho abandonado: todo e-mail de recuperação que saiu (com a hora, o que o
 * Resend contou e o e-mail exatamente como o cliente recebeu) e os que a régua ainda vai mandar.
 */

export const EMAILS_POR_PAGINA = 30

/** Situação contada pelo Resend (entregue, aberto, clicado, bounce, spam), por id do e-mail. */
async function eventosDoResend(supabase: Awaited<ReturnType<typeof exigirEquipe>>['supabase'], ids: string[]): Promise<Map<string, Set<string>>> {
  const eventos = new Map<string, Set<string>>()
  if (ids.length === 0) return eventos
  const { data } = await supabase.from('email_eventos').select('resend_email_id, tipo').in('resend_email_id', ids).in('tipo', ['entregue', 'aberto', 'clicado', 'bounce', 'spam'])
  for (const ev of data ?? []) {
    if (!ev.resend_email_id) continue
    if (!eventos.has(ev.resend_email_id)) eventos.set(ev.resend_email_id, new Set())
    eventos.get(ev.resend_email_id)!.add(ev.tipo)
  }
  return eventos
}

export type EmailEnviado = {
  id: string
  carrinhoId: string
  cliente: string | null
  para: string | null
  assunto: string | null
  /** Nome da rotina (null = à mão ou rotina excluída). */
  rotina: string | null
  manual: boolean
  /** Quem mandou à mão. */
  por: string | null
  status: 'enviado' | 'falhou'
  motivo: string | null
  teste: boolean
  /** Quando saiu (ou quando falhou). */
  quando: string
  entregue: boolean
  abriu: boolean
  clicou: boolean
  problema: 'bounce' | 'spam' | null
}

type LinhaEnvio = {
  id: string
  carrinho_id: string
  status: string
  motivo: string | null
  destino: string | null
  assunto: string | null
  manual: boolean
  teste: boolean
  enviado_em: string | null
  criado_em: string
  clicado_em: string | null
  resend_email_id: string | null
  carrinho_rotinas: { nome: string } | null
  perfis: { nome: string | null } | null
  carrinhos: { nome_cliente: string | null } | null
}

const CAMPOS_DO_ENVIO =
  'id, carrinho_id, status, motivo, destino, assunto, manual, teste, enviado_em, criado_em, clicado_em, resend_email_id, carrinho_rotinas(nome), perfis(nome), carrinhos!carrinho_envios_carrinho_id_fkey(nome_cliente)'

function paraTela(e: LinhaEnvio, eventos: Map<string, Set<string>>): EmailEnviado {
  const doResend = e.resend_email_id ? eventos.get(e.resend_email_id) : undefined
  return {
    id: e.id,
    carrinhoId: e.carrinho_id,
    cliente: e.carrinhos?.nome_cliente ?? null,
    para: e.destino,
    assunto: e.assunto,
    rotina: e.carrinho_rotinas?.nome ?? null,
    manual: e.manual,
    por: e.perfis?.nome ?? null,
    status: e.status === 'falhou' ? 'falhou' : 'enviado',
    motivo: e.motivo,
    teste: e.teste,
    quando: e.enviado_em ?? e.criado_em,
    entregue: Boolean(doResend?.has('entregue') || doResend?.has('aberto') || doResend?.has('clicado')),
    abriu: Boolean(doResend?.has('aberto') || doResend?.has('clicado')),
    clicou: Boolean(e.clicado_em) || Boolean(doResend?.has('clicado')),
    problema: doResend?.has('spam') ? 'spam' : doResend?.has('bounce') ? 'bounce' : null,
  }
}

/** Os e-mails que saíram (e os que falharam), do mais novo para o mais antigo. */
export async function listarEmailsEnviados(pagina = 1): Promise<{ emails: EmailEnviado[]; total: number }> {
  const { supabase } = await exigirEquipe()
  const inicio = (Math.max(1, pagina) - 1) * EMAILS_POR_PAGINA
  const { data, count, error } = await supabase
    .from('carrinho_envios')
    .select(CAMPOS_DO_ENVIO, { count: 'exact' })
    .eq('canal', 'email')
    .in('status', ['enviado', 'falhou'])
    .order('enviado_em', { ascending: false, nullsFirst: false })
    .order('criado_em', { ascending: false })
    .range(inicio, inicio + EMAILS_POR_PAGINA - 1)
  if (error) throw error
  const linhas = (data ?? []) as unknown as LinhaEnvio[]
  const eventos = await eventosDoResend(
    supabase,
    linhas.map((e) => e.resend_email_id).filter((id): id is string => Boolean(id)),
  )
  return { emails: linhas.map((e) => paraTela(e, eventos)), total: count ?? 0 }
}

export type EmailProgramado = EmailPrevisto & {
  /** Previsto pela régua, ou uma nova tentativa já marcada (o envio anterior não saiu). */
  tipo: 'previsto' | 'nova_tentativa'
  motivo?: string | null
}

/** O que a régua ainda vai mandar por e-mail (previsão com as regras do banco) e as novas tentativas marcadas. */
export async function listarEmailsProgramados(config: ConfigCarrinho): Promise<EmailProgramado[]> {
  const { supabase } = await exigirEquipe()
  const [carrinhos, rotinas, aguardando] = await Promise.all([
    supabase
      .from('carrinhos')
      .select('id, nome_cliente, email, whatsapp, whatsapp_invalido, atividade_em, total, status, esgotado_avisado_em')
      .eq('status', 'aberto')
      .is('anonimizado_em', null)
      .not('email', 'is', null)
      .limit(500),
    supabase.from('carrinho_rotinas').select('id, nome, canal, espera_minutos, ligada, ligada_em, valor_minimo, publico'),
    supabase
      .from('carrinho_envios')
      .select('id, carrinho_id, destino, tentar_em, motivo, carrinho_rotinas(id, nome), carrinhos!carrinho_envios_carrinho_id_fkey(nome_cliente)')
      .eq('canal', 'email')
      .eq('status', 'aguardando'),
  ])
  if (carrinhos.error) throw carrinhos.error
  if (rotinas.error) throw rotinas.error
  const ids = (carrinhos.data ?? []).map((c) => c.id)
  const usadas: Record<string, string[]> = {}
  if (ids.length > 0) {
    const { data: envios, error } = await supabase.from('carrinho_envios').select('carrinho_id, rotina_id').in('carrinho_id', ids).eq('manual', false).not('rotina_id', 'is', null)
    if (error) throw error
    for (const e of envios ?? []) (usadas[e.carrinho_id] ??= []).push(e.rotina_id as string)
  }

  const previstos: EmailProgramado[] = emailsPrevistos(
    (carrinhos.data ?? []).map((c) => ({ ...c, total: Number(c.total) })),
    (rotinas.data ?? []).map((r) => ({ ...r, canal: r.canal as CanalDoCarrinho, valor_minimo: r.valor_minimo === null ? null : Number(r.valor_minimo) })),
    usadas,
    {
      automacoes_ligadas: config.automacoes_ligadas,
      automacoes_ligadas_em: config.automacoes_ligadas_em,
      modo_teste: config.modo_teste,
      modo_teste_alterado_em: config.modo_teste_alterado_em,
      emails_teste: config.emails_teste,
      validade_dias: config.validade_dias,
      silencio_inicio: config.silencio_inicio,
      silencio_fim: config.silencio_fim,
    },
  ).map((p) => ({ ...p, tipo: 'previsto' as const }))

  type LinhaAguardando = { id: string; carrinho_id: string; destino: string | null; tentar_em: string | null; motivo: string | null; carrinho_rotinas: { id: string; nome: string } | null; carrinhos: { nome_cliente: string | null } | null }
  const tentativas: EmailProgramado[] = ((aguardando.data ?? []) as unknown as LinhaAguardando[])
    .filter((e) => e.destino && e.carrinho_rotinas)
    .map((e) => ({
      carrinhoId: e.carrinho_id,
      nome: e.carrinhos?.nome_cliente ?? null,
      para: e.destino as string,
      rotinaId: e.carrinho_rotinas!.id,
      rotina: e.carrinho_rotinas!.nome,
      quando: e.tentar_em ?? new Date().toISOString(),
      depoisDoSilencio: false,
      tipo: 'nova_tentativa' as const,
      motivo: e.motivo,
    }))

  return [...tentativas, ...previstos].sort((a, b) => a.quando.localeCompare(b.quando))
}

export type EmailParaVer = EmailEnviado & {
  /** O e-mail como o cliente recebeu, com os links desativados. null = indisponível. */
  html: string | null
  /** Por que não dá para ver (quando html é null). */
  semConteudo: string | null
}

/**
 * Um e-mail que saiu, para ver na tela. Se ele saiu antes da aba E-mails (sem o conteúdo
 * guardado), busca no Resend agora e guarda.
 */
export async function emailParaVer(id: string): Promise<EmailParaVer | null> {
  const { supabase } = await exigirEquipe()
  const { data, error } = await supabase.from('carrinho_envios').select(`${CAMPOS_DO_ENVIO}, canal, html`).eq('id', id).maybeSingle()
  if (error) throw error
  const linha = data as unknown as (LinhaEnvio & { canal: string; html: string | null }) | null
  if (!linha || linha.canal !== 'email') return null

  let html = linha.html
  if (html === null && linha.status === 'enviado' && linha.resend_email_id) {
    const admin = createAdminClient()
    const { apiKey } = await lerCredenciais(admin)
    if (apiKey) {
      const doResend = await htmlNoResend(clienteResend(apiKey), linha.resend_email_id)
      if (doResend !== null) {
        html = doResend
        await admin.from('carrinho_envios').update({ html: doResend }).eq('id', linha.id).is('html', null)
      }
    }
  }

  const eventos = await eventosDoResend(supabase, linha.resend_email_id ? [linha.resend_email_id] : [])
  const semConteudo =
    linha.status === 'falhou'
      ? 'Este e-mail não saiu.'
      : html === ''
        ? 'O conteúdo deste e-mail não está mais disponível (o Resend não guarda mais ou o cliente foi anonimizado).'
        : html === null
          ? 'Não deu para buscar o conteúdo deste e-mail agora. Tente de novo em instantes.'
          : null
  return { ...paraTela(linha, eventos), html: html ? htmlParaVer(html) : null, semConteudo }
}

export type PreviaDeEmail = { cliente: string | null; para: string; rotina: string; assunto: string; html: string; tudoEsgotado: boolean; estoqueConferido: boolean }

/**
 * Prévia de um e-mail programado: como ele sairia AGORA (o estoque é conferido; na hora do envio
 * é conferido de novo e o link vira o do cliente).
 */
export async function previaDeEmailProgramado(carrinhoId: string, rotinaId: string): Promise<PreviaDeEmail | null> {
  const { supabase } = await exigirEquipe()
  const [{ data: carrinho }, { data: rotina }, { data: configEmail }] = await Promise.all([
    supabase.from('carrinhos').select('*').eq('id', carrinhoId).maybeSingle(),
    supabase.from('carrinho_rotinas').select('nome, canal, mensagem, assunto, titulo, texto_botao, cupom').eq('id', rotinaId).maybeSingle(),
    supabase.from('email_config').select('rodape_empresa').eq('id', 1).maybeSingle(),
  ])
  if (!carrinho || !carrinho.email || !rotina || rotina.canal !== 'email') return null
  const admin = createAdminClient()
  const estoque = await estoqueDoCarrinho(admin, carrinho.itens)
  const imagens = await imagensDoCarrinho(admin, carrinho)
  const conteudo = { mensagem: rotina.mensagem, assunto: rotina.assunto, titulo: rotina.titulo, textoBotao: rotina.texto_botao, cupom: rotina.cupom }
  const { assunto, html, previa } = htmlDoEmail(linkCurto(await urlDoSite(), 'previa'), carrinho, conteudo, imagens, estoque)
  const final = paraTransacional(html, { primeiroNome: primeiroNomeDoCliente(carrinho.nome_cliente), linkDescadastro: '#descadastro', rodapeEmpresa: configEmail?.rodape_empresa, preview: previa })
  return {
    cliente: carrinho.nome_cliente,
    para: carrinho.email,
    rotina: rotina.nome,
    assunto,
    html: htmlParaVer(final),
    tudoEsgotado: Boolean(estoque && estoque.disponiveis.length === 0 && estoque.esgotados.length > 0),
    estoqueConferido: estoque !== null,
  }
}
