'use server'

import { revalidatePath } from 'next/cache'
import { redirect, unstable_rethrow } from 'next/navigation'
import type { PostgrestError } from '@supabase/supabase-js'

import { errosDeValidacao, falha, sucesso, traduzirErro, type EstadoAcao } from '@/lib/acoes'
import { exigirAdmin, exigirEquipe } from '@/lib/auth'
import { formatarDataHora, formatarNumero, plural } from '@/lib/format'
import { createAdminClient } from '@/lib/supabase/admin'
import { urlDaRequisicao } from '@/lib/url'
import type { Json } from '@/types/database.types'

import { chaveDoFiltro } from './rotulos'
import {
  descreverFiltro,
  esquemaCampanhaEmail,
  esquemaConfigEmail,
  esquemaFiltro,
  esquemaRotinaEmail,
  esquemaTesteEmail,
  GATILHOS,
  limparFiltro,
  type FiltroEmail,
} from './schema'
import {
  atualizarUsoResend,
  enviarItensManuais,
  enviarTesteEmail,
  ligarConsentimentoShopify,
  ligarWebhookResend,
  sincronizarConsentimentoShopify,
  verificarResend,
} from './servico'
import type { ContagemPublico, EntradaImediata, ResultadoAcao, ResultadoContagem, RevisaoCampanha } from './tipos'
import { AVISO_IMAGEM_EMBUTIDA, temImagemEmbutida, temLinkDescadastro } from './variaveis'
import { conferirPrecosParaEnvio, prepararProdutosDaCampanha } from './servidor/loja'

type ClienteDaAcao = Awaited<ReturnType<typeof exigirAdmin>>['supabase']

/**
 * O layout que a rotina vai copiar agora (ao ligar ou no "Executar agora" com ela desligada) tem
 * imagem embutida? Ela chega quebrada no Gmail: a rotina não liga até o layout ter a imagem de verdade.
 * Rotina ligada envia a cópia congelada (`usarCopia`). Devolve a mensagem de recusa ou null.
 */
async function imagemEmbutidaNaRotina(supabase: ClienteDaAcao, rotinaId: string, usarCopia: boolean): Promise<string | null> {
  const { data: rotina, error } = await supabase.from('email_rotinas').select('template_id, html_congelado').eq('id', rotinaId).maybeSingle()
  if (error || !rotina) return null // o banco responde pela rotina inexistente/sem acesso
  // Igual ao banco: coalesce(cópia se ligada, layout de agora).
  let html = usarCopia ? rotina.html_congelado : null
  if (!html?.trim() && rotina.template_id) {
    const { data: layout, error: erroLayout } = await supabase.from('email_templates').select('html').eq('id', rotina.template_id).maybeSingle()
    if (erroLayout) console.error('[email] layout da rotina (imagem embutida)', erroLayout)
    html = layout?.html ?? null
  }
  return temImagemEmbutida(html) ? AVISO_IMAGEM_EMBUTIDA : null
}

/**
 * E-mail marketing — Server Actions das telas. Toda ação começa com exigirEquipe()/exigirAdmin();
 * as travas de verdade (só admin envia, liga rotina, sai do modo de teste…) estão no banco.
 * O servidor de e-mail (Resend) é chamado sempre com a chave secreta, depois da conferência do login.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function atualizarCampanhas(id?: string) {
  revalidatePath('/email/campanhas')
  if (id) revalidatePath(`/email/campanhas/${id}`)
}

function atualizarRotinas(id?: string) {
  revalidatePath('/email/rotinas')
  if (id) revalidatePath(`/email/rotinas/${id}`)
}

function atualizarConfig() {
  revalidatePath('/configuracoes', 'layout')
  revalidatePath('/email', 'layout')
}

/**
 * Erro inesperado do servidor de e-mail (Resend, Postgres, rede): vira uma mensagem genérica e o
 * detalhe fica só no log. Os redirecionamentos do Next seguem. As mensagens de negócio (retornos
 * { ok: false, mensagem } do servidor e traduzirErro) não passam por aqui.
 */
function erroDoServidor(erro: unknown, contexto: string): ResultadoAcao {
  unstable_rethrow(erro)
  console.error(`[email] ${contexto}`, erro)
  return { ok: false, mensagem: `Não foi possível ${contexto}. Tente de novo em instantes; se continuar, avise um administrador.` }
}

/**
 * Erro do banco para a tela: mensagens de negócio (P0001) passam como vieram; permissão/política
 * (42501) ganha o texto do contexto; o resto vira o texto genérico de traduzirErro (detalhe no log).
 */
function mensagemDoBanco(erro: PostgrestError, semPermissao?: string): string {
  if (erro.code === '42501' && semPermissao) return semPermissao
  if (erro.code !== 'P0001') console.error('[email] banco', erro)
  return traduzirErro(erro)
}

const ehBooleano = (v: unknown): v is boolean => typeof v === 'boolean'

/** E-mail de teste: quem não é administrador só manda para os e-mails de teste da configuração. */
async function conferirDestinoDoTeste(papel: string, para: string): Promise<string | null> {
  if (papel === 'admin') return null
  const teste = await modoDeTeste()
  if (teste.emails.includes(para.trim().toLowerCase())) return null
  return teste.emails.length
    ? `Só administradores mandam teste para outros endereços. Escolha um dos e-mails de teste: ${teste.emails.join(', ')}.`
    : 'Nenhum e-mail de teste cadastrado. Peça a um administrador para cadastrar em Configurações › E-mail (só administradores mandam teste para outros endereços).'
}

const paraEstado = (r: ResultadoAcao): EstadoAcao => (r.ok ? sucesso(r.mensagem) : falha(r.mensagem))

function normalizarContagem(dados: Json | null): ContagemPublico {
  const d = (dados ?? {}) as Partial<ContagemPublico>
  const bloqueados: Record<string, number> = {}
  for (const [motivo, n] of Object.entries(d.bloqueados ?? {})) bloqueados[motivo] = Number(n) || 0
  return { total: Number(d.total) || 0, elegiveis: Number(d.elegiveis) || 0, bloqueados, inscritos: Number(d.inscritos) || 0 }
}

/** E-mails de teste da configuração (minúsculos), para dizer quem recebe de fato no modo de teste. */
async function modoDeTeste() {
  const { supabase } = await exigirEquipe()
  const { data } = await supabase.from('email_config').select('modo_teste, emails_teste').eq('id', 1).maybeSingle()
  return {
    ligado: data?.modo_teste ?? true,
    emails: (data?.emails_teste ?? []).map((e) => e.trim().toLowerCase()).filter(Boolean),
  }
}

// Público ------------------------------------------------------------------------------

/**
 * Contagem ao vivo do público (a tela chama com espera de ~400 ms entre as mudanças). Lê junto o
 * modo de teste e os e-mails de teste de AGORA: a confirmação do envio mostra estes valores e o
 * agendamento manda o modo mostrado para o banco conferir.
 */
export async function contarPublicoEmail(filtro: FiltroEmail): Promise<ResultadoContagem> {
  const { supabase } = await exigirEquipe()
  const f = esquemaFiltro.safeParse(filtro)
  if (!f.success) return { ok: false, mensagem: f.error.issues[0]?.message ?? 'Algum filtro está inválido. Revise os filtros do público.' }
  const [contagem, config] = await Promise.all([
    supabase.rpc('contar_publico_email', { p_filtro: limparFiltro(f.data) as Json }),
    supabase.from('email_config').select('modo_teste, emails_teste').eq('id', 1).maybeSingle(),
  ])
  if (contagem.error) {
    console.error('[email] contar público', contagem.error)
    return { ok: false, mensagem: 'Não foi possível contar o público agora. Tente de novo.' }
  }
  if (config.error || !config.data) {
    if (config.error) console.error('[email] modo de teste na contagem', config.error)
    return { ok: false, mensagem: 'Não foi possível conferir o modo de teste agora. Tente de novo.' }
  }
  return {
    ok: true,
    contagem: normalizarContagem(contagem.data),
    modoTeste: config.data.modo_teste,
    emailsTeste: (config.data.emails_teste ?? []).map((e) => e.trim().toLowerCase()).filter(Boolean),
  }
}

