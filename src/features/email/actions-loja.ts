'use server'

import { exigirEquipe } from '@/lib/auth'
import { createAdminClient } from '@/lib/supabase/admin'

import type { ColecaoDaLoja, ProdutoDaLoja } from './loja'
import { buscarColecoes, buscarProdutos, conferirProdutos, produtosDaColecao, type ConferenciaDaLoja, type ResultadoLoja } from './servidor/loja'

/**
 * Ações dos blocos de loja (editor de layouts) e da conferência de preço da campanha. Só leitura na
 * Shopify; qualquer pessoa da equipe usa (montar layout e revisar campanha são da equipe toda).
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const termo = (valor: unknown) => (typeof valor === 'string' ? valor.slice(0, 80) : '')

/** Busca de produtos para os blocos "Produto" e "Vitrine". */
export async function buscarProdutosLojaEmail(busca: string): Promise<ResultadoLoja<ProdutoDaLoja>> {
  await exigirEquipe()
  return buscarProdutos(createAdminClient(), termo(busca))
}

/** Busca de coleções (estilos, cervejarias) para o bloco "Coleção". */
export async function buscarColecoesLojaEmail(busca: string): Promise<ResultadoLoja<ColecaoDaLoja>> {
  await exigirEquipe()
  return buscarColecoes(createAdminClient(), termo(busca))
}

/** Os mais vendidos da coleção escolhida no bloco "Coleção". */
export async function produtosDaColecaoLojaEmail(colecaoId: string): Promise<ResultadoLoja<ProdutoDaLoja>> {
  await exigirEquipe()
  return produtosDaColecao(createAdminClient(), typeof colecaoId === 'string' ? colecaoId : '')
}

/** Conferência da revisão: os produtos do HTML GRAVADO na campanha × a loja agora. */
export async function conferirProdutosCampanhaEmail(campanhaId: string): Promise<ConferenciaDaLoja> {
  const { supabase } = await exigirEquipe()
  if (typeof campanhaId !== 'string' || !UUID.test(campanhaId)) return { ok: false, mensagem: 'Campanha inválida.' }
  const { data, error } = await supabase.from('email_campanhas').select('html').eq('id', campanhaId).maybeSingle()
  if (error) {
    console.error('[email] ler a campanha para conferir os produtos', error)
    return { ok: false, mensagem: 'Não foi possível ler a campanha para conferir os produtos.' }
  }
  if (!data) return { ok: false, mensagem: 'Campanha não encontrada.' }
  return conferirProdutos(createAdminClient(), data.html)
}
