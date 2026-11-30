import 'server-only'

import { urlDoSite } from '@/lib/url'
import type { Database } from '@/types/database.types'

import type { ClienteAdmin, Resultado } from '../servico'
import { carregarUso } from './conexao'
import { montarContexto, type Contexto } from './credenciais'
import {
  automaticosTravados,
  cotaDisponivel,
  destinoPelasTravas,
  jaSaiuPelaIdempotencia,
  mascararEmail,
  mascararEmailsNoTexto,
  proximaLiberacaoDaCota,
  proximaLiberacaoDoMes,
  tentativaIncertaVencida,
  type TravasDaFila,
} from './regras'
import { ErroResend, ehErroResend, mensagemDoErro, resumoDoErro } from './resend'
import { enviarTransacional } from './transacional'
import { pegarTrava, soltarTrava } from './trava'

/**
 * Fila das rotinas (email_rotina_fila). Quem decide SE um item pode sair é o banco
 * (itens_fila_email_para_enviar: chave geral + rotina ligada, modo de teste, bloqueios, limite de
 * frequência — inclusive o 2º e-mail automático do mesmo cliente na rodada —, eventos antigos e
 * janela de envio). A função RESERVA os itens que devolve (10 min); aqui cada item devolvido é
 * resolvido na mesma rodada:
 *   pular  → 'pulado' com o motivo;
 *   adiar  → continua 'pendente' até `proximo`;
 *   enviar → gatilho "agenda" (e itens manuais que não cabem na cota) saem juntos numa campanha
 *            (criar_campanha_da_rotina_email: cria a campanha e reserva os itens na mesma
 *            transação); os outros pelo transacional, enquanto houver cota (sem cota → 'pendente'
 *            até 00:05 UTC, quando a cota volta), em lotes de POR_LOTE.
 * Antes de cada lote do transacional, as travas são relidas (conferirLote): chave geral, modo de
 * teste, rotinas ligadas e se o item ainda está pendente — o que mudou no meio não sai. Antes de
 * CADA item automático, relê só email_config (leitura barata): chave desligada ou teste mudado →
 * os automáticos restantes têm a reserva solta; teste ligado → só e-mails de teste.
 * Tentativa incerta: antes do 1º POST /emails de um item grava primeira_tentativa_em. Recusa certa
 * do Resend nessa 1ª tentativa (cota, ritmo, chave — sem timeout/5xx no caminho) apaga a marca; o
 * resto (timeout, 5xx, anotação que falhou, queda) a mantém. Item que volta com a marca há mais de
 * 23 h não é reenviado (a Idempotency-Key do Resend vale 24 h): vira 'falhou' para conferir no Resend.
 * O que não deu tempo de tentar (ou ficou sem destino por um erro) tem a reserva solta no fim; o
 * que ficou sem resposta (queda no meio) volta sozinho quando a reserva vence.
 */

export type ItemDaFila = Database['public']['Functions']['itens_fila_email_para_enviar']['Returns'][number]

/** Por que os itens do "Executar agora" saíram por campanha: gatilho "agenda" ou acima da cota. */
export type PorqueCampanha = 'agenda' | 'cota'

export type ResumoRotinas = { varridos: number; enviados: number; pulados: number; adiados: number; falharam: number; viaCampanha: number }

/** Cota de e-mails transacionais desta rodada. */
export type Cota = { livre: number; zerou: 'dia' | 'mes' | null }

const MOTIVO_COTA_DIA = 'Cota do dia do Resend'
const MOTIVO_COTA_MES = 'Cota do mês do Resend'
const MOTIVO_FORA_DO_AR = 'O Resend não respondeu; tenta de novo em 10 min'
const MOTIVO_LIMITE = 'O Resend pediu para ir mais devagar; tenta de novo em 10 min'
const MOTIVO_INCERTO = 'Resultado incerto há mais de 23 h (a chave de idempotência do Resend venceu) — confira no Resend'
const MOTIVO_JA_USADA = 'Anotado como enviado: o Resend já tinha recebido este e-mail com a mesma chave (tentativa anterior), sem devolver o id'
const MOTIVO_EM_ANDAMENTO = 'Anotado como enviado: o Resend ainda estava processando este e-mail com a mesma chave (tentativa anterior), sem devolver o id'
const REPETIR_EM_MS = 10 * 60_000
/** Itens do transacional entre duas conferências das travas (chave geral, modo de teste, rotinas). */
const POR_LOTE = 20
/** Itens por leitura: abaixo das 1.000 linhas do PostgREST (tudo o que é reservado volta na resposta). */
const POR_LEITURA = 500
const MAX_LEITURAS = 20
const RODADA_EM_ANDAMENTO =
  'A rodada automática do e-mail está rodando agora. Os clientes desta rotina já estão na fila e saem na próxima rodada, em instantes (até 5 min).'