// Campanhas ----------------------------------------------------------------------------

type DadosRascunho = {
  id?: string | null
  /** Versão que a tela tem (a da última gravação ou a lida ao abrir). null só na 1ª gravação. */
  versaoBase?: string | null
  nome: string
  assunto?: string
  preview_texto?: string
  template_id?: string | null
  filtro: FiltroEmail
}

export type ResultadoRascunho =
  | {
      ok: true
      id: string
      semDescadastro: boolean
      revisao: RevisaoCampanha
      /** O que ficou gravado (público ou layout) não é o que a tela mandou: a revisão não vale. */
      vencida: boolean
    }
  | {
      ok: false
      mensagem: string
      /** Outra aba/pessoa salvou depois (ou não deu para conferir a versão): só recarregando. */
      vencida?: boolean
      /**
       * 1ª gravação (criar) sem resposta conferível: o rascunho pode já existir. A tela não grava de
       * novo às cegas (criaria outro) e leva para a lista de campanhas.
       */
      criacaoIncerta?: boolean
    }

type ClienteDaSessao = Awaited<ReturnType<typeof exigirEquipe>>['supabase']

const VERSAO = /^[0-9a-f]{32}$/

const textoOuNulo = (v: unknown): string | null => (typeof v === 'string' ? v : null)

/** Lê o jsonb devolvido por salvar_rascunho_campanha_email (null = formato inesperado). */
function lerGravacao(dados: Json | null): (Omit<RevisaoCampanha, 'filtro'> & { id: string; filtro: unknown }) | null {
  if (!dados || typeof dados !== 'object' || Array.isArray(dados)) return null
  const d = dados as Record<string, unknown>
  if (typeof d.id !== 'string' || !UUID.test(d.id) || typeof d.versao !== 'string' || !VERSAO.test(d.versao)) return null
  return {
    id: d.id,
    versao: d.versao,
    // A RPC de hoje não devolve o nome: sem ele, salvarRascunhoCampanhaEmail lê junto.
    nome: textoOuNulo(d.nome) ?? '',
    html: textoOuNulo(d.html),
    assunto: textoOuNulo(d.assunto),
    preview_texto: textoOuNulo(d.preview_texto),
    filtro: d.filtro,
    template_id: textoOuNulo(d.template_id),
    publico_descricao: textoOuNulo(d.publico_descricao),
  }
}

/**
 * Salva o rascunho do assistente (a cada "Avançar") numa gravação só (salvar_rascunho_campanha_email),
 * que devolve o conteúdo gravado e a versão DESSA gravação: é isso que a revisão mostra e o que o
 * agendamento confirma. `versaoBase` = a versão que a tela tem: se outra aba ou pessoa salvou depois,
 * o banco recusa em vez de sobrescrever. Com layout escolhido, o HTML do layout é copiado para a
 * campanha (o banco congela a cópia no envio). A descrição do público é montada aqui, com os títulos
 * das collections lidos do banco. Não revalida a tela: o assistente guarda o próprio estado.
 */
export async function salvarRascunhoCampanhaEmail(dados: DadosRascunho): Promise<ResultadoRascunho> {
  const { supabase } = await exigirEquipe()
  const lido = esquemaCampanhaEmail.safeParse(dados)
  if (!lido.success) return { ok: false, mensagem: lido.error.issues[0]?.message ?? 'Revise a campanha.' }
  const c = lido.data
  const filtro = limparFiltro(c.filtro)
  const id = dados.id ?? null
  if (id !== null && (typeof id !== 'string' || !UUID.test(id))) return { ok: false, mensagem: 'Campanha inválida.' }
  const versaoBase = id ? (dados.versaoBase ?? null) : null
  // Campanha que já existe sem a versão conferida: gravar por cima poderia apagar o que outra aba salvou.
  if (id && (typeof versaoBase !== 'string' || !VERSAO.test(versaoBase))) {
    return { ok: false, vencida: true, mensagem: 'Não deu para conferir a versão salva desta campanha. Recarregue para continuar de onde ela está.' }
  }

  let html: string | null | undefined
  if (c.template_id) {
    const { data: layout, error } = await supabase.from('email_templates').select('html').eq('id', c.template_id).maybeSingle()
    if (error) return { ok: false, mensagem: mensagemDoBanco(error) }
    if (!layout) return { ok: false, mensagem: 'Este layout não existe mais. Escolha outro.' }
    // Produtos da loja: o preço de agora e o nome da campanha nos links (a Shopify fora do ar não
    // impede salvar — a revisão confere de novo e avisa).
    html = layout.html ? await prepararProdutosDaCampanha(createAdminClient(), layout.html, c.nome) : layout.html
  }

  const titulos: Record<string, string> = {}
  if (filtro.colecoes?.length) {
    const { data, error } = await supabase.from('shopify_colecoes').select('id, titulo').in('id', filtro.colecoes)
    // Sem os títulos a descrição sai com "collection <id>": salva mesmo assim, mas fica no log.
    if (error) console.error('[email] títulos das collections do rascunho', error)
    for (const col of data ?? []) titulos[col.id] = col.titulo
  }

  // Sem a chave "html" o banco mantém o HTML atual. criado_por/atualizado_por: o banco preenche.
  const campos = {
    nome: c.nome,
    assunto: c.assunto || null,
    preview_texto: c.preview_texto || null,
    template_id: c.template_id ?? null,
    filtro,
    publico_descricao: descreverFiltro(filtro, titulos).slice(0, 300),
    ...(html !== undefined ? { html } : {}),
  }

  const { data, error } = await supabase.rpc('salvar_rascunho_campanha_email', {
    p_campanha_id: id,
    p_versao_base: versaoBase,
    p_dados: campos as Json,
  })
  if (error) {
    // 1ª gravação que caiu na rede (sem código do banco): o insert pode ter acontecido do outro lado.
    if (!id && !error.code) {
      console.error('[email] criar rascunho sem resposta do banco', error)
      return {
        ok: false,
        criacaoIncerta: true,
        mensagem: 'A conexão caiu ao criar o rascunho. Confira na lista de campanhas antes de criar de novo: ele pode já estar lá.',
      }
    }
    // Recusou porque outra aba/pessoa salvou depois? Confere a versão de agora (sem depender do texto).
    let vencida = false
    if (error.code === 'P0001' && id) {
      const atual = await supabase.rpc('versao_campanha_email', { p_campanha_id: id })
      if (atual.error) console.error('[email] versão da campanha após recusa do rascunho', atual.error)
      vencida = typeof atual.data === 'string' && atual.data !== versaoBase
    }
    return {
      ok: false,
      vencida,
      mensagem: mensagemDoBanco(error, id ? 'Você não tem permissão para editar esta campanha.' : 'Você não tem permissão para criar campanhas.'),
    }
  }

  const gravado = lerGravacao(data)
  if (!gravado) {
    console.error('[email] resposta inesperada de salvar_rascunho_campanha_email', data)
    if (!id) {
      // Criou? Sem o id da resposta não dá para saber: gravar de novo criaria outro rascunho.
      return {
        ok: false,
        criacaoIncerta: true,
        mensagem: 'Não deu para confirmar se o rascunho foi criado. Confira na lista de campanhas antes de criar de novo: ele pode já estar lá.',
      }
    }
    return { ok: false, mensagem: 'O rascunho foi salvo, mas não deu para conferir o que ficou gravado. Recarregue a campanha.', vencida: true }
  }

  // O nome GRAVADO vai na revisão (a confirmação do envio mostra o que está salvo). A RPC grava o
  // nome que foi mandado; sem ele na resposta, lê junto. O nome entra na versão: se o lido não é o
  // mandado, outra aba/pessoa salvou no meio e a revisão não vale.
  let nomeGravado = gravado.nome || null
  if (nomeGravado === null) {
    const { data: linha, error: erroNome } = await supabase.from('email_campanhas').select('nome').eq('id', gravado.id).maybeSingle()
    if (erroNome) console.error('[email] nome gravado do rascunho', erroNome)
    nomeGravado = linha?.nome ?? null
  }

  const filtroGravado = esquemaFiltro.safeParse(gravado.filtro ?? {})
  const revisao: RevisaoCampanha = {
    ...gravado,
    nome: nomeGravado ?? c.nome,
    filtro: filtroGravado.success ? limparFiltro(filtroGravado.data) : {},
  }
  // A revisão só vale se o banco gravou o nome, o público e o layout que a tela mandou.
  const vencida =
    !filtroGravado.success ||
    chaveDoFiltro(revisao.filtro) !== chaveDoFiltro(filtro) ||
    (revisao.template_id ?? null) !== (c.template_id ?? null) ||
    (nomeGravado !== null && nomeGravado !== c.nome)
  if (vencida) console.error('[email] rascunho gravado diferente do enviado pela tela', { id: gravado.id })
  return {
    ok: true,
    id: gravado.id,
    semDescadastro: Boolean(revisao.html) && !temLinkDescadastro(revisao.html ?? ''),
    revisao,
    vencida,
  }
}

