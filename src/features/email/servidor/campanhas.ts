import 'server-only'

import type { Database } from '@/types/database.types'

import type { ClienteAdmin } from '../servico'
import { conferirPrecosParaEnvio } from './loja'
import { paraBroadcast } from '../variaveis'
import type { Contexto } from './credenciais'
import {
  cabemContatos,
  contatoJaExiste,
  dataDoResend,
  mascararEmail,
  mascararEmailsNoTexto,
  avisarQueTravou,
  comPonto,
  nomeDoBroadcast,
  nomeDoSegment,
  rascunhosOrfaos,
  segmentProntoParaEnviar,
  segmentsLivres,
  segmentsOrfaos,
  ehSegmentDoCrm,
  type BroadcastDoResend,
  type ConferenciaDoSegment,
  type SegmentDoResend,
} from './regras'
import { ehErroResend, ErroResend, listarTudo, mensagemDoErro, resumoDoErro } from './resend'

/**
 * Campanhas = Broadcast do Resend para um segment TEMPORÁRIO (o plano grátis tem 3 segments e um
 * é o "General" da conta). Cada rodada leva a campanha um passo adiante, e tudo é retomável:
 *   0. travas do banco logo no começo (campanha_pode_sair_email: ainda "enviando", modo de teste,
 *      chave geral/rotina e o link de descadastro — a regra do banco, {{link_descadastro}} exato
 *      no HTML congelado), antes de gastar segment e contatos;
 *   1. destinatários (preparar_destinatarios_campanha_email: lista congelada + HTML congelado; se o
 *      banco cancelar — teste ligado depois da confirmação — a campanha já vem 'falhou' com o motivo);
 *   2. segment (adota o que já tiver o nome desta campanha; senão cria; sem vaga → espera);
 *   3. contatos no Resend (os pendentes, aos poucos, anotando cada um);
 *   4. tira quem deixou de poder receber (remover_bloqueados_campanha_email) e confere o segment
 *      (põe quem falta, tira quem não está mais na lista). Só segue se os dois terminaram sem falha
 *      (segmentProntoParaEnviar) — senão espera a próxima rodada;
 *   5. cria o Broadcast (send:false), guarda o id NA HORA (zerando as tentativas) e só então manda
 *      enviar — com as travas do banco conferidas logo antes de criar e logo antes de enviar; se não
 *      valem mais, o rascunho é apagado e a campanha vira 'falhou' com o motivo. O gatilho
 *      trava_broadcast_campanha_email também ignora a gravação do id nesse caso;
 *   6. com o Broadcast gravado, quem encerra a campanha é conferirBroadcast (um erro na rodada só é
 *      anotado): sent → enviada (o segment sai 10 min depois); rascunho → passo 4 de novo e /send
 *      (rascunho com mais de 72 h é apagado e a campanha falha); na fila do Resend (queued/sending)
 *      por mais de 72 h → 'falhou' e o segment é apagado.
 * Segments e rascunhos de Broadcast do CRM sem dono (rodada que caiu no meio, campanha apagada) são
 * varridos a cada rodada. A conta é dividida com outra marca: contato que o CRM não criou nunca é
 * alterado (só entra e sai do segment) e segment ou Broadcast fora do padrão "Prometheus · … · <8 hex>"
 * nunca é apagado.
 * Docs: https://resend.com/docs/dashboard/broadcasts/send-broadcast-with-api
 */

type Campanha = Database['public']['Tables']['email_campanhas']['Row']
type Destinatario = { email: string; cliente_id: string | null; primeiro_nome: string | null }
type Saida = 'enviadas' | 'falharam' | 'aguardando'

export type ResumoCampanhas = { processadas: number; enviadas: number; falharam: number; aguardando: number; erros: string[] }

/** Estado dividido entre as campanhas da mesma rodada. */
type Estado = {
  segmentsUsados: number | null
  /** Segments da conta (GET /segments), lidos uma vez por rodada; null = não deu para ler. */
  segments: SegmentDoResend[] | null
  erros: string[]
}

/** Erro definitivo (validação etc.): desiste depois de 5 rodadas. */
const MAX_TENTATIVAS = 5
/** Erro passageiro ou da conexão (Resend fora do ar, 429, chave): desiste depois de ~24 h de rodadas. */
const MAX_TENTATIVAS_PASSAGEIRAS = 288
const ESPERA_APAGAR_SEGMENT_MS = 10 * 60_000
const IDADE_SEGMENT_ORFAO_MS = 15 * 60_000
const IDADE_RASCUNHO_ORFAO_MS = 15 * 60_000
/** Broadcasts lidos na varredura dos rascunhos (os mais recentes; os órfãos são de rodadas recentes). */
const BROADCASTS_NA_VARREDURA = 100
const ESTADOS_EM_ANDAMENTO = new Set(['scheduled', 'queued', 'sending', 'processing'])
/** Broadcast na fila do Resend sem chegar a "sent": desiste depois disso. */
const PRAZO_DO_RESEND_MS = 72 * 3600_000
/** Campanha com produtos da loja: até quando espera a Shopify voltar para conferir os preços. */
const ESPERA_MAXIMA_DA_LOJA_MS = 2 * 3600_000
/** Teto da leitura dos membros de um segment na conferência (o plano grátis guarda até 1.000 contatos). */
const MAXIMO_NA_CONFERENCIA = 20_000
const SEM_CONFERIR = 'Não deu para conferir o envio no Resend por mais de 72 h; confira no painel do Resend.'
const NAO_CONCLUIU = 'O Resend não concluiu o envio em 72 h; confira no painel do Resend.'
const RASCUNHO_NAO_SAIU = 'O envio ficou como rascunho no Resend por 72 h sem sair; o rascunho foi apagado. Confirme a campanha de novo.'
export const AGUARDANDO_SEGMENT = 'Aguardando um segment livre no Resend'

/** Atualiza a campanha só se ela ainda estiver "enviando" (não desfaz um cancelamento). Devolve se mudou. */
async function anotar(admin: ClienteAdmin, id: string, campos: Database['public']['Tables']['email_campanhas']['Update']): Promise<boolean> {
  const { data, error } = await admin.from('email_campanhas').update(campos).eq('id', id).eq('status', 'enviando').select('id')
  if (error) throw new Error(`email_campanhas: ${error.message}`)
  return Boolean(data?.length)
}

async function falhar(admin: ClienteAdmin, c: Pick<Campanha, 'id'>, erro: string): Promise<Saida> {
  await anotar(admin, c.id, { status: 'falhou', erro: erro.slice(0, 500) })
  return 'falharam'
}