type Marca = { motivo?: string | null; resendId?: string; proximo?: Date | string | null }

const pausa = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** Anota o item (marcar_item_fila_email). Devolve se a linha mudou (só muda pendente, ou pulado → enviado). */
async function marcar(admin: ClienteAdmin, filaId: string, status: 'enviado' | 'pulado' | 'falhou' | 'pendente', marca: Marca = {}): Promise<boolean> {
  const { data, error } = await admin.rpc('marcar_item_fila_email', {
    p_fila_id: filaId,
    p_status: status,
    ...(marca.motivo ? { p_motivo: marca.motivo.slice(0, 300) } : {}),
    ...(marca.resendId ? { p_resend_email_id: marca.resendId } : {}),
    ...(marca.proximo ? { p_proximo: typeof marca.proximo === 'string' ? marca.proximo : marca.proximo.toISOString() } : {}),
  })
  if (error) throw new Error(`marcar_item_fila_email: ${mascararEmailsNoTexto(error.message)}`)
  return data === true
}

/**
 * Marca sem derrubar a rodada: se o banco falhar, o item fica reservado e volta em 10 min.
 * Devolve se a linha mudou (false = erro no banco ou o item já não estava pendente).
 */
async function marcarOuAvisar(admin: ClienteAdmin, filaId: string, status: 'pulado' | 'falhou' | 'pendente', marca: Marca = {}): Promise<boolean> {
  try {
    return await marcar(admin, filaId, status, marca)
  } catch (e) {
    console.error('[email] marcar item da fila', filaId, status, resumoDoErro(e))
    return false
  }
}

/**
 * O e-mail SAIU: anota 'enviado' (tenta de novo se o banco falhar). Nunca vira 'falhou' depois
 * disso. Se não der para anotar, a reserva vence e o item volta com a MESMA Idempotency-Key
 * (fila-<id>, vale 24 h) e o MESMO corpo (token de descadastro determinístico): o Resend devolve o
 * e-mail que já saiu em vez de mandar outro, e aí ele é anotado. Se o corpo tiver mudado no meio
 * (layout, assunto ou nome do cliente editados), o Resend responde 409 invalid_idempotent_request
 * (ou concurrent_idempotent_requests, se a primeira ainda estiver em andamento) — e o item também
 * é anotado 'enviado', com o motivo (jaSaiuPelaIdempotencia), nunca 'falhou' nem reenviado.
 */
async function anotarEnviado(admin: ClienteAdmin, filaId: string, email: string, marca: { resendId?: string; motivo?: string }): Promise<void> {
  for (let tentativa = 0; tentativa < 3; tentativa++) {
    try {
      // Muda de 'pendente' ou de 'pulado' (desligaram a chave/a fila enquanto o e-mail saía) para 'enviado'.
      if (!(await marcar(admin, filaId, 'enviado', marca))) {
        console.error('[email] e-mail saiu, mas o item da fila não mudou para enviado (não estava pendente nem pulado)', filaId, mascararEmail(email), marca.resendId ?? '')
      }
      return
    } catch (e) {
      console.error('[email] anotar item enviado', filaId, `tentativa ${tentativa + 1}`, resumoDoErro(e))
      if (tentativa < 2) await pausa(500 * 2 ** tentativa)
    }
  }
  console.error('[email] item enviado sem anotação; volta quando a reserva vencer (sem novo envio, pela idempotência)', filaId, marca.resendId ?? '')
}

/** Sem cota: o item espera até a cota voltar. */
function adiamentoDaCota(cota: Cota): Marca {
  return cota.zerou === 'mes'
    ? { motivo: MOTIVO_COTA_MES, proximo: proximaLiberacaoDoMes() }
    : { motivo: MOTIVO_COTA_DIA, proximo: proximaLiberacaoDaCota() }
}

