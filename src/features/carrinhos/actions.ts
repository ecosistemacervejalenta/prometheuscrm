'use server'

import { randomUUID } from 'node:crypto'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'

import { enviarMensagem } from '@/features/atendimento/actions'
import { conversaDoNumero, enviarTextoDeSistema, uazapiConfigurada } from '@/features/atendimento/uazapi'
import { SITE_DA_LOJA } from '@/features/email/loja'
import { mensagemDoErro } from '@/features/email/servidor/resend'
import { enviarTransacional } from '@/features/email/servidor/transacional'
import { errosDeValidacao, falha, sucesso, traduzirErro, type EstadoAcao } from '@/lib/acoes'
import { exigirAdmin, exigirEquipe } from '@/lib/auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { urlDoSite } from '@/lib/url'
import { formParaObjeto, uuid } from '@/lib/validacao'
import type { Json } from '@/types/database.types'

import { amostraDeCarrinho } from './queries'
import { MODELOS, montarMensagem, type EstoqueDoCarrinho } from './regras'
import { esquemaAjustes, esquemaMensagemManual, esquemaRotina } from './schema'
import { baseParaCliente, SEM_ENDERECO_PUBLICO } from './servidor/base'
import {
  concluirEnvio,
  enviarEmailDoCarrinho,
  estoqueDoCarrinho,
  htmlDoEmail,
  marcarEsgotadoAvisado,
  prepararEmail,
  textoDoWhatsapp,
  tudoEsgotado,
  type Conteudo,
  type Reserva,
} from './servidor/envio'
import { ligarTempoReal, lerShopify } from './servidor/shopify'

const CAMINHO = '/carrinhos'
const CAMINHO_ROTINAS = '/carrinhos/rotinas'

const SEM_ESTOQUE_CONFERIDO = 'Não deu para conferir o estoque na Shopify agora. Tente de novo em instantes: a mensagem só sai com o estoque conferido.'

/** O que o estoque mudou na mensagem (para a equipe saber o que o cliente recebeu). */
function notaDoEstoque(estoque: EstoqueDoCarrinho): string {
  if (tudoEsgotado(estoque)) return ' — tudo do carrinho esgotou: ela avisou e ofereceu outras opções'
  if (estoque.esgotados.length > 0) return ` — só com o que ainda tem; ${estoque.esgotados.length === 1 ? '1 item esgotou e foi avisado' : `${estoque.esgotados.length} itens esgotaram e foram avisados`}`
  return ''
}

function atualizarTelas() {
  revalidatePath(CAMINHO)
  revalidatePath(CAMINHO_ROTINAS)
}

// ---------------------------------------------------------------------------------------------
// Shopify
// ---------------------------------------------------------------------------------------------

/** "Atualizar agora": lê na Shopify os carrinhos e pedidos desde a última leitura (a 1ª traz 90 dias). */
export async function sincronizarCarrinhos(): Promise<EstadoAcao> {
  await exigirEquipe()
  const leitura = await lerShopify(createAdminClient(), { prazoMs: 75_000 })
  atualizarTelas()
  if (!leitura.ok) return falha(leitura.mensagem)
  const partes = [
    leitura.novos ? `${leitura.novos} carrinho(s) novo(s)` : 'Nenhum carrinho novo',
    leitura.recuperados ? `${leitura.recuperados} virou(aram) pedido` : null,
    `${leitura.pedidos} pedido(s) conferido(s)`,
  ].filter(Boolean)
  return sucesso(`${partes.join(' · ')}.${leitura.incompleta ? ' Ainda falta uma parte: clique de novo para continuar de onde parou.' : ''}`)
}

/** Liga os avisos em tempo real (webhooks) da Shopify para o endereço por onde o CRM foi aberto. */
export async function ligarTempoRealDosCarrinhos(): Promise<EstadoAcao> {
  await exigirAdmin()
  // Sempre o endereço de produção: ligar de uma prévia apagaria os avisos que valem.
  const base = await baseParaCliente()
  if (!base) return falha('Ligue o tempo real pelo CRM publicado (prometheuscrm.com.br): daqui a Shopify avisaria um endereço que ela não alcança.')
  const r = await ligarTempoReal(createAdminClient(), base)
  atualizarTelas()
  return r.ok ? sucesso(r.mensagem) : falha(r.mensagem)
}

// ---------------------------------------------------------------------------------------------
// Travas e rotinas (administrador)
// ---------------------------------------------------------------------------------------------