export type ResultadoTeste = ResultadoAcao & { enviadoEm?: string | null; para?: string | null }

/**
 * E-mail de teste da campanha (sai pelo transacional, marcado como teste). Administrador manda
 * para qualquer endereço; o resto da equipe, só para os e-mails de teste da configuração.
 */
export async function enviarTesteCampanhaEmail(campanhaId: string, para: string): Promise<ResultadoTeste> {
  const { supabase, perfil } = await exigirEquipe()
  const destino = esquemaTesteEmail.safeParse({ para })
  if (!destino.success) return { ok: false, mensagem: 'Digite um e-mail válido para o teste.' }
  if (!UUID.test(campanhaId)) return { ok: false, mensagem: 'Campanha inválida.' }
  const recusa = await conferirDestinoDoTeste(perfil.papel, destino.data.para)
  if (recusa) return { ok: false, mensagem: recusa }

  const { data: c, error } = await supabase
    .from('email_campanhas')
    .select('id, assunto, preview_texto, html')
    .eq('id', campanhaId)
    .maybeSingle()
  if (error) return { ok: false, mensagem: mensagemDoBanco(error) }
  if (!c) return { ok: false, mensagem: 'Campanha não encontrada.' }
  if (!c.html?.trim()) return { ok: false, mensagem: 'Escolha o layout antes de mandar o teste.' }
  if (!c.assunto?.trim()) return { ok: false, mensagem: 'Escreva o assunto antes de mandar o teste.' }

  const inicio = Date.now()
  let r: ResultadoAcao
  try {
    const resposta = await enviarTesteEmail(createAdminClient(), {
      para: destino.data.para,
      assunto: c.assunto,
      previewTexto: c.preview_texto,
      html: c.html,
      campanhaId: c.id,
    })
    r = { ok: resposta.ok, mensagem: resposta.mensagem ?? `Teste enviado para ${destino.data.para}.` }
  } catch (erro) {
    return erroDoServidor(erro, 'enviar o teste')
  }
  if (!r.ok) return r

  // Só mostra "Último teste" com o que o servidor anotou de fato (nada de hora inventada).
  const { data: depois, error: erroDepois } = await supabase
    .from('email_campanhas')
    .select('teste_enviado_em, teste_enviado_para')
    .eq('id', campanhaId)
    .maybeSingle()
  if (erroDepois) console.error('[email] ler a anotação do teste', erroDepois)
  const anotadoAgora = Boolean(depois?.teste_enviado_em) && new Date(depois?.teste_enviado_em ?? 0).getTime() >= inicio - 120_000
  if (!anotadoAgora) {
    console.error('[email] teste enviado, mas a anotação não apareceu na campanha', { campanhaId })
    return { ...r, mensagem: `${r.mensagem} (Não deu para anotar a hora do teste na campanha.)`, enviadoEm: null, para: null }
  }
  return { ...r, enviadoEm: depois?.teste_enviado_em ?? null, para: depois?.teste_enviado_para ?? null }
}

const SESSENTA_DIAS = 60 * 24 * 60 * 60_000

export type ResultadoAgendar = ResultadoAcao & {
  /** true = o conteúdo mudou depois da revisão: a tela manda recarregar a campanha. */
  revisar?: boolean
  /**
   * true = o banco recusou por uma regra (P0001: modo de teste mudou, assunto, layout, prazo…): a
   * janela continua aberta com a mensagem do banco e conta de novo (passa a mostrar o modo de agora).
   */
  recusada?: boolean
}

/**
 * Envia agora (quando = null) ou agenda (ISO). Só administrador — o banco confere de novo.
 * `versao` é a do conteúdo que o admin revisou (salvarRascunhoCampanhaEmail): se mudou depois
 * (outra aba, outra pessoa), o banco recusa e a tela pede para revisar de novo.
 * `modoTesteEsperado` é o modo de teste que a confirmação mostrou (lido na contagem): se mudou
 * depois, o banco recusa — a campanha nunca sai para clientes reais quando a tela disse "teste".
 */
export async function agendarCampanhaEmail(
  campanhaId: string,
  versao: string,
  modoTesteEsperado: boolean,
  quando: string | null,
): Promise<ResultadoAgendar> {
  const { supabase } = await exigirAdmin()
  if (typeof campanhaId !== 'string' || !UUID.test(campanhaId)) return { ok: false, mensagem: 'Campanha inválida.' }
  if (typeof versao !== 'string' || !VERSAO.test(versao)) {
    return { ok: false, revisar: true, mensagem: 'Revise a campanha de novo antes de enviar.' }
  }
  if (!ehBooleano(modoTesteEsperado)) return { ok: false, recusada: true, mensagem: 'Confira de novo para quem a campanha vai.' }
  let quandoIso: string | undefined
  if (quando !== null) {
    if (typeof quando !== 'string') return { ok: false, mensagem: 'Data e hora inválidas.' }
    const data = new Date(quando)
    if (Number.isNaN(data.getTime())) return { ok: false, mensagem: 'Data e hora inválidas.' }
    if (data.getTime() < Date.now() - 60_000) return { ok: false, mensagem: 'Escolha uma data e hora no futuro.' }
    if (data.getTime() > Date.now() + SESSENTA_DIAS) return { ok: false, mensagem: 'Agende para no máximo 60 dias.' }
    quandoIso = data.toISOString()
  }

  const { data: gravada, error: erroLer } = await supabase.from('email_campanhas').select('html').eq('id', campanhaId).maybeSingle()
  if (erroLer) return { ok: false, mensagem: mensagemDoBanco(erroLer) }
  if (gravada && temImagemEmbutida(gravada.html)) {
    return { ok: false, recusada: true, mensagem: `${AVISO_IMAGEM_EMBUTIDA} Depois avance de novo a partir da etapa 2 (a campanha guarda uma cópia do layout).` }
  }
  // Produtos da loja: confere de novo na hora de confirmar (a tela pode ter ficado aberta horas).
  const loja = await conferirPrecosParaEnvio(createAdminClient(), gravada?.html)
  if (loja.tipo !== 'ok') return { ok: false, recusada: true, mensagem: loja.mensagem }

  const { error } = await supabase.rpc('agendar_campanha_email', {
    p_campanha_id: campanhaId,
    p_versao: versao,
    p_modo_teste_esperado: modoTesteEsperado,
    ...(quandoIso ? { p_quando: quandoIso } : {}),
  })
  if (error) {
    const mensagem = mensagemDoBanco(error, 'Só administradores enviam ou agendam campanhas.')
    if (error.code !== 'P0001') return { ok: false, mensagem }
    // Qualquer recusa do banco: a janela segue aberta com a mensagem dele e conta de novo. Só a versão
    // vencida (outra aba/pessoa salvou; conferida aqui, sem depender do texto) leva a recarregar.
    const atual = await supabase.rpc('versao_campanha_email', { p_campanha_id: campanhaId })
    if (atual.error) console.error('[email] versão da campanha após recusa', atual.error)
    const revisar = typeof atual.data === 'string' && atual.data !== versao
    return { ok: false, revisar, recusada: !revisar, mensagem }
  }
  // Sem revalidar aqui: o assistente navega para a página da campanha (as telas são dinâmicas).
  return {
    ok: true,
    mensagem: quandoIso
      ? `Campanha agendada para ${formatarDataHora(quandoIso)}.`
      : 'Campanha confirmada. Ela sai na próxima rodada do envio automático (a cada 5 minutos).',
  }
}

