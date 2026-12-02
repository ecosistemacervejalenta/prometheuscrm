'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'

import { copiarFotoDaOlist } from '@/features/olist/foto'
import { pedirARotinaEstoque } from '@/features/olist/rotina-estoque'
import { errosDeValidacao, falha, sucesso, traduzirErro, type EstadoAcao } from '@/lib/acoes'
import { exigirEquipe } from '@/lib/auth'
import { formatarData, formatarNumero } from '@/lib/format'
import { agruparLista, formParaObjeto } from '@/lib/validacao'

import {
  codigoDeBarras,
  esquemaCodigo,
  esquemaContagemDoLote,
  esquemaLoteEditado,
  esquemaLoteNovo,
  esquemaLoteNovoNoBalanco,
  MAX_BALANCO,
  MAX_LOTES_POR_VEZ,
} from './schema'

/**
 * Lotes e validades. A Olist é só consultada (nome, SKU, foto e estoque do produto), com UMA
 * exceção: o balanço de estoque (lancarBalanco / lancarBalancoDeCervejaNova, no fim do arquivo),
 * que troca o estoque da cerveja na Olist pelo total contado. As outras ações não enviam nada.
 *
 * Regra que o banco garante: soma dos lotes ≤ estoque da Olist. Quando o estoque lido cai, o
 * banco baixa a diferença do lote que vence primeiro (conciliar_lotes_da_cerveja). Aqui, ao
 * salvar, o estoque é lido na Olist na hora e nenhum lote pode passar do que a Olist tem.
 */

const BUCKET_FOTOS = 'produtos'

const SEM_RESPOSTA_DA_OLIST = 'Não foi possível consultar a Olist. Tente de novo em instantes.'

type RespostaDaRotina = Awaited<ReturnType<typeof pedirARotinaEstoque>>
const erroDaRotina = (resposta: RespostaDaRotina) => ({ ok: false as const, mensagem: 'mensagem' in resposta ? resposta.mensagem : SEM_RESPOSTA_DA_OLIST })

/** Lê um produto na Olist pelo id, pela rotina do estoque (a tela não lê os tokens). */
async function consultarOlist(pedido: { acao: 'lote-produto'; id: number }) {
  const resposta = await pedirARotinaEstoque(pedido)
  if ('produtoLote' in resposta) return { ok: true as const, produto: resposta.produtoLote }
  return erroDaRotina(resposta)
}

/** Qual produto da Olist tem este SKU (só a listagem, sem o detalhe). */
async function acharSkuNaOlist(sku: string) {
  const resposta = await pedirARotinaEstoque({ acao: 'lote-sku', sku })
  if ('produtoAchado' in resposta) return { ok: true as const, produto: resposta.produtoAchado }
  return erroDaRotina(resposta)
}

/** Produtos da Olist com este código de barras (EAN), ativos primeiro. */
async function consultarGtinNaOlist(gtin: string) {
  const resposta = await pedirARotinaEstoque({ acao: 'lote-gtin', gtin })
  if ('produtosGtin' in resposta) return { ok: true as const, produtos: resposta.produtosGtin }
  return erroDaRotina(resposta)
}

const listaDeSkus = (itens: Array<{ sku: string | null }>) => itens.map((i) => i.sku ?? '—').join(', ')

/** Prévia de uma cerveja da Olist que ainda não está no controle (consultar não grava nada). */
const enderecoDaPrevia = (olistId: number, codigo: string) => `/lotes/novo?${new URLSearchParams({ produto: String(olistId), codigo })}`

/**
 * Procura a cerveja na Olist pelo código de barras (EAN, bipado no leitor) ou pelo SKU. SÓ
 * CONSULTA: se ela já está no controle, abre o cadastro dela; se não, abre a prévia (foto, nome,
 * SKU e estoque) com o formulário do lote — ela só entra no controle quando o lote é salvo
 * (cadastrarCervejaComLotes). Código com cara de EAN (só dígitos, de 8 a 14) é procurado
 * primeiro pelo código de barras e, se nenhum produto tiver esse EAN, pelo SKU (há SKUs só com
 * números).
 */