export async function alternarAutomacoes(ligar: boolean): Promise<EstadoAcao> {
  const { supabase } = await exigirAdmin()
  const { error } = await supabase.rpc('ligar_automacoes_carrinho', { p_ligar: ligar })
  if (error) return falha(traduzirErro(error))
  atualizarTelas()
  return sucesso(ligar ? 'Rotinas ligadas: só sai o que vencer daqui para a frente.' : 'Rotinas desligadas: nada automático sai.')
}

export async function alternarModoTeste(ligado: boolean): Promise<EstadoAcao> {
  const { supabase } = await exigirAdmin()
  const { error } = await supabase.rpc('definir_modo_teste_carrinho', { p_ligado: ligado })
  if (error) return falha(traduzirErro(error))
  atualizarTelas()
  return sucesso(ligado ? 'Modo de teste ligado: só os contatos de teste recebem.' : 'Modo de teste desligado: as rotinas valem para os clientes de verdade.')
}

export async function alternarRotina(id: string, ligar: boolean): Promise<EstadoAcao> {
  const { supabase } = await exigirAdmin()
  if (!uuid.safeParse(id).success) return falha('Rotina inválida.')
  const { error } = await supabase.rpc('ligar_rotina_carrinho', { p_rotina_id: id, p_ligar: ligar })
  if (error) return falha(traduzirErro(error))
  atualizarTelas()
  return sucesso(ligar ? 'Rotina ligada.' : 'Rotina desligada.')
}

/** Cria (id nulo) ou edita uma rotina. A rotina nova nasce desligada. */
export async function salvarRotina(id: string | null, _estado: EstadoAcao, formData: FormData): Promise<EstadoAcao> {
  const { supabase } = await exigirAdmin()
  const dados = esquemaRotina.safeParse(formParaObjeto(formData))
  if (!dados.success) return errosDeValidacao(dados.error)
  const { data: config } = await supabase.from('carrinho_config').select('validade_dias').eq('id', 1).maybeSingle()
  const validade = config?.validade_dias ?? 7
  if (dados.data.espera_minutos >= validade * 1440) {
    return {
      ok: false,
      mensagem: 'Revise os campos destacados.',
      erros: { espera_valor: [`Passa da validade do carrinho (${validade} dias): ele vira “perdido” antes e a mensagem nunca sairia. Use menos tempo ou aumente a validade em Ajustes.`] },
    }
  }

  if (id) {
    if (!uuid.safeParse(id).success) return falha('Rotina inválida.')
    const { data, error } = await supabase.from('carrinho_rotinas').update(dados.data).eq('id', id).select('id')
    if (error) return falha(traduzirErro(error))
    if (!data?.length) return falha('Rotina não encontrada.')
  } else {
    const { error } = await supabase.from('carrinho_rotinas').insert(dados.data)
    if (error) return falha(traduzirErro(error))
  }
  atualizarTelas()
  redirect(`${CAMINHO_ROTINAS}?salva=${id ? 'editada' : 'criada'}`)
}

export async function excluirRotina(id: string): Promise<EstadoAcao> {
  const { supabase } = await exigirAdmin()
  if (!uuid.safeParse(id).success) return falha('Rotina inválida.')
  const { error } = await supabase.from('carrinho_rotinas').delete().eq('id', id)
  if (error) return falha(traduzirErro(error))
  atualizarTelas()
  redirect(`${CAMINHO_ROTINAS}?salva=excluida`)
}

export async function salvarAjustes(_estado: EstadoAcao, formData: FormData): Promise<EstadoAcao> {
  const { supabase } = await exigirAdmin()
  const dados = esquemaAjustes.safeParse(formParaObjeto(formData))
  if (!dados.success) return errosDeValidacao(dados.error)
  const { error } = await supabase.from('carrinho_config').update(dados.data).eq('id', 1)
  if (error) return falha(traduzirErro(error))
  atualizarTelas()
  return sucesso('Ajustes salvos.')
}

// ---------------------------------------------------------------------------------------------
// Envio à mão (equipe)
// ---------------------------------------------------------------------------------------------

type ReservaManual = { envio_id: string; codigo: string; destino: string }

/**
 * "Chamar no WhatsApp": abre (ou reaproveita) a conversa no Atendimento com quem clicou como
 * responsável e envia o texto pelo WhatsApp da loja, assinado. O {link} do texto vira o link
 * curto do carrinho. Vale mesmo com as rotinas desligadas.
 */
