import 'server-only'

import {
  acharFormaOlistEnvios,
  acharProdutoPorSkuOlist,
  contatosComCpfOlist,
  CpfJaCadastradoOlist,
  criarContatoOlist,
  criarPedidoOlist,
  criarProdutoVipOlist,
  ErroApiOlist,
  EscritaBloqueadaOlist,
  gerarNotaDoPedidoOlist,
  lerContatoOlist,
  obterNotaDoPedidoOlist,
  obterProdutoDaNotaOlist,
  type ContatoOlist,
  type NotaOlist,
} from '@/features/olist/api'
import { obterTokenOlist, OlistNaoConectado } from '@/features/olist/token'
import { lerKit } from '@/features/produtos/kit'
import { createAdminClient } from '@/lib/supabase/admin'
import type { TablesUpdate } from '@/types/database.types'

import {
  avisoDeContatoDiferente,
  corpoContatoVip,
  corpoPedidoVip,
  corpoProdutoVip,
  cpfValido,
  diferencasDoContato,
  ehProdutoVip,
  fiscalDoOriginal,
  skuVip,
  totalDaNota,
  type EnderecoDoPedido,
  type ItemDaNota,
} from './olist-corpo'

/**
 * NOTA FISCAL DO GRUPO VIP NA OLIST — o servidor (rotina /api/cron/olist-estoque) faz, a partir da
 * linha de notas_vip_olist que a equipe pediu (pedir_nota_vip_olist), nunca de um pedido avulso:
 *   1. o cliente da Olist: achado pelo CPF ou criado;
 *   2. o produto "#VIP" de cada cerveja (sem controle de estoque): reaproveitado ou criado, com os
 *      dados fiscais do produto original quando a cerveja é vinculada;
 *   3. o pedido de venda "PRM-<número do CRM>", com o frete e a forma de envio Olist Envios;
 *   4. a nota fiscal desse pedido. Nesta conta a Olist AUTORIZA a NF-e na SEFAZ na hora (teste de
 *      2026-12-17); a equipe só gera a etiqueta do Olist Envios na Olist.
 * Cada passo grava o que já existe na Olist: tentar de novo continua de onde parou. Se a Olist não
 * responder ao criar o pedido, a linha fica com erro_incerto (a equipe confere antes de repetir).
 */

type Admin = ReturnType<typeof createAdminClient>

export type ResultadoNotaVip = {
  situacao: 'nota_gerada' | 'pedido_criado' | 'falhou' | 'recusado'
  mensagem: string
}

/** Quanto tempo a linha "pedida" espera o servidor (depois disso, a equipe pede de novo). */
const VALIDADE_DO_PEDIDO_MS = 2 * 60_000

const mensagemDoErro = (erro: unknown) => (erro instanceof Error ? erro.message : 'erro inesperado')

/** A Olist recusou de fato (nada foi criado): erro 4xx dela ou a trava do CRM. */
const recusou = (erro: unknown) => erro instanceof EscritaBloqueadaOlist || (erro instanceof ErroApiOlist && erro.status >= 400 && erro.status < 500)

const hojeEmBrasilia = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date())

type ProdutoDoPedido = {
  id: string
  nome: string
  sku: string | null
  preco: number
  olist_id: number | null
  olist_vip_id: number | null
  cervejas_do_kit: unknown
  olist_kit: unknown
}

/** Cervejas dentro de um produto (kit conta cada uma; produto simples = 1) — para o peso. */
function unidadesDoProduto(p: ProdutoDoPedido): number {
  const doKit = lerKit(p.cervejas_do_kit).reduce((s, c) => s + c.quantidade, 0)
  if (doKit > 0) return doKit
  const daOlist = Array.isArray(p.olist_kit)
    ? p.olist_kit.reduce((s: number, c: { quantidade?: unknown }) => s + (Number(c?.quantidade) > 0 ? Number(c.quantidade) : 0), 0)
    : 0
  return daOlist > 0 ? daOlist : 1
}

/**
 * O produto #VIP da cerveja na Olist: o guardado (se ainda for #VIP, sem estoque), o achado pelo
 * SKU "VIP-…" (envio anterior que criou e não gravou) ou um novo. Grava o id em produtos.olist_vip_id.
 */