export async function consultarCervejaPorCodigo(_: EstadoAcao, formData: FormData): Promise<EstadoAcao> {
  const { supabase } = await exigirEquipe()
  const dados = esquemaCodigo.safeParse(formParaObjeto(formData))
  if (!dados.success) return errosDeValidacao(dados.error)
  const { codigo } = dados.data

  // Já está no controle com este SKU: abre direto, sem consultar a Olist.
  const { data: peloSku } = await supabase.from('lotes_cervejas').select('id').eq('sku', codigo).maybeSingle()
  if (peloSku) redirect(`/lotes/${peloSku.id}`)

  const gtin = codigoDeBarras(codigo)
  if (gtin) {
    const consulta = await consultarGtinNaOlist(gtin)
    if (!consulta.ok) return falha(consulta.mensagem)
    if (consulta.produtos.length) {
      const ids = consulta.produtos.map((p) => p.id)
      const { data: noControle } = await supabase.from('lotes_cervejas').select('id, sku').in('olist_id', ids)
      if (noControle?.length === 1) redirect(`/lotes/${noControle[0].id}`)
      if (noControle && noControle.length > 1) {
        return falha(`Mais de uma cerveja do controle tem o código de barras ${gtin} na Olist (SKU ${listaDeSkus(noControle)}). Digite o SKU da que você quer abrir.`)
      }

      // EAN repetido em mais de um produto da Olist: não chuta qual é.
      const ativos = consulta.produtos.filter((p) => p.ativo)
      const opcoes = ativos.length ? ativos : consulta.produtos
      if (opcoes.length > 1) {
        return falha(
          `${opcoes.length} produtos da Olist têm o código de barras ${gtin}: ${opcoes.map((p) => `${p.nome} (SKU ${p.sku ?? '—'})`).join('; ')}. Digite o SKU da cerveja certa.`,
        )
      }
      redirect(enderecoDaPrevia(opcoes[0].id, codigo))
    }
  }

  const consulta = await acharSkuNaOlist(codigo)
  if (!consulta.ok) return falha(consulta.mensagem)
  if (!consulta.produto) {
    return falha(
      gtin
        ? `Nenhum produto da Olist tem o código de barras ou o SKU “${codigo}”. Confira o EAN (GTIN) e o código (SKU) no cadastro do produto lá.`
        : `Nenhum produto com o SKU “${codigo}” na Olist. Confira o código (SKU) no cadastro do produto lá.`,
    )
  }

  // Mesmo produto cadastrado com o SKU escrito de outro jeito (ou trocado na Olist).
  const { data: peloProduto } = await supabase.from('lotes_cervejas').select('id').eq('olist_id', consulta.produto.id).maybeSingle()
  if (peloProduto) redirect(`/lotes/${peloProduto.id}`)
  redirect(enderecoDaPrevia(consulta.produto.id, codigo))
}

/** Relê nome, SKU e estoque da cerveja na Olist (e a foto, se ainda não houver). */
export async function atualizarCervejaDaOlist(id: string): Promise<EstadoAcao> {
  const { supabase } = await exigirEquipe()
  const { data: cerveja } = await supabase.from('lotes_cervejas').select('id, olist_id, foto_url').eq('id', id).maybeSingle()
  if (!cerveja) return falha('Cerveja não encontrada.')

  const inicio = new Date().toISOString()
  const consulta = await consultarOlist({ acao: 'lote-produto', id: cerveja.olist_id })
  if (!consulta.ok || !consulta.produto) {
    const motivo = !consulta.ok ? consulta.mensagem : 'Este produto não existe mais na Olist. O cadastro e os lotes continuam aqui no CRM.'
    await registrarFalhaDeLeitura(supabase, id, 'botao', consulta.ok ? 'Produto não encontrado na Olist.' : motivo)
    revalidatePath('/lotes', 'layout')
    return falha(motivo)
  }
  const produto = consulta.produto

  const foto = !cerveja.foto_url && produto.foto ? await copiarFotoDaOlist(supabase, produto.foto) : null
  const mudancas = {
    nome: produto.nome.slice(0, 200),
    estoque_olist: produto.estoque,
    estoque_lido_em: new Date().toISOString(),
    estoque_origem: 'botao',
    releitura_pedida_em: null,
    leitura_erro: null,
    leitura_erro_em: null,
    ...(foto ? { foto_url: foto } : {}),
  }
  let { error } = await supabase
    .from('lotes_cervejas')
    .update({ ...mudancas, ...(produto.sku ? { sku: produto.sku.slice(0, 60) } : {}) })
    .eq('id', id)
  // O SKU novo já é de outra cerveja do controle: atualiza o resto e mantém o SKU atual.
  if (error?.code === '23505') ({ error } = await supabase.from('lotes_cervejas').update(mudancas).eq('id', id))
  if (error) return falha(traduzirErro(error))

  revalidatePath('/lotes', 'layout')
  if (produto.estoque === null) return sucesso('Atualizado da Olist. A Olist não informou o estoque deste produto.')
  const baixas = await baixasDesde(supabase, id, inicio)
  return sucesso(`Atualizado da Olist: ${formatarNumero(produto.estoque)} un. em estoque.${baixas ? ` ${baixas}` : ''}`)
}

type Supabase = Awaited<ReturnType<typeof exigirEquipe>>['supabase']

/** Guarda na cerveja (e no histórico dela) que a leitura na Olist falhou e por quê. */
async function registrarFalhaDeLeitura(supabase: Supabase, cervejaId: string, origem: 'botao' | 'salvar_lote', motivo: string) {
  const { error } = await supabase
    .from('lotes_cervejas')
    .update({ estoque_origem: origem, leitura_erro: motivo.slice(0, 300), leitura_erro_em: new Date().toISOString() })
    .eq('id', cervejaId)
  if (error) console.error('[lotes] falha de leitura', error.message)
}