/** Agendada volta a rascunho; "enviando" que ainda não saiu para o Resend fica cancelada. */
export async function cancelarCampanhaEmail(campanhaId: string): Promise<EstadoAcao> {
  const { supabase } = await exigirAdmin()
  if (typeof campanhaId !== 'string' || !UUID.test(campanhaId)) return falha('Campanha inválida.')
  const { data: antes, error: erroLer } = await supabase.from('email_campanhas').select('status').eq('id', campanhaId).maybeSingle()
  if (erroLer) return falha(mensagemDoBanco(erroLer))
  if (!antes) return falha('Campanha não encontrada.')
  const { error } = await supabase.rpc('cancelar_campanha_email', { p_campanha_id: campanhaId })
  if (error) return falha(mensagemDoBanco(error, 'Só administradores cancelam campanhas.'))
  atualizarCampanhas(campanhaId)
  return sucesso(
    antes.status === 'agendada'
      ? 'Agendamento cancelado. A campanha voltou para rascunho.'
      : 'Envio cancelado antes de sair para o Resend. A campanha ficou como cancelada.',
  )
}

/** Novo rascunho com o mesmo público, layout, assunto e texto de prévia. */
export async function duplicarCampanhaEmail(campanhaId: string): Promise<EstadoAcao> {
  const { supabase } = await exigirEquipe()
  if (typeof campanhaId !== 'string' || !UUID.test(campanhaId)) return falha('Campanha inválida.')
  const { data: origem, error } = await supabase
    .from('email_campanhas')
    .select('nome, assunto, preview_texto, template_id, html, filtro, publico_descricao')
    .eq('id', campanhaId)
    .maybeSingle()
  if (error) return falha(mensagemDoBanco(error))
  if (!origem) return falha('Campanha não encontrada.')

  // O público passa pela mesma validação do assistente (filtro antigo ou estranho não é copiado às cegas).
  const filtro = esquemaFiltro.safeParse(origem.filtro ?? {})
  if (!filtro.success) {
    console.error('[email] duplicar: filtro inválido na campanha', campanhaId, filtro.error.issues)
    return falha('O público desta campanha tem um filtro que não vale mais. Crie uma campanha nova e monte o público de novo.')
  }

  // Layout ainda existe: copia o HTML atual dele; senão, fica a cópia da campanha original.
  let html = origem.html
  if (origem.template_id) {
    const { data: layout, error: erroLayout } = await supabase.from('email_templates').select('html').eq('id', origem.template_id).maybeSingle()
    if (erroLayout) console.error('[email] duplicar: ler o layout', erroLayout)
    if (layout) html = layout.html
  }

  const sufixo = ' (cópia)'
  const { data: nova, error: erroNova } = await supabase
    .from('email_campanhas')
    .insert({
      nome: `${origem.nome.slice(0, 120 - sufixo.length)}${sufixo}`,
      assunto: origem.assunto,
      preview_texto: origem.preview_texto,
      template_id: origem.template_id,
      html,
      filtro: limparFiltro(filtro.data) as Json,
      publico_descricao: origem.publico_descricao,
    })
    .select('id')
    .single()
  if (erroNova) return falha(mensagemDoBanco(erroNova, 'Você não tem permissão para criar campanhas.'))
  atualizarCampanhas()
  redirect(`/email/campanhas/${nova.id}/editar?etapa=1`)
}

/** Exclui rascunho, ou cancelada antes de ter destinatários (o que saiu fica no histórico). */
export async function excluirCampanhaEmail(campanhaId: string): Promise<EstadoAcao> {
  const { supabase } = await exigirEquipe()
  if (typeof campanhaId !== 'string' || !UUID.test(campanhaId)) return falha('Campanha inválida.')
  const { data: alvo, error: erroLer } = await supabase
    .from('email_campanhas')
    .select('status, total_destinatarios')
    .eq('id', campanhaId)
    .maybeSingle()
  if (erroLer) return falha(mensagemDoBanco(erroLer))
  if (!alvo) return falha('Campanha não encontrada (pode já ter sido excluída).')
  if (alvo.status === 'cancelada' && alvo.total_destinatarios) {
    return falha('Esta campanha já tinha destinatários quando foi cancelada: ela fica no histórico e não pode ser excluída.')
  }
  if (alvo.status !== 'rascunho' && alvo.status !== 'cancelada') {
    return falha('Campanha confirmada ou que já saiu fica no histórico: só dá para excluir rascunho ou campanha cancelada antes de sair.')
  }

  const { data, error } = await supabase.from('email_campanhas').delete().eq('id', campanhaId).select('id')
  if (error) return falha(mensagemDoBanco(error, 'Você não tem permissão para excluir esta campanha.'))
  // Nada apagado = a política barrou (mudou de situação no meio do caminho).
  if (!data?.length) return falha('Não deu para excluir: a campanha mudou de situação. Recarregue a página.')
  atualizarCampanhas()
  redirect('/email/campanhas')
}

// Rotinas ------------------------------------------------------------------------------

const lerNumero = (v: FormDataEntryValue | null) => {
  const n = Number(String(v ?? '').trim() || 0)
  return Number.isFinite(n) ? n : 0
}