async function produtoVipDaCerveja(supabase: Admin, token: string, produto: ProdutoDoPedido): Promise<number> {
  let sufixo: string | undefined
  if (produto.olist_vip_id) {
    const guardado = await obterProdutoDaNotaOlist(token, produto.olist_vip_id)
    if (guardado && ehProdutoVip(guardado)) return guardado.id
    if (guardado && guardado.situacao !== 'E' && guardado.controlaEstoque) {
      throw new EscritaBloqueadaOlist(
        `O produto ${guardado.descricao ?? guardado.sku} na Olist passou a controlar estoque. Desligue o controle de estoque dele na Olist (o #VIP não pode mexer no estoque) e tente de novo.`,
      )
    }
    // Excluído na Olist (ou mexido): cria outro, com um SKU novo (o antigo pode continuar preso lá).
    sufixo = Date.now().toString(36).slice(-4).toUpperCase()
  }

  const sku = skuVip(produto, sufixo)
  const achado = await acharProdutoPorSkuOlist(token, sku)
  let id: number
  if (achado) {
    const detalhe = await obterProdutoDaNotaOlist(token, achado.id)
    if (!detalhe || !ehProdutoVip(detalhe)) {
      throw new EscritaBloqueadaOlist(`Já existe na Olist um produto com o SKU ${sku} que não é #VIP (sem controle de estoque). Confira esse produto na Olist.`)
    }
    id = detalhe.id
  } else {
    const original = produto.olist_id ? await obterProdutoDaNotaOlist(token, produto.olist_id) : null
    id = await criarProdutoVipOlist(
      token,
      corpoProdutoVip({ sku, nome: produto.nome, preco: Number(produto.preco), unidades: unidadesDoProduto(produto), fiscal: fiscalDoOriginal(original) }),
    )
  }
  const { error } = await supabase.from('produtos').update({ olist_vip_id: id }).eq('id', produto.id)
  if (error) console.error('[nota-vip] produto #VIP criado na Olist, mas o id não foi gravado', produto.id, id, error.message)
  return id
}