/** 'fora' = o item já não estava pendente na hora de enviar (resolvido fora daqui): não saiu. */
type Saida1 = 'enviado' | 'adiado' | 'falhou' | 'fora'

/**
 * Antes do 1º POST /emails do item: grava primeira_tentativa_em (só se ainda pendente e sem a
 * marca). Devolve false se o item já não está pendente (não envia). Erro no banco sobe (sem a
 * marca, não envia).
 */
async function marcarPrimeiraTentativa(admin: ClienteAdmin, filaId: string): Promise<boolean> {
  const { data, error } = await admin
    .from('email_rotina_fila')
    .update({ primeira_tentativa_em: new Date().toISOString() })
    .eq('id', filaId)
    .eq('status', 'pendente')
    .is('primeira_tentativa_em', null)
    .select('id')
  if (error) throw new Error(`email_rotina_fila: ${mascararEmailsNoTexto(error.message)}`)
  return Boolean(data?.length)
}

/**
 * A 1ª tentativa teve recusa CERTA do Resend (nada saiu): apaga a marca, e a próxima tentativa
 * começa uma cadeia nova (com 23 h de novo). Se falhar, a marca fica (na dúvida, não reenvia depois de 23 h).
 */
async function esquecerPrimeiraTentativa(admin: ClienteAdmin, filaId: string): Promise<void> {
  const { error } = await admin.from('email_rotina_fila').update({ primeira_tentativa_em: null }).eq('id', filaId).eq('status', 'pendente')
  if (error) console.error('[email] apagar a 1ª tentativa do item da fila', filaId, mascararEmailsNoTexto(error.message))
}

/**
 * Envia um item pelo transacional e anota o resultado. Erro de conexão (chave/domínio) sobe sem
 * marcar. `primeira` = primeira_tentativa_em lida na conferência do lote.
 */
async function enviarItem(ctx: Contexto, item: ItemDaFila, cota: Cota, primeira: string | null): Promise<Saida1> {
  // Uma tentativa anterior pode ter saído e a chave de idempotência já venceu: não arrisca mandar duas vezes.
  if (tentativaIncertaVencida(primeira)) {
    console.error('[email] item da fila com resultado incerto há mais de 23 h; não reenvia', item.fila_id, mascararEmail(item.email))
    await marcarOuAvisar(ctx.admin, item.fila_id, 'falhou', { motivo: MOTIVO_INCERTO })
    return 'falhou'
  }
  const marcouAgora = !primeira
  if (marcouAgora && !(await marcarPrimeiraTentativa(ctx.admin, item.fila_id))) return 'fora'

  let resendId: string
  try {
    resendId = await enviarTransacional(ctx, {
      para: item.email,
      assunto: item.assunto,
      html: item.html,
      preview: item.preview_texto,
      clienteId: item.cliente_id,
      primeiroNome: item.primeiro_nome,
      tags: { fila_id: item.fila_id, rotina_id: item.rotina_id, cliente_id: item.cliente_id },
      // A mesma chave por 24 h: o item nunca sai duas vezes (nem quando volta da reserva).
      idempotencia: `fila-${item.fila_id}`,
    })
  } catch (e) {
    // Recusa certa na 1ª tentativa (nenhuma repetição sem resposta no caminho): nada saiu.
    const recusaCerta = marcouAgora && e instanceof ErroResend && !e.incerto
    if (ehErroResend(e, 'cota_diaria', 'cota_mensal')) {
      cota.livre = 0
      cota.zerou = e.tipo === 'cota_mensal' ? 'mes' : 'dia'
      if (recusaCerta) await esquecerPrimeiraTentativa(ctx.admin, item.fila_id)
      await marcarOuAvisar(ctx.admin, item.fila_id, 'pendente', adiamentoDaCota(cota))
      return 'adiado'
    }
    // A mesma chave já foi usada (corpo diferente) ou ainda está em andamento: o e-mail
    // provavelmente já saiu com ela — anota 'enviado' (nunca 'falhou', nunca outra chave).
    if (e instanceof ErroResend && jaSaiuPelaIdempotencia(e.codigo)) {
      console.error('[email] item da fila já usado pela idempotência', item.fila_id, resumoDoErro(e))
      cota.livre--
      await anotarEnviado(ctx.admin, item.fila_id, item.email, { motivo: e.codigo === 'concurrent_idempotent_requests' ? MOTIVO_EM_ANDAMENTO : MOTIVO_JA_USADA })
      return 'enviado'
    }
    if (ehErroResend(e, 'chave', 'permissao', 'dominio')) {
      if (recusaCerta) await esquecerPrimeiraTentativa(ctx.admin, item.fila_id)
      throw e
    }
    // Ritmo (429): tenta de novo com a MESMA chave e o mesmo corpo.
    if (ehErroResend(e, 'limite')) {
      if (recusaCerta) await esquecerPrimeiraTentativa(ctx.admin, item.fila_id)
      await marcarOuAvisar(ctx.admin, item.fila_id, 'pendente', { motivo: MOTIVO_LIMITE, proximo: new Date(Date.now() + REPETIR_EM_MS) })
      return 'adiado'
    }
    // Pode ter saído (resposta perdida): tenta de novo com a MESMA chave e o mesmo corpo (a marca fica).
    if (ehErroResend(e, 'fora_do_ar')) {
      await marcarOuAvisar(ctx.admin, item.fila_id, 'pendente', { motivo: MOTIVO_FORA_DO_AR, proximo: new Date(Date.now() + REPETIR_EM_MS) })
      return 'adiado'
    }
    console.error('[email] item da fila', item.fila_id, mascararEmail(item.email), resumoDoErro(e))
    await marcarOuAvisar(ctx.admin, item.fila_id, 'falhou', { motivo: mensagemDoErro(e) })
    return 'falhou'
  }
  cota.livre--
  await anotarEnviado(ctx.admin, item.fila_id, item.email, { resendId })
  return 'enviado'
}

