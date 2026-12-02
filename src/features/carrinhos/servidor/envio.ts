import 'server-only'

import { mensagemParaCrm } from '@/features/atendimento/normalizacao'
import { registrarMensagem } from '@/features/atendimento/sincronizacao'
import { conversaDoNumero, enviarTextoAutomatico, ErroUazapi, uazapiConfigurada } from '@/features/atendimento/uazapi'
import { CORES_CERVEJA_LENTA, LOGO_CERVEJA_LENTA, URL_LOJA } from '@/features/email/base-template'
import { carregarUso } from '@/features/email/servidor/conexao'
import { lerCredenciais, montarContexto, type Contexto } from '@/features/email/servidor/credenciais'
import { cotaDisponivel, jaSaiuPelaIdempotencia, mascararEmail } from '@/features/email/servidor/regras'
import { clienteResend, ErroResend, mensagemDoErro, resumoDoErro, type ClienteResend } from '@/features/email/servidor/resend'
import { enviarTransacional } from '@/features/email/servidor/transacional'
import type { Json, Tables } from '@/types/database.types'

import {
  emailComEstoque,
  htmlDoEmailDoCarrinho,
  lerImagens,
  lerItens,
  linkCurto,
  MODELOS,
  montarMensagem,
  primeiroNomeDoCliente,
  separarPorEstoque,
  variantesDoCarrinho,
  whatsappComEstoque,
  type CanalDoCarrinho,
  type EstoqueDoCarrinho,
  type MarcaDoEmail,
} from '../regras'
import { estoqueDasVariantes, fotosDosProdutos, type ClienteAdmin } from './shopify'

/**
 * Envio das mensagens do carrinho abandonado.
 *   • WhatsApp: pelo número da LOJA (uazapi), o mesmo do Atendimento. A mensagem fica no histórico
 *     da conversa; se o cliente responder, abre atendimento na fila como qualquer conversa.
 *   • E-mail: pelo transacional do módulo de e-mail (Resend) — mesmo remetente, rodapé, link de
 *     descadastro assinado e cota do dia.
 * Cada envio já chega RESERVADO pelo banco (linha "enviando"); aqui só se executa e se devolve o
 * resultado. Falha em que a mensagem pode ter saído nunca é repetida sozinha.
 */

export type Reserva = {
  envioId: string
  carrinhoId: string
  rotinaId: string | null
  canal: CanalDoCarrinho
  destino: string
  codigo: string
  /** Modo de teste: o e-mail sai marcado como teste (não mexe em cliente nem entra nas métricas). */
  teste?: boolean
}

/** O que a mensagem diz (da rotina, ou o que a equipe escreveu no envio à mão). */
export type Conteudo = { mensagem: string; assunto?: string | null; titulo?: string | null; textoBotao?: string | null; cupom?: string | null }

export type ResultadoDoEnvio = {
  status: 'enviado' | 'falhou' | 'aguardando' | 'pulado'
  motivo?: string
  assunto?: string
  mensagem?: string
  wa_id?: string
  resend_email_id?: string
  whatsapp_invalido?: boolean
  tentar_em_minutos?: number
  /** Falhou sem certeza de que não saiu: conta como enviado nas travas da régua. */
  incerto?: boolean
  /** E-mail: o HTML exatamente como saiu (guardado à parte, para a aba E-mails). */
  html?: string
}

type Carrinho = Tables<'carrinhos'>
/** O que as mensagens usam do carrinho (o teste da rotina passa um carrinho de exemplo). */
export type DadosDoCarrinho = Pick<Carrinho, 'nome_cliente' | 'itens' | 'total'>

const MARCA: MarcaDoEmail = { logo: LOGO_CERVEJA_LENTA, urlDaLoja: URL_LOJA, cores: CORES_CERVEJA_LENTA }