/** "Baixa automática: −4 un. do lote L2411A." — o que o banco tirou dos lotes desde `inicio`. */
async function baixasDesde(supabase: Supabase, cervejaId: string, inicio: string): Promise<string | null> {
  const { data } = await supabase
    .from('lote_movimentos')
    .select('lote, quantidade')
    .eq('cerveja_id', cervejaId)
    .eq('tipo', 'baixa_olist')
    .gte('criado_em', inicio)
    .order('id')
  if (!data?.length) return null
  return `Baixa automática: ${data.map((m) => `${formatarNumero(Math.abs(m.quantidade ?? 0))} un. do lote ${m.lote ?? '—'}`).join(', ')}.`
}

/**
 * Lê o estoque da cerveja na Olist agora e grava (se caiu, o banco já baixa dos lotes).
 * Se a Olist não responder, segue com a última leitura — devolve false.
 */
async function lerEstoqueAgora(supabase: Supabase, cerveja: { id: string; olist_id: number }): Promise<boolean> {
  const consulta = await consultarOlist({ acao: 'lote-produto', id: cerveja.olist_id })
  if (!consulta.ok || !consulta.produto) {
    await registrarFalhaDeLeitura(supabase, cerveja.id, 'salvar_lote', consulta.ok ? 'Produto não encontrado na Olist.' : consulta.mensagem)
    return false
  }
  const { error } = await supabase
    .from('lotes_cervejas')
    .update({
      nome: consulta.produto.nome.slice(0, 200),
      estoque_olist: consulta.produto.estoque,
      estoque_lido_em: new Date().toISOString(),
      estoque_origem: 'salvar_lote',
      releitura_pedida_em: null,
      leitura_erro: null,
      leitura_erro_em: null,
    })
    .eq('id', cerveja.id)
  return !error
}

type EstadoDoEstoque = {
  /** Estoque da Olist em unidades inteiras (null = a Olist não informou). */
  estoque: number | null
  lotes: Array<{ id: string; lote: string; validade: string; quantidade: number | null }>
  /** Soma das quantidades informadas. */
  nosLotes: number
}

async function estadoDoEstoque(supabase: Supabase, cervejaId: string): Promise<EstadoDoEstoque | null> {
  const { data } = await supabase.from('lotes_cervejas').select('estoque_olist, lotes(id, lote, validade, quantidade)').eq('id', cervejaId).maybeSingle()
  if (!data) return null
  return {
    estoque: data.estoque_olist === null ? null : Math.max(Math.floor(Number(data.estoque_olist)), 0),
    lotes: data.lotes,
    nosLotes: data.lotes.reduce((soma, l) => soma + (l.quantidade ?? 0), 0),
  }
}

/** Confere os lotes contra o estoque de novo (fecha a janela em que uma leitura chegou no meio do salvar). */
async function conciliar(supabase: Supabase, cervejaId: string) {
  const { error } = await supabase.rpc('conciliar_lotes', { p_cerveja_id: cervejaId })
  if (error) console.error('[lotes] conciliar', error.message)
}

/** Tira a cerveja do controle, com todos os lotes dela. Nada muda na Olist. */
export async function removerCervejaDosLotes(id: string): Promise<EstadoAcao> {
  const { supabase } = await exigirEquipe()
  const { data: removida, error } = await supabase.from('lotes_cervejas').delete().eq('id', id).select('foto_url').maybeSingle()
  if (error) return falha(traduzirErro(error))

  await apagarFotoCopiada(supabase, removida?.foto_url)

  revalidatePath('/lotes', 'layout')
  redirect('/lotes')
}

/** Apaga do Storage a foto copiada da Olist (ela era só deste cadastro). */
async function apagarFotoCopiada(supabase: Supabase, url: string | null | undefined) {
  const caminho = url?.split(`/object/public/${BUCKET_FOTOS}/`)[1]
  if (!caminho) return
  const { error } = await supabase.storage.from(BUCKET_FOTOS).remove([decodeURIComponent(caminho)])
  if (error) console.error('[lotes] foto não removida', error.message)
}

type LoteNovo = {
  indice: number
  lote: string
  quantidade: number | null
  validade: string
  /**
   * A cerveja já tem um lote VENDIDO (0 un.) com este código: chegou cerveja do mesmo lote. Em vez
   * de criar outro, esse lote volta a ter unidades (e fica com a validade informada).
   */
  reaproveitar?: { id: string; validade: string }
}

/**
 * Lê as linhas do formulário ("lotes.0.lote", "lotes.0.quantidade", "lotes.0.validade",
 * "lotes.1.lote"...). Linhas totalmente em branco são ignoradas; se alguma linha tiver problema,
 * volta o erro no campo dela.
 */