async function lerItens(admin: ClienteAdmin): Promise<ItemDaFila[]> {
  const { data, error } = await admin.rpc('itens_fila_email_para_enviar', { p_limite: POR_LEITURA })
  if (error) throw new Error(`itens_fila_email_para_enviar: ${error.message}`)
  return (data ?? []) as ItemDaFila[]
}

/**
 * Solta a reserva dos itens que esta rodada leu mas não chegou a tentar (sem tempo, ou de outra
 * rotina no "Executar agora"): voltam para a próxima rodada já, com a mesma data e o mesmo motivo
 * (não passam por marcar_item_fila_email, que reagendaria). Se falhar, a reserva vence em 10 min.
 */
async function soltarReserva(admin: ClienteAdmin, ids: string[]): Promise<void> {
  for (let i = 0; i < ids.length; i += 100) {
    const { error } = await admin
      .from('email_rotina_fila')
      .update({ reservado_ate: null })
      .in('id', ids.slice(i, i + 100))
      .eq('status', 'pendente')
    if (error) console.error('[email] soltar reserva da fila', mascararEmailsNoTexto(error.message))
  }
}

async function criarCampanhaDaRotina(admin: ClienteAdmin, rotinaId: string, ids: string[], manual: boolean): Promise<string | null> {
  const { data, error } = await admin.rpc('criar_campanha_da_rotina_email', { p_rotina_id: rotinaId, p_fila_ids: ids, p_manual: manual })
  if (error) throw new Error(`criar_campanha_da_rotina_email: ${error.message}`)
  return data ?? null
}

/** Roda `tarefa` em `itens` com no máximo `paralelo` ao mesmo tempo (chamadas ao banco). */
async function emLotes<T>(itens: T[], paralelo: number, tarefa: (item: T) => Promise<void>): Promise<void> {
  for (let i = 0; i < itens.length; i += paralelo) {
    await Promise.all(itens.slice(i, i + paralelo).map(tarefa))
  }
}

/** Estado de uma passada pela fila (várias leituras). */
type Passada = {
  ctx: Contexto
  cota: Cota
  resumo: ResumoRotinas
  erros: string[]
  semTempo: () => boolean
  /** Itens que saem por campanha, juntados entre as leituras (uma campanha por rotina e tipo). */
  porCampanha: Map<string, { rotinaId: string; manual: boolean; porque: PorqueCampanha; ids: string[] }>
  /** Rotinas cujos itens manuais ("Executar agora") não cabem na cota: saem numa campanha. */
  manuaisPorCampanha: Map<string, boolean>
  /** Lidos e reservados, mas não tentados: a reserva é solta no fim. */
  naoTentados: string[]
  /** Itens que, na conferência do lote, já não estavam pendentes (chave geral ou rotina desligada no meio). */
  foraDaFila: number
  campanhas: Array<{ id: string; porque: PorqueCampanha }>
}