export async function concluirEnvio(admin: ClienteAdmin, envioId: string, resultado: ResultadoDoEnvio): Promise<void> {
  const { html, ...semHtml } = resultado
  const { error } = await admin.rpc('concluir_envio_carrinho', { p_envio_id: envioId, p: semHtml as unknown as Json })
  // Sem gravar o resultado a linha fica "enviando" e vira falha sozinha em 15 min (nunca repete).
  if (error) console.error('[carrinhos] gravar o resultado do envio', error.message)
  // O e-mail como saiu (para a aba E-mails). Falhar aqui não mexe no envio: a rodada busca no Resend depois.
  if (html && resultado.status === 'enviado') {
    const { error: erroHtml } = await admin.from('carrinho_envios').update({ html }).eq('id', envioId).is('html', null)
    if (erroHtml) console.error('[carrinhos] guardar o e-mail como saiu', erroHtml.message)
  }
}

// ---------------------------------------------------------------------------------------------
// E-mails que saíram antes de serem guardados: busca no Resend (enquanto ele ainda tem)
// ---------------------------------------------------------------------------------------------

/** HTML de um e-mail no Resend. '' = o Resend não tem mais (não adianta tentar de novo); null = falhou agora. */
export async function htmlNoResend(resend: ClienteResend, resendId: string): Promise<string | null> {
  try {
    const email = await resend.get<{ html?: string | null }>(`/emails/${encodeURIComponent(resendId)}`)
    return typeof email.html === 'string' && email.html.trim() ? email.html : ''
  } catch (e) {
    if (e instanceof ErroResend && e.status === 404) return ''
    console.error('[carrinhos] e-mail no Resend', resumoDoErro(e))
    return null
  }
}

/**
 * Guarda o conteúdo dos e-mails de carrinho que saíram sem ele (os anteriores à aba E-mails ou
 * um que falhou ao guardar). Poucos por vez — o Resend aceita 2 pedidos por segundo.
 */
export async function guardarEmailsQueFaltam(admin: ClienteAdmin, limite = 5): Promise<number> {
  const { data: faltam, error } = await admin
    .from('carrinho_envios')
    .select('id, resend_email_id')
    .eq('canal', 'email')
    .eq('status', 'enviado')
    .is('html', null)
    .not('resend_email_id', 'is', null)
    .gte('enviado_em', new Date(Date.now() - 30 * 24 * 3_600_000).toISOString())
    .order('enviado_em', { ascending: true })
    .limit(limite)
  if (error) throw new Error(`e-mails sem conteúdo: ${error.message}`)
  if (!faltam?.length) return 0
  const { apiKey } = await lerCredenciais(admin)
  if (!apiKey) return 0
  const resend = clienteResend(apiKey)
  let guardados = 0
  for (const envio of faltam) {
    const html = await htmlNoResend(resend, envio.resend_email_id as string)
    if (html === null) continue
    const { error: erroHtml } = await admin.from('carrinho_envios').update({ html }).eq('id', envio.id).is('html', null)
    if (!erroHtml && html) guardados++
    await new Promise((r) => setTimeout(r, 550))
  }
  return guardados
}

// ---------------------------------------------------------------------------------------------
// WhatsApp da loja
// ---------------------------------------------------------------------------------------------

/** Conversa (JID) do número: a que já existe no Atendimento ou a conferida no WhatsApp. null = sem WhatsApp. */
export async function conversaDoCarrinho(admin: ClienteAdmin, whatsapp: string): Promise<string | null> {
  const { data } = await admin.from('whatsapp_contatos').select('chatid').eq('whatsapp', whatsapp).order('atualizado_em', { ascending: false }).limit(1).maybeSingle()
  if (data?.chatid) return data.chatid
  return conversaDoNumero(whatsapp)
}

// ---------------------------------------------------------------------------------------------
// Estoque (a mensagem nunca oferece o que esgotou)
// ---------------------------------------------------------------------------------------------

/** O carrinho conferido com o estoque da Shopify agora. null = não deu para conferir (não envie). */
export async function estoqueDoCarrinho(admin: ClienteAdmin, itensBrutos: Carrinho['itens']): Promise<EstoqueDoCarrinho | null> {
  const itens = lerItens(itensBrutos)
  const estoque = await estoqueDasVariantes(admin, variantesDoCarrinho(itens))
  return estoque ? separarPorEstoque(itens, estoque) : null
}

