'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'

import { errosDeValidacao, falha, sucesso, traduzirErro, type EstadoAcao } from '@/lib/acoes'
import { exigirAdmin, exigirEquipe } from '@/lib/auth'
import { hojeISO, inicioDoDia, somarDias } from '@/lib/datas'
import { createAdminClient } from '@/lib/supabase/admin'
import { urlDoSite } from '@/lib/url'
import { checkbox, dataOpcional, dinheiroOpcional, formParaObjeto, texto, textoOpcional, uuid } from '@/lib/validacao'
import { normalizarWhatsapp } from '@/lib/whatsapp'

import { enviarAvisoDeTeste } from './avisos'
import { brl, TOLERANCIA_PADRAO_DO_AVISO } from './calculo'
import { sincronizarCasos } from './casos-sincronizacao'
import { atualizarCatalogoDeCustos } from './custos'
import { conferirVenda, montarContexto, refazerContas, sincronizarConferencia } from './sincronizacao'

/** Ao mudar imposto ou custo extra, a conta das vendas dos últimos dias é refeita. */
const DIAS_REFEITOS = 90
const SEM_MERCADO_LIVRE = 'O Mercado Livre não está conectado. Conecte em Configurações › Mercado Livre.'

const mensagemDe = (erro: unknown) => (erro instanceof Error ? erro.message : 'Erro inesperado.')
const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`

function atualizarTelas() {
  revalidatePath('/mercado-livre', 'layout')
}

/** Roda a conferência agora (até ~45 s): vendas novas, um pedaço do histórico e reconferências. */
export async function sincronizarAgora(): Promise<EstadoAcao> {
  await exigirEquipe()
  try {
    const r = await sincronizarConferencia(createAdminClient(), await urlDoSite(), 45_000)
    atualizarTelas()
    if (r.ocupado) return sucesso('A conferência já está rodando agora. Atualize a página em um minuto.')
    if (!r.conectado) return falha(SEM_MERCADO_LIVRE)
    if (!r.ok) return falha(`A conferência parou no meio: ${r.mensagem ?? 'erro'}. Ela continua sozinha na próxima rodada.`)
    const lidas = r.conferidas + r.historico + r.reconferidas
    const partes = [
      lidas ? `${plural(lidas, 'venda conferida', 'vendas conferidas')}` : 'Nenhuma venda nova',
      r.avisos ? `${plural(r.avisos, 'aviso de prejuízo enviado', 'avisos de prejuízo enviados')}` : null,
      r.erros ? `${plural(r.erros, 'venda não pôde ser lida', 'vendas não puderam ser lidas')} (tenta de novo sozinha)` : null,
      r.historicoConcluido ? null : 'o histórico continua sendo importado aos poucos',
    ].filter(Boolean)
    return sucesso(`${partes.join(' · ')}.`)
  } catch (erro) {
    return falha(mensagemDe(erro))
  }
}

/** Relê o custo de todos os produtos na Olist e refaz a conta das vendas que estavam sem custo. */
export async function atualizarCustosAgora(): Promise<EstadoAcao> {
  await exigirEquipe()
  const admin = createAdminClient()
  try {
    const { produtos } = await atualizarCatalogoDeCustos(admin)
    const ctx = await montarContexto(admin, await urlDoSite())
    const refeitas = ctx ? await refazerContas(ctx, { semCusto: true }) : null
    atualizarTelas()
    return sucesso(
      `Custos relidos da Olist (${plural(produtos, 'produto', 'produtos')}).` +
        (refeitas?.mudaram ? ` ${plural(refeitas.mudaram, 'venda ganhou a conta', 'vendas ganharam a conta')}.` : ''),
    )
  } catch (erro) {
    atualizarTelas()
    return falha(`Não foi possível ler os custos na Olist: ${mensagemDe(erro)}`)
  }
}

async function contextoDaVenda(id: number) {
  const admin = createAdminClient()
  const ctx = await montarContexto(admin, await urlDoSite())
  if (!ctx) return { erro: SEM_MERCADO_LIVRE } as const
  const { data: venda } = await admin.from('ml_vendas').select('id, pack_id, pedidos').eq('id', id).maybeSingle()
  if (!venda) return { erro: 'Venda não encontrada.' } as const
  return { ctx, ref: { id: venda.id, carrinho: venda.pack_id !== null, pedidos: venda.pedidos } } as const
}

/** Relê esta venda no Mercado Livre agora (mantém o custo congelado). */
export async function reconferirVenda(id: number): Promise<EstadoAcao> {
  await exigirEquipe()
  try {
    const c = await contextoDaVenda(id)
    if ('erro' in c) return falha(c.erro ?? 'Erro.')
    const r = await conferirVenda(c.ctx, c.ref)
    atualizarTelas()
    if (!r) return falha('O Mercado Livre não devolveu esta venda.')
    return sucesso(`Venda relida no Mercado Livre: paga ${brl(r.venda.liquido)}${r.venda.valores_finais ? ' (valor final)' : ' (previsto)'}.`)
  } catch (erro) {
    return falha(mensagemDe(erro))
  }
}

/** Troca o custo congelado desta venda pelo custo de hoje na Olist (relê a Olist antes). */
export async function recalcularCustoDaVenda(id: number): Promise<EstadoAcao> {
  await exigirEquipe()
  try {
    await atualizarCatalogoDeCustos(createAdminClient())
    const c = await contextoDaVenda(id)
    if ('erro' in c) return falha(c.erro ?? 'Erro.')
    const r = await conferirVenda(c.ctx, c.ref, [], { relerCusto: true })
    atualizarTelas()
    if (!r) return falha('O Mercado Livre não devolveu esta venda.')
    return sucesso(
      r.venda.resultado === null ? 'Custo relido da Olist, mas ainda falta o custo de algum produto.' : `Custo de hoje aplicado: resultado ${brl(r.venda.resultado)}.`,
    )
  } catch (erro) {
    return falha(mensagemDe(erro))
  }
}

const percentual = z.preprocess(
  (v) => (typeof v === 'string' && v.trim() ? Number(v.replace('%', '').replace(',', '.').trim()) : 0),
  z.number({ error: 'Informe um percentual, por exemplo 6 ou 4,5.' }).min(0, 'O percentual não pode ser negativo.').max(100, 'O percentual vai até 100.'),
)

const esquemaParametros = z.object({
  imposto_percentual: percentual.transform((v) => Math.round(v * 100) / 100),
  custo_extra_venda: dinheiroOpcional,
  custo_flex: dinheiroOpcional,
})

/** Imposto, custo extra por venda e custo do Flex. Refaz a conta das vendas dos últimos 90 dias. */
export async function salvarParametros(_: EstadoAcao, formData: FormData): Promise<EstadoAcao> {
  const { supabase } = await exigirAdmin()
  const dados = esquemaParametros.safeParse(formParaObjeto(formData))
  if (!dados.success) return errosDeValidacao(dados.error)
  const { error } = await supabase.from('ml_conferencia').update(dados.data).eq('id', 1)
  if (error) return falha(traduzirErro(error))

  let refeitas = ''
  try {
    const ctx = await montarContexto(createAdminClient(), await urlDoSite())
    if (ctx) {
      const r = await refazerContas(ctx, { desde: inicioDoDia(somarDias(hojeISO(), -DIAS_REFEITOS)) })
      refeitas = ` A conta de ${plural(r.vendas, 'venda', 'vendas')} dos últimos ${DIAS_REFEITOS} dias foi refeita.`
    }
  } catch (erro) {
    refeitas = ` As vendas antigas não foram refeitas agora (${mensagemDe(erro)}).`
  }
  atualizarTelas()
  return sucesso(`Parâmetros salvos.${refeitas}`)
}

const esquemaAvisos = z.object({
  aviso_ativo: checkbox,
  numeros: z.array(z.string()).max(5),
  aviso_tolerancia: dinheiroOpcional.refine((v) => v <= 100_000, 'Valor alto demais.'),
})

/** Liga/desliga os avisos de prejuízo, define os números que recebem (até 5) e a tolerância. */
export async function salvarAvisos(_: EstadoAcao, formData: FormData): Promise<EstadoAcao> {
  const { supabase } = await exigirAdmin()
  const dados = esquemaAvisos.safeParse(formParaObjeto(formData, ['numeros']))
  if (!dados.success) return errosDeValidacao(dados.error)

  const numeros: string[] = []
  for (const digitado of dados.data.numeros.map((n) => n.trim()).filter(Boolean)) {
    const numero = normalizarWhatsapp(digitado)
    if (!numero || !/^\d{12,15}$/.test(numero)) return { ok: false, mensagem: `Confira o número "${digitado}": use DDD + celular.`, erros: { numeros: ['Número inválido.'] } }
    if (!numeros.includes(numero)) numeros.push(numero)
  }
  if (dados.data.aviso_ativo && numeros.length === 0) return falha('Informe pelo menos um número para receber os avisos (ou desligue os avisos).')

  const avisos = { aviso_ativo: dados.data.aviso_ativo, aviso_numeros: numeros }
  let tolerancia = dados.data.aviso_tolerancia
  let { error } = await supabase.from('ml_conferencia').update({ ...avisos, aviso_tolerancia: tolerancia }).eq('id', 1)
  // Banco ainda sem a coluna da tolerância (migration 20261129230000 por aplicar): salva o resto
  // e a tolerância continua no padrão.
  const semColuna = Boolean(error) && (error?.code === 'PGRST204' || error?.code === '42703' || /aviso_tolerancia/.test(error?.message ?? ''))
  if (semColuna) {
    tolerancia = TOLERANCIA_PADRAO_DO_AVISO
    ;({ error } = await supabase.from('ml_conferencia').update(avisos).eq('id', 1))
  }
  if (error) return falha(traduzirErro(error))
  atualizarTelas()
  if (!dados.data.aviso_ativo) return sucesso('Avisos de prejuízo desligados.')
  return sucesso(
    `Avisos ligados para ${plural(numeros.length, 'número', 'números')}, ` +
      (tolerancia > 0 ? `quando o prejuízo passar de ${brl(tolerancia)}.` : 'para qualquer centavo de prejuízo.') +
      (semColuna ? ` Para mudar esse valor falta a atualização do banco (migration 20261129230000).` : ''),
  )
}

/** Manda uma mensagem de exemplo, marcada como TESTE, para os números dos avisos. */
export async function testarAvisoDePrejuizo(): Promise<EstadoAcao> {
  const { perfil } = await exigirEquipe()
  try {
    const { enviados, falhas } = await enviarAvisoDeTeste(createAdminClient(), perfil.id, await urlDoSite())
    atualizarTelas()
    if (enviados.length === 0 && falhas.length === 0) return falha('Nenhum número cadastrado para receber os avisos.')
    if (falhas.length === 0) return sucesso(`Mensagem de teste enviada para ${plural(enviados.length, 'número', 'números')}.`)
    const detalhe = falhas.map((f) => `${f.numero}: ${f.erro}`).join(' · ')
    return falha(enviados.length ? `Chegou em ${plural(enviados.length, 'número', 'números')}, mas falhou em: ${detalhe}` : `O teste não saiu — ${detalhe}`)
  } catch (erro) {
    return falha(mensagemDe(erro))
  }
}

// ---------------------------------------------------------------------------------------------
// Devoluções e estornos

/** Lê agora as reclamações e os envios não entregues (até ~40 s) e reconfere os casos com pendência. */
export async function sincronizarCasosAgora(): Promise<EstadoAcao> {
  await exigirEquipe()
  try {
    const r = await sincronizarCasos(createAdminClient(), await urlDoSite(), 60_000)
    atualizarTelas()
    if (!r.conectado) return falha(SEM_MERCADO_LIVRE)
    if (!r.ok) return falha(`A leitura parou no meio: ${r.mensagem ?? 'erro'}. Ela continua sozinha na próxima rodada.`)
    return sucesso(
      [
        r.lidos ? `${plural(r.lidos, 'caso lido', 'casos lidos')} no Mercado Livre` : 'Nenhum caso novo ou mexido',
        r.erros ? `${plural(r.erros, 'caso não pôde ser lido', 'casos não puderam ser lidos')} (tenta de novo sozinho)` : null,
        r.historico ? 'o histórico dos últimos meses entra aos poucos' : null,
      ]
        .filter(Boolean)
        .join(' · ') + '.',
    )
  } catch (erro) {
    return falha(mensagemDe(erro))
  }
}

/** Alguém da equipe conferiu o caso (o produto chegou, o crédito caiu...): sai da lista "para acompanhar". */
export async function conferirCaso(id: string, _: EstadoAcao, formData: FormData): Promise<EstadoAcao> {
  const { supabase } = await exigirEquipe()
  if (!uuid.safeParse(id).success) return falha('Caso inválido.')
  const nota = String(formData.get('nota') ?? '').trim().slice(0, 2000)
  const { error } = await supabase.rpc('conferir_caso_ml', { p_id: id, p_nota: nota || null })
  if (error) return falha(traduzirErro(error))
  atualizarTelas()
  return sucesso('Caso marcado como conferido.')
}

/** Devolve o caso para a lista "para acompanhar". */
export async function reabrirCaso(id: string): Promise<EstadoAcao> {
  const { supabase } = await exigirEquipe()
  if (!uuid.safeParse(id).success) return falha('Caso inválido.')
  const { error } = await supabase.rpc('reabrir_caso_ml', { p_id: id })
  if (error) return falha(traduzirErro(error))
  atualizarTelas()
  return sucesso('Caso de volta na lista para acompanhar.')
}

const esquemaCasoManual = z.object({
  tipo: z.enum(['avaria', 'extravio', 'roubo', 'devolucao', 'mediacao', 'cancelamento', 'retorno', 'outro'], { error: 'Escolha o tipo.' }),
  produtos: texto('Diga qual é o produto ou o assunto.').max(300, 'Use até 300 letras.'),
  valor: dinheiroOpcional,
  venda: z.preprocess((v) => String(v ?? '').replace(/\D/g, ''), z.string().regex(/^(\d{6,19})?$/, 'Confira o número da venda.')),
  prazo: dataOpcional,
  motivo: textoOpcional.refine((v) => !v || v.length <= 1500, 'Use até 1.500 letras.'),
})

/**
 * Anota à mão uma promessa do Mercado Livre que a API não mostra (combinada no atendimento,
 * perda no centro do Full...). Fica na lista até alguém conferir que o dinheiro caiu.
 */
export async function anotarCaso(_: EstadoAcao, formData: FormData): Promise<EstadoAcao> {
  const { perfil } = await exigirEquipe()
  const dados = esquemaCasoManual.safeParse(formParaObjeto(formData))
  if (!dados.success) return errosDeValidacao(dados.error)
  const d = dados.data
  const { error } = await createAdminClient()
    .from('ml_casos')
    .insert({
      chave: `manual:${crypto.randomUUID()}`,
      origem: 'manual',
      tipo: d.tipo,
      venda_id: d.venda ? Number(d.venda) : null,
      aberto_em: new Date().toISOString(),
      aberto: true,
      produtos: d.produtos,
      valor: d.valor,
      valor_loja: d.valor,
      motivo: d.motivo,
      // Meio-dia de Brasília: a data não "volta um dia" em nenhum fuso.
      prazo: d.prazo ? `${d.prazo}T12:00:00-03:00` : null,
      dinheiro: 'indefinido',
      produto: 'indefinido',
      desfecho: 'em_andamento',
      pendencias: ['conferir_credito'],
      criado_por: perfil.id,
    })
  if (error) return falha(traduzirErro(error))
  atualizarTelas()
  return sucesso('Caso anotado. Ele fica na lista (e no resumo diário do grupo) até alguém marcar como conferido.')
}

/** Apaga um caso anotado à mão (os lidos do Mercado Livre não podem ser apagados). */
export async function excluirCasoManual(id: string): Promise<EstadoAcao> {
  await exigirEquipe()
  if (!uuid.safeParse(id).success) return falha('Caso inválido.')
  const { data, error } = await createAdminClient().from('ml_casos').delete().eq('id', id).eq('origem', 'manual').select('id')
  if (error) return falha(traduzirErro(error))
  if (!data?.length) return falha('Só dá para apagar caso anotado à mão.')
  atualizarTelas()
  return sucesso('Caso apagado.')
}

/** Liga/desliga o resumo diário das devoluções e estornos no grupo da equipe. */
export async function salvarResumoDeCasos(_: EstadoAcao, formData: FormData): Promise<EstadoAcao> {
  const { supabase } = await exigirAdmin()
  const ligado = checkbox.parse(formData.get('casos_resumo_diario'))
  const { error } = await supabase.from('ml_conferencia').update({ casos_resumo_diario: ligado }).eq('id', 1)
  if (error) return falha(traduzirErro(error))
  atualizarTelas()
  return sucesso(ligado ? 'Resumo diário ligado: sai no grupo de manhã, só quando houver caso para acompanhar.' : 'Resumo diário desligado.')
}