function lerLotesDoFormulario(formData: FormData): { novos: LoteNovo[] } | { erro: EstadoAcao } {
  const texto = (valor: unknown) => (typeof valor === 'string' ? valor.trim() : '')
  const linhas = agruparLista(formParaObjeto(formData), 'lotes').lotes.slice(0, MAX_LOTES_POR_VEZ)
  const preenchidas = linhas.map((linha, indice) => ({ linha, indice })).filter(({ linha }) => texto(linha.lote) || texto(linha.quantidade) || texto(linha.validade))
  if (preenchidas.length === 0) {
    return { erro: { ok: false, mensagem: 'Informe o lote e a validade.', erros: { 'lotes.0.lote': ['Informe o lote.'], 'lotes.0.validade': ['Informe a validade.'] } } }
  }

  const erros: Record<string, string[]> = {}
  const novos: LoteNovo[] = []
  for (const { linha, indice } of preenchidas) {
    const dados = esquemaLoteNovo.safeParse(linha)
    if (dados.success) novos.push({ indice, ...dados.data })
    else for (const problema of dados.error.issues) (erros[`lotes.${indice}.${String(problema.path[0])}`] ??= []).push(problema.message)
  }
  if (Object.keys(erros).length) return { erro: { ok: false, mensagem: 'Revise os campos destacados.', erros } }
  return { novos }
}

/**
 * Confere os lotes novos contra o estoque da Olist e os lotes que a cerveja já tem: código
 * repetido, e nenhum lote passa do que a Olist tem sem lote. Um lote pode ficar em branco e
 * recebe o restante (preenchido aqui, em `novos`). Código de um lote VENDIDO (0 un.) desta
 * cerveja não é erro: o lote é reaproveitado (marcado aqui, em `novos`). Devolve o erro, ou null
 * se pode salvar.
 */
function conferirLotesNovos(novos: LoteNovo[], estado: EstadoDoEstoque): EstadoAcao | null {
  const erros: Record<string, string[]> = {}

  // O mesmo código duas vezes na lista, ou já cadastrado nesta cerveja (e ainda com unidades).
  const cadastrados = new Map(estado.lotes.map((l) => [l.lote.toLowerCase(), l]))
  const naLista = new Set<string>()
  for (const novo of novos) {
    const codigo = novo.lote.toLowerCase()
    const existente = cadastrados.get(codigo)
    if (existente && existente.quantidade !== 0) {
      erros[`lotes.${novo.indice}.lote`] = [
        existente.quantidade === null
          ? 'Esta cerveja já tem este lote. Para mudar a quantidade, edite o lote.'
          : `Esta cerveja já tem este lote, com ${formatarNumero(existente.quantidade)} un. Para mudar a quantidade, edite o lote.`,
      ]
    } else if (naLista.has(codigo)) erros[`lotes.${novo.indice}.lote`] = ['Lote repetido nesta lista.']
    else if (existente) novo.reaproveitar = { id: existente.id, validade: existente.validade }
    naLista.add(codigo)
  }

  const brancos = novos.filter((n) => n.quantidade === null)
  const digitado = novos.reduce((soma, n) => soma + (n.quantidade ?? 0), 0)
  let mensagem = 'Revise os campos destacados.'
  if (estado.estoque === null || estado.lotes.some((l) => l.quantidade === null)) {
    // Sem o estoque (ou com lote sem quantidade) não dá para calcular o restante: tem de digitar.
    const motivo = estado.estoque === null ? 'A Olist não informou o estoque desta cerveja: informe a quantidade.' : 'Informe a quantidade (há lote desta cerveja sem quantidade).'
    for (const b of brancos) erros[`lotes.${b.indice}.quantidade`] = [motivo]
  } else {
    const semLote = Math.max(estado.estoque - estado.nosLotes, 0)
    for (const b of brancos.slice(1)) erros[`lotes.${b.indice}.quantidade`] = ['Só um lote pode ficar em branco: ele recebe o restante.']
    if (digitado > semLote) {
      for (const n of novos) if (n.quantidade !== null) erros[`lotes.${n.indice}.quantidade`] ??= ['Passa do que a Olist tem sem lote.']
      mensagem =
        `A Olist tem ${formatarNumero(estado.estoque)} un. desta cerveja e ${formatarNumero(estado.nosLotes)} já estão nos lotes: sobram ` +
        `${formatarNumero(semLote)} un. sem lote, e os lotes novos somam ${formatarNumero(digitado)}. Se chegou mercadoria ou a contagem não ` +
        'bate com a Olist, use o Balanço de estoque; se algum lote está com quantidade a mais, corrija-o.'
    } else if (brancos.length) {
      const resto = semLote - digitado
      if (resto <= 0) {
        erros[`lotes.${brancos[0].indice}.quantidade`] ??= ['Não sobra unidade da Olist para este lote.']
        mensagem =
          `Todas as ${formatarNumero(estado.estoque)} un. da Olist já estão nos lotes. Se chegou mercadoria ou a contagem não bate com a ` +
          'Olist, use o Balanço de estoque; se algum lote está com quantidade a mais, corrija-o.'
      } else brancos[0].quantidade = resto
    }
  }
  return Object.keys(erros).length ? { ok: false, mensagem, erros } : null
}