/** Cria ou atualiza a rotina (nasce desligada). Rotina ligada só administrador edita (o banco barra). */
export async function salvarRotinaEmail(_: EstadoAcao, formData: FormData): Promise<EstadoAcao> {
  const { supabase, perfil } = await exigirEquipe()
  const ehAdmin = perfil.papel === 'admin'
  const id = String(formData.get('id') ?? '').trim() || null
  if (id && !UUID.test(id)) return falha('Rotina inválida.')

  let condicoesBrutas: unknown = {}
  try {
    condicoesBrutas = JSON.parse(String(formData.get('condicoes') ?? '{}') || '{}')
  } catch {
    return falha('Não foi possível ler os filtros. Recarregue a página e tente de novo.')
  }
  const dias = Math.max(0, Math.floor(lerNumero(formData.get('atraso_dias'))))
  const horas = Math.max(0, Math.floor(lerNumero(formData.get('atraso_horas'))))
  const gatilho = String(formData.get('gatilho') ?? '')

  const lido = esquemaRotinaEmail.safeParse({
    nome: formData.get('nome') ?? '',
    gatilho,
    template_id: String(formData.get('template_id') ?? ''),
    assunto: formData.get('assunto') ?? '',
    preview_texto: formData.get('preview_texto') ?? '',
    atraso_minutos: dias * 1440 + horas * 60,
    janela_inicio: String(formData.get('janela_inicio') ?? '').slice(0, 5),
    janela_fim: String(formData.get('janela_fim') ?? '').slice(0, 5),
    agenda_dias: formData.getAll('agenda_dias').map(String),
    agenda_hora: String(formData.get('agenda_hora') ?? '').slice(0, 5) || null,
    condicoes: condicoesBrutas,
  })
  if (!lido.success) {
    const estado = errosDeValidacao(lido.error)
    // Erros dos filtros (condicoes.ufs.0…) aparecem no quadro do público.
    const erros = Object.fromEntries(
      Object.entries(estado.erros ?? {}).map(([campo, msgs]) => [campo.startsWith('condicoes') ? 'condicoes' : campo, msgs]),
    )
    if (erros.atraso_minutos) erros.atraso_dias = ['O atraso vai de 0 a 90 dias.']
    if (erros.template_id) erros.template_id = ['Escolha o layout.']
    return { ...estado, erros }
  }
  const r = lido.data

  const erros: Record<string, string[]> = {}
  if (r.janela_inicio >= r.janela_fim) erros.janela_fim = ['O fim da janela precisa ser depois do início.']
  if (r.gatilho === 'agenda') {
    if (r.agenda_dias.length === 0) erros.agenda_dias = ['Marque ao menos um dia da semana.']
    if (!r.agenda_hora) erros.agenda_hora = ['Escolha a hora.']
  }
  if (r.gatilho === 'sem_comprar' && !r.condicoes.dias_sem_comprar) erros.dias_sem_comprar = ['Diga quantos dias sem comprar disparam o e-mail.']
  if (Object.keys(erros).length) return { ok: false, mensagem: 'Revise os campos destacados.', erros }

  // Só os parâmetros que valem para o gatilho escolhido.
  const condicoes = limparFiltro({ ...r.condicoes })
  if (r.gatilho !== 'sem_comprar') delete condicoes.dias_sem_comprar
  if (!GATILHOS[r.gatilho].evento) delete condicoes.janela_dias
  if (r.gatilho === 'compra_concluida') delete condicoes.periodo_dias
  if (!condicoes.colecoes?.length) delete condicoes.periodo_dias
  delete condicoes.clientes

  const campos = {
    nome: r.nome,
    gatilho: r.gatilho,
    condicoes: condicoes as Json,
    template_id: r.template_id,
    assunto: r.assunto,
    preview_texto: r.preview_texto || null,
    atraso_minutos: r.atraso_minutos,
    janela_inicio: r.janela_inicio,
    janela_fim: r.janela_fim,
    agenda_dias: r.gatilho === 'agenda' ? [...new Set(r.agenda_dias)].sort((a, b) => a - b) : [],
    agenda_hora: r.gatilho === 'agenda' ? (r.agenda_hora ?? null) : null,
  }

  let rotinaId = id
  if (id) {
    // Rotina LIGADA que troca de layout: o banco congela o layout novo na hora (gatilho
    // recongelar_html_rotina_email) e ela segue enviando sozinha — não pode ir com imagem embutida.
    const { data: atual, error: erroAtual } = await supabase.from('email_rotinas').select('ativa, template_id').eq('id', id).maybeSingle()
    if (erroAtual) return falha(mensagemDoBanco(erroAtual))
    if (atual?.ativa && atual.template_id !== r.template_id) {
      const { data: layout, error: erroLayout } = await supabase.from('email_templates').select('html').eq('id', r.template_id).maybeSingle()
      if (erroLayout) return falha(mensagemDoBanco(erroLayout))
      if (temImagemEmbutida(layout?.html)) {
        return falha(`${AVISO_IMAGEM_EMBUTIDA} Esta rotina está ligada e passaria a enviar esse layout na hora.`)
      }
    }
    const { data, error } = await supabase.from('email_rotinas').update(campos).eq('id', id).select('id')
    if (error) return falha(mensagemDoBanco(error, 'Rotina ligada só um administrador edita. Desligue a rotina ou peça a um administrador.'))
    if (!data?.length) return falha(await motivoSemEdicao(supabase, id, ehAdmin))
  } else {
    // criado_por: o banco preenche com o login (fora do grant de coluna).
    const { data, error } = await supabase.from('email_rotinas').insert(campos).select('id').single()
    if (error) return falha(mensagemDoBanco(error, 'Você não tem permissão para criar rotinas.'))
    rotinaId = data.id
  }
  atualizarRotinas(rotinaId ?? undefined)
  redirect(`/email/rotinas/${rotinaId}`)
}

/** Por que a política não deixou editar a rotina (o update voltou sem linhas). */
async function motivoSemEdicao(supabase: ClienteDaSessao, id: string, ehAdmin: boolean): Promise<string> {
  const [{ data: rotina, error }, fila] = await Promise.all([
    supabase.from('email_rotinas').select('ativa').eq('id', id).maybeSingle(),
    supabase.from('email_rotina_fila').select('id', { count: 'exact', head: true }).eq('rotina_id', id).in('status', ['pendente', 'em_campanha']),
  ])
  if (error || fila.error) console.error('[email] motivo sem edição da rotina', error ?? fila.error)
  if (!error && !rotina) return 'Rotina não encontrada (pode ter sido excluída).'
  if (ehAdmin) return 'Não foi possível salvar a rotina. Recarregue a página e tente de novo.'
  if (rotina?.ativa) return 'Rotina ligada só um administrador edita. Desligue a rotina ou peça a um administrador.'
  if (fila.count) {
    return `Esta rotina tem ${plural(fila.count, 'e-mail esperando', 'e-mails esperando')} na fila: só um administrador edita até a fila esvaziar (ou um administrador pode parar a fila).`
  }
  return 'Você não tem permissão para editar esta rotina agora. Recarregue a página.'
}

/** Exclui rotina desligada e sem histórico na fila (com histórico, deixe desligada: ele segura o limite e a trava contra repetição). */
export async function excluirRotinaEmail(rotinaId: string): Promise<EstadoAcao> {
  const { supabase } = await exigirEquipe()
  if (typeof rotinaId !== 'string' || !UUID.test(rotinaId)) return falha('Rotina inválida.')
  const [{ data: rotina, error: erroLer }, historico] = await Promise.all([
    supabase.from('email_rotinas').select('ativa').eq('id', rotinaId).maybeSingle(),
    supabase.from('email_rotina_fila').select('id', { count: 'exact', head: true }).eq('rotina_id', rotinaId),
  ])
  if (erroLer) return falha(mensagemDoBanco(erroLer))
  if (historico.error) return falha(mensagemDoBanco(historico.error))
  if (!rotina) return falha('Rotina não encontrada (pode já ter sido excluída).')
  if (rotina.ativa) return falha('Desligue a rotina antes de excluir.')
  if (historico.count) return falha('Rotina com histórico não pode ser excluída — deixe desligada.')

  const { data, error } = await supabase.from('email_rotinas').delete().eq('id', rotinaId).select('id')
  if (error) return falha(mensagemDoBanco(error, 'Você não tem permissão para excluir esta rotina.'))
  if (!data?.length) return falha('Não deu para excluir: a rotina foi ligada ou ganhou histórico agora. Recarregue a página.')
  atualizarRotinas()
  redirect('/email/rotinas')
}

type Entrante = { cliente: string; email: string | null }

const PAGINA = 1000 // max_rows do PostgREST
const MAX_PAGINAS = 50

/** Candidatos que entram de imediato (sem bloqueio e que ainda não estão na fila), página por página. */
async function entrantesDaRotina(supabase: ClienteDaSessao, rotinaId: string, modo: 'agora' | 'ao_ligar'): Promise<Entrante[]> {
  const entram: Entrante[] = []
  for (let pagina = 0; pagina < MAX_PAGINAS; pagina++) {
    const { data, error } = await supabase
      .rpc('candidatos_rotina_email', { p_rotina_id: rotinaId, p_modo: modo })
      .order('cliente_id')
      .order('referencia', { nullsFirst: true })
      .range(pagina * PAGINA, pagina * PAGINA + PAGINA - 1)
    if (error) throw error
    for (const c of data ?? []) {
      if (!c.motivo && !c.ja_na_fila) entram.push({ cliente: c.cliente_id, email: c.email?.trim().toLowerCase() || null })
    }
    if (!data || data.length < PAGINA) break
  }
  return entram
}