function novaPassada(ctx: Contexto, cota: Cota, resumo: ResumoRotinas, erros: string[], semTempo: () => boolean): Passada {
  return { ctx, cota, resumo, erros, semTempo, porCampanha: new Map(), manuaisPorCampanha: new Map(), naoTentados: [], foraDaFila: 0, campanhas: [] }
}

/** Itens manuais de uma rotina vão por campanha quando, juntos, não cabem na cota livre agora. */
async function manuaisVaoPorCampanha(p: Passada, rotinaId: string): Promise<boolean> {
  const decidido = p.manuaisPorCampanha.get(rotinaId)
  if (decidido !== undefined) return decidido
  const { count, error } = await p.ctx.admin
    .from('email_rotina_fila')
    .select('id', { count: 'exact', head: true })
    .eq('rotina_id', rotinaId)
    .eq('manual', true)
    .eq('status', 'pendente')
    .is('primeira_tentativa_em', null)
  if (error) throw new Error(`email_rotina_fila: ${mascararEmailsNoTexto(error.message)}`)
  const vai = (count ?? 0) > p.cota.livre
  p.manuaisPorCampanha.set(rotinaId, vai)
  return vai
}

function juntarNaCampanha(p: Passada, item: ItemDaFila, porque: PorqueCampanha) {
  const chave = `${item.rotina_id}:${item.manual}`
  const grupo = p.porCampanha.get(chave) ?? { rotinaId: item.rotina_id, manual: item.manual, porque, ids: [] }
  grupo.ids.push(item.fila_id)
  p.porCampanha.set(chave, grupo)
}

// ---------------------------------------------------------------------------------------------
// Travas relidas no meio da leitura
// ---------------------------------------------------------------------------------------------

/** Chave geral e modo de teste num instante (lidos antes de cada leitura, de cada lote e de cada item automático). */
type Travas = TravasDaFila

async function lerTravas(admin: ClienteAdmin): Promise<Travas> {
  const { data, error } = await admin
    .from('email_config')
    .select('automacoes_ligadas, automacoes_alterado_em, modo_teste, modo_teste_alterado_em, emails_teste')
    .eq('id', 1)
    .maybeSingle()
  if (error || !data) throw new Error(`email_config: ${error ? mascararEmailsNoTexto(error.message) : 'configuração não encontrada'}`)
  return {
    automacoes: data.automacoes_ligadas,
    automacoesEm: data.automacoes_alterado_em,
    modoTeste: data.modo_teste,
    modoTesteEm: data.modo_teste_alterado_em,
    emailsTeste: new Set((data.emails_teste ?? []).map((e) => e.trim().toLowerCase()).filter(Boolean)),
  }
}

type ConferenciaDoLote = {
  enviar: ItemDaFila[]
  soltar: string[]
  fora: string[]
  /** primeira_tentativa_em de cada item ainda pendente. */
  primeiras: Map<string, string | null>
  /** Travas lidas nesta conferência. */
  travas: Travas
}

/**
 * Antes de cada lote do transacional, o que ainda pode sair AGORA (a leitura do banco decidiu
 * minutos antes): relê a chave geral, o modo de teste, as rotinas dos itens automáticos e se cada
 * item ainda está pendente (desligar a chave geral ou a rotina marca 'pulado' tudo o que não saiu).
 *   • não está mais pendente → nada a fazer (já foi resolvido fora daqui);
 *   • automático com a chave geral ou o modo de teste mudados desde a leitura, ou a rotina
 *     desligada → não sai: reserva solta (a próxima leitura decide de novo);
 *   • modo de teste ligado agora → só os e-mails de teste saem (manuais também); o resto, reserva solta.
 */