const linhasParaGravar = (cervejaId: string, novos: LoteNovo[]) => novos.map(({ lote, quantidade, validade }) => ({ cerveja_id: cervejaId, lote, quantidade, validade }))

const comQuantidade = (n: LoteNovo) => `${n.lote} (${n.quantidade === null ? '—' : `${formatarNumero(n.quantidade)} un.`})`

/** "Lote L1 (24 un.) cadastrado. Lote L0 (12 un.) reaproveitado (estava vendido)." */
function mensagemDosLotesSalvos(cadastrados: LoteNovo[], reaproveitados: LoteNovo[]): string {
  const frases: string[] = []
  if (cadastrados.length) {
    frases.push(cadastrados.length === 1 ? `Lote ${comQuantidade(cadastrados[0])} cadastrado.` : `Lotes cadastrados: ${cadastrados.map(comQuantidade).join(', ')}.`)
  }
  if (reaproveitados.length) {
    frases.push(
      reaproveitados.length === 1
        ? `Lote ${comQuantidade(reaproveitados[0])} reaproveitado (estava vendido).`
        : `Lotes reaproveitados (estavam vendidos): ${reaproveitados.map(comQuantidade).join(', ')}.`,
    )
    const validadeNova = reaproveitados.filter((n) => n.reaproveitar && n.reaproveitar.validade !== n.validade)
    if (validadeNova.length) frases.push(`Validade atualizada: ${validadeNova.map((n) => `${n.lote} → ${formatarData(n.validade)}`).join(', ')}.`)
  }
  return frases.join(' ')
}

/**
 * Cadastra um ou vários lotes da cerveja de uma vez (campos "lotes.0.lote", "lotes.0.quantidade",
 * "lotes.0.validade", "lotes.1.lote"...). Linhas totalmente em branco são ignoradas; se alguma
 * linha tiver problema, nada é salvo e o erro aparece no campo dela.
 *
 * Quantidade: lê o estoque da Olist na hora. Os lotes novos dividem as unidades que ainda não
 * estão em lote nenhum; um deles pode ficar em branco e recebe o restante. Nenhum lote passa do
 * que a Olist tem.
 *
 * Lote que a cerveja já teve e vendeu todo (0 un.), digitado de novo: é REAPROVEITADO — o mesmo
 * lote volta a ter unidades, com a validade informada, e o histórico dele continua. É também o
 * que faz o botão "Reaproveitar" da tela da cerveja (manda o código do lote vendido).
 */
export async function adicionarLotes(cervejaId: string, _: EstadoAcao, formData: FormData): Promise<EstadoAcao> {
  const { supabase } = await exigirEquipe()
  const lidos = lerLotesDoFormulario(formData)
  if ('erro' in lidos) return lidos.erro
  const { novos } = lidos

  const { data: cerveja } = await supabase.from('lotes_cervejas').select('id, olist_id').eq('id', cervejaId).maybeSingle()
  if (!cerveja) return falha('Esta cerveja não está mais no controle de lotes.')

  // Estoque da Olist de agora (se caiu, o banco já baixou dos lotes antes da conta).
  await lerEstoqueAgora(supabase, cerveja)
  const estado = await estadoDoEstoque(supabase, cervejaId)
  if (!estado) return falha('Esta cerveja não está mais no controle de lotes.')
  const problema = conferirLotesNovos(novos, estado)
  if (problema) return problema

  // Primeiro os lotes novos (todos ou nenhum); depois os vendidos que voltam a ter unidades.
  const cadastrados = novos.filter((n) => !n.reaproveitar)
  const reaproveitados = novos.filter((n) => n.reaproveitar)
  if (cadastrados.length) {
    const { error } = await supabase.from('lotes').insert(linhasParaGravar(cervejaId, cadastrados))
    if (error) return falha(traduzirErro(error))
  }
  const feitos: LoteNovo[] = []
  for (const n of reaproveitados) {
    // Só se o lote continua vendido (0 un.): outra pessoa pode ter mexido nele nesse meio-tempo.
    const { data, error } =
      n.reaproveitar && n.quantidade !== null
        ? await supabase.from('lotes').update({ quantidade: n.quantidade, validade: n.validade }).eq('id', n.reaproveitar.id).eq('quantidade', 0).select('id')
        : { data: [], error: null }
    if (error || !data?.length) {
      await conciliar(supabase, cervejaId)
      revalidatePath('/lotes', 'layout')
      const salvos = cadastrados.length + feitos.length ? ` Já salvo: ${mensagemDosLotesSalvos(cadastrados, feitos)}` : ''
      return falha(
        error
          ? `${traduzirErro(error)}${salvos}`
          : `O lote ${n.lote} mudou enquanto você salvava (outra pessoa pode tê-lo reaproveitado). Confira a lista.${salvos}`,
      )
    }
    feitos.push(n)
  }
  await conciliar(supabase, cervejaId)
  revalidatePath('/lotes', 'layout')

  return sucesso(mensagemDosLotesSalvos(cadastrados, reaproveitados))
}