/** Travas do banco para a campanha sair agora (campanha_pode_sair_email). Devolve o motivo para NÃO sair, ou null. */
async function motivoParaNaoSair(admin: ClienteAdmin, campanhaId: string): Promise<string | null> {
  const { data, error } = await admin.rpc('campanha_pode_sair_email', { p_campanha_id: campanhaId })
  if (error) throw new Error(`campanha_pode_sair_email: ${error.message}`)
  return data ?? null
}

/**
 * Apaga um rascunho de Broadcast que não vai mais sair (o que já não existe conta como apagado).
 * Erro: vai para o log e para os erros da rodada; devolve false.
 */
async function apagarRascunho(ctx: Contexto, broadcastId: string, erros: string[]): Promise<boolean> {
  try {
    await ctx.resend.delete(`/broadcasts/${encodeURIComponent(broadcastId)}`)
    return true
  } catch (e) {
    if (ehErroResend(e, 'nao_encontrado')) return true
    console.error('[email] apagar rascunho de Broadcast', broadcastId, resumoDoErro(e))
    erros.push(`Não deu para apagar um rascunho de envio no Resend (a rodada tenta de novo): ${mensagemDoErro(e)}`)
    return false
  }
}

/**
 * Confere as travas antes de um passo da campanha (começo, criar, enviar, reenviar o rascunho). Se
 * não valem mais: apaga o rascunho (se houver) e marca 'falhou' com o motivo (só se ainda
 * "enviando"). Devolve a saída nesse caso; null = pode seguir.
 */
async function pararSeNaoPodeSair(ctx: Contexto, c: Pick<Campanha, 'id'>, rascunho: string | null, erros: string[]): Promise<Saida | null> {
  const motivo = await motivoParaNaoSair(ctx.admin, c.id)
  if (!motivo) return null
  if (rascunho) await apagarRascunho(ctx, rascunho, erros)
  const mudou = await anotar(ctx.admin, c.id, { status: 'falhou', erro: motivo.slice(0, 500) })
  return mudou ? 'falharam' : 'aguardando'
}