async function conferirLote(admin: ClienteAdmin, lote: ItemDaFila[], base: Travas): Promise<ConferenciaDoLote> {
  const agora = await lerTravas(admin)
  const { data: pendentes, error } = await admin
    .from('email_rotina_fila')
    .select('id, primeira_tentativa_em')
    .in('id', lote.map((i) => i.fila_id))
    .eq('status', 'pendente')
  if (error) throw new Error(`email_rotina_fila: ${mascararEmailsNoTexto(error.message)}`)
  const primeiras = new Map((pendentes ?? []).map((r) => [r.id, r.primeira_tentativa_em] as const))

  const rotinasAutomaticas = [...new Set(lote.filter((i) => !i.manual).map((i) => i.rotina_id))]
  const ligadas = new Set<string>()
  if (rotinasAutomaticas.length > 0) {
    const { data: rotinas, error: erroRotinas } = await admin.from('email_rotinas').select('id').in('id', rotinasAutomaticas).eq('ativa', true)
    if (erroRotinas) throw new Error(`email_rotinas: ${mascararEmailsNoTexto(erroRotinas.message)}`)
    for (const r of rotinas ?? []) ligadas.add(r.id)
  }

  const r: ConferenciaDoLote = { enviar: [], soltar: [], fora: [], primeiras, travas: agora }
  for (const i of lote) {
    if (!primeiras.has(i.fila_id)) r.fora.push(i.fila_id)
    else if (!i.manual && !ligadas.has(i.rotina_id)) r.soltar.push(i.fila_id)
    else if (destinoPelasTravas(i, base, agora) === 'soltar') r.soltar.push(i.fila_id)
    else r.enviar.push(i)
  }
  return r
}

/**
 * Resolve os itens de uma leitura (`base` = travas lidas logo antes dela). Todo item 'enviar' tem
 * um destino: campanha, transacional (tentado), sem cota (adiado) ou reserva solta. O que ficar sem
 * destino — sem tempo, erro de conexão (chave/permissão/domínio) ou qualquer erro no meio — vai
 * para `naoTentados` (reserva solta no fim da passada) e o erro sobe.
 */
async function executarLeitura(p: Passada, itens: ItemDaFila[], base: Travas): Promise<void> {
  const { ctx, cota, resumo } = p
  const pular = itens.filter((i) => i.acao === 'pular')
  const adiar = itens.filter((i) => i.acao === 'adiar')
  const enviar = itens.filter((i) => i.acao === 'enviar')
  p.naoTentados.push(...itens.filter((i) => i.acao !== 'pular' && i.acao !== 'adiar' && i.acao !== 'enviar').map((i) => i.fila_id))

  await emLotes(pular, 10, async (i) => {
    if (await marcarOuAvisar(ctx.admin, i.fila_id, 'pulado', { motivo: i.motivo ?? 'Bloqueado' })) resumo.pulados++
  })
  await emLotes(adiar, 10, async (i) => {
    if (await marcarOuAvisar(ctx.admin, i.fila_id, 'pendente', { motivo: i.motivo, proximo: i.proximo })) resumo.adiados++
  })

  const resolvidos = new Set<string>()
  const semCota: ItemDaFila[] = []
  try {
    // Gatilho "agenda" e manuais acima da cota: juntados para a campanha (criada no fim da passada).
    const transacionais: ItemDaFila[] = []
    for (const i of enviar) {
      if (i.gatilho === 'agenda') juntarNaCampanha(p, i, 'agenda')
      // Item já tentado pelo transacional (resultado incerto) só volta pelo transacional, com a mesma
      // chave de idempotência — numa campanha ele sairia de novo (e-mail repetido).
      else if (i.manual && !i.primeira_tentativa_em && (await manuaisVaoPorCampanha(p, i.rotina_id))) juntarNaCampanha(p, i, 'cota')
      else {
        transacionais.push(i)
        continue
      }
      resolvidos.add(i.fila_id)
    }
    // Manuais primeiro (a equipe pediu agora); a ordem de chegada vale dentro de cada grupo.
    transacionais.sort((a, b) => Number(b.manual) - Number(a.manual))

    for (let k = 0; k < transacionais.length && !p.semTempo(); k += POR_LOTE) {
      let lote = transacionais.slice(k, k + POR_LOTE)
      let primeiras = new Map<string, string | null>()
      let travas = base
      let travasFrescas = false
      if (cota.livre > 0) {
        const conferido = await conferirLote(ctx.admin, lote, base)
        for (const id of conferido.soltar) {
          p.naoTentados.push(id)
          resolvidos.add(id)
        }
        for (const id of conferido.fora) resolvidos.add(id)
        p.foraDaFila += conferido.fora.length
        resumo.pulados += conferido.fora.length
        lote = conferido.enviar
        primeiras = conferido.primeiras
        travas = conferido.travas
        travasFrescas = true
      }
      for (const item of lote) {
        if (cota.livre <= 0) {
          semCota.push(item)
          resolvidos.add(item.fila_id)
          continue
        }
        if (p.semTempo()) break
        // Antes de cada automático, relê só email_config (a do lote vale para o 1º). Chave desligada ou
        // teste mudado: os automáticos restantes não saem (reserva solta); teste ligado: só e-mails de teste.
        if (!item.manual && !travasFrescas && !automaticosTravados(base, travas)) travas = await lerTravas(ctx.admin)
        travasFrescas = false
        if (destinoPelasTravas(item, base, travas) === 'soltar') {
          p.naoTentados.push(item.fila_id)
          resolvidos.add(item.fila_id)
          continue
        }
        // Chave/permissão/domínio sobem daqui: nenhum dos restantes sairia agora.
        const saida = await enviarItem(ctx, item, cota, primeiras.get(item.fila_id) ?? null)
        resolvidos.add(item.fila_id)
        if (saida === 'enviado') resumo.enviados++
        else if (saida === 'adiado') resumo.adiados++
        else if (saida === 'fora') {
          p.foraDaFila++
          resumo.pulados++
        } else resumo.falharam++
      }
    }
  } finally {
    p.naoTentados.push(...enviar.filter((i) => !resolvidos.has(i.fila_id)).map((i) => i.fila_id))
    if (semCota.length > 0) {
      const marca = adiamentoDaCota(cota)
      await emLotes(semCota, 10, async (i) => {
        if (await marcarOuAvisar(ctx.admin, i.fila_id, 'pendente', marca)) resumo.adiados++
      })
    }
  }
}