/**
 * Primeiro lote de uma cerveja que ainda não está no controle (vem da prévia da busca): só aqui
 * ela entra no controle, junto com o(s) lote(s). Lê o produto na Olist na hora (estoque de agora)
 * e confere os lotes ANTES de gravar qualquer coisa; se mesmo assim os lotes não puderem ser
 * gravados, a cerveja é desfeita (não fica cadastro pela metade).
 * `codigo`: o que foi bipado/digitado, usado como SKU só se o produto não tiver SKU na Olist.
 */
export async function cadastrarCervejaComLotes(olistId: number, codigo: string, estadoAnterior: EstadoAcao, formData: FormData): Promise<EstadoAcao> {
  const { supabase } = await exigirEquipe()
  if (!Number.isSafeInteger(olistId) || olistId <= 0) return falha('Produto inválido. Volte e busque a cerveja de novo.')
  const lidos = lerLotesDoFormulario(formData)
  if ('erro' in lidos) return lidos.erro
  const { novos } = lidos

  // Já entrou no controle (outra aba ou outra pessoa): os lotes vão para o cadastro que existe.
  const { data: existente } = await supabase.from('lotes_cervejas').select('id').eq('olist_id', olistId).maybeSingle()
  if (existente) {
    const resultado = await adicionarLotes(existente.id, estadoAnterior, formData)
    if (!resultado.ok) return resultado
    redirect(`/lotes/${existente.id}`)
  }

  const consulta = await consultarOlist({ acao: 'lote-produto', id: olistId })
  if (!consulta.ok) return falha(consulta.mensagem)
  if (!consulta.produto) return falha('Este produto não existe mais na Olist. Volte e busque a cerveja de novo.')
  const produto = consulta.produto
  const estoque = produto.estoque === null ? null : Math.max(Math.floor(Number(produto.estoque)), 0)
  const problema = conferirLotesNovos(novos, { estoque, lotes: [], nosLotes: 0 })
  if (problema) return problema

  const cerveja = await inserirCervejaDaOlist(supabase, produto, codigo)
  if ('erro' in cerveja) return falha(cerveja.erro)

  const { error: erroLotes } = await supabase.from('lotes').insert(linhasParaGravar(cerveja.id, novos))
  if (erroLotes) {
    // Sem os lotes a cerveja não fica no controle (nem a foto copiada).
    await desfazerCervejaNova(supabase, cerveja)
    return falha(traduzirErro(erroLotes))
  }
  await conciliar(supabase, cerveja.id)
  revalidatePath('/lotes', 'layout')
  redirect(`/lotes/${cerveja.id}`)
}

type ProdutoDaOlist = { id: number; sku: string | null; nome: string; foto: string | null; estoque: number | null }

/** Põe no controle a cerveja lida na Olist (com a foto copiada). `codigo` vira o SKU só se o produto não tiver SKU lá. */
async function inserirCervejaDaOlist(supabase: Supabase, produto: ProdutoDaOlist, codigo: string): Promise<{ id: string; foto: string | null } | { erro: string }> {
  const foto = produto.foto ? await copiarFotoDaOlist(supabase, produto.foto) : null
  const { data: cerveja, error } = await supabase
    .from('lotes_cervejas')
    .insert({
      sku: (produto.sku ?? (String(codigo ?? '').trim() || String(produto.id))).slice(0, 60),
      olist_id: produto.id,
      nome: produto.nome.slice(0, 200),
      foto_url: foto,
      estoque_olist: produto.estoque,
      estoque_lido_em: new Date().toISOString(),
      estoque_origem: 'cadastro',
    })
    .select('id')
    .single()
  if (error) {
    await apagarFotoCopiada(supabase, foto)
    return { erro: traduzirErro(error) }
  }
  return { id: cerveja.id, foto }
}

/** Tira do controle a cerveja que acabou de entrar (o salvar não se completou), com a foto copiada. */
async function desfazerCervejaNova(supabase: Supabase, cerveja: { id: string; foto: string | null }) {
  await supabase.from('lotes_cervejas').delete().eq('id', cerveja.id)
  await apagarFotoCopiada(supabase, cerveja.foto)
}

/**
 * Edita lote, validade e quantidade. O estoque da Olist é lido na hora: o lote pode ter no
 * máximo o estoque menos o que está nos outros lotes. Diminuir deixa unidades "sem lote".
 */
