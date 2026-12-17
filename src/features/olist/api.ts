import 'server-only'

import { GERAR_NOTA_DO_PEDIDO, idDoContatoExistente, motivoDoBloqueioDaNota } from '@/features/notas/olist-corpo'
import { lerDinheiro } from '@/lib/format'

/**
 * Cliente da API v3 do Olist ERP — só o que o CRM usa: pedidos de venda (painel de vendas e, com
 * os itens, o canal de cada baixa no histórico dos lotes), produtos e estoque (pré-vendas).
 * Doc: https://api-docs.erp.olist.com/api-reference
 */

const API = 'https://api.tiny.com.br/public-api/v3'
const POR_PAGINA = 100
const MAX_TENTATIVAS = 4

export type PedidoOlist = {
  id: number
  numeroPedido?: number | null
  situacao?: number | null
  dataCriacao?: string | null
  valor?: string | number | null
  ecommerce?: { id?: number | null; nome?: string | null; canalVenda?: string | null } | null
}

export type CanalErp = 'mercado_livre' | 'shopee' | 'shopify' | 'outro' | 'sem_ecommerce'

/** Canal do painel a partir do e-commerce do pedido no Olist ("API Tiny" e demais = outro). */
export function canalDoEcommerce(ecommerce: PedidoOlist['ecommerce']): CanalErp {
  const texto = [ecommerce?.nome, ecommerce?.canalVenda].filter(Boolean).join(' ')
  if (!texto.trim()) return 'sem_ecommerce'
  const t = texto.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  if (t.includes('mercado livre') || t.includes('mercadolivre') || t.includes('mercado_livre')) return 'mercado_livre'
  if (t.includes('shopee')) return 'shopee'
  if (t.includes('shopify')) return 'shopify'
  return 'outro'
}