/** Fim da passada: cria as campanhas juntadas e solta a reserva do que não foi tentado. */
async function fecharPassada(p: Passada): Promise<void> {
  for (const grupo of p.porCampanha.values()) {
    try {
      const id = await criarCampanhaDaRotina(p.ctx.admin, grupo.rotinaId, grupo.ids, grupo.manual)
      if (id) {
        p.campanhas.push({ id, porque: grupo.porque })
        p.resumo.viaCampanha += grupo.ids.length
      }
    } catch (e) {
      console.error('[email] campanha da rotina', grupo.rotinaId, resumoDoErro(e))
      p.erros.push(`Campanha da rotina: ${mensagemDoErro(e)}`)
      const marca = { motivo: `Não deu para criar a campanha: ${mensagemDoErro(e)}`, proximo: new Date(Date.now() + REPETIR_EM_MS) }
      await emLotes(grupo.ids, 10, async (id) => {
        if (await marcarOuAvisar(p.ctx.admin, id, 'pendente', marca)) p.resumo.adiados++
      })
    }
  }
  p.porCampanha.clear()
  await soltarReserva(p.ctx.admin, p.naoTentados)
  p.naoTentados = []
}

export function cotaDoContexto(ctx: Contexto): Cota {
  return {
    livre: cotaDisponivel({
      uso: ctx.uso,
      lidoEm: ctx.usoLidoEm,
      locais: ctx.usoLocal,
      cotaDiaria: ctx.config.cota_diaria,
      cotaMensal: ctx.config.cota_mensal,
      reserva: ctx.config.reserva_testes,
    }),
    zerou: null,
  }
}

/**
 * Passo das rotinas na rodada do cron (a varredura dos gatilhos é feita antes, no banco): lê e
 * resolve a fila em blocos até esvaziar ou acabar o tempo. Erro de conexão sobe.
 */
export async function processarFila(ctx: Contexto, cota: Cota, semTempo: () => boolean, resumo: ResumoRotinas, erros: string[]): Promise<void> {
  const p = novaPassada(ctx, cota, resumo, erros, semTempo)
  try {
    for (let leitura = 0; leitura < MAX_LEITURAS && !semTempo(); leitura++) {
      const base = await lerTravas(ctx.admin)
      const itens = await lerItens(ctx.admin)
      if (itens.length === 0) break
      await executarLeitura(p, itens, base)
      if (itens.length < POR_LEITURA) break
    }
  } finally {
    await fecharPassada(p)
  }
}

/** Tempo para os envios de "Executar agora" dentro da ação da tela; o resto sai no cron. */
const ORCAMENTO_MANUAL_MS = 60_000