/** Lê todas as linhas de uma consulta, de página em página, até vir vazio (o PostgREST corta em 1.000). */
async function lerTodas<T>(
  tabela: string,
  pagina: (de: number, ate: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
): Promise<T[]> {
  const todas: T[] = []
  for (;;) {
    const { data, error } = await pagina(todas.length, todas.length + 999)
    if (error) throw new Error(`${tabela}: ${error.message}`)
    if (!data?.length) return todas
    todas.push(...data)
  }
}

// ---------------------------------------------------------------------------------------------
// Segments
// ---------------------------------------------------------------------------------------------

async function apagarSegment(ctx: Contexto, estado: Estado, id: string): Promise<void> {
  try {
    await ctx.resend.delete(`/segments/${encodeURIComponent(id)}`)
  } catch (e) {
    if (!ehErroResend(e, 'nao_encontrado')) throw e
  }
  if (estado.segments) estado.segments = estado.segments.filter((s) => s.id !== id)
  estado.segmentsUsados = Math.max(0, (estado.segmentsUsados ?? 1) - 1)
}

/** Grava o segment na campanha (só se ainda estiver vazio). Devolve o segment que vale. */
async function gravarSegment(ctx: Contexto, c: Campanha, segmentId: string): Promise<string | null> {
  const { data, error } = await ctx.admin
    .from('email_campanhas')
    .update({ resend_segment_id: segmentId, erro: null })
    .eq('id', c.id)
    .is('resend_segment_id', null)
    .select('id')
  if (error) throw new Error(`email_campanhas: ${error.message}`)
  if (data?.length) return segmentId
  const { data: atual, error: erroLer } = await ctx.admin.from('email_campanhas').select('resend_segment_id').eq('id', c.id).maybeSingle()
  if (erroLer) throw new Error(`email_campanhas: ${erroLer.message}`)
  return atual?.resend_segment_id ?? null
}

/**
 * Segment da campanha: adota o que já existir com o nome dela (a rodada anterior caiu depois de
 * criar e antes de anotar); senão cria, se houver vaga. Sem a lista de segments da rodada, espera.
 */
async function segmentDaCampanha(ctx: Contexto, c: Campanha, estado: Estado): Promise<string | null> {
  if (!estado.segments) return null
  const nome = nomeDoSegment(c.nome, c.id)
  const existente = estado.segments.find((s) => s.name === nome)
  if (existente) return gravarSegment(ctx, c, existente.id)

  if (segmentsLivres(ctx.uso, ctx.config.limite_segments, estado.segmentsUsados) <= 0) return null
  let criado: { id?: string }
  try {
    criado = await ctx.resend.post<{ id?: string }>('/segments', { name: nome })
  } catch (e) {
    // Limite de segments do plano: espera uma vaga.
    if (e instanceof ErroResend && (e.tipo === 'validacao' || e.tipo === 'permissao') && /segment|limit|quota|plan/i.test(e.original)) return null
    throw e
  }
  if (!criado.id) throw new ErroResend('O Resend não devolveu o id do segment.', 'fora_do_ar', 200, null, '')
  estado.segments.push({ id: criado.id, name: nome, created_at: new Date().toISOString() })
  estado.segmentsUsados = (estado.segmentsUsados ?? 0) + 1

  const valendo = await gravarSegment(ctx, c, criado.id)
  if (valendo !== criado.id) {
    // Outra rodada gravou primeiro: este segment não é de ninguém — apaga (ou a varredura apaga depois).
    try {
      await apagarSegment(ctx, estado, criado.id)
    } catch (e) {
      console.error('[email] apagar segment repetido', criado.id, resumoDoErro(e))
      estado.erros.push(`Não deu para apagar um segment repetido (a varredura tenta de novo): ${mensagemDoErro(e)}`)
    }
  }
  return valendo
}

/**
 * Campanha encerrada cuja limpeza não deu agora (erro, ou o Broadcast ainda saindo) vai para o fim
 * da fila de limpeza (lida por atualizado_em): não trava a limpeza das outras.
 */
async function adiarLimpeza(ctx: Contexto, campanhaId: string): Promise<void> {
  const { error } = await ctx.admin.from('email_campanhas').update({ atualizado_em: new Date().toISOString() }).eq('id', campanhaId)
  if (error) console.error('[email] adiar a limpeza do segment', campanhaId, mascararEmailsNoTexto(error.message))
}

/**
 * Broadcast de uma campanha que falhou/foi cancelada ainda está saindo no Resend? Só confia em
 * "em andamento" até 72 h (o mesmo prazo de conferirBroadcast). Rascunho que sobrou é apagado.
 */
async function broadcastAindaSaindo(ctx: Contexto, estado: Estado, broadcastId: string, desdeCampanha: string): Promise<boolean> {
  let envio: { status?: string | null; created_at?: string | null }
  try {
    envio = await ctx.resend.get(`/broadcasts/${encodeURIComponent(broadcastId)}`)
  } catch (e) {
    if (ehErroResend(e, 'nao_encontrado')) return false
    throw e
  }
  const status = typeof envio.status === 'string' ? envio.status.toLowerCase() : null
  if (!status) throw new ErroResend('O Resend não informou o estado do envio.', 'fora_do_ar', 200, null, '')
  if (status === 'draft') {
    await apagarRascunho(ctx, broadcastId, estado.erros)
    return false
  }
  if (!ESTADOS_EM_ANDAMENTO.has(status)) return false
  const desde = dataDoResend(envio.created_at) ?? desdeCampanha
  return Date.now() - Date.parse(desde) <= PRAZO_DO_RESEND_MS
}

/**
 * Apaga os segments das campanhas que terminaram: enviada 10 min depois; falhou/cancelada na hora
 * se não houve Broadcast, ou (com Broadcast) 10 min depois e só se o Broadcast não estiver saindo.
 */
async function apagarSegmentsVencidos(ctx: Contexto, estado: Estado, semTempo: () => boolean) {
  const { data, error } = await ctx.admin
    .from('email_campanhas')
    .select('id, status, enviada_em, atualizado_em, iniciada_em, criado_em, resend_segment_id, resend_broadcast_id')
    .not('resend_segment_id', 'is', null)
    .is('segment_apagado_em', null)
    .in('status', ['enviada', 'falhou', 'cancelada'])
    .order('atualizado_em')
    .limit(20)
  if (error) throw new Error(`email_campanhas: ${error.message}`)
  for (const c of data ?? []) {
    if (semTempo()) return
    const desde = c.status === 'enviada' ? (c.enviada_em ?? c.atualizado_em) : c.atualizado_em
    if (c.resend_broadcast_id && Date.now() - Date.parse(desde) < ESPERA_APAGAR_SEGMENT_MS) continue
    try {
      if (c.resend_broadcast_id && c.status !== 'enviada' && (await broadcastAindaSaindo(ctx, estado, c.resend_broadcast_id, c.iniciada_em ?? c.criado_em))) {
        await adiarLimpeza(ctx, c.id)
        continue
      }
      await apagarSegment(ctx, estado, c.resend_segment_id as string)
    } catch (e) {
      console.error('[email] apagar segment da campanha', c.id, resumoDoErro(e))
      estado.erros.push(`Não deu para apagar o segment de uma campanha: ${mensagemDoErro(e)}`)
      await adiarLimpeza(ctx, c.id)
      continue
    }
    const { error: erroAnotar } = await ctx.admin.from('email_campanhas').update({ segment_apagado_em: new Date().toISOString() }).eq('id', c.id)
    if (erroAnotar) throw new Error(`email_campanhas: ${erroAnotar.message}`)
  }
}

/**
 * Lê os segments da conta e apaga os do CRM que ficaram órfãos (nome no padrão do CRM, sem
 * campanha que cuide dele, sem campanha "enviando" com o mesmo prefixo, criados há mais de 15 min).
 */
async function lerEVarrerSegments(ctx: Contexto, estado: Estado, enviando: Campanha[], semTempo: () => boolean) {
  try {
    estado.segments = await listarTudo<SegmentDoResend>(ctx.resend, '/segments', 500)
    estado.segmentsUsados = estado.segments.length
  } catch (e) {
    console.error('[email] listar segments', resumoDoErro(e))
    estado.erros.push(`Não deu para ler os segments do Resend: ${mensagemDoErro(e)}`)
    estado.segments = null
    return
  }
  const doCrm = estado.segments.filter((s) => ehSegmentDoCrm(s.name))
  if (doCrm.length === 0) return
  const { data, error } = await ctx.admin
    .from('email_campanhas')
    .select('resend_segment_id')
    .in('resend_segment_id', doCrm.map((s) => s.id))
    .is('segment_apagado_em', null)
  if (error) throw new Error(`email_campanhas: ${error.message}`)
  const orfaos = segmentsOrfaos(doCrm, {
    ligados: new Set((data ?? []).map((d) => d.resend_segment_id as string)),
    prefixosVivos: new Set(enviando.map((c) => c.id.slice(0, 8))),
    agora: Date.now(),
    idadeMinimaMs: IDADE_SEGMENT_ORFAO_MS,
  })
  for (const s of orfaos) {
    if (semTempo()) return
    try {
      await apagarSegment(ctx, estado, s.id)
    } catch (e) {
      console.error('[email] apagar segment órfão', s.id, resumoDoErro(e))
      estado.erros.push(`Não deu para apagar um segment sem campanha: ${mensagemDoErro(e)}`)
    }
  }
}

/**
 * Rascunhos de Broadcast do CRM sem campanha (a rodada caiu entre criar o rascunho e gravar o id):
 * nome no padrão do CRM, estado "draft", sem campanha ligada e com mais de 15 min → apagados.
 */
async function varrerRascunhosOrfaos(ctx: Contexto, estado: Estado, semTempo: () => boolean) {
  let broadcasts: BroadcastDoResend[]
  try {
    broadcasts = await listarTudo<BroadcastDoResend>(ctx.resend, '/broadcasts', BROADCASTS_NA_VARREDURA)
  } catch (e) {
    console.error('[email] listar Broadcasts', resumoDoErro(e))
    estado.erros.push(`Não deu para ler os envios do Resend: ${mensagemDoErro(e)}`)
    return
  }
  const candidatos = rascunhosOrfaos(broadcasts, { ligados: new Set(), agora: Date.now(), idadeMinimaMs: IDADE_RASCUNHO_ORFAO_MS })
  if (candidatos.length === 0) return
  const { data, error } = await ctx.admin
    .from('email_campanhas')
    .select('resend_broadcast_id')
    .in('resend_broadcast_id', candidatos.map((b) => b.id))
  if (error) throw new Error(`email_campanhas: ${error.message}`)
  const ligados = new Set((data ?? []).map((d) => d.resend_broadcast_id as string))
  for (const b of candidatos) {
    if (ligados.has(b.id)) continue
    if (semTempo()) return
    await apagarRascunho(ctx, b.id, estado.erros)
  }
}

// ---------------------------------------------------------------------------------------------
// Contatos
// ---------------------------------------------------------------------------------------------

/** Adiciona ao segment ignorando "já está lá". */
async function colocarNoSegment(ctx: Contexto, contato: string, segmentId: string) {
  try {
    await ctx.resend.post(`/contacts/${encodeURIComponent(contato)}/segments/${encodeURIComponent(segmentId)}`)
  } catch (e) {
    if (!(e instanceof ErroResend && (e.tipo === 'conflito' || contatoJaExiste(e.status, e.original)))) throw e
  }
}

/** Tira do segment (temporário, do CRM) ignorando "não está lá". O contato em si não muda. */
async function tirarDoSegment(ctx: Contexto, contato: string, segmentId: string) {
  try {
    await ctx.resend.delete(`/contacts/${encodeURIComponent(contato)}/segments/${encodeURIComponent(segmentId)}`)
  } catch (e) {
    if (!ehErroResend(e, 'nao_encontrado')) throw e
  }
}

type Conhecido = { id: string; criadoPeloCrm: boolean }

/**
 * Contato que já existe: põe no segment. O primeiro nome só é atualizado (PATCH) se o contato foi
 * criado pelo CRM — o de outra marca nunca é alterado. NUNCA mexe no "unsubscribed".
 */
async function contatoExistente(ctx: Contexto, idOuEmail: string, nome: string | undefined, segmentId: string, criadoPeloCrm: boolean): Promise<string> {
  const caminho = `/contacts/${encodeURIComponent(idOuEmail)}`
  let id = idOuEmail
  if (criadoPeloCrm && nome) id = (await ctx.resend.patch<{ id?: string }>(caminho, { first_name: nome })).id ?? idOuEmail
  else if (idOuEmail.includes('@')) id = (await ctx.resend.get<{ id?: string }>(caminho)).id ?? idOuEmail
  await colocarNoSegment(ctx, id, segmentId)
  return id
}

/**
 * Cria ou reaproveita o contato no Resend e coloca no segment da campanha. O upsert não é
 * documentado: tenta criar; se já existir (409), só põe no segment — e NÃO conta como criado
 * pelo CRM. O "unsubscribed" não vai nem no create (pode ter se descadastrado antes do webhook).
 */
async function sincronizarContato(ctx: Contexto, segmentId: string, d: Destinatario, conhecido: Conhecido | undefined): Promise<{ id: string; criadoAgora: boolean }> {
  const nome = d.primeiro_nome?.trim() || undefined
  if (conhecido) {
    try {
      return { id: await contatoExistente(ctx, conhecido.id, nome, segmentId, conhecido.criadoPeloCrm), criadoAgora: false }
    } catch (e) {
      if (!ehErroResend(e, 'nao_encontrado')) throw e
      // Apagado no Resend: cria de novo.
    }
  }
  try {
    const criado = await ctx.resend.post<{ id?: string }>('/contacts', {
      email: d.email,
      ...(nome ? { first_name: nome } : {}),
      segments: [{ id: segmentId }],
    })
    if (!criado.id) throw new ErroResend('O Resend não devolveu o id do contato.', 'fora_do_ar', 200, null, '')
    return { id: criado.id, criadoAgora: true }
  } catch (e) {
    if (!(e instanceof ErroResend) || !contatoJaExiste(e.status, e.original)) throw e
    return { id: await contatoExistente(ctx, d.email, nome, segmentId, false), criadoAgora: false }
  }
}

/** Contatos que o CRM já anotou no Resend (pelo e-mail), para não tentar criar de novo. */
async function contatosConhecidos(admin: ClienteAdmin, emails: string[]): Promise<Map<string, Conhecido>> {
  const mapa = new Map<string, Conhecido>()
  for (let i = 0; i < emails.length; i += 200) {
    const { data, error } = await admin
      .from('email_contatos')
      .select('resend_email, resend_contato_id, resend_criado_pelo_crm')
      .in('resend_email', emails.slice(i, i + 200))
      .not('resend_contato_id', 'is', null)
    if (error) throw new Error(`email_contatos: ${error.message}`)
    for (const c of data ?? []) {
      if (!c.resend_email || !c.resend_contato_id) continue
      const atual = mapa.get(c.resend_email)
      // Dois cadastros com o mesmo e-mail: basta um dizer que o CRM criou.
      mapa.set(c.resend_email, { id: c.resend_contato_id, criadoPeloCrm: Boolean(c.resend_criado_pelo_crm) || Boolean(atual?.criadoPeloCrm) })
    }
  }
  return mapa
}

/** Quantos contatos o CRM tem anotados no Resend (a conta pode ter mais: a outra marca). */
async function contatosDoCrmNoResend(admin: ClienteAdmin): Promise<number> {
  const { count, error } = await admin.from('email_contatos').select('cliente_id', { count: 'exact', head: true }).not('resend_contato_id', 'is', null)
  if (error) throw new Error(`email_contatos: ${error.message}`)
  return count ?? 0
}

type Sincronizacao = 'pronto' | 'incompleto' | { semCota: string }

async function sincronizarContatos(ctx: Contexto, c: Campanha, segmentId: string, semTempo: () => boolean): Promise<Sincronizacao> {
  const pendentes = await lerTodas<Destinatario>('email_campanha_destinatarios', (de, ate) =>
    ctx.admin
      .from('email_campanha_destinatarios')
      .select('email, cliente_id, primeiro_nome')
      .eq('campanha_id', c.id)
      .is('sincronizado_em', null)
      .order('email')
      .range(de, ate),
  )
  if (pendentes.length === 0) return 'pronto'

  const conhecidos = await contatosConhecidos(ctx.admin, pendentes.map((d) => d.email))
  const novos = pendentes.filter((d) => !conhecidos.has(d.email)).length
  if (novos > 0) {
    const cota = cabemContatos(ctx.uso, ctx.config.limite_contatos, novos, await contatosDoCrmNoResend(ctx.admin))
    if (!cota.cabe) {
      return {
        semCota: `Passaria do limite de contatos do Resend: a conta tem ${cota.usados ?? '?'} de ${cota.limite} e esta campanha precisa de mais ${novos}. Remova contatos no Resend (a conta é dividida com a outra marca) ou mude de plano.`,
      }
    }
  }

  for (const d of pendentes) {
    if (semTempo()) return 'incompleto'
    let contato: { id: string; criadoAgora: boolean } | null
    try {
      contato = await sincronizarContato(ctx, segmentId, d, conhecidos.get(d.email))
    } catch (e) {
      // E-mail recusado pelo Resend (formato etc.): fica de fora desta campanha. Outro erro de
      // validação (segment, corpo) é geral: sobe e a campanha tenta de novo na próxima rodada.
      if (!(e instanceof ErroResend && e.tipo === 'validacao' && /e-?mail/i.test(e.original))) throw e
      console.error('[email] contato recusado pelo Resend', mascararEmail(d.email), resumoDoErro(e))
      contato = null
    }
    if (contato?.criadoAgora && ctx.uso?.contacts) {
      ctx.uso.contacts = { ...ctx.uso.contacts, used: (ctx.uso.contacts.used ?? 0) + 1 }
    }
    const { error: erroAnotar } = await ctx.admin.rpc('anotar_contato_resend_email', {
      p_campanha_id: c.id,
      p_email: d.email,
      p_cliente_id: (contato ? d.cliente_id : null) as string,
      p_contato_id: (contato?.id ?? null) as string,
      p_criado_pelo_crm: Boolean(contato?.criadoAgora),
    })
    if (erroAnotar) throw new Error(`anotar_contato_resend_email: ${erroAnotar.message}`)
  }
  return 'pronto'
}

/**
 * Antes do Broadcast: quem deixou de poder receber sai da lista congelada e do segment. Devolve se
 * houve falha ao tirar alguém do segment (aí o Broadcast não sai nesta rodada).
 */
async function tirarBloqueados(ctx: Contexto, c: Campanha, segmentId: string, erros: string[]): Promise<boolean> {
  const { data, error } = await ctx.admin.rpc('remover_bloqueados_campanha_email', { p_campanha_id: c.id })
  if (error) throw new Error(`remover_bloqueados_campanha_email: ${error.message}`)
  let falhou = false
  for (const b of data ?? []) {
    try {
      await tirarDoSegment(ctx, b.resend_contato_id || b.email, segmentId)
    } catch (e) {
      // Já saiu da lista congelada: a conferência do segment (nesta e nas próximas rodadas) tira quem sobrou.
      falhou = true
      console.error('[email] tirar bloqueado do segment', mascararEmail(b.email), resumoDoErro(e))
      erros.push(`Não deu para tirar um contato bloqueado do segment (o envio espera a próxima rodada): ${mensagemDoErro(e)}`)
    }
  }
  return falhou
}

/**
 * Antes do Broadcast: o segment tem exatamente a lista? Põe quem faltar e tira quem não está mais
 * nela (bloqueado depois da preparação). Só mexe no segment temporário desta campanha.
 */
async function conferirSegment(ctx: Contexto, c: Campanha, segmentId: string, semTempo: () => boolean): Promise<ConferenciaDoSegment> {
  const lista = await lerTodas<{ email: string; resend_contato_id: string | null }>('email_campanha_destinatarios', (de, ate) =>
    ctx.admin
      .from('email_campanha_destinatarios')
      .select('email, resend_contato_id')
      .eq('campanha_id', c.id)
      .not('resend_contato_id', 'is', null)
      .order('email')
      .range(de, ate),
  )
  if (lista.length === 0) return 'vazio'
  const membros = await listarTudo<{ id: string; email?: string | null }>(ctx.resend, `/segments/${encodeURIComponent(segmentId)}/contacts`, MAXIMO_NA_CONFERENCIA)
  // Chegou ao teto da leitura: pode haver membros não conferidos — não envia com a conferência pela metade.
  if (membros.length >= MAXIMO_NA_CONFERENCIA) return 'incompleto'
  const esperados = new Set(lista.map((d) => d.email))
  for (const m of membros) {
    if (esperados.has((m.email ?? '').toLowerCase())) continue
    if (semTempo()) return 'incompleto'
    await tirarDoSegment(ctx, m.id, segmentId)
  }

  const naLista = new Set(membros.map((m) => (m.email ?? '').toLowerCase()))
  for (const d of lista) {
    if (naLista.has(d.email)) continue
    if (semTempo()) return 'incompleto'
    try {
      await colocarNoSegment(ctx, d.resend_contato_id as string, segmentId)
    } catch (e) {
      if (!ehErroResend(e, 'nao_encontrado')) throw e
    }
  }
  return 'ok'
}

// ---------------------------------------------------------------------------------------------
// Broadcast
// ---------------------------------------------------------------------------------------------

async function criarEEnviarBroadcast(ctx: Contexto, c: Campanha, segmentId: string, html: string, erros: string[]): Promise<Saida> {
  const antes = await pararSeNaoPodeSair(ctx, c, null, erros)
  if (antes) return antes
  const conteudo = paraBroadcast(html, { rodapeEmpresa: ctx.config.rodape_empresa, preview: c.preview_texto })
  const responder = ctx.config.responder_para
  const criado = await ctx.resend.post<{ id?: string }>('/broadcasts', {
    segment_id: segmentId,
    from: ctx.remetente.completo,
    subject: (c.assunto ?? '').trim(),
    ...(responder ? { reply_to: responder } : {}),
    html: conteudo,
    // Padrão do CRM: a varredura acha o rascunho se a rodada cair antes de gravar o id.
    name: nomeDoBroadcast(c.nome, c.id),
    send: false,
  })
  if (!criado.id) throw new ErroResend('O Resend não devolveu o id do envio.', 'fora_do_ar', 200, null, '')

  // Guarda o id ANTES de mandar enviar (e só se ainda não houver outro e a campanha seguir "enviando").
  // As tentativas recomeçam: daqui em diante um erro só é anotado (quem encerra é conferirBroadcast).
  const { data, error } = await ctx.admin
    .from('email_campanhas')
    .update({
      resend_broadcast_id: criado.id,
      tentativas: 0,
      remetente_email: ctx.remetente.endereco,
      remetente_nome: ctx.remetente.nome,
      responder_para: responder,
      erro: null,
    })
    .eq('id', c.id)
    .eq('status', 'enviando')
    .is('resend_broadcast_id', null)
    .select('id')
  if (error || !data?.length) {
    // Não ficou anotado (outra rodada gravou antes, a campanha saiu de "enviando" ou o gatilho
    // trava_broadcast_campanha_email ignorou a gravação porque as travas não valem mais): o
    // rascunho não é de ninguém (nunca é enviado) — apaga.
    await apagarRascunho(ctx, criado.id, erros)
    if (error) throw new Error(`email_campanhas: ${error.message}`)
    return (await pararSeNaoPodeSair(ctx, c, null, erros)) ?? 'aguardando'
  }
  // Última conferência antes de enviar de verdade.
  const naHora = await pararSeNaoPodeSair(ctx, c, criado.id, erros)
  if (naHora) return naHora
  await ctx.resend.post(`/broadcasts/${encodeURIComponent(criado.id)}/send`, {})
  await marcarConferido(ctx, c.id)
  return 'aguardando'
}

/** Anota que o servidor falou com o Resend sobre o Broadcast desta campanha (início do prazo de 72 h). */
async function marcarConferido(ctx: Contexto, campanhaId: string): Promise<void> {
  const { error } = await ctx.admin.from('email_campanhas').update({ broadcast_conferido_em: new Date().toISOString() }).eq('id', campanhaId)
  if (error) console.error('[email] anotar conferência do Broadcast', campanhaId, mascararEmailsNoTexto(error.message))
}

/** Apaga o segment de uma campanha encerrada agora (se falhar, a varredura dos vencidos tenta de novo). */
async function apagarSegmentDaCampanha(ctx: Contexto, estado: Estado, c: Campanha): Promise<void> {
  if (!c.resend_segment_id) return
  try {
    await apagarSegment(ctx, estado, c.resend_segment_id)
    const { error } = await ctx.admin.from('email_campanhas').update({ segment_apagado_em: new Date().toISOString() }).eq('id', c.id)
    if (error) throw new Error(`email_campanhas: ${error.message}`)
  } catch (e) {
    console.error('[email] apagar segment da campanha', c.id, resumoDoErro(e))
    estado.erros.push(`Não deu para apagar o segment de uma campanha (a rodada tenta de novo): ${mensagemDoErro(e)}`)
  }
}

/**
 * Campanha que já tem Broadcast: confere o status no Resend. É aqui (e só aqui) que uma campanha
 * com Broadcast termina: pelo estado do Resend ou pelo prazo de 72 h.
 */
async function conferirBroadcast(ctx: Contexto, c: Campanha, estado: Estado, semTempo: () => boolean): Promise<Saida> {
  const id = c.resend_broadcast_id as string
  let envio: { status?: string | null; sent_at?: string | null; created_at?: string | null }
  try {
    envio = await ctx.resend.get(`/broadcasts/${encodeURIComponent(id)}`)
    await marcarConferido(ctx, c.id)
  } catch (e) {
    if (ehErroResend(e, 'nao_encontrado')) return falhar(ctx.admin, c, 'O envio não existe mais no Resend (foi apagado no painel?).')
    // Mais de 72 h (+1 h de folga) seguidas sem conseguir falar com o Resend sobre este envio (contadas
    // da última conversa que deu certo): encerra em vez de ficar "enviando" para sempre.
    const desde = Date.parse(c.broadcast_conferido_em ?? c.iniciada_em ?? c.criado_em)
    if (Number.isFinite(desde) && Date.now() - desde > PRAZO_DO_RESEND_MS + 3600_000) return falhar(ctx.admin, c, SEM_CONFERIR)
    throw e
  }
  const status = typeof envio.status === 'string' ? envio.status.toLowerCase() : null
  if (status === 'draft') {
    // Criado mas o "enviar" não chegou (queda no meio do caminho, ou o /send falhou). O rascunho pode
    // ter horas: só reenvia com as travas conferidas e o segment conferido AGORA (como antes de criar).
    const desde = dataDoResend(envio.created_at) ?? c.iniciada_em ?? c.criado_em
    if (Date.now() - Date.parse(desde) > PRAZO_DO_RESEND_MS) {
      const apagado = await apagarRascunho(ctx, id, estado.erros)
      if (!(await anotar(ctx.admin, c.id, { status: 'falhou', erro: RASCUNHO_NAO_SAIU }))) return 'aguardando'
      if (apagado) await apagarSegmentDaCampanha(ctx, estado, c)
      return 'falharam'
    }
    const segmentId = c.resend_segment_id
    if (!segmentId) {
      await apagarRascunho(ctx, id, estado.erros)
      return falhar(ctx.admin, c, 'O segment desta campanha sumiu antes do envio. Confirme a campanha de novo.')
    }
    const parou = await pararSeNaoPodeSair(ctx, c, id, estado.erros)
    if (parou) return parou
    const falhouTirar = await tirarBloqueados(ctx, c, segmentId, estado.erros)
    const conferido = await conferirSegment(ctx, c, segmentId, semTempo)
    if (conferido === 'vazio') {
      await apagarRascunho(ctx, id, estado.erros)
      return falhar(ctx.admin, c, 'Ninguém desta campanha pode receber agora (saíram da lista antes do envio).')
    }
    // Alguém bloqueado pode ter ficado no segment (ou a conferência não terminou): não manda o /send agora.
    if (!segmentProntoParaEnviar({ falhouTirarBloqueado: falhouTirar, conferencia: conferido }) || semTempo()) return 'aguardando'
    const naHora = await pararSeNaoPodeSair(ctx, c, id, estado.erros)
    if (naHora) return naHora
    await ctx.resend.post(`/broadcasts/${encodeURIComponent(id)}/send`, {})
    await marcarConferido(ctx, c.id)
    return 'aguardando'
  }
  if (status === 'sent') {
    await anotar(ctx.admin, c.id, { status: 'enviada', enviada_em: dataDoResend(envio.sent_at) ?? new Date().toISOString(), erro: null })
    return 'enviadas'
  }
  if (status === 'canceled' || status === 'cancelled') {
    await anotar(ctx.admin, c.id, { status: 'cancelada', erro: 'O envio foi cancelado no painel do Resend.' })
    return 'falharam'
  }
  if (status && ESTADOS_EM_ANDAMENTO.has(status)) {
    const desde = dataDoResend(envio.created_at) ?? c.iniciada_em ?? c.criado_em
    if (Date.now() - Date.parse(desde) <= PRAZO_DO_RESEND_MS) return 'aguardando'
    if (!(await anotar(ctx.admin, c.id, { status: 'falhou', erro: NAO_CONCLUIU }))) return 'aguardando'
    await apagarSegmentDaCampanha(ctx, estado, c)
    return 'falharam'
  }
  if (!status) throw new ErroResend('O Resend não informou o estado do envio.', 'fora_do_ar', 200, null, '')
  // "failed" ou um estado que o CRM não conhece: não fica presa esperando.
  return falhar(
    ctx.admin,
    c,
    status === 'failed'
      ? 'O Resend não conseguiu enviar esta campanha (estado "failed"). Confira o envio no painel do Resend.'
      : `O Resend devolveu um estado desconhecido para o envio ("${status.slice(0, 40)}"). Confira no painel do Resend.`,
  )
}

// ---------------------------------------------------------------------------------------------
// Uma campanha, um passo
// ---------------------------------------------------------------------------------------------

async function processarCampanha(ctx: Contexto, inicial: Campanha, estado: Estado, semTempo: () => boolean): Promise<Saida> {
  if (inicial.resend_broadcast_id) return conferirBroadcast(ctx, inicial, estado, semTempo)

  // Travas do banco antes de qualquer coisa (inclusive o link de descadastro, pela MESMA regra do
  // banco: {{link_descadastro}} exato no HTML) — nada de segment nem contatos se não vai sair.
  const parouAntes = await pararSeNaoPodeSair(ctx, inicial, null, estado.erros)
  if (parouAntes) return parouAntes

  const { data: preparo, error } = await ctx.admin.rpc('preparar_destinatarios_campanha_email', { p_campanha_id: inicial.id })
  if (error) throw new Error(`preparar_destinatarios_campanha_email: ${error.message}`)
  const preparado = (preparo ?? {}) as { total?: number; cancelada?: boolean }
  // O banco já marcou 'falhou' com o motivo (teste ligado depois da confirmação): não sobrescreve.
  if (preparado.cancelada) return 'falharam'
  const total = Number(preparado.total ?? 0)
  if (!total) {
    return falhar(ctx.admin, inicial, 'Ninguém pode receber esta campanha agora (todos bloqueados ou sem e-mail; no modo de teste, confira os e-mails de teste).')
  }

  const { data: c, error: erroLer } = await ctx.admin.from('email_campanhas').select('*').eq('id', inicial.id).single()
  if (erroLer || !c) throw new Error(`email_campanhas: ${erroLer?.message ?? 'sumiu'}`)
  if (c.status !== 'enviando') return 'aguardando'
  if (c.resend_broadcast_id) return conferirBroadcast(ctx, c, estado, semTempo)

  // Conteúdo conferido antes de gastar segment e contatos (o link de descadastro já foi, pelo banco).
  const html = c.html_snapshot ?? c.html ?? ''
  if (!c.assunto?.trim()) return falhar(ctx.admin, c, 'A campanha está sem assunto.')
  if (!c.modo_teste && !ctx.config.rodape_empresa?.trim()) {
    return falhar(ctx.admin, c, 'Preencha o rodapé com a razão social e o endereço em Configurações › E-mail antes de enviar.')
  }

  // Produtos da loja (campanha da equipe; rotina não confere preço — aviso no formulário): o preço
  // do e-mail ainda é o da loja? Confere a cada rodada até o Broadcast existir, antes de gastar
  // segment e contatos. Mudou → não sai (nada foi enviado). Shopify fora → espera a próxima rodada.
  if (c.origem === 'manual') {
    if (semTempo()) return 'aguardando'
    const loja = await conferirPrecosParaEnvio(ctx.admin, html)
    if (loja.tipo === 'bloqueia') return falhar(ctx.admin, c, loja.mensagem)
    if (loja.tipo === 'falhou') {
      // Shopify fora por muito tempo: não sai horas depois (a oferta pode ter vencido).
      const desde = Date.parse(c.agendada_para ?? c.iniciada_em ?? c.criado_em)
      if (Number.isFinite(desde) && Date.now() - desde > ESPERA_MAXIMA_DA_LOJA_MS) {
        return falhar(
          ctx.admin,
          c,
          `${loja.mensagem} Passaram 2 h da hora marcada sem conseguir conferir os preços: nada foi enviado. Confira a conexão com a Shopify e agende de novo.`,
        )
      }
      if (c.erro !== loja.mensagem) {
        // Travou esperando a Shopify: avisa no sino (uma vez; depois de 2 h a campanha falha e avisa de novo).
        if (await anotar(ctx.admin, c.id, { erro: loja.mensagem.slice(0, 500) })) {
          await avisarCampanhaTravada(ctx.admin, c, loja.mensagem, 'por até 2 h')
        }
      }
      return 'aguardando'
    }
  }

  const segmentId = c.resend_segment_id ?? (await segmentDaCampanha(ctx, c, estado))
  if (!segmentId) {
    if (c.erro !== AGUARDANDO_SEGMENT) await anotar(ctx.admin, c.id, { erro: AGUARDANDO_SEGMENT })
    return 'aguardando'
  }

  const sincronizacao = await sincronizarContatos(ctx, c, segmentId, semTempo)
  if (typeof sincronizacao === 'object') return falhar(ctx.admin, c, sincronizacao.semCota)
  if (sincronizacao === 'incompleto' || semTempo()) return 'aguardando'

  const falhouTirar = await tirarBloqueados(ctx, c, segmentId, estado.erros)
  const conferido = await conferirSegment(ctx, c, segmentId, semTempo)
  if (conferido === 'vazio') return falhar(ctx.admin, c, 'Ninguém desta campanha pode receber agora (saíram da lista depois da preparação ou o Resend recusou os e-mails).')
  if (!segmentProntoParaEnviar({ falhouTirarBloqueado: falhouTirar, conferencia: conferido }) || semTempo()) return 'aguardando'

  return criarEEnviarBroadcast(ctx, c, segmentId, html, estado.erros)
}

/**
 * Sino: a campanha ainda não saiu e o CRM vai tentar de novo (avisa os administradores e quem
 * criou). Falha no aviso não atrapalha o envio (fica só no log). Ao desistir, o gatilho do banco
 * avisa de novo ("não saiu").
 */
async function avisarCampanhaTravada(admin: ClienteAdmin, c: Campanha, motivo: string, prazo: string): Promise<void> {
  try {
    // Uma vez por tentativa de envio: já avisou desde que ela começou a sair? (não depende do contador)
    const { count, error: erroJa } = await admin
      .from('notificacoes')
      .select('id', { count: 'exact', head: true })
      .eq('email_campanha_id', c.id)
      .eq('tipo', 'email_campanha_falhou')
      .gte('criado_em', c.iniciada_em ?? c.criado_em)
    if (erroJa) throw new Error(`notificacoes: ${erroJa.message}`)
    if ((count ?? 0) > 0) return
    const criador = c.criado_por && /^[0-9a-f-]{36}$/i.test(c.criado_por) ? c.criado_por : null
    let consulta = admin.from('perfis').select('id').eq('ativo', true)
    consulta = criador ? consulta.or(`papel.eq.admin,id.eq.${criador}`) : consulta.eq('papel', 'admin')
    const { data: perfis, error } = await consulta
    if (error) throw new Error(`perfis: ${error.message}`)
    if (!perfis?.length) return
    const { error: erroAviso } = await admin.from('notificacoes').insert(
      perfis.map((p) => ({
        perfil_id: p.id,
        tipo: 'email_campanha_falhou',
        email_campanha_id: c.id,
        titulo: `Campanha de e-mail travada · ${c.nome}`.slice(0, 200),
        texto: `${comPonto(motivo.slice(0, 200))} O CRM tenta de novo a cada 5 minutos (${prazo}); nada foi enviado ainda.`.slice(0, 300),
      })),
    )
    if (erroAviso) throw new Error(`notificacoes: ${erroAviso.message}`)
  } catch (erro) {
    console.error('[email] aviso de campanha travada', c.id, resumoDoErro(erro))
  }
}

/**
 * Erro numa campanha: toda falha conta tentativa. Sem Broadcast: erro definitivo desiste em 5
 * rodadas; passageiro ou da conexão (Resend fora do ar, 429, chave/domínio) em ~24 h — a campanha
 * não fica presa para sempre. Com Broadcast gravado (inclusive nesta rodada, se o /send falhou), o
 * erro só é anotado: o Broadcast pode estar saindo, e quem encerra é conferirBroadcast.
 */
async function registrarFalha(ctx: Contexto, c: Campanha, e: unknown, erros: string[]): Promise<Saida> {
  const mensagem = mensagemDoErro(e).slice(0, 500)
  try {
    // O estado de agora (o `c` da lista pode não ter o Broadcast gravado nesta rodada).
    const { data: atual, error } = await ctx.admin.from('email_campanhas').select('resend_broadcast_id, tentativas').eq('id', c.id).maybeSingle()
    if (error) throw new Error(`email_campanhas: ${error.message}`)
    if (!atual) return 'aguardando'
    const tentativas = (atual.tentativas ?? 0) + 1
    const passageiro = ehErroResend(e, 'chave', 'permissao', 'dominio', 'limite', 'fora_do_ar', 'cota_diaria', 'cota_mensal')
    const desistir =
      !atual.resend_broadcast_id && (ehErroResend(e, 'contatos') || tentativas >= (passageiro ? MAX_TENTATIVAS_PASSAGEIRAS : MAX_TENTATIVAS))
    if (!desistir) {
      const anotou = await anotar(ctx.admin, c.id, { erro: mensagem, tentativas })
      // Ainda não saiu e vai tentar de novo: avisa no sino (uma vez) para dar tempo de agir. Falha que
      // não vem do Resend (rede, banco) conta como instabilidade: só avisa se durar.
      const instabilidade = !(e instanceof ErroResend) || ehErroResend(e, 'fora_do_ar', 'limite')
      if (anotou && !atual.resend_broadcast_id && avisarQueTravou(tentativas, instabilidade)) {
        await avisarCampanhaTravada(ctx.admin, c, mensagem, passageiro ? 'por até 24 h' : `até ${MAX_TENTATIVAS} vezes`)
      }
      return 'aguardando'
    }
    const erro = ehErroResend(e, 'contatos') ? mensagem : `${mensagem} (desistiu depois de ${tentativas} tentativas)`.slice(0, 500)
    // Só desiste se o Broadcast continuar sem existir (e a campanha seguir "enviando").
    const { data: mudou, error: erroDesistir } = await ctx.admin
      .from('email_campanhas')
      .update({ status: 'falhou', erro, tentativas })
      .eq('id', c.id)
      .eq('status', 'enviando')
      .is('resend_broadcast_id', null)
      .select('id')
    if (erroDesistir) throw new Error(`email_campanhas: ${erroDesistir.message}`)
    return mudou?.length ? 'falharam' : 'aguardando'
  } catch (erroAnotar) {
    console.error('[email] anotar falha da campanha', c.id, resumoDoErro(erroAnotar))
    erros.push(`Não deu para anotar a falha da campanha "${c.nome}": ${mensagemDoErro(erroAnotar)}`)
    return 'aguardando'
  }
}

/**
 * Passo das campanhas na rodada: campanhas a processar (o banco já derruba as que não podem mais
 * sair), segments vencidos e órfãos, depois cada campanha "enviando".
 */
export async function processarCampanhas(ctx: Contexto, semTempo: () => boolean): Promise<ResumoCampanhas> {
  const resumo: ResumoCampanhas = { processadas: 0, enviadas: 0, falharam: 0, aguardando: 0, erros: [] }
  const estado: Estado = {
    segmentsUsados: typeof ctx.uso?.segments?.used === 'number' ? ctx.uso.segments.used : null,
    segments: null,
    erros: resumo.erros,
  }

  const { data: campanhas, error } = await ctx.admin.rpc('campanhas_email_para_processar')
  if (error) throw new Error(`campanhas_email_para_processar: ${error.message}`)
  const lista = (campanhas ?? []) as Campanha[]

  try {
    await apagarSegmentsVencidos(ctx, estado, semTempo)
  } catch (e) {
    console.error('[email] segments vencidos', resumoDoErro(e))
    resumo.erros.push(`Segments das campanhas encerradas: ${mensagemDoErro(e)}`)
  }
  if (!semTempo()) {
    try {
      await lerEVarrerSegments(ctx, estado, lista, semTempo)
    } catch (e) {
      console.error('[email] varredura de segments', resumoDoErro(e))
      resumo.erros.push(`Varredura dos segments: ${mensagemDoErro(e)}`)
    }
  }
  if (!semTempo()) {
    try {
      await varrerRascunhosOrfaos(ctx, estado, semTempo)
    } catch (e) {
      console.error('[email] varredura de rascunhos', resumoDoErro(e))
      resumo.erros.push(`Varredura dos rascunhos de envio: ${mensagemDoErro(e)}`)
    }
  }

  for (const c of lista) {
    if (semTempo()) {
      resumo.aguardando++
      continue
    }
    resumo.processadas++
    let saida: Saida
    try {
      saida = await processarCampanha(ctx, c, estado, semTempo)
    } catch (e) {
      console.error('[email] campanha', c.id, resumoDoErro(e))
      saida = await registrarFalha(ctx, c, e, resumo.erros)
      resumo.erros.push(`Campanha "${c.nome}": ${mensagemDoErro(e)}`)
      // Chave/permissão/domínio valem para todas: não adianta tentar as outras agora.
      if (ehErroResend(e, 'chave', 'permissao', 'dominio')) {
        resumo[saida]++
        break
      }
    }
    resumo[saida]++
  }
  return resumo
}