/** "2026-10-05", "2026-10-05 14:30:00" ou "05/10/2026" → "2026-10-05" (null se inválida). */
export function dataDoPedido(valor: string | null | undefined): string | null {
  if (!valor) return null
  const iso = valor.match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`
  const br = valor.match(/^(\d{2})\/(\d{2})\/(\d{4})/)
  return br ? `${br[3]}-${br[2]}-${br[1]}` : null
}

export function valorDoPedido(valor: PedidoOlist['valor']): number {
  if (typeof valor === 'number') return Number.isFinite(valor) ? valor : 0
  if (!valor) return 0
  const n = /,/.test(valor) ? lerDinheiro(valor) : Number(valor)
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0
}

/** Linha da tabela pedidos_erp (null se o pedido vier sem data). */
export function paraPedidoErp(p: PedidoOlist, sincronizadoEm: string) {
  const data = dataDoPedido(p.dataCriacao)
  if (!data || typeof p.id !== 'number') return null
  return {
    id: p.id,
    numero: p.numeroPedido ?? null,
    canal: canalDoEcommerce(p.ecommerce),
    ecommerce: p.ecommerce?.nome?.trim() || null,
    situacao: p.situacao ?? 0,
    data_pedido: data,
    valor: valorDoPedido(p.valor),
    sincronizado_em: sincronizadoEm,
  }
}

const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** Resposta de erro da Olist (status HTTP guardado para a fila decidir se tenta de novo). */
export class ErroApiOlist extends Error {
  constructor(
    mensagem: string,
    readonly status: number,
    /** Segundos até a Olist liberar novas chamadas (limite por minuto). */
    readonly liberaEm: number | null = null,
    /** Corpo da resposta de erro, como a Olist mandou (para ler campos como idContatoExistente). */
    readonly corpo: string | null = null,
  ) {
    super(mensagem)
  }
}

type OpcoesRequisicao = {
  metodo?: 'GET' | 'POST'
  corpo?: unknown
  /** false: no limite de chamadas, devolve o erro na hora em vez de esperar a liberação. */
  esperarLimite?: boolean
}

/**
 * TRAVA DE ESCRITA — a Olist é o ERP da empresa. O CRM só LÊ a Olist, com DUAS exceções, ambas
 * só de estoque:
 *   1. lançar estoque (POST /estoque/{id}, o mesmo que "Lançar estoque" na tela da Olist): entrada
 *      e saída (pré-vendas) e balanço (contagem do módulo Lotes e validades — autorizado pelo dono
 *      da loja em 2026-11-27; testado no produto clone: troca só o saldo, o cadastro fica idêntico);
 *   2. estornar o estoque de um pedido cancelado (POST /pedidos/{id}/estornar-estoque, sem corpo —
 *      o mesmo "estornar estoque" da tela do pedido na Olist), só depois que alguém da equipe
 *      aprovou em Lotes e validades › Cancelamentos (autorizado pelo dono da loja em 2026-12-04).
 *      Não muda a situação, os itens, os valores nem nada mais do pedido.
 * E, fora do estoque, a NOTA FISCAL DO GRUPO VIP (autorizada pelo dono da loja em 2026-12-16, só
 * para usar o Olist Envios; regras em features/notas/olist-corpo.ts): CRIAR o cliente (pessoa
 * física com CPF), o produto "#VIP …" (SKU "VIP-…", sem controle de estoque) e o pedido "PRM-…",
 * e gerar a nota desse pedido. Nada que já existe na Olist é alterado; emitir a nota e comprar a
 * etiqueta ficam na tela da Olist.
 * Nada de cadastro de produto original (descrição, peso, EAN, preços, custo...), dados de pedido
 * de outros canais ou notas. Qualquer outra escrita é barrada aqui, antes de sair do servidor.
 * Não afrouxe esta trava.
 */
const ESCRITA_PERMITIDA = /^\/estoque\/\d+$/
const ESTORNO_DE_PEDIDO = /^\/pedidos\/\d+\/estornar-estoque$/
const CAMPOS_DO_LANCAMENTO = new Set(['tipo', 'quantidade', 'precoUnitario', 'observacoes'])
/** Teto de um balanço (o total contado de uma cerveja): acima disso é erro de digitação. */
export const MAX_BALANCO_OLIST = 100_000

export class EscritaBloqueadaOlist extends Error {}

function conferirEscritaOlist(metodo: string, caminho: string, corpo: unknown) {
  if (metodo === 'GET') {
    if (corpo !== undefined) throw new EscritaBloqueadaOlist('Bloqueado: leitura na Olist não leva corpo.')
    return
  }
  const bloquear = (motivo: string) => {
    throw new EscritaBloqueadaOlist(`Bloqueado pela trava de escrita da Olist (${metodo} ${caminho.split('?')[0]}): ${motivo}`)
  }
  // Nota fiscal do Grupo VIP: criar cliente, produto #VIP e pedido "PRM-…", e gerar a nota dele.
  const daNota = motivoDoBloqueioDaNota(metodo, caminho, corpo)
  if (daNota === null) return
  if (typeof daNota === 'string') bloquear(daNota)
  if (metodo === 'POST' && ESTORNO_DE_PEDIDO.test(caminho)) {
    if (corpo !== undefined) bloquear('o estorno de estoque do pedido não leva dados.')
    return
  }
  if (metodo !== 'POST' || !ESCRITA_PERMITIDA.test(caminho)) bloquear('o CRM só pode lançar estoque.')
  if (!corpo || typeof corpo !== 'object' || Array.isArray(corpo)) bloquear('lançamento sem dados.')
  const dados = corpo as Record<string, unknown>
  const extras = Object.keys(dados).filter((campo) => !CAMPOS_DO_LANCAMENTO.has(campo))
  if (extras.length) bloquear(`campo não permitido: ${extras.join(', ')}.`)
  // S (saída) e E (entrada): de 1 a 1.000 unidades. B (balanço) troca o saldo inteiro pelo número
  // contado — só lancarBalancoEstoqueOlist usa —, de 0 a MAX_BALANCO_OLIST.
  if (dados.tipo !== 'S' && dados.tipo !== 'E' && dados.tipo !== 'B') bloquear('tipo precisa ser S (saída), E (entrada) ou B (balanço).')
  const { quantidade, precoUnitario } = dados
  const [minimo, maximo] = dados.tipo === 'B' ? [0, MAX_BALANCO_OLIST] : [1, 1000]
  if (typeof quantidade !== 'number' || !Number.isInteger(quantidade) || quantidade < minimo || quantidade > maximo) bloquear('quantidade inválida.')
  if (typeof precoUnitario !== 'number' || !Number.isFinite(precoUnitario) || precoUnitario < 0) bloquear('preço unitário inválido.')
}

async function requisicao(caminho: string, accessToken: string, opcoes: OpcoesRequisicao = {}): Promise<unknown> {
  const { metodo = 'GET', corpo, esperarLimite = true } = opcoes
  conferirEscritaOlist(metodo, caminho, corpo)
  // Escrita não é repetida às cegas: um lançamento de estoque em dobro é pior que um atraso.
  const podeRepetir = metodo === 'GET'
  for (let tentativa = 1; ; tentativa++) {
    const resposta = await fetch(`${API}${caminho}`, {
      method: metodo,
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/json',
        ...(corpo === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
      cache: 'no-store',
      signal: AbortSignal.timeout(20_000),
    })
    if (resposta.ok) return resposta.status === 204 ? null : resposta.json().catch(() => null)

    // Limite de requisições (por conta): ~3 por segundo e 60 por minuto. O de segundo
    // (reset de 1–3 s) sempre espera e tenta de novo — inclusive POST, que a Olist recusou
    // sem lançar. O de minuto só espera quando esperarLimite.
    if (resposta.status === 429) {
      const reset = Number(resposta.headers.get('X-RateLimit-Reset'))
      const segundos = Math.min(Number.isFinite(reset) && reset > 0 ? reset : 5, 60)
      if ((esperarLimite || segundos <= 3) && tentativa < MAX_TENTATIVAS + 2) {
        await esperar(segundos * 1000)
        continue
      }
      throw new ErroApiOlist('A Olist pediu para esperar (limite de chamadas por minuto).', 429, segundos)
    }
    if (resposta.status >= 500 && podeRepetir && tentativa < MAX_TENTATIVAS) {
      await esperar(1000 * tentativa)
      continue
    }
    const detalhe = await resposta.text().catch(() => '')
    if (resposta.status === 401) throw new ErroApiOlist('Olist recusou o token de acesso (401).', 401)
    if (resposta.status === 403) {
      throw new ErroApiOlist(mensagemDoAcessoNegado(caminho), 403)
    }
    throw new ErroApiOlist(`Olist respondeu ${resposta.status} em ${caminho.split('?')[0]}: ${resumirErro(detalhe)}`, resposta.status, null, detalhe)
  }
}

/** O que liberar no aplicativo do CRM na Olist quando ela responde 403 (sem permissão). */
function mensagemDoAcessoNegado(caminho: string): string {
  const rota = caminho.split('?')[0]
  const liberar = (modulo: string) =>
    `A Olist negou o acesso (403): o aplicativo do CRM na Olist precisa de ${modulo}. Libere lá e reconecte em Configurações › Olist ERP.`
  if (ESTORNO_DE_PEDIDO.test(rota)) return liberar('Leitura e Escrita em Pedidos')
  if (rota.startsWith('/contatos')) return liberar('Leitura e Escrita em Contatos (clientes)')
  if (GERAR_NOTA_DO_PEDIDO.test(rota)) return liberar('Leitura e Incluir e editar em Pedidos e em Notas Fiscais')
  if (rota === '/pedidos') return liberar('Leitura e Escrita em Pedidos')
  if (rota.startsWith('/formas-envio')) return liberar('Leitura em Forma de Envio')
  return 'A Olist negou o acesso (403): libere Produtos e Estoque no aplicativo do CRM na Olist e reconecte em Configurações › Olist ERP.'
}

/** Mensagem legível do corpo de erro da Olist (JSON com "mensagem"/"detalhes" ou texto). */
function resumirErro(corpo: string): string {
  try {
    const json = JSON.parse(corpo) as { mensagem?: unknown; message?: unknown; detalhes?: unknown }
    const partes = [json.mensagem ?? json.message, json.detalhes ? JSON.stringify(json.detalhes) : null].filter(Boolean)
    if (partes.length) return partes.join(' · ').slice(0, 300)
  } catch {
    /* corpo não é JSON */
  }
  return corpo.slice(0, 300)
}

const get = (caminho: string, accessToken: string) => requisicao(caminho, accessToken)

/**
 * Todos os pedidos de venda que atendem ao filtro (paginado de 100 em 100).
 * Datas: "AAAA-MM-DD"; dataAtualizacao aceita "AAAA-MM-DD HH:mm:ss" (horário de Brasília).
 */
export async function listarPedidos(
  accessToken: string,
  filtro: { dataInicial?: string; dataFinal?: string; dataAtualizacao?: string },
  /** esperarLimite false: no limite de chamadas por minuto, devolve o erro em vez de esperar. */
  opcoes: { esperarLimite?: boolean } = {},
): Promise<PedidoOlist[]> {
  const pedidos: PedidoOlist[] = []
  for (let offset = 0; ; offset += POR_PAGINA) {
    const params = new URLSearchParams({ limit: String(POR_PAGINA), offset: String(offset), orderBy: 'asc' })
    for (const [chave, valor] of Object.entries(filtro)) if (valor) params.set(chave, valor)
    const pagina = (await requisicao(`/pedidos?${params}`, accessToken, opcoes)) as {
      itens?: PedidoOlist[]
      paginacao?: { total?: number }
    }
    const itens = pagina.itens ?? []
    pedidos.push(...itens)
    const total = pagina.paginacao?.total ?? 0
    if (itens.length < POR_PAGINA || offset + POR_PAGINA >= total) return pedidos
  }
}

export type ItensDoPedidoOlist = {
  /** Número do pedido no canal de venda (Mercado Livre, Shopee, Shopify), se houver. */
  numeroEcommerce: string | null
  /** Produtos do pedido. Kit vem como um item só: as cervejas de dentro dele estão no cadastro do kit. */
  itens: Array<{ id: number; sku: string | null; nome: string; quantidade: number }>
}

/** Itens de um pedido de venda (só consulta): diz em qual canal saiu cada baixa do estoque. */
export async function obterItensDoPedidoOlist(accessToken: string, id: number): Promise<ItensDoPedidoOlist> {
  const p = (await requisicao(`/pedidos/${id}`, accessToken, { esperarLimite: false })) as {
    ecommerce?: { numeroPedidoEcommerce?: string | number | null } | null
    itens?: Array<{
      // tipo: P produto · S serviço (serviço não tem estoque).
      produto?: { id?: number | null; sku?: string | null; descricao?: string | null; tipo?: string | null } | null
      quantidade?: number | string | null
    }> | null
  } | null
  const numero = p?.ecommerce?.numeroPedidoEcommerce
  return {
    numeroEcommerce: numero === null || numero === undefined ? null : String(numero).trim() || null,
    itens: (p?.itens ?? []).flatMap((i) => {
      const produto = i.produto
      const quantidade = Number(i.quantidade)
      return typeof produto?.id === 'number' && produto.tipo !== 'S' && Number.isFinite(quantidade) && quantidade > 0
        ? [{ id: produto.id, sku: produto.sku?.trim() || null, nome: produto.descricao?.trim() || `Produto ${produto.id}`, quantidade }]
        : []
    }),
  }
}

// -----------------------------------------------------------------------------
// Produtos e estoque (pré-vendas)
// -----------------------------------------------------------------------------

type ProdutoListadoOlist = {
  id: number
  sku?: string | null
  /** Código de barras (EAN/GTIN) do cadastro. */
  gtin?: string | null
  descricao?: string | null
  tipo?: string | null
  situacao?: string | null
  tipoVariacao?: string | null
  precos?: { preco?: number | null; precoPromocional?: number | null } | null
}

type ProdutoDetalheOlist = ProdutoListadoOlist & {
  anexos?: Array<{ url?: string | null; externo?: boolean | null }> | null
  kit?: Array<{ produto?: { id?: number | null; sku?: string | null; descricao?: string | null } | null; quantidade?: number | null }> | null
  variacoes?: unknown[] | null
  estoque?: { controlar?: boolean | null } | null
}

type EstoqueRespostaOlist = {
  id?: number
  nome?: string | null
  codigo?: string | null
  saldo?: number | null
  reservado?: number | null
  disponivel?: number | null
}

/** Resultados por busca (cada um custa 1 chamada a mais para foto e estoque; a Olist permite 60/min). */
export const LIMITE_BUSCA = 20

/** Produto encontrado na busca da pré-venda. */
export type ResultadoBuscaOlist = {
  id: number
  sku: string | null
  nome: string
  kit: boolean
  preco: number | null
}

/** Produto pronto para virar cerveja no CRM. */
export type ProdutoOlist = {
  id: number
  sku: string | null
  nome: string
  preco: number | null
  /** URL da foto principal (1º anexo de imagem), se houver. */
  foto: string | null
  /** Kit: as cervejas que o compõem (a baixa vai para cada uma). */
  kit: Array<{ id: number; sku: string | null; nome: string; quantidade: number }>
  controlaEstoque: boolean
}

export type EstoqueOlist = { id: number; sku: string | null; nome: string; saldo: number; reservado: number; disponivel: number }

const numeroOuZero = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : Number(v) || 0)
const ehImagem = (url: string) => /\.(jpe?g|png|webp|gif|avif)(\?|$)/i.test(url) || /image|imagem|foto/i.test(url)

/**
 * Busca produtos ativos pelo nome (ou SKU, se nada vier pelo nome). Variações "pai" ficam de
 * fora: o estoque é de cada variação.
 */
export type PaginaBuscaOlist = {
  produtos: ResultadoBuscaOlist[]
  /** Quantos produtos a Olist achou no total (para o "Ver mais"). */
  total: number
  /** Offset da próxima página, ou null se acabou. */
  proximo: number | null
}

export async function buscarProdutosOlist(accessToken: string, termo: string, offset = 0): Promise<PaginaBuscaOlist> {
  const buscar = async (campo: 'nome' | 'codigo') => {
    // O filtro "nome" da Olist é "começa com" ("Paulaner" não acha "Cerveja Paulaner..."); com %
    // vira "contém", e cada palavra pode estar em qualquer parte do nome, nessa ordem.
    const valor = campo === 'nome' ? `%${termo.trim().split(/\s+/).join('%')}%` : termo.trim()
    const params = new URLSearchParams({ [campo]: valor, situacao: 'A', limit: String(LIMITE_BUSCA), offset: String(offset) })
    const pagina = (await requisicao(`/produtos?${params}`, accessToken, { esperarLimite: false })) as {
      itens?: ProdutoListadoOlist[]
      paginacao?: { total?: number }
    } | null
    return { itens: pagina?.itens ?? [], total: pagina?.paginacao?.total ?? 0 }
  }
  let pagina = await buscar('nome')
  if (offset === 0 && pagina.itens.length === 0 && !/\s/.test(termo)) pagina = await buscar('codigo')
  const fim = offset + pagina.itens.length
  return {
    total: Math.max(pagina.total, fim),
    proximo: pagina.itens.length === LIMITE_BUSCA && fim < pagina.total ? fim : null,
    produtos: pagina.itens
      .filter((p) => typeof p.id === 'number' && p.tipoVariacao !== 'P')
      .map((p) => ({
        id: p.id,
        sku: p.sku?.trim() || null,
        nome: p.descricao?.trim() || `Produto ${p.id}`,
        kit: p.tipo === 'K',
        preco: p.precos?.preco ?? null,
      })),
  }
}

export async function obterProdutoOlist(accessToken: string, id: number): Promise<ProdutoOlist> {
  const p = (await requisicao(`/produtos/${id}`, accessToken, { esperarLimite: false })) as ProdutoDetalheOlist
  if (Array.isArray(p.variacoes) && p.variacoes.length > 0 && p.tipoVariacao === 'P') {
    throw new ErroApiOlist('Este produto tem variações na Olist: busque e escolha a variação (o estoque é de cada uma).', 400)
  }
  const anexos = (p.anexos ?? []).map((a) => a.url?.trim()).filter((u): u is string => Boolean(u && /^https?:\/\//i.test(u)))
  const kit =
    p.tipo === 'K'
      ? (p.kit ?? []).flatMap((k) =>
          typeof k.produto?.id === 'number'
            ? [{ id: k.produto.id, sku: k.produto.sku?.trim() || null, nome: k.produto.descricao?.trim() || `Produto ${k.produto.id}`, quantidade: Math.max(1, Math.ceil(numeroOuZero(k.quantidade) || 1)) }]
            : [],
        )
      : []
  if (p.tipo === 'K' && kit.length === 0) throw new ErroApiOlist('A Olist não informou as cervejas deste kit.', 400)
  return {
    id: p.id ?? id,
    sku: p.sku?.trim() || null,
    nome: p.descricao?.trim() || `Produto ${id}`,
    preco: p.precos?.preco ?? null,
    foto: anexos.find(ehImagem) ?? anexos[0] ?? null,
    kit,
    controlaEstoque: p.estoque?.controlar !== false,
  }
}

/**
 * Foto principal e estoque de um produto numa chamada só (para a lista da busca).
 * O estoque aqui é o saldo; o disponível exato é lido ao adicionar à pré-venda.
 */
export async function obterResumoProdutoOlist(accessToken: string, id: number): Promise<{ foto: string | null; estoque: number | null }> {
  const p = (await requisicao(`/produtos/${id}`, accessToken, { esperarLimite: false })) as ProdutoDetalheOlist & {
    estoque?: { quantidade?: number | null } | null
  }
  const anexos = (p.anexos ?? []).map((a) => a.url?.trim()).filter((u): u is string => Boolean(u && /^https?:\/\//i.test(u)))
  const quantidade = p.estoque?.quantidade
  return {
    foto: anexos.find(ehImagem) ?? anexos[0] ?? null,
    estoque: typeof quantidade === 'number' && Number.isFinite(quantidade) ? quantidade : null,
  }
}

/** Produto consultado para o módulo Lotes e validades (só leitura). */
export type ProdutoLoteOlist = {
  id: number
  sku: string | null
  nome: string
  /** URL da foto principal (1º anexo de imagem), se houver. */
  foto: string | null
  /** Unidades em estoque (saldo); null se a Olist não informar. */
  estoque: number | null
}

/** Nome, SKU, foto principal e unidades em estoque de um produto (só consulta). */
export async function obterProdutoLoteOlist(accessToken: string, id: number): Promise<ProdutoLoteOlist> {
  const p = (await requisicao(`/produtos/${id}`, accessToken, { esperarLimite: false })) as ProdutoDetalheOlist & {
    estoque?: { quantidade?: number | null } | null
  }
  const anexos = (p.anexos ?? []).map((a) => a.url?.trim()).filter((u): u is string => Boolean(u && /^https?:\/\//i.test(u)))
  const quantidade = p.estoque?.quantidade
  let estoque = typeof quantidade === 'number' && Number.isFinite(quantidade) ? quantidade : null
  // O cadastro do produto veio sem a quantidade: lê o saldo no estoque.
  if (estoque === null) {
    estoque = await obterEstoqueOlist(accessToken, id, { esperarLimite: false })
      .then((e) => e.saldo)
      .catch(() => null)
  }
  return {
    id: p.id ?? id,
    sku: p.sku?.trim() || null,
    nome: p.descricao?.trim() || `Produto ${id}`,
    foto: anexos.find(ehImagem) ?? anexos[0] ?? null,
    estoque,
  }
}

/** Produto da Olist achado pela busca (só o que a listagem traz; o detalhe é outra chamada). */
export type ProdutoAchadoOlist = { id: number; sku: string | null; nome: string; ativo: boolean }

const paraAchado = (p: ProdutoListadoOlist): ProdutoAchadoOlist => ({
  id: p.id,
  sku: p.sku?.trim() || null,
  nome: p.descricao?.trim() || `Produto ${p.id}`,
  ativo: p.situacao === 'A',
})

/**
 * Acha o produto pelo SKU exato (sem diferenciar maiúsculas). Procura nos ativos e, se não
 * achar, nos demais (um produto inativo ainda pode ter lote na prateleira). Devolve null se
 * nenhum produto da Olist tiver esse SKU.
 */
export async function acharProdutoPorSkuOlist(accessToken: string, sku: string): Promise<ProdutoAchadoOlist | null> {
  const alvo = sku.trim().toLowerCase()
  const listar = async (situacao?: 'A') => {
    const params = new URLSearchParams({ codigo: sku.trim(), limit: String(POR_PAGINA) })
    if (situacao) params.set('situacao', situacao)
    const pagina = (await requisicao(`/produtos?${params}`, accessToken, { esperarLimite: false })) as { itens?: ProdutoListadoOlist[] } | null
    return (pagina?.itens ?? []).filter((p) => typeof p.id === 'number' && p.sku?.trim().toLowerCase() === alvo && p.situacao !== 'E')
  }
  let iguais = await listar('A')
  if (iguais.length === 0) iguais = await listar()
  // Produto "pai" de variações não tem estoque próprio: prefere o item vendável.
  const achado = iguais.find((p) => p.tipoVariacao !== 'P') ?? iguais[0]
  return achado ? paraAchado(achado) : null
}

/** Só os dígitos, sem zeros à esquerda: "0012345678905" e "12345678905" são o mesmo código. */
const normalizarGtin = (codigo: string) => codigo.replace(/\D/g, '').replace(/^0+/, '')

/**
 * Códigos de barras do cadastro da Olist: EAN sem zeros à esquerda → produtos (excluídos de fora).
 *
 * O filtro "gtin" de GET /produtos NÃO serve para isto: ele é numérico (a Olist lê o código como
 * número, perde os zeros da frente e compara com o texto do cadastro), então um EAN gravado com
 * zero na frente — todo UPC de cerveja importada, ex.: "040141221179" — nunca é achado, e um EAN
 * repetido aparece pela metade quando um produto tem o zero e o outro não. Por isso a busca lê a
 * listagem inteira (100 por página) e compara aqui.
 */
type CadastroPorGtin = { lidoEm: number; produtos: Map<string, Array<{ produto: ProdutoAchadoOlist; pai: boolean }>> }

/** Achou no cadastro lido há até 10 min: responde sem chamar a Olist. */
const CADASTRO_GTIN_VALE_MS = 10 * 60_000
/** Não achou: só vale como "não existe" se o cadastro foi lido há menos de 1 min (produto novo). */
const CADASTRO_GTIN_RELER_MS = 60_000
/** Teto de páginas da leitura (10.000 produtos), para nunca ficar em laço. */
const MAX_PAGINAS_DO_CADASTRO = 100

// Guardado na memória da função (a Vercel reaproveita a instância entre as chamadas): bipar várias
// cervejas em sequência lê o cadastro uma vez só. Instância nova lê de novo.
let cadastroPorGtin: CadastroPorGtin | null = null
let lendoCadastroPorGtin: Promise<CadastroPorGtin> | null = null

/** Uma página por vez: em paralelo a Olist recusa (limite de ~3 chamadas por segundo). */
async function lerCadastroPorGtin(accessToken: string): Promise<CadastroPorGtin> {
  const produtos: CadastroPorGtin['produtos'] = new Map()
  for (let pagina = 0; pagina < MAX_PAGINAS_DO_CADASTRO; pagina++) {
    const offset = pagina * POR_PAGINA
    const params = new URLSearchParams({ limit: String(POR_PAGINA), offset: String(offset) })
    const resposta = (await requisicao(`/produtos?${params}`, accessToken, { esperarLimite: false })) as {
      itens?: ProdutoListadoOlist[]
      paginacao?: { total?: number }
    } | null
    const itens = resposta?.itens ?? []
    for (const p of itens) {
      const codigo = normalizarGtin(p.gtin ?? '')
      if (!codigo || typeof p.id !== 'number' || p.situacao === 'E') continue
      const iguais = produtos.get(codigo) ?? []
      iguais.push({ produto: paraAchado(p), pai: p.tipoVariacao === 'P' })
      produtos.set(codigo, iguais)
    }
    const total = resposta?.paginacao?.total
    if (itens.length < POR_PAGINA || (typeof total === 'number' && offset + POR_PAGINA >= total)) break
  }
  return { lidoEm: Date.now(), produtos }
}

/** O cadastro lido há no máximo `idadeMaximaMs`; mais velho que isso (ou ainda não lido), lê agora. */
async function obterCadastroPorGtin(accessToken: string, idadeMaximaMs: number): Promise<CadastroPorGtin> {
  if (cadastroPorGtin && Date.now() - cadastroPorGtin.lidoEm < idadeMaximaMs) return cadastroPorGtin
  // Duas buscas ao mesmo tempo esperam a mesma leitura.
  lendoCadastroPorGtin ??= lerCadastroPorGtin(accessToken)
    .then((lido) => (cadastroPorGtin = lido))
    .finally(() => {
      lendoCadastroPorGtin = null
    })
  return lendoCadastroPorGtin
}

/**
 * Produtos com este código de barras (EAN/GTIN) no cadastro da Olist, ativos primeiro. Zeros à
 * esquerda não contam, nem no código bipado nem no do cadastro (o leitor pode mandar o UPC-A com
 * ou sem o 0 da frente). Excluídos ficam de fora; produto "pai" de variações só entra se não
 * houver o item vendável. Lê o cadastro inteiro da Olist (ver CadastroPorGtin), guardado por
 * alguns minutos.
 */
export async function buscarProdutosPorGtinOlist(accessToken: string, gtin: string): Promise<ProdutoAchadoOlist[]> {
  const alvo = normalizarGtin(gtin)
  if (!alvo) return []
  let iguais = (await obterCadastroPorGtin(accessToken, CADASTRO_GTIN_VALE_MS)).produtos.get(alvo) ?? []
  // Pode ter sido cadastrado na Olist depois da última leitura.
  if (iguais.length === 0) iguais = (await obterCadastroPorGtin(accessToken, CADASTRO_GTIN_RELER_MS)).produtos.get(alvo) ?? []
  const vendaveis = iguais.filter((p) => !p.pai)
  return (vendaveis.length ? vendaveis : iguais).map((p) => p.produto).sort((a, b) => Number(b.ativo) - Number(a.ativo))
}

export async function obterEstoqueOlist(accessToken: string, id: number, opcoes: { esperarLimite?: boolean } = {}): Promise<EstoqueOlist> {
  const e = (await requisicao(`/estoque/${id}`, accessToken, opcoes)) as EstoqueRespostaOlist
  const saldo = numeroOuZero(e.saldo)
  const reservado = numeroOuZero(e.reservado)
  return {
    id,
    sku: e.codigo?.trim() || null,
    nome: e.nome?.trim() || '',
    saldo,
    reservado,
    disponivel: e.disponivel === null || e.disponivel === undefined ? saldo - reservado : numeroOuZero(e.disponivel),
  }
}

/**
 * Custo unitário que acompanha o lançamento de estoque: SEMPRE o custo médio atual do produto
 * na Olist, exato — inclusive 0. Lançar pelo mesmo valor da média não muda a média (nem na
 * saída da venda, nem na entrada da devolução). Nunca usar o preço de custo nem o de venda aqui:
 * com média 0, uma entrada pelo preço de custo puxaria a média para cima.
 */
export async function custoUnitarioOlist(accessToken: string, id: number): Promise<number> {
  const p = (await requisicao(`/produtos/${id}`, accessToken, { esperarLimite: false })) as {
    precos?: { precoCustoMedio?: number | null } | null
  } | null
  const medio = p?.precos?.precoCustoMedio
  return typeof medio === 'number' && Number.isFinite(medio) && medio >= 0 ? medio : 0
}

/**
 * Lançamento avulso de estoque (S = saída, E = entrada) no depósito padrão. Devolve o id do lançamento.
 * A Olist exige `precoUnitario` (sem ele responde 400 "Este valor não deve ser vazio").
 */
export async function lancarEstoqueOlist(
  accessToken: string,
  id: number,
  lancamento: { tipo: 'S' | 'E'; quantidade: number; observacoes: string },
): Promise<number | null> {
  const precoUnitario = await custoUnitarioOlist(accessToken, id)
  const r = (await requisicao(`/estoque/${id}`, accessToken, {
    metodo: 'POST',
    esperarLimite: false,
    corpo: {
      tipo: lancamento.tipo,
      quantidade: lancamento.quantidade,
      precoUnitario,
      observacoes: lancamento.observacoes.slice(0, 250),
    },
  })) as { idLancamento?: number } | null
  return typeof r?.idLancamento === 'number' ? r.idLancamento : null
}

/**
 * BALANÇO (tipo B): troca o saldo do produto na Olist pelo número contado — exatamente esse
 * número, inclusive 0. Só o balanço do módulo Lotes e validades chama (lotes/olist.ts, a partir
 * de um registro em lotes_balancos). Não toca em mais nada do produto. Devolve o id do lançamento.
 * `precoUnitario`: SEMPRE o de custoUnitarioOlist (o custo médio atual), lido antes pelo chamador
 * — assim, um erro daqui é sempre do envio em si (e não de uma leitura anterior a ele).
 */
export async function lancarBalancoEstoqueOlist(
  accessToken: string,
  id: number,
  balanco: { quantidade: number; precoUnitario: number; observacoes: string },
): Promise<number | null> {
  const r = (await requisicao(`/estoque/${id}`, accessToken, {
    metodo: 'POST',
    esperarLimite: false,
    corpo: {
      tipo: 'B',
      quantidade: balanco.quantidade,
      precoUnitario: balanco.precoUnitario,
      observacoes: balanco.observacoes.slice(0, 250),
    },
  })) as { idLancamento?: number } | null
  return typeof r?.idLancamento === 'number' ? r.idLancamento : null
}

/**
 * ESTORNO DE ESTOQUE de um pedido cancelado: devolve ao estoque da Olist o que o pedido tinha
 * baixado (o mesmo "estornar estoque" da tela do pedido na Olist). Só a devolução aprovada em
 * Lotes e validades › Cancelamentos chama (lotes/cancelamentos.ts, a partir de um caso aprovado).
 * Não muda mais nada do pedido. A Olist responde 204 (sem corpo) quando estorna.
 */
export async function estornarEstoqueDoPedidoOlist(accessToken: string, pedidoId: number): Promise<void> {
  if (!Number.isSafeInteger(pedidoId) || pedidoId <= 0) throw new EscritaBloqueadaOlist('Bloqueado: pedido inválido para o estorno de estoque.')
  await requisicao(`/pedidos/${pedidoId}/estornar-estoque`, accessToken, { metodo: 'POST', esperarLimite: false })
}

// -----------------------------------------------------------------------------
// Custos (conferência de vendas do Mercado Livre) — somente leitura
// -----------------------------------------------------------------------------

/** Custo de um produto como a listagem da Olist informa. */
export type CustoProdutoOlist = {
  id: number
  sku: string | null
  nome: string
  /** S simples · K kit · V variação · P pai de variações. */
  tipo: string | null
  /** A ativo · I inativo · E excluído. */
  situacao: string | null
  /** "Preço de custo" do cadastro. */
  precoCusto: number
  /** Custo médio calculado pela Olist a partir das entradas de estoque. */
  custoMedio: number
}

/**
 * Todos os produtos da Olist (ativos, inativos e excluídos) com o preço de custo e o custo médio.
 * A própria listagem traz os dois valores: 1 chamada a cada 100 produtos.
 */
export async function listarCustosOlist(accessToken: string): Promise<CustoProdutoOlist[]> {
  const custo = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0)
  const produtos: CustoProdutoOlist[] = []
  for (let offset = 0; ; offset += POR_PAGINA) {
    const params = new URLSearchParams({ limit: String(POR_PAGINA), offset: String(offset) })
    const pagina = (await get(`/produtos?${params}`, accessToken)) as {
      itens?: Array<ProdutoListadoOlist & { precos?: { precoCusto?: number | null; precoCustoMedio?: number | null } | null }>
      paginacao?: { total?: number }
    } | null
    const itens = pagina?.itens ?? []
    for (const p of itens) {
      if (typeof p.id !== 'number') continue
      produtos.push({
        id: p.id,
        sku: p.sku?.trim() || null,
        nome: p.descricao?.trim() || `Produto ${p.id}`,
        tipo: p.tipo ?? null,
        situacao: p.situacao ?? null,
        precoCusto: custo(p.precos?.precoCusto),
        custoMedio: custo(p.precos?.precoCustoMedio),
      })
    }
    const total = pagina?.paginacao?.total ?? 0
    if (itens.length < POR_PAGINA || offset + POR_PAGINA >= total) return produtos
  }
}

/** Cervejas de um kit com a quantidade de cada uma (para somar o custo de um kit sem preço de custo). */
export async function obterComponentesDoKitOlist(accessToken: string, id: number): Promise<Array<{ id: number; sku: string | null; nome: string; quantidade: number }>> {
  const p = (await requisicao(`/produtos/${id}`, accessToken, { esperarLimite: false })) as ProdutoDetalheOlist | null
  return (p?.kit ?? []).flatMap((k) =>
    typeof k.produto?.id === 'number' && numeroOuZero(k.quantidade) > 0
      ? [{ id: k.produto.id, sku: k.produto.sku?.trim() || null, nome: k.produto.descricao?.trim() || `Produto ${k.produto.id}`, quantidade: numeroOuZero(k.quantidade) }]
      : [],
  )
}

// -----------------------------------------------------------------------------
// Nota fiscal do Grupo VIP (Olist Envios) — ver features/notas/olist.ts
// Só CRIA cliente, produto #VIP e pedido "PRM-…" e gera a nota desse pedido (trava acima).
// -----------------------------------------------------------------------------

const idDaResposta = (r: unknown): number | null => {
  const id = (r as { id?: unknown } | null)?.id
  const n = typeof id === 'string' ? Number(id) : id
  return typeof n === 'number' && Number.isSafeInteger(n) && n > 0 ? n : null
}

/** Contato da Olist como a lista e o detalhe de /contatos trazem (só o que a nota confere). */
export type ContatoOlist = {
  id: number
  nome: string | null
  cpfCnpj: string | null
  situacao: string | null
  endereco: { endereco?: string | null; numero?: string | null; cep?: string | null } | null
}

const paraContato = (c: Partial<ContatoOlist> | null | undefined, id?: number): ContatoOlist | null => {
  const contatoId = id ?? c?.id
  if (!c || typeof contatoId !== 'number') return null
  return { id: contatoId, nome: c.nome ?? null, cpfCnpj: c.cpfCnpj ?? null, situacao: c.situacao ?? null, endereco: c.endereco ?? null }
}

/**
 * Contatos da Olist (não excluídos) com exatamente este CPF. Na Olist o mesmo CPF pode estar em
 * mais de um contato, até de outra pessoa (teste de 2026-12-17) — quem chama confere nome e endereço.
 */
export async function contatosComCpfOlist(accessToken: string, cpf: string): Promise<ContatoOlist[]> {
  const digitos = cpf.replace(/\D/g, '')
  const formatado = digitos.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4')
  const achados = new Map<number, ContatoOlist>()
  // O filtro da Olist compara com o texto do cadastro (na prática só acha com pontuação): tenta os dois.
  for (const valor of [formatado, digitos]) {
    const params = new URLSearchParams({ cpfCnpj: valor, limit: '100' })
    const pagina = (await requisicao(`/contatos?${params}`, accessToken)) as { itens?: Partial<ContatoOlist>[] } | null
    for (const item of pagina?.itens ?? []) {
      const c = paraContato(item)
      if (c && c.situacao !== 'E' && (c.cpfCnpj ?? '').replace(/\D/g, '') === digitos) achados.set(c.id, c)
    }
  }
  return [...achados.values()]
}

/** Lê um contato da Olist (null se não existe mais). */
export async function lerContatoOlist(accessToken: string, id: number): Promise<ContatoOlist | null> {
  try {
    return paraContato((await requisicao(`/contatos/${id}`, accessToken)) as Partial<ContatoOlist> | null, id)
  } catch (erro) {
    if (erro instanceof ErroApiOlist && erro.status === 404) return null
    throw erro
  }
}

/** A Olist recusou criar o contato porque o CPF já está em outro (id dele em `contatoId`). */
export class CpfJaCadastradoOlist extends Error {
  constructor(readonly contatoId: number) {
    super(`O CPF já está no contato ${contatoId} da Olist.`)
  }
}

/** Cria o cliente (pessoa física) na Olist. Devolve o id. CPF já cadastrado: CpfJaCadastradoOlist. */
export async function criarContatoOlist(accessToken: string, corpo: Record<string, unknown>): Promise<number> {
  let resposta: unknown
  try {
    resposta = await requisicao('/contatos', accessToken, { metodo: 'POST', corpo })
  } catch (erro) {
    const existente = erro instanceof ErroApiOlist && erro.status === 409 ? idDoContatoExistente(erro.corpo) : null
    if (existente) throw new CpfJaCadastradoOlist(existente)
    throw erro
  }
  const id = idDaResposta(resposta)
  if (!id) throw new ErroApiOlist('A Olist não devolveu o id do cliente criado.', 502)
  return id
}

/** Produto da Olist com o que a nota precisa: se é #VIP e os dados fiscais (para copiar do original). */
export type ProdutoDaNotaOlist = {
  id: number
  sku: string | null
  descricao: string | null
  tipo: string | null
  situacao: string | null
  controlaEstoque: boolean
  ncm: string | null
  origem: string | number | null
  unidade: string | null
  cest: string | null
  dimensoes: { largura?: number | null; altura?: number | null; comprimento?: number | null } | null
}

/** Lê o produto (null se a Olist não o tiver mais). */
export async function obterProdutoDaNotaOlist(accessToken: string, id: number): Promise<ProdutoDaNotaOlist | null> {
  let p: (ProdutoDetalheOlist & {
    ncm?: string | null
    origem?: string | number | null
    unidade?: string | null
    codigoEspecificadorSubstituicaoTributaria?: string | null
    dimensoes?: ProdutoDaNotaOlist['dimensoes']
  }) | null
  try {
    p = (await requisicao(`/produtos/${id}`, accessToken)) as typeof p
  } catch (erro) {
    if (erro instanceof ErroApiOlist && erro.status === 404) return null
    throw erro
  }
  if (!p) return null
  return {
    id: p.id ?? id,
    sku: p.sku?.trim() || null,
    descricao: p.descricao?.trim() || null,
    tipo: p.tipo ?? null,
    situacao: p.situacao ?? null,
    controlaEstoque: p.estoque?.controlar !== false,
    ncm: p.ncm?.trim() || null,
    origem: p.origem ?? null,
    unidade: p.unidade?.trim() || null,
    cest: p.codigoEspecificadorSubstituicaoTributaria?.trim() || null,
    dimensoes: p.dimensoes ?? null,
  }
}

/** Cria o produto #VIP (sem controle de estoque) na Olist. Devolve o id. */
export async function criarProdutoVipOlist(accessToken: string, corpo: Record<string, unknown>): Promise<number> {
  const id = idDaResposta(await requisicao('/produtos', accessToken, { metodo: 'POST', corpo }))
  if (!id) throw new ErroApiOlist('A Olist não devolveu o id do produto criado.', 502)
  return id
}

/** Tipo 24 da Olist = "Olist Envios". */
const TIPO_OLIST_ENVIOS = 24
let formaOlistEnvios: { id: number | null; lidaEm: number } | null = null

/**
 * Forma de envio "Olist Envios" habilitada na conta, ou null (não achou ou o app do CRM não lê
 * Forma de Envio — aí a equipe escolhe na Olist). Guardada por 10 min na memória da função.
 */
export async function acharFormaOlistEnvios(accessToken: string): Promise<number | null> {
  if (formaOlistEnvios && Date.now() - formaOlistEnvios.lidaEm < 10 * 60_000) return formaOlistEnvios.id
  let id: number | null = null
  try {
    const pagina = (await requisicao(`/formas-envio?limit=100`, accessToken)) as {
      itens?: Array<{ id?: number; tipo?: number | string | null; situacao?: number | string | null }>
    } | null
    const achada = (pagina?.itens ?? []).find((f) => Number(f.tipo) === TIPO_OLIST_ENVIOS && Number(f.situacao) === 1 && typeof f.id === 'number')
    id = achada?.id ?? null
  } catch (erro) {
    if (!(erro instanceof ErroApiOlist && (erro.status === 403 || erro.status === 404))) throw erro
  }
  formaOlistEnvios = { id, lidaEm: Date.now() }
  return id
}

/** Cria o pedido de venda "PRM-…" na Olist. Devolve o id e o número do pedido lá. */
export async function criarPedidoOlist(accessToken: string, corpo: Record<string, unknown>): Promise<{ id: number; numero: number | null }> {
  const r = (await requisicao('/pedidos', accessToken, { metodo: 'POST', corpo })) as { numeroPedido?: number | string | null } | null
  const id = idDaResposta(r)
  if (!id) throw new ErroApiOlist('A Olist não devolveu o id do pedido criado.', 502)
  const numero = Number(r?.numeroPedido)
  return { id, numero: Number.isSafeInteger(numero) && numero > 0 ? numero : null }
}

export type NotaOlist = { id: number; numero: string | null; serie: string | null }

/** Situação de um pedido e a nota dele, se já tiver (para não gerar duas). */
export async function obterNotaDoPedidoOlist(accessToken: string, pedidoId: number): Promise<{ situacao: number | null; numero: number | null; nota: NotaOlist | null }> {
  const p = (await requisicao(`/pedidos/${pedidoId}`, accessToken)) as {
    situacao?: number | string | null
    numeroPedido?: number | string | null
    idNotaFiscal?: number | string | null
    notaFiscal?: { id?: number | string | null; numero?: string | number | null; serie?: string | number | null } | null
  } | null
  const idNota = Number(p?.notaFiscal?.id ?? p?.idNotaFiscal)
  const numero = Number(p?.numeroPedido)
  return {
    situacao: p?.situacao === null || p?.situacao === undefined ? null : Number(p.situacao),
    numero: Number.isSafeInteger(numero) && numero > 0 ? numero : null,
    nota:
      Number.isSafeInteger(idNota) && idNota > 0
        ? { id: idNota, numero: p?.notaFiscal?.numero ? String(p.notaFiscal.numero) : null, serie: p?.notaFiscal?.serie ? String(p.notaFiscal.serie) : null }
        : null,
  }
}

/** Gera a NF-e (modelo 55) do pedido. Ela fica pendente: a equipe emite na Olist. */
export async function gerarNotaDoPedidoOlist(accessToken: string, pedidoId: number): Promise<NotaOlist> {
  if (!Number.isSafeInteger(pedidoId) || pedidoId <= 0) throw new EscritaBloqueadaOlist('Bloqueado: pedido inválido para gerar a nota.')
  const r = (await requisicao(`/pedidos/${pedidoId}/gerar-nota-fiscal`, accessToken, { metodo: 'POST', corpo: { modelo: 55 } })) as {
    numero?: string | number | null
    serie?: string | number | null
  } | null
  const id = idDaResposta(r)
  if (!id) throw new ErroApiOlist('A Olist não devolveu o id da nota gerada.', 502)
  return { id, numero: r?.numero ? String(r.numero) : null, serie: r?.serie ? String(r.serie) : null }
}