export type ResultadoManual = Resultado & {
  enviados?: number
  campanhaId?: string | null
  /** Por que saiu como campanha (só com campanhaId): gatilho "agenda" ou acima da cota do dia. */
  porque?: PorqueCampanha | null
}

/**
 * "Executar agora": depois de executar_rotina_email_agora (SQL), envia já os itens manuais
 * pendentes daquela rotina, com a MESMA trava da rodada do cron (nunca as duas ao mesmo tempo).
 * Gatilho "agenda" (porque: 'agenda') ou acima da cota do dia (porque: 'cota') → uma campanha
 * origem='rotina' com esses clientes (sai na próxima rodada do cron); senão, transacional. Itens de
 * outras rotinas lidos no caminho têm a reserva solta no fim (saem na rodada do cron).
 */
export async function enviarItensManuais(admin: ClienteAdmin, rotinaId: string): Promise<ResultadoManual> {
  try {
    const trava = await pegarTrava(admin)
    if (!trava) return { ok: true, enviados: 0, campanhaId: null, porque: null, mensagem: RODADA_EM_ANDAMENTO }
    try {
      const preparo = await montarContexto(admin, { base: await urlDoSite(), config: trava.config })
      if (!preparo.ok) return { ok: false, mensagem: preparo.mensagem }
      const ctx = preparo.ctx
      await carregarUso(ctx, 'executar agora')

      const resumo: ResumoRotinas = { varridos: 0, enviados: 0, pulados: 0, adiados: 0, falharam: 0, viaCampanha: 0 }
      const inicio = Date.now()
      const p = novaPassada(ctx, cotaDoContexto(ctx), resumo, [], () => Date.now() - inicio > ORCAMENTO_MANUAL_MS)
      let paraEnviar = 0
      try {
        for (let leitura = 0; leitura < MAX_LEITURAS && !p.semTempo(); leitura++) {
          const base = await lerTravas(admin)
          const itens = await lerItens(admin)
          if (itens.length === 0) break
          const nossos = itens.filter((i) => i.rotina_id === rotinaId && i.manual)
          p.naoTentados.push(...itens.filter((i) => !(i.rotina_id === rotinaId && i.manual)).map((i) => i.fila_id))
          paraEnviar += nossos.filter((i) => i.acao === 'enviar').length
          await executarLeitura(p, nossos, base)
          if (itens.length < POR_LEITURA) break
        }
      } finally {
        await fecharPassada(p)
      }

      const pulados = resumo.pulados
        ? ` ${resumo.pulados} pulado(s) (bloqueio, modo de teste, layout sem link de descadastro ou chave geral desligada no meio).`
        : ''
      const problemas = p.erros.length ? ` ${p.erros.join(' ')}` : ''
      if (resumo.viaCampanha > 0) {
        const campanha = p.campanhas[0] ?? null
        return {
          ok: true,
          enviados: resumo.viaCampanha + resumo.enviados,
          campanhaId: campanha?.id ?? null,
          porque: campanha?.porque ?? null,
          mensagem:
            `${resumo.viaCampanha} cliente(s) vão receber como campanha (Broadcast) na próxima rodada, em até 5 min.` +
            (resumo.enviados ? ` ${resumo.enviados} e-mail(s) já enviado(s).` : '') +
            pulados,
        }
      }
      if (paraEnviar === 0) {
        return { ok: p.erros.length === 0, enviados: 0, campanhaId: null, porque: null, mensagem: `Ninguém na fila desta rotina para enviar agora.${pulados}${problemas}` }
      }
      const faltam = paraEnviar - resumo.enviados - resumo.falharam - p.foraDaFila
      return {
        ok: resumo.falharam === 0 && p.erros.length === 0,
        enviados: resumo.enviados,
        campanhaId: null,
        porque: null,
        mensagem:
          `${resumo.enviados} e-mail(s) enviado(s).` +
          (resumo.falharam ? ` ${resumo.falharam} falharam (veja o motivo na fila).` : '') +
          (faltam > 0 ? ` ${faltam} ficaram na fila e saem na próxima rodada.` : '') +
          pulados +
          problemas,
      }
    } finally {
      await soltarTrava(admin, trava)
    }
  } catch (e) {
    console.error('[email] executar agora', rotinaId, resumoDoErro(e))
    return { ok: false, mensagem: mensagemDoErro(e, 'Não foi possível enviar agora. Os itens ficaram na fila e saem na próxima rodada.') }
  }
}