/** Nada do carrinho tem estoque: a mensagem vira o aviso de que esgotou (com outras opções). */
export const tudoEsgotado = (estoque: EstoqueDoCarrinho | null | undefined) => Boolean(estoque && estoque.disponiveis.length === 0 && estoque.esgotados.length > 0)

/** Guarda que o cliente já recebeu o aviso de que tudo esgotou: as próximas rotinas não repetem. */
export async function marcarEsgotadoAvisado(admin: ClienteAdmin, carrinhoId: string): Promise<void> {
  const { error } = await admin.from('carrinhos').update({ esgotado_avisado_em: new Date().toISOString() }).eq('id', carrinhoId).is('esgotado_avisado_em', null)
  if (error) console.error('[carrinhos] marcar aviso de esgotado', error.message)
}

/** Texto do WhatsApp com as variáveis trocadas; com o estoque, oferece só o que tem (ver whatsappComEstoque). */
export function textoDoWhatsapp(base: string, reserva: Pick<Reserva, 'codigo'>, carrinho: DadosDoCarrinho, conteudo: Conteudo, estoque?: EstoqueDoCarrinho | null): string {
  return whatsappComEstoque(conteudo.mensagem, {
    nome: carrinho.nome_cliente,
    itens: lerItens(carrinho.itens),
    total: carrinho.total,
    link: linkCurto(base, reserva.codigo),
    cupom: conteudo.cupom,
    estoque,
    urlDaLoja: URL_LOJA,
  }).texto
}

/** A uazapi recusou o pedido (4xx, número desconectado) ou ele nem chegou a ela: certeza de que não saiu. */
export function whatsappNaoSaiu(e: unknown): boolean {
  if (!(e instanceof ErroUazapi)) return false
  if (e.naoChegou) return true
  if (e.status !== undefined && e.status >= 400 && e.status < 500) return true
  return /desconectado/i.test(e.message)
}

/** Lembrete automático pelo WhatsApp da loja (sem abrir atendimento: só entra no histórico da conversa). */
export async function enviarWhatsappAutomatico(
  admin: ClienteAdmin,
  base: string,
  reserva: Reserva,
  carrinho: Carrinho,
  conteudo: Conteudo,
  estoque?: EstoqueDoCarrinho | null,
): Promise<ResultadoDoEnvio> {
  if (!uazapiConfigurada()) return { status: 'aguardando', motivo: 'O WhatsApp da loja não está configurado no servidor.', tentar_em_minutos: 30 }

  let chatid: string | null
  try {
    chatid = await conversaDoCarrinho(admin, reserva.destino)
  } catch (e) {
    return { status: 'aguardando', motivo: e instanceof Error ? e.message : 'Não foi possível conferir o número no WhatsApp.', tentar_em_minutos: 10 }
  }
  if (!chatid) return { status: 'pulado', motivo: 'O número não tem WhatsApp', whatsapp_invalido: true }

  const texto = textoDoWhatsapp(base, reserva, carrinho, conteudo, estoque)
  let resposta: Awaited<ReturnType<typeof enviarTextoAutomatico>>
  try {
    resposta = await enviarTextoAutomatico(chatid, texto, reserva.envioId)
  } catch (e) {
    // Só tenta de novo quando é CERTO que não saiu; na dúvida (tempo esgotado, conexão caída no
    // meio, 5xx de um proxy) a mensagem pode ter chegado ao cliente — não repete.
    if (whatsappNaoSaiu(e)) {
      return { status: 'aguardando', motivo: e instanceof Error ? e.message : 'Falha ao enviar pelo WhatsApp da loja.', mensagem: texto, tentar_em_minutos: 10 }
    }
    return { status: 'falhou', incerto: true, motivo: 'O WhatsApp não confirmou o envio. Confira na conversa antes de tentar de novo.', mensagem: texto }
  }

  // Daqui em diante a mensagem JÁ SAIU: nada do que falhar abaixo pode virar nova tentativa.
  // Deixa a mensagem no histórico da conversa (o eco do webhook, se chegar, é reconhecido pelo id).
  try {
    if (resposta?.id) {
      const registro = mensagemParaCrm({
        ...resposta,
        chatid,
        fromMe: true,
        isGroup: false,
        text: texto,
        messageType: resposta.messageType ?? 'ExtendedTextMessage',
        messageTimestamp: resposta.messageTimestamp ?? Date.now(),
        track_source: 'prometheus-carrinho',
      })
      if (registro) await registrarMensagem(admin, registro)
    }
  } catch (e) {
    console.error('[carrinhos] mensagem não entrou no histórico da conversa', e instanceof Error ? e.message : e)
  }
  return { status: 'enviado', mensagem: texto, wa_id: resposta?.id }
}