export async function chamarNoWhatsapp(carrinhoId: string, texto: string): Promise<EstadoAcao & { atendimentoId?: string }> {
  const { supabase } = await exigirEquipe()
  if (!uuid.safeParse(carrinhoId).success) return falha('Carrinho inválido.')
  const mensagem = esquemaMensagemManual.safeParse(texto)
  if (!mensagem.success) return falha(mensagem.error.issues[0]?.message ?? 'Mensagem inválida.')
  if (!uazapiConfigurada()) return falha('O WhatsApp da loja não está configurado (Configurações › WhatsApp da loja).')
  const base = await baseParaCliente()
  if (!base) return falha(SEM_ENDERECO_PUBLICO)

  const { data: carrinho } = await supabase.from('carrinhos').select('id, whatsapp, nome_cliente, itens, total').eq('id', carrinhoId).maybeSingle()
  if (!carrinho) return falha('Carrinho não encontrado.')
  if (!carrinho.whatsapp) return falha('Este cliente não deixou WhatsApp.')

  // Número que já conversa com a loja usa a mesma conversa; número novo é conferido no WhatsApp.
  const { data: contato } = await supabase.from('whatsapp_contatos').select('id').eq('whatsapp', carrinho.whatsapp).limit(1).maybeSingle()
  let chatid: string | null = null
  if (!contato) {
    try {
      chatid = await conversaDoNumero(carrinho.whatsapp)
    } catch (e) {
      return falha(e instanceof Error ? e.message : 'Não foi possível falar com o WhatsApp da loja.')
    }
    if (!chatid) {
      await createAdminClient().from('carrinhos').update({ whatsapp_invalido: true }).eq('id', carrinho.id)
      atualizarTelas()
      return falha('Este número não tem WhatsApp (ou o WhatsApp não o encontrou).')
    }
  }

  // Nunca oferece o que esgotou: confere o estoque antes de reservar o envio.
  const admin = createAdminClient()
  const estoque = await estoqueDoCarrinho(admin, carrinho.itens)
  if (!estoque) return falha(SEM_ESTOQUE_CONFERIDO)

  const { data: reservado, error: erroReserva } = await supabase.rpc('preparar_envio_manual_carrinho', { p_carrinho_id: carrinho.id, p_canal: 'whatsapp' })
  if (erroReserva) return falha(traduzirErro(erroReserva))
  const reserva = reservado as unknown as ReservaManual

  const { data: conversa, error: erroConversa } = await supabase.rpc('abrir_conversa_carrinho', { p_carrinho_id: carrinho.id, ...(chatid ? { p_chatid: chatid } : {}) })
  if (erroConversa) {
    await concluirEnvio(admin, reserva.envio_id, { status: 'falhou', motivo: traduzirErro(erroConversa) })
    atualizarTelas()
    return falha(traduzirErro(erroConversa))
  }
  const atendimentoId = (conversa as { atendimento_id: string }).atendimento_id

  const final = textoDoWhatsapp(base, { codigo: reserva.codigo }, carrinho, { mensagem: mensagem.data }, estoque)
  const envio = await enviarMensagem(atendimentoId, final)
  await concluirEnvio(admin, reserva.envio_id, envio.ok ? { status: 'enviado', mensagem: final } : { status: 'falhou', motivo: envio.mensagem ?? 'Falha ao enviar.', mensagem: final })
  if (envio.ok && tudoEsgotado(estoque)) await marcarEsgotadoAvisado(admin, carrinho.id)
  atualizarTelas()
  revalidatePath('/atendimento')
  return envio.ok
    ? { ...sucesso(`Mensagem enviada${notaDoEstoque(estoque)}. A conversa está no Atendimento, com você.`), atendimentoId }
    : { ...falha(envio.mensagem ?? 'Falha ao enviar pelo WhatsApp da loja.'), atendimentoId }
}