export async function gerarNotaVipNaOlist(pedidoId: string): Promise<ResultadoNotaVip> {
  const supabase = createAdminClient()
  const { data: nota, error } = await supabase
    .from('notas_vip_olist')
    .update({ situacao: 'enviando', iniciada_em: new Date().toISOString() })
    .eq('pedido_id', pedidoId)
    .eq('situacao', 'pedida')
    .gte('pedida_em', new Date(Date.now() - VALIDADE_DO_PEDIDO_MS).toISOString())
    .select('*')
    .maybeSingle()
  if (error) throw error
  if (!nota) return { situacao: 'recusado', mensagem: 'Este pedido de nota já foi enviado ou expirou. Nada foi feito agora: recarregue a página.' }

  const linha = nota
  const gravar = (campos: TablesUpdate<'notas_vip_olist'>) => supabase.from('notas_vip_olist').update(campos).eq('pedido_id', pedidoId)
  let olistPedidoId: number | null = nota.olist_pedido_id
  let olistPedidoNumero: number | null = nota.olist_pedido_numero

  /** Para e registra: "falhou" se o pedido não existe na Olist, "pedido_criado" se já existe. */
  const parar = async (mensagem: string, incerto = false): Promise<ResultadoNotaVip> => {
    const situacao = olistPedidoId ? 'pedido_criado' : 'falhou'
    const { error: erroGravar } = await gravar({ situacao, erro: mensagem.slice(0, 500), erro_incerto: incerto && !olistPedidoId })
    if (erroGravar) console.error('[nota-vip] a falha não foi gravada', pedidoId, erroGravar.message)
    return { situacao, mensagem }
  }

  try {
    return await gerarComAOlist()
  } catch (erro) {
    console.error('[nota-vip] erro inesperado', pedidoId, erro)
    return parar(`Erro inesperado ao falar com a Olist (${mensagemDoErro(erro)}). Confira na Olist antes de tentar de novo.`, true)
  }

  async function gerarComAOlist(): Promise<ResultadoNotaVip> {
    const { data: pedido, error: erroPedido } = await supabase
      .from('pedidos')
      .select(
        'id, numero, status, canal, cliente_id, endereco_entrega, taxa_entrega, desconto, total, clientes(nome, cpf, whatsapp, email), pedido_itens(quantidade, preco_unitario, produtos(id, nome, sku, preco, olist_id, olist_vip_id, cervejas_do_kit, olist_kit))',
      )
      .eq('id', pedidoId)
      .single()
    if (erroPedido || !pedido) return parar('Pedido não encontrado no CRM.')
    const cliente = pedido.clientes
    const endereco = (pedido.endereco_entrega ?? {}) as EnderecoDoPedido
    if (pedido.status === 'cancelado') return parar('O pedido foi cancelado no CRM.')
    if (!cliente || !cpfValido(cliente.cpf)) return parar('Falta o CPF do cliente (ou ele está errado).')
    const itens = pedido.pedido_itens.filter((i) => i.quantidade > 0)
    if (itens.length === 0 || itens.some((i) => !i.produtos)) return parar('Há item sem cerveja cadastrada no CRM.')

    let token: string
    try {
      token = await obterTokenOlist(supabase)
    } catch (erro) {
      return parar(erro instanceof OlistNaoConectado ? 'A Olist não está conectada ao CRM (Configurações › Olist ERP).' : `Não deu para falar com a Olist (${mensagemDoErro(erro)}).`)
    }

    // 1–3) Cliente, produtos #VIP e pedido — só se o pedido ainda não existe na Olist.
    if (!olistPedidoId) {
      let contatoId: number | null = linha.olist_contato_id
      try {
        // A NF-e sai no nome e endereço do CONTATO. Só serve contato com o mesmo CPF, nome e
        // endereço do CRM. Se o CPF já está na Olist com nome ou endereço diferente, PARA e avisa:
        // o CRM não altera contatos da Olist (decisão do dono da loja, 2026-12-17).
        const cpf = cliente.cpf as string
        const serve = (c: ContatoOlist) =>
          c.situacao !== 'E' && (c.cpfCnpj ?? '').replace(/\D/g, '') === cpf.replace(/\D/g, '') && diferencasDoContato(c, cliente, endereco).length === 0
        // O guardado (de uma tentativa anterior, ou do pedido cancelado) é conferido de novo.
        if (contatoId) {
          const guardado = await lerContatoOlist(token, contatoId)
          if (!guardado || !serve(guardado)) contatoId = null
        }
        if (!contatoId) {
          const doCpf = await contatosComCpfOlist(token, cpf)
          const certo = doCpf.find(serve)
          if (certo) contatoId = certo.id
          else if (doCpf.length) return parar(avisoDeContatoDiferente(doCpf, cliente, endereco))
          else {
            try {
              contatoId = await criarContatoOlist(token, corpoContatoVip({ nome: cliente.nome, cpf, whatsapp: cliente.whatsapp, email: cliente.email }, endereco))
            } catch (erro) {
              // A busca por CPF não achou, mas a Olist diz que o CPF já existe: mostra qual contato.
              if (!(erro instanceof CpfJaCadastradoOlist)) throw erro
              const existente = await lerContatoOlist(token, erro.contatoId).catch(() => null)
              if (existente && serve(existente)) contatoId = existente.id
              else return parar(avisoDeContatoDiferente([existente ?? { id: erro.contatoId, nome: null }], cliente, endereco))
            }
          }
          await gravar({ olist_contato_id: contatoId })
        }
        if (!contatoId) throw new ErroApiOlist('a Olist não devolveu o cliente.', 502)
      } catch (erro) {
        return parar(`A Olist não aceitou o cliente: ${mensagemDoErro(erro)}`)
      }

      const vipPorProduto = new Map<string, number>()
      try {
        for (const item of itens) {
          const produto = item.produtos as ProdutoDoPedido
          if (!vipPorProduto.has(produto.id)) vipPorProduto.set(produto.id, await produtoVipDaCerveja(supabase, token, produto))
        }
      } catch (erro) {
        return parar(`A Olist não aceitou o produto #VIP: ${mensagemDoErro(erro)}`)
      }

      const itensDaNota: ItemDaNota[] = itens.map((i) => ({
        olistId: vipPorProduto.get((i.produtos as ProdutoDoPedido).id) as number,
        quantidade: i.quantidade,
        valorUnitario: Number(i.preco_unitario),
      }))
      const frete = Number(pedido.taxa_entrega)
      const desconto = Number(pedido.desconto)
      const total = totalDaNota(itensDaNota, frete, desconto)
      if (Math.abs(total - Number(pedido.total)) > 0.009) {
        return parar(`A soma dos itens, frete e desconto (R$ ${total.toFixed(2)}) não bate com o total do pedido (R$ ${Number(pedido.total).toFixed(2)}). Confira o pedido no CRM.`)
      }

      let formaEnvioId: number | null
      try {
        formaEnvioId = await acharFormaOlistEnvios(token)
      } catch {
        formaEnvioId = null
      }

      try {
        const criado = await criarPedidoOlist(
          token,
          corpoPedidoVip({
            idContato: contatoId,
            numeroCrm: pedido.numero,
            data: hojeEmBrasilia(),
            cliente: { nome: cliente.nome, cpf: cliente.cpf as string, whatsapp: cliente.whatsapp },
            endereco,
            itens: itensDaNota,
            frete,
            desconto,
            formaEnvioId,
          }),
        )
        olistPedidoId = criado.id
        olistPedidoNumero = criado.numero
      } catch (erro) {
        if (recusou(erro)) return parar(`A Olist não aceitou o pedido: ${mensagemDoErro(erro)}`)
        return parar(
          `A Olist não respondeu ao criar o pedido (${mensagemDoErro(erro)}). Confira na Olist se ficou um pedido com a ordem de compra PRM-${pedido.numero} antes de tentar de novo.`,
          true,
        )
      }
      const { error: erroGravar } = await gravar({
        situacao: 'pedido_criado',
        olist_pedido_id: olistPedidoId,
        olist_pedido_numero: olistPedidoNumero,
        total_enviado: Number(pedido.total),
        erro: null,
        erro_incerto: false,
      })
      if (erroGravar) console.error('[nota-vip] pedido criado na Olist, mas não gravado no CRM', pedidoId, olistPedidoId, erroGravar.message)
    }

    // 4) A linha. Numa nova tentativa, a Olist pode já ter gerado (resposta perdida): confere antes.
    let notaGerada: NotaOlist | null = null
    try {
      if (linha.olist_pedido_id) {
        const atual = await obterNotaDoPedidoOlist(token, linha.olist_pedido_id)
        if (atual.situacao === 2) return parar(`O pedido nº ${olistPedidoNumero ?? olistPedidoId} foi cancelado na Olist. Quando ele aparecer como cancelado aqui, gere de novo.`)
        notaGerada = atual.nota
      }
      notaGerada ??= await gerarNotaDoPedidoOlist(token, olistPedidoId as number)
    } catch (erro) {
      return parar(`O pedido nº ${olistPedidoNumero ?? olistPedidoId} foi criado na Olist, mas a nota não foi gerada: ${mensagemDoErro(erro)}`)
    }

    const { error: erroNota } = await gravar({
      situacao: 'nota_gerada',
      olist_nota_id: notaGerada.id,
      olist_nota_numero: notaGerada.numero,
      olist_nota_serie: notaGerada.serie,
      concluida_em: new Date().toISOString(),
      erro: null,
      erro_incerto: false,
    })
    if (erroNota) console.error('[nota-vip] nota gerada na Olist, mas não gravada no CRM', pedidoId, notaGerada.id, erroNota.message)

    const numeroNota = notaGerada.numero ? `nº ${notaGerada.numero}` : `(id ${notaGerada.id})`
    const { error: erroAtividade } = await supabase.from('atividades').insert({
      pedido_id: pedidoId,
      cliente_id: pedido.cliente_id,
      tipo: 'nota_fiscal_olist',
      descricao: `Nota fiscal ${numeroNota} emitida na Olist (pedido nº ${olistPedidoNumero ?? olistPedidoId}). Liberado para envio: falta a etiqueta do Olist Envios na Olist.`,
      dados: { olist_pedido_id: olistPedidoId, olist_nota_id: notaGerada.id, numero: notaGerada.numero, serie: notaGerada.serie },
      autor_id: linha.pedida_por,
    })
    if (erroAtividade) console.error('[nota-vip] linha do tempo', pedidoId, erroAtividade.message)

    return {
      situacao: 'nota_gerada',
      mensagem: `Nota ${numeroNota} emitida na Olist (pedido nº ${olistPedidoNumero ?? olistPedidoId}). Liberado para envio: falta a etiqueta do Olist Envios na Olist.`,
    }
  }
}