export async function editarLote(id: string, _: EstadoAcao, formData: FormData): Promise<EstadoAcao> {
  const { supabase } = await exigirEquipe()
  const dados = esquemaLoteEditado.safeParse(formParaObjeto(formData))
  if (!dados.success) return errosDeValidacao(dados.error)

  const { data: atual } = await supabase.from('lotes').select('cerveja_id, lotes_cervejas(id, olist_id)').eq('id', id).maybeSingle()
  if (!atual?.lotes_cervejas) return falha('Lote não encontrado.')
  await lerEstoqueAgora(supabase, atual.lotes_cervejas)
  const estado = await estadoDoEstoque(supabase, atual.cerveja_id)
  if (!estado) return falha('Lote não encontrado.')

  const outros = estado.lotes.filter((l) => l.id !== id)
  if (estado.estoque !== null && outros.every((l) => l.quantidade !== null)) {
    const nosOutros = outros.reduce((soma, l) => soma + (l.quantidade ?? 0), 0)
    const maximo = Math.max(estado.estoque - nosOutros, 0)
    if (dados.data.quantidade > maximo) {
      return {
        ok: false,
        mensagem: 'Revise os campos destacados.',
        erros: {
          quantidade: [
            `No máximo ${formatarNumero(maximo)} un.: a Olist tem ${formatarNumero(estado.estoque)}${nosOutros ? ` e os outros lotes somam ${formatarNumero(nosOutros)}` : ''}.`,
          ],
        },
      }
    }
  }

  const { error } = await supabase.from('lotes').update(dados.data).eq('id', id)
  if (error) return falha(traduzirErro(error))
  await conciliar(supabase, atual.cerveja_id)
  revalidatePath('/lotes', 'layout')
  return sucesso('Lote atualizado.')
}

export async function excluirLote(id: string): Promise<EstadoAcao> {
  const { supabase } = await exigirEquipe()
  const { error } = await supabase.from('lotes').delete().eq('id', id)
  if (error) return falha(traduzirErro(error))
  revalidatePath('/lotes', 'layout')
  return sucesso('Lote excluído.')
}

// -----------------------------------------------------------------------------
// Balanço de estoque — a contagem do CRM vira o estoque da Olist
// -----------------------------------------------------------------------------

type ContagemDoBalanco = {
  lotes: Array<{ id: string; quantidade: number }>
  novos: Array<{ lote: string; validade: string; quantidade: number }>
}

/**
 * Lê a contagem do formulário do balanço: "contagem.0.id" + "contagem.0.quantidade" para cada
 * lote que já existe e "novos.0.lote" / "novos.0.quantidade" / "novos.0.validade" para lotes
 * novos (linha toda em branco é ignorada). O balanço só segue com "confirmado=sim", que a tela
 * envia depois da janela de conferência.
 */
function lerContagemDoBalanco(formData: FormData): { contagem: ContagemDoBalanco; total: number } | { erro: EstadoAcao } {
  const objeto = formParaObjeto(formData)
  if (objeto.confirmado !== 'sim') return { erro: falha('Confira os números na janela de confirmação antes de enviar o balanço.') }
  const texto = (valor: unknown) => (typeof valor === 'string' ? valor.trim() : '')
  const erros: Record<string, string[]> = {}
  const anotar = (prefixo: string, problemas: Array<{ path: PropertyKey[]; message: string }>) => {
    for (const problema of problemas) (erros[`${prefixo}.${String(problema.path[0])}`] ??= []).push(problema.message)
  }

  const lotes: ContagemDoBalanco['lotes'] = []
  agruparLista(objeto, 'contagem').contagem.forEach((linha, indice) => {
    const dados = esquemaContagemDoLote.safeParse(linha)
    if (dados.success) lotes.push(dados.data)
    else anotar(`contagem.${indice}`, dados.error.issues)
  })

  const novos: ContagemDoBalanco['novos'] = []
  agruparLista(objeto, 'novos')
    .novos.slice(0, MAX_LOTES_POR_VEZ)
    .forEach((linha, indice) => {
      if (!texto(linha.lote) && !texto(linha.quantidade) && !texto(linha.validade)) return
      const dados = esquemaLoteNovoNoBalanco.safeParse(linha)
      if (dados.success) novos.push(dados.data)
      else anotar(`novos.${indice}`, dados.error.issues)
    })

  if (Object.keys(erros).length) return { erro: { ok: false, mensagem: 'Revise os campos destacados.', erros } }
  if (lotes.length + novos.length === 0) return { erro: falha('Informe ao menos um lote com a quantidade contada.') }
  const total = [...lotes, ...novos].reduce((soma, l) => soma + l.quantidade, 0)
  if (total > MAX_BALANCO) {
    return { erro: falha(`O total contado (${formatarNumero(total)} un.) passa do limite de ${formatarNumero(MAX_BALANCO)} unidades por cerveja. Confira os números.`) }
  }
  return { contagem: { lotes, novos }, total }
}

type ResultadoDoEnvio = { situacao: 'concluido'; balancoId: number } | { situacao: 'recusado' | 'conferir'; mensagem: string }