/** "Enviar e-mail": manda agora o e-mail do carrinho, com o texto de uma rotina de e-mail ou o texto padrão. */
export async function enviarEmailAoCarrinho(carrinhoId: string, rotinaId: string | null): Promise<EstadoAcao> {
  const { supabase } = await exigirEquipe()
  if (!uuid.safeParse(carrinhoId).success) return falha('Carrinho inválido.')
  const base = await baseParaCliente()
  if (!base) return falha(SEM_ENDERECO_PUBLICO)

  let conteudo: Conteudo = { mensagem: MODELOS.emailMensagem, assunto: MODELOS.emailAssunto, titulo: MODELOS.emailTitulo, textoBotao: MODELOS.emailBotao }
  if (rotinaId) {
    if (!uuid.safeParse(rotinaId).success) return falha('Rotina inválida.')
    const { data: rotina } = await supabase.from('carrinho_rotinas').select('canal, mensagem, assunto, titulo, texto_botao, cupom').eq('id', rotinaId).maybeSingle()
    if (!rotina || rotina.canal !== 'email') return falha('Escolha uma rotina de e-mail.')
    conteudo = { mensagem: rotina.mensagem, assunto: rotina.assunto, titulo: rotina.titulo, textoBotao: rotina.texto_botao, cupom: rotina.cupom }
  }

  // Nunca oferece o que esgotou: confere o estoque antes de reservar o envio.
  const admin = createAdminClient()
  const { data: doCarrinho } = await admin.from('carrinhos').select('itens').eq('id', carrinhoId).maybeSingle()
  if (!doCarrinho) return falha('Carrinho não encontrado.')
  const estoque = await estoqueDoCarrinho(admin, doCarrinho.itens)
  if (!estoque) return falha(SEM_ESTOQUE_CONFERIDO)

  const { data: reservado, error } = await supabase.rpc('preparar_envio_manual_carrinho', { p_carrinho_id: carrinhoId, p_canal: 'email', ...(rotinaId ? { p_rotina_id: rotinaId } : {}) })
  if (error) return falha(traduzirErro(error))
  const r = reservado as unknown as ReservaManual
  const reserva: Reserva = { envioId: r.envio_id, carrinhoId, rotinaId, canal: 'email', destino: r.destino, codigo: r.codigo }

  const { data: carrinho } = await admin.from('carrinhos').select('*').eq('id', carrinhoId).maybeSingle()
  if (!carrinho) {
    await concluirEnvio(admin, reserva.envioId, { status: 'falhou', motivo: 'Carrinho não encontrado.' })
    return falha('Carrinho não encontrado.')
  }
  const resultado = await enviarEmailDoCarrinho(admin, await prepararEmail(admin, base), base, reserva, carrinho, conteudo, estoque)
  // À mão não há fila: o que não saiu agora fica como falha, com o motivo.
  await concluirEnvio(admin, reserva.envioId, resultado.status === 'aguardando' ? { ...resultado, status: 'falhou' } : resultado)
  if (resultado.status === 'enviado' && tudoEsgotado(estoque)) await marcarEsgotadoAvisado(admin, carrinho.id)
  atualizarTelas()
  return resultado.status === 'enviado' ? sucesso(`E-mail enviado para ${r.destino}${notaDoEstoque(estoque)}.`) : falha(resultado.motivo ?? 'Não foi possível enviar o e-mail.')
}

/** Tira o carrinho da régua ("não insistir") ou devolve. */
export async function marcarCarrinho(carrinhoId: string, acao: 'ignorar' | 'reabrir'): Promise<EstadoAcao> {
  const { supabase } = await exigirEquipe()
  if (!uuid.safeParse(carrinhoId).success) return falha('Carrinho inválido.')
  const { error } = await supabase.rpc('marcar_carrinho', { p_carrinho_id: carrinhoId, p_acao: acao })
  if (error) return falha(traduzirErro(error))
  atualizarTelas()
  return sucesso(acao === 'ignorar' ? 'Carrinho fora da régua: não recebe mais lembretes.' : 'Carrinho de volta à lista.')
}

// ---------------------------------------------------------------------------------------------
// Teste da rotina (só para quem está logado)
// ---------------------------------------------------------------------------------------------

/**
 * "Enviar teste para mim": manda a mensagem da rotina para o próprio administrador (e-mail do
 * login ou o WhatsApp do perfil), com um carrinho de exemplo. Não cria carrinho nem envio, não
 * entra no Atendimento e o link leva só à página da loja.
 */
