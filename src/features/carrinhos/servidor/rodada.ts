import 'server-only'

import { agendarProcessamentoDeEventos } from '@/features/integracoes/eventos'
import type { CanalDoCarrinho } from '../regras'
import { baseParaCliente, SEM_ENDERECO_PUBLICO } from './base'
import { concluirEnvio, executarReserva, guardarEmailsQueFaltam, prepararEmail, type EmailDaRodada, type Reserva } from './envio'
import { lerShopify, type ClienteAdmin } from './shopify'

/**
 * Rodada do carrinho abandonado (cron /api/cron/carrinhos, a cada 5 min). Ordem:
 *   1. conferência na Shopify: carrinhos e pedidos alterados desde a última leitura (quem comprou
 *      sai da régua ANTES de qualquer envio);
 *   2. aviso às integrações (evento carrinho.abandonado) dos carrinhos parados há 30 min;
 *   3. a régua: o banco fecha o que venceu, decide o que sai agora e reserva cada envio
 *      (reservar_envios_carrinho — nada sai com a chave geral desligada); aqui só se executa.
 * Trava: só uma rodada por vez (carrinho_config.rodada_trava_ate, 6 min; a rodada tem 4 min).
 */

const ORCAMENTO_MS = 240_000
const TRAVA_MS = 6 * 60_000
const PRAZO_LEITURA_MS = 90_000
/** Reservas por vez: poucas, para a rodada nunca ficar com envio reservado e sem tempo de fazer. */
const POR_VEZ = 5
/** Sem conferência da Shopify há mais que isto, a régua para (pode ter compra que o CRM não viu). */
const CONFERENCIA_VALE_MS = 20 * 60_000
/** Carrinho parado há este tanto é "abandonado" para as integrações (n8n). */
export const MINUTOS_PARA_ABANDONO = 30

export type ResumoDaRodada = {
  ok: boolean
  pulada?: boolean
  leitura: { carrinhos: number; novos: number; pedidos: number; recuperados: number } | null
  avisados: number
  envios: { enviados: number; aguardando: number; pulados: number; falharam: number }
  erros: string[]
}

const vazio = (): ResumoDaRodada => ({ ok: true, leitura: null, avisados: 0, envios: { enviados: 0, aguardando: 0, pulados: 0, falharam: 0 }, erros: [] })

async function pegarTrava(admin: ClienteAdmin): Promise<string | null> {
  const agora = Date.now()
  const ate = new Date(agora + TRAVA_MS).toISOString()
  const { data, error } = await admin
    .from('carrinho_config')
    .update({ rodada_trava_ate: ate })
    .eq('id', 1)
    .or(`rodada_trava_ate.is.null,rodada_trava_ate.lt."${new Date(agora).toISOString()}"`)
    .select('id')
    .maybeSingle()
  if (error) throw new Error(`carrinho_config (trava): ${error.message}`)
  return data ? ate : null
}

async function soltarTrava(admin: ClienteAdmin, ate: string): Promise<void> {
  const terminou = new Date().toISOString()
  const { data, error } = await admin.from('carrinho_config').update({ rodada_trava_ate: null, rodada_em: terminou }).eq('id', 1).eq('rodada_trava_ate', ate).select('id')
  if (error) {
    console.error('[carrinhos] soltar a trava da rodada', error.message)
    return
  }
  // A trava venceu e outra rodada pegou: não mexe nela, só anota que esta terminou.
  if (!data?.length) await admin.from('carrinho_config').update({ rodada_em: terminou }).eq('id', 1)
}