/** Clientes distintos (o mesmo cliente em duas rotinas, ou com duas compras, conta uma vez). */
function porCliente(...listas: Entrante[][]): Map<string, string | null> {
  const mapa = new Map<string, string | null>()
  for (const lista of listas) for (const e of lista) if (!mapa.has(e.cliente)) mapa.set(e.cliente, e.email)
  return mapa
}

const deTesteEm = (clientes: Iterable<string | null>, emails: string[]) => [...clientes].filter((e) => e && emails.includes(e)).length

const semEntrada = (mensagem: string): EntradaImediata => ({
  ok: false,
  mensagem,
  clientes: 0,
  naFila: 0,
  modoTeste: true,
  deTeste: 0,
  emailsTeste: [],
})

async function contarEntradaDaRotina(rotinaId: string, modo: 'agora' | 'ao_ligar', falhou: string): Promise<EntradaImediata> {
  const { supabase } = await exigirEquipe()
  if (typeof rotinaId !== 'string' || !UUID.test(rotinaId)) return semEntrada('Rotina inválida.')
  try {
    const teste = await modoDeTeste()
    const clientes = porCliente(await entrantesDaRotina(supabase, rotinaId, modo))
    return {
      ok: true,
      clientes: clientes.size,
      naFila: 0,
      modoTeste: teste.ligado,
      deTeste: deTesteEm(clientes.values(), teste.emails),
      emailsTeste: teste.emails,
    }
  } catch (erro) {
    unstable_rethrow(erro)
    console.error(`[email] contar (${modo}) rotina`, erro)
    return semEntrada(falhou)
  }
}

/** Para a confirmação de "Ligar rotina": quantos clientes entram na fila de imediato. */
export async function contarAoLigarRotina(rotinaId: string): Promise<EntradaImediata> {
  return contarEntradaDaRotina(rotinaId, 'ao_ligar', 'Não foi possível contar quem entra agora. Tente de novo.')
}

/** Para a confirmação de "Executar agora": quem bate com a regra agora e ainda não recebeu. */
export async function contarExecutarAgora(rotinaId: string): Promise<EntradaImediata> {
  return contarEntradaDaRotina(rotinaId, 'agora', 'Não foi possível contar quem recebe agora. Tente de novo.')
}

/**
 * Para a confirmação da chave geral: clientes (sem repetir entre rotinas) que entram das rotinas
 * ligadas + os da fila automática que saem. Itens de evento que esperavam na fila são pulados ao
 * ligar (o banco só considera eventos depois da mudança da chave) — contados à parte.
 */
export async function contarAoLigarChaveGeral(): Promise<EntradaImediata> {
  const { supabase } = await exigirEquipe()
  try {
    const teste = await modoDeTeste()
    const { data: rotinas, error } = await supabase.from('email_rotinas').select('id, gatilho').eq('ativa', true)
    if (error) throw error
    const ligadas = rotinas ?? []
    const deEvento = new Set(ligadas.filter((r) => GATILHOS[r.gatilho].evento).map((r) => r.id))

    const novos = porCliente(...(await Promise.all(ligadas.map((r) => entrantesDaRotina(supabase, r.id, 'ao_ligar')))))

    const filaSai: Entrante[] = []
    let antigosNaFila = 0
    if (ligadas.length) {
      for (let pagina = 0; pagina < MAX_PAGINAS; pagina++) {
        const { data, error: erroFila } = await supabase
          .from('email_rotina_fila')
          .select('id, rotina_id, cliente_id, email')
          .eq('status', 'pendente')
          .eq('manual', false)
          .in('rotina_id', ligadas.map((r) => r.id))
          .order('id')
          .range(pagina * PAGINA, pagina * PAGINA + PAGINA - 1)
        if (erroFila) throw erroFila
        for (const f of data ?? []) {
          if (deEvento.has(f.rotina_id)) antigosNaFila++
          else filaSai.push({ cliente: f.cliente_id, email: f.email?.trim().toLowerCase() || null })
        }
        if (!data || data.length < PAGINA) break
      }
    }
    const daFila = porCliente(filaSai)
    for (const cliente of novos.keys()) daFila.delete(cliente)

    return {
      ok: true,
      clientes: novos.size,
      naFila: daFila.size,
      antigosNaFila,
      modoTeste: teste.ligado,
      deTeste: deTesteEm([...novos.values(), ...daFila.values()], teste.emails),
      emailsTeste: teste.emails,
    }
  } catch (erro) {
    unstable_rethrow(erro)
    console.error('[email] contar chave geral', erro)
    return semEntrada('Não foi possível contar quem entra agora. Tente de novo.')
  }
}

/** Liga ou desliga uma rotina (só administrador). Ligar congela a cópia do layout de agora. */
export async function ligarRotinaEmail(rotinaId: string, ligar: boolean): Promise<ResultadoAcao> {
  const { supabase } = await exigirAdmin()
  if (typeof rotinaId !== 'string' || !UUID.test(rotinaId)) return { ok: false, mensagem: 'Rotina inválida.' }
  if (!ehBooleano(ligar)) return { ok: false, mensagem: 'Pedido inválido. Recarregue a página.' }
  if (ligar) {
    const aviso = await imagemEmbutidaNaRotina(supabase, rotinaId, false)
    if (aviso) return { ok: false, mensagem: aviso }
  }
  const { error } = await supabase.rpc('ligar_rotina_email', { p_rotina_id: rotinaId, p_ligar: ligar })
  if (error) return { ok: false, mensagem: mensagemDoBanco(error, 'Só administradores ligam ou desligam rotinas.') }
  atualizarRotinas(rotinaId)
  return {
    ok: true,
    mensagem: ligar
      ? 'Rotina ligada. Ela envia a cópia do layout feita agora (editar o layout depois não muda a rotina).'
      : 'Rotina desligada. Nada novo entra na fila dela.',
  }
}

/** Chave geral das rotinas automáticas (só administrador). */
export async function ligarAutomacoesEmail(ligar: boolean): Promise<ResultadoAcao> {
  const { supabase } = await exigirAdmin()
  if (!ehBooleano(ligar)) return { ok: false, mensagem: 'Pedido inválido. Recarregue a página.' }
  const { error } = await supabase.rpc('ligar_automacoes_email', { p_ligar: ligar })
  if (error) return { ok: false, mensagem: mensagemDoBanco(error, 'Só administradores ligam ou desligam a chave geral.') }
  atualizarRotinas()
  atualizarConfig()
  return {
    ok: true,
    mensagem: ligar ? 'Chave geral ligada: as rotinas ligadas passam a rodar sozinhas.' : 'Chave geral desligada: nenhuma rotina roda sozinha.',
  }
}

/**
 * "Parar a fila" (só administrador): os itens que esperam a hora ('pendente') ficam como pulados.
 * Sem id = a fila de todas as rotinas. O que já saiu numa campanha da rotina segue com ela.
 */
export async function cancelarFilaRotinaEmail(rotinaId: string | null): Promise<EstadoAcao> {
  const { supabase } = await exigirAdmin()
  if (rotinaId !== null && (typeof rotinaId !== 'string' || !UUID.test(rotinaId))) return falha('Rotina inválida.')
  const { data, error } = await supabase.rpc('cancelar_fila_rotina_email', rotinaId ? { p_rotina_id: rotinaId } : {})
  if (error) return falha(mensagemDoBanco(error, 'Só administradores cancelam a fila.'))
  atualizarRotinas(rotinaId ?? undefined)
  const n = data ?? 0
  return sucesso(n ? `${plural(n, 'e-mail tirado', 'e-mails tirados')} da fila (ficam como “pulado”).` : 'A fila já estava vazia.')
}

