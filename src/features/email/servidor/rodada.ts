import 'server-only'

import { urlDoSite } from '@/lib/url'

import type { ClienteAdmin, ResumoRodada } from '../servico'
import { processarCampanhas } from './campanhas'
import { carregarUso } from './conexao'
import { montarContexto, type ConfigEmail } from './credenciais'
import { removerContatos } from './limpeza'
import { mensagemDoErro, resumoDoErro } from './resend'
import { cotaDoContexto, processarFila } from './rotinas'
import { lerConsentimentoDaShopify } from './shopify'
import { pegarTrava, soltarTrava } from './trava'

/**
 * Rodada da rotina de e-mail (cron /api/cron/email, a cada 5 min). Ordem:
 *   1. consentimento da Shopify (incremental, no máximo a cada 30 min) — antes de enviar;
 *   2. rotinas: varredura dos gatilhos (varrer_rotinas_email — nada com a chave geral desligada)
 *      e a fila (itens_fila_email_para_enviar decide e reserva; aqui só se executa);
 *   3. campanhas (Broadcast), inclusive as que as rotinas acabaram de criar;
 *   4. limpeza dos contatos que não podem mais receber.
 * Trava (trava.ts): só uma rodada por vez — nem junto com o "Executar agora". Vale 6 min, a rodada
 * tem orçamento de 4 min (e a rota, maxDuration de 5 min) e a trava é solta no fim.
 */

const ORCAMENTO_MS = 240_000
const CONSENTIMENTO_A_CADA_MS = 30 * 60_000
const PRAZO_CONSENTIMENTO_MS = 45_000

function resumoVazio(): ResumoRodada {
  return {
    ok: true,
    campanhas: { processadas: 0, enviadas: 0, falharam: 0, aguardando: 0 },
    rotinas: { varridos: 0, enviados: 0, pulados: 0, adiados: 0, falharam: 0, viaCampanha: 0 },
    contatosRemovidos: 0,
    consentimentoAtualizado: 0,
    erros: [],
  }
}

export async function processarEmail(admin: ClienteAdmin): Promise<ResumoRodada> {
  const inicio = Date.now()
  const trava = await pegarTrava(admin)
  if (!trava) return { ...resumoVazio(), erros: ['Outra rodada (ou um "Executar agora") ainda está em andamento; esta foi pulada.'] }
  try {
    return await rodar(admin, trava.config, () => Date.now() - inicio > ORCAMENTO_MS)
  } finally {
    await soltarTrava(admin, trava)
  }
}

async function rodar(admin: ClienteAdmin, config: ConfigEmail, semTempo: () => boolean): Promise<ResumoRodada> {
  const resumo = resumoVazio()
  // No log e no resumo vai só a mensagem (mascarada): nada de e-mail de cliente.
  const erro = (onde: string, e: unknown) => {
    console.error(`[email] rodada: ${onde}`, resumoDoErro(e))
    resumo.erros.push(`${onde}: ${mensagemDoErro(e)}`)
  }

  // 1. Consentimento da Shopify.
  const ultimaConferencia = config.shopify_conferido_em ? Date.parse(config.shopify_conferido_em) : 0
  if (Date.now() - ultimaConferencia > CONSENTIMENTO_A_CADA_MS) {
    const leitura = await lerConsentimentoDaShopify(admin, { prazoMs: PRAZO_CONSENTIMENTO_MS })
    if (leitura.ok) resumo.consentimentoAtualizado = leitura.atualizados
    else if (leitura.motivo === 'erro') resumo.erros.push(`Consentimento da Shopify: ${leitura.mensagem}`)
    // Shopify desconectada ou sem read_customers: não é erro do e-mail (aparece na tela).
  }

  // 2a. Varredura dos gatilhos (o banco não põe nada na fila com a chave geral desligada).
  const { data: varridos, error: erroVarrer } = await admin.rpc('varrer_rotinas_email')
  if (erroVarrer) erro('Varredura das rotinas', new Error(erroVarrer.message))
  else resumo.rotinas.varridos = Number(varridos ?? 0)

  // Daqui em diante precisa do Resend.
  let preparo: Awaited<ReturnType<typeof montarContexto>>
  try {
    preparo = await montarContexto(admin, { base: await urlDoSite(), config })
  } catch (e) {
    erro('Preparação', e)
    return { ...resumo, ok: false }
  }
  if (!preparo.ok) {
    resumo.erros.push(preparo.mensagem)
    return { ...resumo, ok: false }
  }
  const ctx = preparo.ctx
  resumo.erros.push(...(await carregarUso(ctx, 'rodada')))

  // 2b. Fila das rotinas.
  try {
    await processarFila(ctx, cotaDoContexto(ctx), semTempo, resumo.rotinas, resumo.erros)
  } catch (e) {
    erro('Fila das rotinas', e)
  }

  // 3. Campanhas.
  if (!semTempo()) {
    try {
      const campanhas = await processarCampanhas(ctx, semTempo)
      resumo.campanhas = {
        processadas: campanhas.processadas,
        enviadas: campanhas.enviadas,
        falharam: campanhas.falharam,
        aguardando: campanhas.aguardando,
      }
      resumo.erros.push(...campanhas.erros)
    } catch (e) {
      erro('Campanhas', e)
    }
  }

  // 4. Limpeza dos contatos no Resend.
  if (!semTempo()) {
    try {
      resumo.contatosRemovidos = await removerContatos(ctx, semTempo, resumo.erros)
    } catch (e) {
      erro('Limpeza de contatos', e)
    }
  }

  resumo.ok = resumo.erros.length === 0
  return resumo
}