// ---------------------------------------------------------------------------------------------
// E-mail (Resend)
// ---------------------------------------------------------------------------------------------

/** Preparo do e-mail para uma rodada (ou um envio à mão): contexto do Resend e a cota do dia. */
export type EmailDaRodada = { ctx: Contexto | null; problema: string | null; enviados: number }

export async function prepararEmail(admin: ClienteAdmin, base: string): Promise<EmailDaRodada> {
  try {
    const preparo = await montarContexto(admin, { base })
    if (!preparo.ok) return { ctx: null, problema: preparo.mensagem, enviados: 0 }
    await carregarUso(preparo.ctx, 'carrinhos')
    return { ctx: preparo.ctx, problema: null, enviados: 0 }
  } catch (e) {
    console.error('[carrinhos] preparar o e-mail', resumoDoErro(e))
    return { ctx: null, problema: mensagemDoErro(e, 'Não foi possível preparar o envio de e-mail.'), enviados: 0 }
  }
}

/**
 * HTML do e-mail (com as variáveis do rodapé ainda por trocar — o transacional troca). Com o
 * estoque: a lista e o total levam só o que tem, o que esgotou aparece como "Esgotou", e se tudo
 * esgotou o e-mail vira o aviso com outras opções (o botão leva à loja).
 */
export function htmlDoEmail(
  link: string,
  carrinho: DadosDoCarrinho,
  conteudo: Conteudo,
  imagens: Record<string, string>,
  estoque?: EstoqueDoCarrinho | null,
): { assunto: string; html: string; previa: string } {
  const e = emailComEstoque(conteudo, { nome: carrinho.nome_cliente, itens: lerItens(carrinho.itens), total: carrinho.total, link, cupom: conteudo.cupom, estoque, urlDaLoja: URL_LOJA })
  const c = e.conteudo
  const dados = { nome: carrinho.nome_cliente, itens: e.itens, total: e.total, link: e.link, cupom: c.cupom }
  const assunto = montarMensagem(c.assunto?.trim() || MODELOS.emailAssunto, dados, { itensEmLinha: true }).replace(/\s*\n\s*/g, ' ').slice(0, 150)
  const titulo = montarMensagem(c.titulo?.trim() || MODELOS.emailTitulo, dados, { itensEmLinha: true }).replace(/\s*\n\s*/g, ' ')
  const mensagem = montarMensagem(c.mensagem, dados, { itensEmLinha: true })
  const html = htmlDoEmailDoCarrinho(
    { titulo, mensagem, textoBotao: c.textoBotao?.trim() || MODELOS.emailBotao, link: e.link, itens: e.itens, esgotados: e.esgotados, imagens, total: e.total, cupom: c.cupom },
    MARCA,
  )
  return { assunto, html, previa: mensagem.replace(/\s+/g, ' ').slice(0, 140) }
}