/**
 * Registra a contagem (banco) e pede ao servidor que lance o balanço na Olist. O registro nasce
 * ANTES do envio, com quem contou e a contagem; o servidor só lança a partir dele, confere o saldo
 * na Olist e grava os lotes iguais à contagem, tudo com histórico.
 */
async function enviarBalanco(supabase: Supabase, cervejaId: string, contagem: ContagemDoBalanco): Promise<ResultadoDoEnvio> {
  const { data: registro, error } = await supabase.rpc('iniciar_balanco_dos_lotes', { p_cerveja_id: cervejaId, p_contagem: contagem })
  if (error) return { situacao: 'recusado', mensagem: traduzirErro(error) }
  const balancoId = Number((registro as { id?: unknown } | null)?.id)
  if (!Number.isSafeInteger(balancoId) || balancoId <= 0) return { situacao: 'recusado', mensagem: 'Não foi possível registrar o balanço. Nada foi alterado.' }

  const resposta = await pedirARotinaEstoque({ acao: 'lote-balanco', balanco: balancoId })
  revalidatePath('/lotes', 'layout')
  if (!('balanco' in resposta)) {
    // O servidor não respondeu: não dá para saber se o lançamento chegou à Olist.
    const motivo = 'mensagem' in resposta ? resposta.mensagem : 'sem resposta do servidor'
    return {
      situacao: 'conferir',
      mensagem: `Não deu para confirmar o balanço (${motivo}). Espere alguns minutos e confira o histórico desta cerveja e o estoque na Olist antes de tentar de novo.`,
    }
  }
  if (resposta.balanco.situacao !== 'concluido') return { situacao: resposta.balanco.situacao, mensagem: resposta.balanco.mensagem }
  return { situacao: 'concluido', balancoId }
}

/**
 * BALANÇO DE ESTOQUE de uma cerveja do controle — escreve na Olist. A equipe informa quanto
 * contou de cada lote (e os lotes novos, se chegou mercadoria); a soma vira o estoque da cerveja
 * na Olist, exatamente esse número, e os lotes do CRM ficam iguais à contagem. Só o número do
 * estoque muda na Olist. No fim, abre a cerveja com o resultado do balanço.
 */
export async function lancarBalanco(cervejaId: string, _: EstadoAcao, formData: FormData): Promise<EstadoAcao> {
  const { supabase } = await exigirEquipe()
  const lida = lerContagemDoBalanco(formData)
  if ('erro' in lida) return lida.erro

  const envio = await enviarBalanco(supabase, cervejaId, lida.contagem)
  if (envio.situacao !== 'concluido') return falha(envio.mensagem)
  redirect(`/lotes/${cervejaId}?balanco=${envio.balancoId}`)
}

/**
 * Balanço de uma cerveja que ainda NÃO está no controle (vem da prévia da busca; por exemplo,
 * mercadoria nova com estoque zerado na Olist): a cerveja entra no controle e o balanço lança na
 * Olist os lotes informados. Se a Olist recusar (nada mudou lá), a cerveja sai do controle de
 * novo. `codigo`: o que foi bipado/digitado, usado como SKU só se o produto não tiver SKU na Olist.
 */
export async function lancarBalancoDeCervejaNova(olistId: number, codigo: string, estadoAnterior: EstadoAcao, formData: FormData): Promise<EstadoAcao> {
  const { supabase } = await exigirEquipe()
  if (!Number.isSafeInteger(olistId) || olistId <= 0) return falha('Produto inválido. Volte e busque a cerveja de novo.')
  const lida = lerContagemDoBalanco(formData)
  if ('erro' in lida) return lida.erro

  // Entrou no controle enquanto a tela estava aberta: o balanço é o da cerveja (com os lotes dela).
  const { data: existente } = await supabase.from('lotes_cervejas').select('id').eq('olist_id', olistId).maybeSingle()
  if (existente) redirect(`/lotes/${existente.id}/balanco`)

  const consulta = await consultarOlist({ acao: 'lote-produto', id: olistId })
  if (!consulta.ok) return falha(consulta.mensagem)
  if (!consulta.produto) return falha('Este produto não existe mais na Olist. Volte e busque a cerveja de novo.')
  const cerveja = await inserirCervejaDaOlist(supabase, consulta.produto, codigo)
  if ('erro' in cerveja) return falha(cerveja.erro)

  const envio = await enviarBalanco(supabase, cerveja.id, lida.contagem)
  if (envio.situacao === 'concluido') redirect(`/lotes/${cerveja.id}?balanco=${envio.balancoId}`)
  if (envio.situacao === 'recusado') {
    // Nada mudou na Olist: a cerveja não fica no controle pela metade.
    await desfazerCervejaNova(supabase, cerveja)
    revalidatePath('/lotes', 'layout')
    return falha(envio.mensagem)
  }
  // Sem confirmação: a cerveja fica no controle, e a tela dela mostra o balanço a conferir.
  redirect(`/lotes/${cerveja.id}`)
}