/** Por que os itens manuais saíram como campanha (o servidor diz; sem o campo, deduz pelo gatilho). */
function motivoDaCampanha(resultado: object, gatilho: string): 'agenda' | 'cota' {
  const porque = 'porque' in resultado ? (resultado as { porque?: unknown }).porque : undefined
  if (porque === 'agenda' || porque === 'cota') return porque
  // Rotina de agenda sai sempre como campanha; as outras, só quando os manuais não cabem na cota.
  return gatilho === 'agenda' ? 'agenda' : 'cota'
}

/**
 * "Executar agora" (só administrador): põe na fila quem bate com a regra e envia na hora. O
 * resultado diz se a cópia do layout da rotina mudou: rotina LIGADA mantém a cópia de quando foi
 * ligada; desligada passa a usar o layout de agora (só se alguém entrou na fila).
 */
export async function executarRotinaEmailAgora(rotinaId: string): Promise<ResultadoAcao> {
  const { supabase } = await exigirAdmin()
  if (typeof rotinaId !== 'string' || !UUID.test(rotinaId)) return { ok: false, mensagem: 'Rotina inválida.' }
  const antes = await supabase.from('email_rotinas').select('ativa, gatilho, html_congelado').eq('id', rotinaId).maybeSingle()
  if (antes.error) return { ok: false, mensagem: mensagemDoBanco(antes.error) }
  if (!antes.data) return { ok: false, mensagem: 'Rotina não encontrada.' }
  const rotina = antes.data
  const aviso = await imagemEmbutidaNaRotina(supabase, rotinaId, rotina.ativa)
  if (aviso) return { ok: false, mensagem: aviso }

  const { data: entraram, error } = await supabase.rpc('executar_rotina_email_agora', { p_rotina_id: rotinaId })
  if (error) return { ok: false, mensagem: mensagemDoBanco(error, 'Só administradores disparam rotinas.') }
  atualizarRotinas(rotinaId)

  let copia = rotina.ativa
    ? 'A cópia do layout não mudou: a rotina está ligada e envia a cópia de quando foi ligada (edições no layout só entram ao desligar e ligar de novo).'
    : 'A cópia do layout da rotina não mudou.'
  if (entraram && !rotina.ativa) {
    const depois = await supabase.from('email_rotinas').select('html_congelado').eq('id', rotinaId).maybeSingle()
    if (depois.error) {
      console.error('[email] cópia do layout após executar agora', depois.error)
      copia = ''
    } else if ((depois.data?.html_congelado ?? null) !== (rotina.html_congelado ?? null)) {
      copia = 'A cópia do layout da rotina passou a ser o layout de agora.'
    } else {
      copia = 'A cópia do layout da rotina não mudou (já era igual ao layout de agora).'
    }
  }
  const comCopia = (texto: string) => (copia ? `${texto} ${copia}` : texto)

  if (!entraram) return { ok: true, mensagem: comCopia('Ninguém novo para receber agora: quem bate com a regra já recebeu ou está bloqueado.') }

  try {
    const r = await enviarItensManuais(createAdminClient(), rotinaId)
    atualizarRotinas(rotinaId)
    if (!r.ok) {
      return { ok: false, mensagem: comCopia(`${plural(entraram, 'cliente entrou', 'clientes entraram')} na fila, mas o envio falhou: ${r.mensagem}`) }
    }
    const enviados = r.enviados ?? 0
    let texto = r.mensagem ?? `${plural(enviados, 'e-mail enviado', 'e-mails enviados')} de ${formatarNumero(entraram)} na fila.`
    if (r.campanhaId) {
      texto +=
        motivoDaCampanha(r, rotina.gatilho) === 'agenda'
          ? ' Saiu como campanha porque rotina de agenda sempre sai assim.'
          : ' Saiu como campanha porque passou da cota do dia.'
    }
    return { ok: true, mensagem: comCopia(texto) }
  } catch (erro) {
    atualizarRotinas(rotinaId)
    return erroDoServidor(erro, 'enviar os e-mails da fila')
  }
}

/**
 * E-mail de teste da rotina (assunto da rotina + o layout que ELA envia: a cópia congelada quando
 * ligada). Administrador manda para qualquer endereço; o resto da equipe, só para os e-mails de teste.
 */
export async function enviarTesteRotinaEmail(rotinaId: string, para: string): Promise<ResultadoAcao> {
  const { supabase, perfil } = await exigirEquipe()
  const destino = esquemaTesteEmail.safeParse({ para })
  if (!destino.success) return { ok: false, mensagem: 'Digite um e-mail válido para o teste.' }
  if (typeof rotinaId !== 'string' || !UUID.test(rotinaId)) return { ok: false, mensagem: 'Rotina inválida.' }
  const recusa = await conferirDestinoDoTeste(perfil.papel, destino.data.para)
  if (recusa) return { ok: false, mensagem: recusa }
  const { data: r, error } = await supabase
    .from('email_rotinas')
    .select('id, assunto, preview_texto, ativa, html_congelado, email_templates(html)')
    .eq('id', rotinaId)
    .maybeSingle()
  if (error) return { ok: false, mensagem: mensagemDoBanco(error) }
  if (!r) return { ok: false, mensagem: 'Rotina não encontrada.' }
  const html = (r.ativa && r.html_congelado) || r.email_templates?.html || ''
  if (!html.trim()) return { ok: false, mensagem: 'O layout desta rotina está vazio. Edite o layout antes de testar.' }
  try {
    const resposta = await enviarTesteEmail(createAdminClient(), {
      para: destino.data.para,
      assunto: r.assunto,
      previewTexto: r.preview_texto,
      html,
      rotinaId: r.id,
    })
    return { ok: resposta.ok, mensagem: resposta.mensagem ?? `Teste enviado para ${destino.data.para}.` }
  } catch (erro) {
    return erroDoServidor(erro, 'enviar o teste')
  }
}

// Configurações › E-mail -----------------------------------------------------------------

/** Admin cola a chave re_...; o servidor confere na hora (domínio e uso). */
export async function salvarChaveResend(_: EstadoAcao, formData: FormData): Promise<EstadoAcao> {
  const { supabase } = await exigirAdmin()
  const chave = String(formData.get('chave') ?? '').trim()
  if (!chave) return { ok: false, mensagem: 'Cole a chave da API do Resend.', erros: { chave: ['Cole a chave (começa com "re_").'] } }
  const { error } = await supabase.rpc('salvar_chave_resend', { p_chave: chave })
  if (error) {
    const mensagem = mensagemDoBanco(error, 'Só administradores mudam a conexão com o Resend.')
    return { ok: false, mensagem, erros: { chave: [mensagem] } }
  }
  atualizarConfig()
  try {
    const r = await verificarResend(createAdminClient())
    atualizarConfig()
    return r.ok ? sucesso(r.mensagem ?? 'Chave salva e conferida no Resend.') : falha(`Chave salva, mas a conferência falhou: ${r.mensagem}`)
  } catch (erro) {
    atualizarConfig()
    return paraEstado(erroDoServidor(erro, 'conferir a chave no Resend'))
  }
}

/** Confere a conexão de novo (domínio, status e uso). Só administrador: usa a chave do cofre. */
export async function conferirResend(): Promise<EstadoAcao> {
  await exigirAdmin()
  try {
    const r = await verificarResend(createAdminClient())
    atualizarConfig()
    return r.ok ? sucesso(r.mensagem ?? 'Conexão com o Resend conferida.') : falha(r.mensagem)
  } catch (erro) {
    atualizarConfig()
    return paraEstado(erroDoServidor(erro, 'conferir o Resend'))
  }
}