/** Fotos dos produtos do carrinho; busca na Shopify (e guarda) as que o webhook não trouxe. */
export async function imagensDoCarrinho(admin: ClienteAdmin, carrinho: Carrinho): Promise<Record<string, string>> {
  const imagens = lerImagens(carrinho.imagens)
  const faltam = lerItens(carrinho.itens)
    .map((i) => i.produto_id)
    .filter((id): id is string => Boolean(id) && !imagens[id as string])
  if (faltam.length === 0) return imagens
  const novas = await fotosDosProdutos(admin, faltam)
  if (Object.keys(novas).length === 0) return imagens
  const todas = { ...imagens, ...novas }
  const { error } = await admin.from('carrinhos').update({ imagens: todas as Json }).eq('id', carrinho.id)
  if (error) console.error('[carrinhos] guardar as fotos dos produtos', error.message)
  return todas
}

export async function enviarEmailDoCarrinho(
  admin: ClienteAdmin,
  email: EmailDaRodada,
  base: string,
  reserva: Reserva,
  carrinho: Carrinho,
  conteudo: Conteudo,
  estoque?: EstoqueDoCarrinho | null,
): Promise<ResultadoDoEnvio> {
  if (!email.ctx) return { status: 'aguardando', motivo: email.problema ?? 'O e-mail não está configurado.', tentar_em_minutos: 60 }
  const ctx = email.ctx
  const livre = cotaDisponivel({
    uso: ctx.uso,
    lidoEm: ctx.usoLidoEm,
    locais: ctx.usoLocal,
    cotaDiaria: ctx.config.cota_diaria,
    cotaMensal: ctx.config.cota_mensal,
    reserva: ctx.config.reserva_testes,
    enviadosAgora: email.enviados,
  })
  if (livre <= 0) return { status: 'aguardando', motivo: 'A cota de e-mails de hoje do Resend acabou. Ela volta às 21h (horário de Brasília).', tentar_em_minutos: 60 }

  const imagens = await imagensDoCarrinho(admin, carrinho)
  const { assunto, html, previa } = htmlDoEmail(linkCurto(base, reserva.codigo), carrinho, conteudo, imagens, estoque)
  // O HTML final (com rodapé e descadastro) — o mesmo corpo vai em toda tentativa desta reserva.
  let comoSaiu: string | undefined
  try {
    const id = await enviarTransacional(ctx, {
      aoMontar: (final) => {
        comoSaiu = final
      },
      para: reserva.destino,
      assunto,
      html,
      preview: previa,
      clienteId: carrinho.cliente_id,
      primeiroNome: primeiroNomeDoCliente(carrinho.nome_cliente),
      // teste=true: o evento do Resend não mexe no cadastro de nenhum cliente nem entra nas métricas.
      tags: { tipo: 'carrinho_abandonado', ...(reserva.teste ? { teste: 'true' } : {}) },
      // A mesma reserva nunca vira dois e-mails (o Resend guarda a chave por 24 h).
      idempotencia: `carrinho-${reserva.envioId}`,
    })
    email.enviados++
    return { status: 'enviado', assunto, resend_email_id: id, html: comoSaiu }
  } catch (e) {
    // A mesma chave já foi usada (uma tentativa anterior saiu e o corpo mudou, ou ainda está saindo): já foi.
    if (e instanceof ErroResend && jaSaiuPelaIdempotencia(e.codigo)) {
      email.enviados++
      return { status: 'enviado', assunto, html: comoSaiu }
    }
    console.error('[carrinhos] e-mail para', mascararEmail(reserva.destino), resumoDoErro(e))
    const motivo = mensagemDoErro(e, 'Não foi possível enviar o e-mail.')
    if (e instanceof ErroResend) {
      if (e.tipo === 'cota_diaria' || e.tipo === 'cota_mensal') return { status: 'aguardando', motivo, assunto, tentar_em_minutos: 60 }
      // Ritmo ou instabilidade: a chave de idempotência deixa repetir sem duplicar.
      if (e.tipo === 'limite' || e.tipo === 'fora_do_ar') return { status: 'aguardando', motivo, assunto, tentar_em_minutos: 10 }
    }
    return { status: 'falhou', motivo, assunto }
  }
}

// ---------------------------------------------------------------------------------------------
// Uma reserva, do começo ao fim
// ---------------------------------------------------------------------------------------------