/** Executa as reservas que o banco liberou agora. `semTempo` é conferido antes de cada envio. */
export async function enviarReservas(admin: ClienteAdmin, base: string, semTempo: () => boolean, resumo: ResumoDaRodada): Promise<void> {
  let email: EmailDaRodada | null = null
  const obterEmail = async () => (email ??= await prepararEmail(admin, base))

  for (let volta = 0; volta < 20 && !semTempo(); volta++) {
    const { data, error } = await admin.rpc('reservar_envios_carrinho', { p_limite: POR_VEZ })
    if (error) {
      resumo.erros.push(`Régua: ${error.message}`.slice(0, 300))
      return
    }
    const reservas = (data ?? []) as Array<{ envio_id: string; do_carrinho: string; da_rotina: string | null; por_canal: CanalDoCarrinho; para: string; codigo_link: string; em_teste: boolean }>
    if (reservas.length === 0) return
    for (const [i, r] of reservas.entries()) {
      if (semTempo()) {
        // Reservado e não tentado: devolve à fila (nada saiu), em vez de deixar virar falha.
        for (const resto of reservas.slice(i)) {
          await concluirEnvio(admin, resto.envio_id, { status: 'aguardando', motivo: 'A rodada terminou antes deste envio.', tentar_em_minutos: 1 })
        }
        resumo.envios.aguardando += reservas.length - i
        return
      }
      const reserva: Reserva = { envioId: r.envio_id, carrinhoId: r.do_carrinho, rotinaId: r.da_rotina, canal: r.por_canal, destino: r.para, codigo: r.codigo_link, teste: r.em_teste }
      const resultado = await executarReserva(admin, obterEmail, base, reserva)
      if (resultado.status === 'enviado') resumo.envios.enviados++
      else if (resultado.status === 'aguardando') resumo.envios.aguardando++
      else if (resultado.status === 'pulado') resumo.envios.pulados++
      else resumo.envios.falharam++
    }
    if (reservas.length < POR_VEZ) return
  }
}

export async function processarCarrinhos(admin: ClienteAdmin): Promise<ResumoDaRodada> {
  const inicio = Date.now()
  const semTempo = () => Date.now() - inicio > ORCAMENTO_MS
  const trava = await pegarTrava(admin)
  if (!trava) return { ...vazio(), pulada: true, erros: ['Outra rodada ainda está em andamento; esta foi pulada.'] }

  const resumo = vazio()
  try {
    // 1. Conferência na Shopify.
    const leitura = await lerShopify(admin, { prazoMs: PRAZO_LEITURA_MS })
    if (leitura.ok) resumo.leitura = { carrinhos: leitura.carrinhos, novos: leitura.novos, pedidos: leitura.pedidos, recuperados: leitura.recuperados }
    else if (leitura.motivo === 'erro') resumo.erros.push(`Shopify: ${leitura.mensagem}`)
    // Shopify desconectada ou sem permissão: aparece na tela; os avisos em tempo real seguem valendo.

    // 2. Integrações.
    const { data: avisados, error: erroAviso } = await admin.rpc('avisar_carrinhos_abandonados', { p_minutos: MINUTOS_PARA_ABANDONO })
    if (erroAviso) resumo.erros.push(`Aviso às integrações: ${erroAviso.message}`.slice(0, 300))
    else {
      resumo.avisados = Number(avisados ?? 0)
      if (resumo.avisados > 0) agendarProcessamentoDeEventos()
    }

    // 3. A régua — só com a conferência de pedidos em dia (quem comprou precisa ter saído da
    //    régua) e com um endereço que o cliente consiga abrir.
    const { data: config } = await admin.from('carrinho_config').select('conferido_em, automacoes_ligadas').eq('id', 1).maybeSingle()
    const conferidoHa = config?.conferido_em ? Date.now() - Date.parse(config.conferido_em) : Infinity
    const base = await baseParaCliente()
    // Abandonado (10 min parado) e perdido (passou da validade), sempre — mesmo com a régua parada.
    const { error: erroSituacao } = await admin.rpc('atualizar_situacao_carrinhos')
    if (erroSituacao) resumo.erros.push(`Situação dos carrinhos: ${erroSituacao.message}`.slice(0, 300))
    if (!config?.automacoes_ligadas) {
      // Desligada: nada é reservado.
    } else if (conferidoHa > CONFERENCIA_VALE_MS) {
      resumo.erros.push('Régua parada: a conferência dos pedidos na Shopify não roda há mais de 20 minutos (sem ela, um cliente que já comprou poderia receber lembrete).')
    } else if (!base) {
      resumo.erros.push(`Régua parada: ${SEM_ENDERECO_PUBLICO}`)
    } else if (!semTempo()) {
      await enviarReservas(admin, base, semTempo, resumo)
    }

    // 4. Aba E-mails: guarda o conteúdo dos e-mails que saíram sem ele (busca no Resend, poucos por vez).
    if (!semTempo()) {
      await guardarEmailsQueFaltam(admin).catch((e) => console.error('[carrinhos] guardar e-mails que faltam', e instanceof Error ? e.message : e))
    }
  } catch (e) {
    console.error('[carrinhos] rodada', e instanceof Error ? e.message : e)
    resumo.erros.push((e instanceof Error ? e.message : 'erro inesperado').slice(0, 300))
  } finally {
    await soltarTrava(admin, trava)
  }
  resumo.ok = resumo.erros.length === 0
  return resumo
}