export async function enviarTesteDaRotina(rotinaId: string): Promise<EstadoAcao> {
  const { supabase, perfil } = await exigirAdmin()
  if (!uuid.safeParse(rotinaId).success) return falha('Rotina inválida.')
  const { data: rotina } = await supabase.from('carrinho_rotinas').select('canal, mensagem, assunto, titulo, texto_botao, cupom').eq('id', rotinaId).maybeSingle()
  if (!rotina) return falha('Rotina não encontrada.')
  const amostra = await amostraDeCarrinho()
  const nome = perfil.nome?.trim().split(/\s+/)[0] || amostra.nome
  const conteudo: Conteudo = { mensagem: rotina.mensagem, assunto: rotina.assunto, titulo: rotina.titulo, textoBotao: rotina.texto_botao, cupom: rotina.cupom }

  if (rotina.canal === 'whatsapp') {
    if (!perfil.whatsapp) return falha('Cadastre o seu WhatsApp em Configurações › Meu perfil para receber o teste.')
    if (!uazapiConfigurada()) return falha('O WhatsApp da loja não está configurado (Configurações › WhatsApp da loja).')
    try {
      const chatid = await conversaDoNumero(perfil.whatsapp)
      if (!chatid) return falha('O seu número não foi achado no WhatsApp. Confira em Configurações › Meu perfil.')
      const texto = montarMensagem(rotina.mensagem, { nome, itens: amostra.itens, total: amostra.total, link: SITE_DA_LOJA, cupom: rotina.cupom })
      await enviarTextoDeSistema(chatid, `*[Teste do carrinho abandonado]*\n\n${texto}`, randomUUID())
      return sucesso('Teste enviado para o seu WhatsApp. (No teste o link leva só à página da loja.)')
    } catch (e) {
      return falha(e instanceof Error ? e.message : 'Não foi possível enviar o teste pelo WhatsApp da loja.')
    }
  }

  if (!perfil.email) return falha('O seu login não tem e-mail para receber o teste.')
  const admin = createAdminClient()
  const email = await prepararEmail(admin, await urlDoSite())
  if (!email.ctx) return falha(email.problema ?? 'O e-mail não está configurado (Configurações › E-mail).')
  const { assunto, html, previa } = htmlDoEmail(SITE_DA_LOJA, { nome_cliente: nome, itens: amostra.itens as unknown as Json, total: amostra.total }, conteudo, amostra.imagens)
  try {
    await enviarTransacional(email.ctx, {
      para: perfil.email,
      assunto: `[Teste] ${assunto}`.slice(0, 250),
      html,
      preview: previa,
      clienteId: null,
      primeiroNome: nome,
      tags: { teste: 'true', tipo: 'carrinho_abandonado' },
      idempotencia: `teste-carrinho-${randomUUID()}`,
    })
    return sucesso(`Teste enviado para ${perfil.email}. (No teste o botão leva só à página da loja.)`)
  } catch (e) {
    return falha(mensagemDoErro(e, 'Não foi possível enviar o teste.'))
  }
}

// ---------------------------------------------------------------------------------------------
// Régua sugerida
// ---------------------------------------------------------------------------------------------

/**
 * Cria a régua sugerida (três rotinas, todas DESLIGADAS) para quem está começando: WhatsApp em
 * 30 min, e-mail em 1 h para quem não deixou WhatsApp e um último e-mail no dia seguinte.
 */
export async function criarReguaSugerida(): Promise<EstadoAcao> {
  const { supabase } = await exigirAdmin()
  const { count, error: erroContagem } = await supabase.from('carrinho_rotinas').select('id', { count: 'exact', head: true })
  if (erroContagem) return falha(traduzirErro(erroContagem))
  if ((count ?? 0) > 0) return falha('Já existem rotinas. Crie as próximas em “Nova rotina”.')
  const { error } = await supabase.from('carrinho_rotinas').insert([
    // No envio em lote, campo que falta vai como nulo (não como o padrão da coluna): todos completos.
    { nome: 'WhatsApp · 30 minutos depois', canal: 'whatsapp', espera_minutos: 30, mensagem: MODELOS.whatsapp, assunto: null, titulo: null, texto_botao: null, publico: 'todos' },
    {
      nome: 'E-mail · 1 hora depois (sem WhatsApp)',
      canal: 'email',
      espera_minutos: 60,
      mensagem: MODELOS.emailMensagem,
      assunto: MODELOS.emailAssunto,
      titulo: MODELOS.emailTitulo,
      texto_botao: MODELOS.emailBotao,
      publico: 'sem_whatsapp',
    },
    {
      nome: 'E-mail · no dia seguinte',
      canal: 'email',
      espera_minutos: 1440,
      mensagem: 'Oi, {nome}! Passando para lembrar que as suas cervejas continuam no carrinho. Os estoques são pequenos e giram rápido: se ainda quiser, é só clicar no botão e terminar a compra.',
      assunto: 'Ainda quer as suas cervejas?',
      titulo: 'Seu carrinho continua guardado',
      texto_botao: MODELOS.emailBotao,
      publico: 'todos',
    },
  ])
  if (error) return falha(traduzirErro(error))
  atualizarTelas()
  return sucesso('Régua sugerida criada, com as três rotinas desligadas. Revise os textos e ligue quando quiser.')
}