/** Executa uma reserva automática e grava o resultado. Devolve o que aconteceu. */
export async function executarReserva(admin: ClienteAdmin, email: () => Promise<EmailDaRodada>, base: string, reserva: Reserva): Promise<ResultadoDoEnvio> {
  let resultado: ResultadoDoEnvio
  // Depois que o envio foi tentado, um erro inesperado nunca vira nova tentativa (pode ter saído).
  let tentou = false
  try {
    const [{ data: carrinho, error: erroCarrinho }, { data: rotina, error: erroRotina }] = await Promise.all([
      admin.from('carrinhos').select('*').eq('id', reserva.carrinhoId).maybeSingle(),
      reserva.rotinaId
        ? admin.from('carrinho_rotinas').select('canal, mensagem, assunto, titulo, texto_botao, cupom, ligada').eq('id', reserva.rotinaId).maybeSingle()
        : Promise.resolve({ data: null, error: null }),
    ])
    if (erroCarrinho || erroRotina) throw new Error((erroCarrinho ?? erroRotina)?.message)
    const contatoAtual = reserva.canal === 'whatsapp' ? carrinho?.whatsapp : carrinho?.email
    if (!carrinho || carrinho.status !== 'aberto') resultado = { status: 'pulado', motivo: 'O carrinho saiu da régua antes do envio' }
    else if (!rotina) resultado = { status: 'pulado', motivo: 'A rotina foi excluída antes do envio' }
    else if (!rotina.ligada) resultado = { status: 'pulado', motivo: 'A rotina foi desligada antes do envio' }
    else if (rotina.canal !== reserva.canal) resultado = { status: 'pulado', motivo: 'A rotina mudou de canal antes do envio' }
    else if (contatoAtual !== reserva.destino) resultado = { status: 'pulado', motivo: 'O contato do carrinho mudou antes do envio' }
    else if (reserva.canal === 'whatsapp' && carrinho.whatsapp_invalido) resultado = { status: 'pulado', motivo: 'O número não tem WhatsApp' }
    else if (!carrinho.link_recuperacao) resultado = { status: 'aguardando', motivo: 'A Shopify ainda não mandou o link de recuperação deste carrinho.', tentar_em_minutos: 10 }
    else {
      // Nunca oferece o que esgotou: sem conferir o estoque agora, não manda (tenta de novo depois).
      const estoque = await estoqueDoCarrinho(admin, carrinho.itens)
      if (!estoque) {
        resultado = { status: 'aguardando', motivo: 'Não deu para conferir o estoque na Shopify agora. A mensagem só sai com o estoque conferido.', tentar_em_minutos: 15 }
      } else if (tudoEsgotado(estoque) && carrinho.esgotado_avisado_em) {
        resultado = { status: 'pulado', motivo: 'Tudo do carrinho esgotou e o cliente já foi avisado' }
      } else {
        const conteudo: Conteudo = { mensagem: rotina.mensagem, assunto: rotina.assunto, titulo: rotina.titulo, textoBotao: rotina.texto_botao, cupom: rotina.cupom }
        const doEmail = reserva.canal === 'email' ? await email() : null
        tentou = true
        resultado = doEmail
          ? await enviarEmailDoCarrinho(admin, doEmail, base, reserva, carrinho, conteudo, estoque)
          : await enviarWhatsappAutomatico(admin, base, reserva, carrinho, conteudo, estoque)
        if (resultado.status === 'enviado' && tudoEsgotado(estoque)) await marcarEsgotadoAvisado(admin, carrinho.id)
      }
    }
  } catch (e) {
    console.error('[carrinhos] envio', reserva.envioId, e instanceof Error ? e.message : e)
    resultado = tentou
      ? { status: 'falhou', incerto: true, motivo: 'Erro inesperado durante o envio. Confira com o cliente antes de tentar de novo.' }
      : { status: 'aguardando', motivo: 'Erro inesperado ao preparar o envio.', tentar_em_minutos: 10 }
  }
  await concluirEnvio(admin, reserva.envioId, resultado)
  return resultado
}