export async function desconectarResend(): Promise<EstadoAcao> {
  const { supabase } = await exigirAdmin()
  const { error } = await supabase.rpc('desconectar_resend')
  if (error) return falha(mensagemDoBanco(error, 'Só administradores mudam a conexão com o Resend.'))
  atualizarConfig()
  atualizarRotinas()
  return sucesso('Resend desconectado. A chave geral das rotinas foi desligada; o histórico continua aqui.')
}

/** Cria (ou recria) o webhook do Resend apontando para este CRM. */
export async function ligarAvisosResend(): Promise<EstadoAcao> {
  await exigirAdmin()
  try {
    const r = await ligarWebhookResend(createAdminClient(), await urlDaRequisicao())
    atualizarConfig()
    return r.ok ? sucesso(r.mensagem ?? 'Avisos do Resend ligados.') : falha(r.mensagem)
  } catch (erro) {
    atualizarConfig()
    return paraEstado(erroDoServidor(erro, 'ligar os avisos do Resend'))
  }
}

/** Liga o aviso de consentimento da Shopify (customers_email_marketing_consent/update). */
export async function ligarAvisoShopifyEmail(): Promise<EstadoAcao> {
  await exigirAdmin()
  try {
    const r = await ligarConsentimentoShopify(createAdminClient(), await urlDaRequisicao())
    atualizarConfig()
    return r.ok ? sucesso(r.mensagem ?? 'Aviso de consentimento da Shopify ligado.') : falha(r.mensagem)
  } catch (erro) {
    atualizarConfig()
    return paraEstado(erroDoServidor(erro, 'ligar o aviso da Shopify'))
  }
}

/** Lê agora o consentimento de e-mail dos clientes na Shopify (completo = todos). */
export async function lerConsentimentoShopify(completo: boolean): Promise<EstadoAcao> {
  await exigirAdmin()
  if (!ehBooleano(completo)) return falha('Pedido inválido. Recarregue a página.')
  try {
    const r = await sincronizarConsentimentoShopify(createAdminClient(), { completo })
    atualizarConfig()
    if (!r.ok) return falha(r.mensagem)
    const n = r.atualizados ?? 0
    return sucesso(r.mensagem ?? (n ? `${plural(n, 'cliente atualizado', 'clientes atualizados')} com o que está na Shopify.` : 'Nada mudou na Shopify.'))
  } catch (erro) {
    atualizarConfig()
    return paraEstado(erroDoServidor(erro, 'ler o consentimento na Shopify'))
  }
}

/** Regras de envio: e-mails de teste, quem recebe, frequência, reserva, responder para e rodapé. */
export async function salvarConfigEmail(_: EstadoAcao, formData: FormData): Promise<EstadoAcao> {
  const { supabase } = await exigirAdmin()
  const emails = String(formData.get('emails_teste') ?? '')
    .split(/[\s,;]+/)
    .map((e) => e.trim())
    .filter(Boolean)
  const lido = esquemaConfigEmail.safeParse({
    emails_teste: [...new Set(emails.map((e) => e.toLowerCase()))],
    quem_recebe: formData.get('quem_recebe'),
    limite_frequencia_dias: formData.get('limite_frequencia_dias'),
    reserva_testes: formData.get('reserva_testes'),
    responder_para: String(formData.get('responder_para') ?? '').trim(),
    rodape_empresa: String(formData.get('rodape_empresa') ?? ''),
  })
  if (!lido.success) {
    const estado = errosDeValidacao(lido.error)
    const erros = Object.fromEntries(
      Object.entries(estado.erros ?? {}).map(([campo, msgs]) => [campo.startsWith('emails_teste') ? 'emails_teste' : campo, msgs]),
    )
    return { ...estado, erros }
  }
  const c = lido.data
  const { error } = await supabase
    .from('email_config')
    .update({
      emails_teste: c.emails_teste,
      quem_recebe: c.quem_recebe,
      limite_frequencia_dias: c.limite_frequencia_dias,
      reserva_testes: c.reserva_testes,
      responder_para: c.responder_para || null,
      rodape_empresa: c.rodape_empresa?.trim() || null,
      // atualizado_por: o banco preenche com o login (fora do grant de coluna).
    })
    .eq('id', 1)
  if (error) return falha(mensagemDoBanco(error, 'Só administradores mudam as regras de envio.'))
  atualizarConfig()
  return sucesso('Regras de envio salvas.')
}

/** Liga ou desliga o modo de teste (desligar pede Resend conferido e rodapé preenchido — o banco confere). */
export async function definirModoTesteEmail(ligado: boolean): Promise<ResultadoAcao> {
  const { supabase } = await exigirAdmin()
  if (!ehBooleano(ligado)) return { ok: false, mensagem: 'Pedido inválido. Recarregue a página.' }
  const { error } = await supabase.rpc('definir_modo_teste_email', { p_ligado: ligado })
  if (error) return { ok: false, mensagem: mensagemDoBanco(error, 'Só administradores mudam o modo de teste.') }
  atualizarConfig()
  atualizarCampanhas()
  atualizarRotinas()
  return {
    ok: true,
    mensagem: ligado
      ? 'Modo de teste ligado: campanhas e rotinas só saem para os e-mails de teste.'
      : 'Modo de teste desligado: campanhas e rotinas vão para clientes reais (as agendadas em teste continuam em teste).',
  }
}

/** Lê de novo o uso no Resend (indicador de cota). */
export async function atualizarCotaResend(): Promise<EstadoAcao> {
  await exigirAdmin()
  try {
    const r = await atualizarUsoResend(createAdminClient())
    atualizarConfig()
    revalidatePath('/email/campanhas')
    return r.ok ? sucesso(r.mensagem ?? 'Cota atualizada.') : falha(r.mensagem)
  } catch (erro) {
    return paraEstado(erroDoServidor(erro, 'ler a cota no Resend'))
  }
}

// Perfil do cliente ------------------------------------------------------------------------

/** Registra que o cliente aceitou receber e-mails (a equipe diz como). Desfaz um descadastro antigo. */
export async function registrarAceiteEmail(_: EstadoAcao, formData: FormData): Promise<EstadoAcao> {
  const { supabase } = await exigirEquipe()
  const clienteId = String(formData.get('cliente_id') ?? '')
  const nota = String(formData.get('nota') ?? '').trim()
  if (!UUID.test(clienteId)) return falha('Cliente inválido.')
  if (nota.length < 5) {
    return { ok: false, mensagem: 'Conte como o cliente aceitou.', erros: { nota: ['Conte como o cliente aceitou (ex.: "pediu pelo WhatsApp em 27/11").'] } }
  }
  const { error } = await supabase.rpc('registrar_consentimento_email', { p_cliente_id: clienteId, p_aceitou: true, p_nota: nota.slice(0, 500) })
  if (error) return falha(mensagemDoBanco(error))
  revalidatePath(`/clientes/${clienteId}`)
  return sucesso('Aceite registrado. O cliente pode receber e-mails.')
}

/** Descadastra o cliente (pedido dele à equipe). Nunca mais recebe, até aceitar de novo. */
export async function descadastrarClienteEmail(_: EstadoAcao, formData: FormData): Promise<EstadoAcao> {
  const { supabase } = await exigirEquipe()
  const clienteId = String(formData.get('cliente_id') ?? '')
  const nota = String(formData.get('nota') ?? '').trim()
  if (!UUID.test(clienteId)) return falha('Cliente inválido.')
  const { error } = await supabase.rpc('registrar_consentimento_email', { p_cliente_id: clienteId, p_aceitou: false, p_nota: nota.slice(0, 500) })
  if (error) return falha(mensagemDoBanco(error))
  revalidatePath(`/clientes/${clienteId}`)
  return sucesso('Cliente descadastrado. Ele não recebe mais e-mails do Cerveja Lenta.')
}
