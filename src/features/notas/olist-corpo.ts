/**
 * Nota fiscal do Grupo VIP na Olist — regras puras, sem rede: o que vai no cadastro do cliente,
 * no produto "#VIP" e no pedido de venda, e o que a trava de escrita da Olist aceita para a nota.
 * Quem fala com a Olist é ./olist (a partir da linha de notas_vip_olist que a equipe pediu).
 *
 * Decisão do dono da loja (2026-12-16): a nota serve só para usar o Olist Envios. Por isso cada
 * cerveja do CRM vira, na Olist, um produto À PARTE — "#VIP <nome>", SKU "VIP-…", SEM controle de
 * estoque —, reaproveitado nas notas seguintes. Os produtos originais nunca entram no pedido:
 * a baixa das cervejas continua sendo a do CRM, e o pedido da Olist não mexe em estoque nenhum.
 */

/** Começo da descrição de todo produto que o CRM cria na Olist para a nota ("#VIP Cerveja ..."). */
export const PREFIXO_DESCRICAO_VIP = '#VIP '
/** Começo do SKU desses produtos (nunca colide com os SKUs originais da loja). */
export const PREFIXO_SKU_VIP = 'VIP-'
/** Ordem de compra do pedido na Olist: o número do pedido do CRM ("PRM-10020"). */
export const PREFIXO_ORDEM_DE_COMPRA = 'PRM-'

/** Limites da Olist (descrição de produto e nome de contato). */
const MAX_DESCRICAO = 120
const MAX_SKU = 60

/**
 * Dados fiscais de uma lata/garrafa de cerveja nacional, como estão nas cervejas da loja na
 * Olist (conferido em 2026-12-16): NCM 2203.00.00, origem 0, unidade UN, 7 × 16 × 7 cm.
 * Peso: a regra da loja para o frete, 500 g por cerveja.
 */
export const FISCAL_PADRAO_CERVEJA: DadosFiscais = {
  ncm: '2203.00.00',
  origem: 0,
  unidade: 'UN',
  cest: null,
  larguraCm: 7,
  alturaCm: 16,
  comprimentoCm: 7,
}
export const PESO_POR_CERVEJA_KG = 0.5

export type DadosFiscais = {
  ncm: string
  /** 0 nacional, 1/2 estrangeira... (tabela da NF-e). */
  origem: number
  unidade: string
  cest: string | null
  larguraCm: number
  alturaCm: number
  comprimentoCm: number
}

const somenteDigitos = (texto: string | null | undefined) => (texto ?? '').replace(/\D/g, '')
const textoOuNulo = (texto: string | null | undefined) => (texto ?? '').trim() || null

/** CPF com 11 dígitos, não repetidos, e os dois dígitos verificadores certos. */
export function cpfValido(cpf: string | null | undefined): boolean {
  const d = somenteDigitos(cpf)
  if (d.length !== 11 || /^(\d)\1{10}$/.test(d)) return false
  for (const posicao of [9, 10]) {
    let soma = 0
    for (let i = 0; i < posicao; i++) soma += Number(d[i]) * (posicao + 1 - i)
    const dv = ((soma * 10) % 11) % 10
    if (dv !== Number(d[posicao])) return false
  }
  return true
}

/** 52998224725 → 529.982.247-25 */
export const cpfFormatado = (cpf: string) => somenteDigitos(cpf).replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4')
/** Minúsculas, sem acento e com um espaço só entre as palavras. */
const normal = (texto: string | null | undefined) =>
  (texto ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim()

/** Mesmo nome, ignorando maiúsculas, acentos e espaços (nome vazio nunca bate). */
export function mesmoNome(a: string | null | undefined, b: string | null | undefined): boolean {
  const x = normal(a)
  return x !== '' && x === normal(b)
}

/** Rua sem o tipo na frente ("R. ", "Av ") e só letras e números: "R. São João" = "Rua Sao Joao". */
const ruaComparavel = (rua: string | null | undefined) =>
  normal(rua)
    .replace(/^(rua|r|avenida|av|alameda|al|travessa|tv|trav|estrada|estr|est|rodovia|rod|praca|pca|largo|lgo|via)\b\.?\s*/, '')
    .replace(/[^a-z0-9]/g, '')
const soLetrasENumeros = (texto: string | null | undefined) => normal(texto).replace(/[^a-z0-9]/g, '')

/** Endereço do contato da Olist (a lista e o detalhe de /contatos trazem assim). */
export type EnderecoDoContatoOlist = { endereco?: string | null; numero?: string | null; cep?: string | null } | null | undefined

/** O endereço do contato é o do pedido? Compara CEP, rua (sem "Rua"/"Av.") e número. */
export function mesmoEndereco(contato: EnderecoDoContatoOlist, pedido: EnderecoDoPedido): boolean {
  const cep = somenteDigitos(pedido.cep)
  return (
    cep.length === 8 &&
    somenteDigitos(contato?.cep) === cep &&
    ruaComparavel(contato?.endereco) === ruaComparavel(pedido.logradouro) &&
    soLetrasENumeros(contato?.numero) === soLetrasENumeros(pedido.numero)
  )
}

export type ContatoParaConferir = { id?: number; nome?: string | null; endereco?: EnderecoDoContatoOlist }

/**
 * O que o contato da Olist (com o CPF do cliente) tem de diferente do CRM: vazio = pode usar.
 * A NF-e sai no nome e endereço do CONTATO, e na Olist um CPF pode estar em contato de outra
 * pessoa ou com endereço antigo (teste de 2026-12-17: a nota saiu no nome errado). Decisão do dono
 * da loja (2026-12-17): o CRM NÃO altera contatos da Olist — se algo difere, para e avisa.
 */
export function diferencasDoContato(contato: ContatoParaConferir, cliente: { nome: string }, endereco: EnderecoDoPedido): Array<'nome' | 'endereço'> {
  const diferencas: Array<'nome' | 'endereço'> = []
  if (!mesmoNome(contato.nome, cliente.nome)) diferencas.push('nome')
  if (!mesmoEndereco(contato.endereco, endereco)) diferencas.push('endereço')
  return diferencas
}

/**
 * Aviso do cartão quando o CPF já está na Olist em contato(s) diferente(s) do cadastro do CRM.
 * Não mostra o CPF. Nada foi enviado: a equipe corrige o contato na Olist e tenta de novo.
 */
export function avisoDeContatoDiferente(contatos: ContatoParaConferir[], cliente: { nome: string }, endereco: EnderecoDoPedido): string {
  const descricao = (c: ContatoParaConferir) => {
    const dif = diferencasDoContato(c, cliente, endereco)
    const detalhe = [c.id ? `nº ${c.id}` : '', dif.length ? `${dif.join(' e ')} diferente${dif.length > 1 ? 's' : ''}` : ''].filter(Boolean).join(': ')
    return `“${(c.nome ?? '').trim() || 'sem nome'}”${detalhe ? ` (${detalhe})` : ''}`
  }
  const lista = contatos.slice(0, 3).map(descricao)
  const onde = lista.length > 1 ? `nos contatos ${lista.slice(0, -1).join(', ')} e ${lista[lista.length - 1]}` : `no contato ${lista[0] ?? '(não identificado)'}`
  const qual = lista.length > 1 ? 'um deles' : 'esse contato'
  return (
    `Nada foi enviado à Olist. O CPF deste cliente já está cadastrado lá ${onde}. ` +
    `Na Olist, deixe ${qual} com o nome “${cliente.nome.trim()}” e o endereço deste pedido (ou corrija o cadastro do cliente aqui) e clique em Tentar de novo.`
  ).slice(0, 500)
}

/** id do contato que a Olist diz já ter o CPF (resposta 409 de POST /contatos: campo "idContatoExistente"). */
export function idDoContatoExistente(corpoDoErro: string | null | undefined): number | null {
  try {
    const json = JSON.parse(corpoDoErro ?? '') as { detalhes?: Array<{ campo?: unknown; mensagem?: unknown }> }
    const item = (json.detalhes ?? []).find((d) => d?.campo === 'idContatoExistente')
    const id = Number(item?.mensagem)
    return Number.isSafeInteger(id) && id > 0 ? id : null
  } catch {
    return null
  }
}

/** 04567892 → 04567-892 */
const cepFormatado = (cep: string | null | undefined) => somenteDigitos(cep).replace(/^(\d{5})(\d{3})$/, '$1-$2')

/** WhatsApp do CRM (5511987654321) → "(11) 98765-4321". Número fora do padrão: null. */
export function telefoneDoWhatsapp(whatsapp: string | null | undefined): string | null {
  const d = somenteDigitos(whatsapp).replace(/^55(?=\d{10,11}$)/, '')
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`
  return null
}

/** "Cerveja Dogma American IPA" → "#VIP Cerveja Dogma American IPA" (até 120 letras). */
export function descricaoVip(nome: string): string {
  const limpo = nome.replace(/^#vip\s*/i, '').replace(/\s+/g, ' ').trim()
  return `${PREFIXO_DESCRICAO_VIP}${limpo}`.slice(0, MAX_DESCRICAO).trim()
}

/**
 * SKU do produto #VIP: "VIP-" + o SKU da cerveja no CRM (quando tem) ou o começo do id dela.
 * `sufixo`: para quando o #VIP anterior foi excluído na Olist e o SKU antigo ficou preso lá.
 */
export function skuVip(produto: { id: string; sku: string | null }, sufixo?: string): string {
  const base = (produto.sku ?? '').trim().replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || produto.id.replace(/-/g, '').slice(0, 8).toUpperCase()
  const sku = `${PREFIXO_SKU_VIP}${base}`.slice(0, MAX_SKU - (sufixo ? sufixo.length + 1 : 0))
  return sufixo ? `${sku}-${sufixo}` : sku
}

/** O produto da Olist é um #VIP que o CRM pode usar na nota (e não um original da loja). */
export function ehProdutoVip(p: { descricao: string | null; sku: string | null; controlaEstoque: boolean; situacao: string | null }): boolean {
  return Boolean(p.descricao?.startsWith(PREFIXO_DESCRICAO_VIP.trim()) && p.sku?.startsWith(PREFIXO_SKU_VIP) && !p.controlaEstoque && p.situacao !== 'E')
}

/** Corpo do POST /produtos: produto simples, sem controle de estoque, com os dados fiscais. */
export function corpoProdutoVip(dados: { sku: string; nome: string; preco: number; unidades: number; fiscal: DadosFiscais }) {
  const peso = Math.round(Math.max(1, dados.unidades) * PESO_POR_CERVEJA_KG * 1000) / 1000
  return {
    sku: dados.sku,
    descricao: descricaoVip(dados.nome),
    tipo: 'S',
    unidade: dados.fiscal.unidade,
    ncm: dados.fiscal.ncm,
    origem: dados.fiscal.origem,
    ...(dados.fiscal.cest ? { codigoEspecificadorSubstituicaoTributaria: dados.fiscal.cest } : {}),
    precos: { preco: Math.max(0, Math.round(dados.preco * 100) / 100) },
    dimensoes: {
      largura: dados.fiscal.larguraCm,
      altura: dados.fiscal.alturaCm,
      comprimento: dados.fiscal.comprimentoCm,
      pesoLiquido: peso,
      pesoBruto: peso,
    },
    estoque: { controlar: false },
    observacoes: 'Criado pelo Prometheus CRM só para a nota fiscal do Grupo VIP (Olist Envios). Sem controle de estoque: a baixa da cerveja é feita pelo CRM no produto original.',
  }
}

/**
 * Dados fiscais copiados do produto original da cerveja na Olist (quando ela é vinculada). O que
 * faltar fica com o padrão de lata/garrafa de cerveja.
 */
export function fiscalDoOriginal(original: {
  ncm?: string | null
  origem?: string | number | null
  unidade?: string | null
  cest?: string | null
  dimensoes?: { largura?: number | null; altura?: number | null; comprimento?: number | null } | null
} | null): DadosFiscais {
  if (!original) return FISCAL_PADRAO_CERVEJA
  const origem = Number(original.origem)
  const medida = (v: number | null | undefined, padrao: number) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : padrao)
  return {
    ncm: somenteDigitos(original.ncm).length === 8 ? String(original.ncm).trim() : FISCAL_PADRAO_CERVEJA.ncm,
    origem: Number.isInteger(origem) && origem >= 0 && origem <= 8 ? origem : FISCAL_PADRAO_CERVEJA.origem,
    unidade: textoOuNulo(original.unidade)?.slice(0, 6) ?? FISCAL_PADRAO_CERVEJA.unidade,
    cest: somenteDigitos(original.cest).length === 7 ? String(original.cest).trim() : null,
    larguraCm: medida(original.dimensoes?.largura, FISCAL_PADRAO_CERVEJA.larguraCm),
    alturaCm: medida(original.dimensoes?.altura, FISCAL_PADRAO_CERVEJA.alturaCm),
    comprimentoCm: medida(original.dimensoes?.comprimento, FISCAL_PADRAO_CERVEJA.comprimentoCm),
  }
}

export type EnderecoDoPedido = {
  cep?: string | null
  logradouro?: string | null
  numero?: string | null
  complemento?: string | null
  bairro?: string | null
  cidade?: string | null
  uf?: string | null
}

/** O que falta no endereço de entrega para a nota (a mesma regra de pedir_nota_vip_olist). */
export function faltaNoEndereco(endereco: EnderecoDoPedido | null | undefined): string[] {
  const e = endereco ?? {}
  const vazio = (v: string | null | undefined) => !(v ?? '').trim()
  return [
    somenteDigitos(e.cep).length !== 8 && 'CEP',
    vazio(e.logradouro) && 'rua',
    vazio(e.numero) && 'número',
    vazio(e.bairro) && 'bairro',
    vazio(e.cidade) && 'cidade',
    !/^[A-Z]{2}$/.test(e.uf ?? '') && 'UF',
  ].filter((f): f is string => Boolean(f))
}

/** Corpo do POST /contatos: pessoa física com o CPF e o endereço do pedido. */
export function corpoContatoVip(cliente: { nome: string; cpf: string; whatsapp: string | null; email: string | null }, endereco: EnderecoDoPedido) {
  const celular = telefoneDoWhatsapp(cliente.whatsapp)
  const email = textoOuNulo(cliente.email)
  return {
    nome: cliente.nome.trim().slice(0, 120),
    tipoPessoa: 'F',
    cpfCnpj: cpfFormatado(cliente.cpf),
    ...(celular ? { celular } : {}),
    ...(email ? { email } : {}),
    endereco: {
      endereco: (endereco.logradouro ?? '').trim(),
      numero: (endereco.numero ?? '').trim(),
      ...(textoOuNulo(endereco.complemento) ? { complemento: textoOuNulo(endereco.complemento) } : {}),
      bairro: (endereco.bairro ?? '').trim(),
      municipio: (endereco.cidade ?? '').trim(),
      cep: cepFormatado(endereco.cep),
      uf: (endereco.uf ?? '').trim().toUpperCase(),
    },
    observacoes: 'Cadastrado pelo Prometheus CRM (Grupo VIP).',
  }
}

export type ItemDaNota = { olistId: number; quantidade: number; valorUnitario: number }

/** Soma do pedido como a Olist vai calcular: itens + frete − desconto (centavos exatos). */
export function totalDaNota(itens: ItemDaNota[], frete: number, desconto: number): number {
  const centavos = itens.reduce((s, i) => s + Math.round(i.valorUnitario * 100) * i.quantidade, 0) + Math.round(frete * 100) - Math.round(desconto * 100)
  return centavos / 100
}

/** Corpo do POST /pedidos: o pedido do CRM com os produtos #VIP, o frete e o endereço de entrega. */
export function corpoPedidoVip(dados: {
  idContato: number
  numeroCrm: number
  /** "AAAA-MM-DD" (dia de Brasília). */
  data: string
  cliente: { nome: string; cpf: string; whatsapp: string | null }
  endereco: EnderecoDoPedido
  itens: ItemDaNota[]
  frete: number
  desconto: number
  /** Forma de envio "Olist Envios" da conta (null: a equipe escolhe na Olist). */
  formaEnvioId: number | null
}) {
  const fone = telefoneDoWhatsapp(dados.cliente.whatsapp)
  return {
    idContato: dados.idContato,
    data: dados.data,
    numeroOrdemCompra: `${PREFIXO_ORDEM_DE_COMPRA}${dados.numeroCrm}`,
    enderecoEntrega: {
      endereco: (dados.endereco.logradouro ?? '').trim(),
      enderecoNro: (dados.endereco.numero ?? '').trim(),
      ...(textoOuNulo(dados.endereco.complemento) ? { complemento: textoOuNulo(dados.endereco.complemento) } : {}),
      bairro: (dados.endereco.bairro ?? '').trim(),
      municipio: (dados.endereco.cidade ?? '').trim(),
      cep: cepFormatado(dados.endereco.cep),
      uf: (dados.endereco.uf ?? '').trim().toUpperCase(),
      ...(fone ? { fone } : {}),
      nomeDestinatario: dados.cliente.nome.trim().slice(0, 120),
      cpfCnpj: cpfFormatado(dados.cliente.cpf),
      tipoPessoa: 'F',
    },
    itens: dados.itens.map((i) => ({ produto: { id: i.olistId }, quantidade: i.quantidade, valorUnitario: Math.round(i.valorUnitario * 100) / 100 })),
    valorFrete: Math.round(dados.frete * 100) / 100,
    valorDesconto: Math.round(dados.desconto * 100) / 100,
    ...(dados.formaEnvioId ? { transportador: { fretePorConta: 'R', formaEnvio: { id: dados.formaEnvioId } } } : {}),
    observacoes: `Grupo VIP · pedido #${PREFIXO_ORDEM_DE_COMPRA}${dados.numeroCrm} do Prometheus CRM`,
    observacoesInternas:
      'Criado pelo Prometheus CRM só para a nota e o Olist Envios. Os produtos #VIP não controlam estoque: a baixa das cervejas já foi feita pelo CRM nos produtos originais.',
  }
}

// -----------------------------------------------------------------------------
// Trava de escrita: o que a nota do Grupo VIP pode mandar à Olist
// -----------------------------------------------------------------------------

const CAMPOS_CONTATO = new Set(['nome', 'tipoPessoa', 'cpfCnpj', 'celular', 'email', 'endereco', 'observacoes'])
const CAMPOS_ENDERECO_CONTATO = new Set(['endereco', 'numero', 'complemento', 'bairro', 'municipio', 'cep', 'uf'])
const CAMPOS_PRODUTO = new Set(['sku', 'descricao', 'tipo', 'unidade', 'ncm', 'origem', 'codigoEspecificadorSubstituicaoTributaria', 'precos', 'dimensoes', 'estoque', 'observacoes'])
const CAMPOS_DIMENSOES = new Set(['largura', 'altura', 'comprimento', 'pesoLiquido', 'pesoBruto'])
const CAMPOS_PEDIDO = new Set(['idContato', 'data', 'numeroOrdemCompra', 'enderecoEntrega', 'itens', 'valorFrete', 'valorDesconto', 'transportador', 'observacoes', 'observacoesInternas'])
const CAMPOS_ENTREGA = new Set(['endereco', 'enderecoNro', 'complemento', 'bairro', 'municipio', 'cep', 'uf', 'fone', 'nomeDestinatario', 'cpfCnpj', 'tipoPessoa'])

const ehObjeto = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === 'object' && !Array.isArray(v)
const sobra = (obj: Record<string, unknown>, permitidos: Set<string>) => Object.keys(obj).filter((c) => !permitidos.has(c))
const idValido = (v: unknown) => typeof v === 'number' && Number.isSafeInteger(v) && v > 0
const valorValido = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v < 1_000_000

export const GERAR_NOTA_DO_PEDIDO = /^\/pedidos\/\d+\/gerar-nota-fiscal$/

/**
 * Escritas da nota do Grupo VIP (autorizadas pelo dono da loja em 2026-12-16). Devolve:
 *   undefined — o caminho não é da nota (a trava geral decide);
 *   null      — permitido;
 *   texto     — bloqueado, com o motivo.
 * Nunca permite alterar nada que já existe na Olist: só CRIAR cliente, produto #VIP (sem estoque)
 * e pedido "PRM-…", e gerar a nota desse pedido. Emitir a nota e comprar a etiqueta ficam na Olist.
 */
export function motivoDoBloqueioDaNota(metodo: string, caminho: string, corpo: unknown): string | null | undefined {
  const rota = caminho.split('?')[0]
  if (metodo !== 'POST') return undefined

  if (rota === '/contatos') {
    if (!ehObjeto(corpo)) return 'cliente sem dados.'
    const extras = sobra(corpo, CAMPOS_CONTATO)
    if (extras.length) return `campo não permitido no cliente: ${extras.join(', ')}.`
    if (corpo.tipoPessoa !== 'F') return 'o cliente do Grupo VIP é pessoa física.'
    if (typeof corpo.nome !== 'string' || !corpo.nome.trim()) return 'cliente sem nome.'
    if (!cpfValido(typeof corpo.cpfCnpj === 'string' ? corpo.cpfCnpj : '')) return 'CPF inválido.'
    if (corpo.endereco !== undefined && (!ehObjeto(corpo.endereco) || sobra(corpo.endereco, CAMPOS_ENDERECO_CONTATO).length)) return 'endereço do cliente com campos não permitidos.'
    return null
  }

  if (rota === '/produtos') {
    if (!ehObjeto(corpo)) return 'produto sem dados.'
    const extras = sobra(corpo, CAMPOS_PRODUTO)
    if (extras.length) return `campo não permitido no produto: ${extras.join(', ')}.`
    if (typeof corpo.descricao !== 'string' || !corpo.descricao.startsWith(PREFIXO_DESCRICAO_VIP)) return `o CRM só cria produto com a descrição começando por "${PREFIXO_DESCRICAO_VIP.trim()}".`
    if (typeof corpo.sku !== 'string' || !corpo.sku.startsWith(PREFIXO_SKU_VIP) || corpo.sku.length > MAX_SKU) return `o CRM só cria produto com SKU começando por "${PREFIXO_SKU_VIP}".`
    if (corpo.tipo !== 'S') return 'o produto #VIP é simples.'
    if (!ehObjeto(corpo.estoque) || Object.keys(corpo.estoque).length !== 1 || corpo.estoque.controlar !== false) return 'o produto #VIP não pode controlar estoque.'
    if (!ehObjeto(corpo.precos) || sobra(corpo.precos, new Set(['preco'])).length || !valorValido(corpo.precos.preco)) return 'preço do produto inválido.'
    if (corpo.dimensoes !== undefined && (!ehObjeto(corpo.dimensoes) || sobra(corpo.dimensoes, CAMPOS_DIMENSOES).length)) return 'medidas do produto com campos não permitidos.'
    return null
  }

  if (rota === '/pedidos') {
    if (!ehObjeto(corpo)) return 'pedido sem dados.'
    const extras = sobra(corpo, CAMPOS_PEDIDO)
    if (extras.length) return `campo não permitido no pedido: ${extras.join(', ')}.`
    if (typeof corpo.numeroOrdemCompra !== 'string' || !new RegExp(`^${PREFIXO_ORDEM_DE_COMPRA}\\d+$`).test(corpo.numeroOrdemCompra)) return `o pedido precisa da ordem de compra "${PREFIXO_ORDEM_DE_COMPRA}<número do CRM>".`
    if (!idValido(corpo.idContato)) return 'pedido sem cliente.'
    if (!Array.isArray(corpo.itens) || corpo.itens.length === 0 || corpo.itens.length > 100) return 'pedido sem itens.'
    for (const item of corpo.itens) {
      if (!ehObjeto(item) || sobra(item, new Set(['produto', 'quantidade', 'valorUnitario'])).length) return 'item com campos não permitidos.'
      if (!ehObjeto(item.produto) || sobra(item.produto, new Set(['id'])).length || !idValido(item.produto.id)) return 'item sem produto.'
      if (typeof item.quantidade !== 'number' || !Number.isInteger(item.quantidade) || item.quantidade < 1 || item.quantidade > 1000) return 'quantidade inválida.'
      if (!valorValido(item.valorUnitario)) return 'valor do item inválido.'
    }
    if (!valorValido(corpo.valorFrete) || !valorValido(corpo.valorDesconto)) return 'frete ou desconto inválido.'
    if (!ehObjeto(corpo.enderecoEntrega) || sobra(corpo.enderecoEntrega, CAMPOS_ENTREGA).length) return 'endereço de entrega com campos não permitidos.'
    if (corpo.transportador !== undefined) {
      const t = corpo.transportador
      if (!ehObjeto(t) || sobra(t, new Set(['fretePorConta', 'formaEnvio'])).length || !ehObjeto(t.formaEnvio) || !idValido(t.formaEnvio.id)) return 'forma de envio inválida.'
    }
    return null
  }

  if (GERAR_NOTA_DO_PEDIDO.test(rota)) {
    if (!ehObjeto(corpo) || Object.keys(corpo).length !== 1 || corpo.modelo !== 55) return 'a nota do pedido é só o modelo 55 (NF-e).'
    return null
  }

  return undefined
}

// Nota na lista de Pedidos (emissão em lote) -------------------------------------------------------

/**
 * Como o pedido aparece na lista de Pedidos quanto à nota do Grupo VIP:
 * liberado (nota emitida: pode enviar) · gerando · erro (a última tentativa falhou) ·
 * pronto (dá para emitir) · bloqueado (falta algo no pedido; o motivo vai no selo).
 */
export type NotaNaLista =
  | { tipo: 'liberado'; numero: string | null }
  | { tipo: 'gerando' }
  | { tipo: 'erro'; erro: string; emLote: boolean }
  | { tipo: 'pronto' }
  | { tipo: 'bloqueado'; motivo: string }

export type PedidoParaNota = {
  canal: string | null
  status: string | null
  status_pagamento: string | null
  caixa: string | null
  frete: string | null
  cpf: string | null
  endereco_entrega: EnderecoDoPedido | null
}

export type NotaParaLista = {
  situacao: string
  olist_nota_numero: string | null
  olist_pedido_id: number | null
  erro: string | null
  erro_incerto: boolean
  pedida_em: string
  iniciada_em: string | null
  /** O pedido da Olist desta nota foi cancelado lá: vale como sem nota. */
  canceladoNaOlist: boolean
}

/** Quanto tempo um pedido de nota "pedida/enviando" conta como em andamento (o mesmo do banco). */
export const ESPERA_DA_NOTA_MS = 5 * 60_000

/**
 * null = o pedido não entra na nota (não é do Grupo VIP, foi cancelado ou não está pago).
 * As mesmas conferências de pedir_nota_vip_olist, para a lista não oferecer o que o banco recusa.
 */
export function notaNaLista(p: PedidoParaNota, nota: NotaParaLista | null, agora = Date.now()): NotaNaLista | null {
  if (p.canal !== 'grupo_vip' || p.status === 'cancelado') return null
  const valida = nota && !nota.canceladoNaOlist ? nota : null
  if (valida?.situacao === 'nota_gerada') return { tipo: 'liberado', numero: valida.olist_nota_numero }
  const emAndamento = valida && (valida.situacao === 'pedida' || valida.situacao === 'enviando')
  if (emAndamento && agora - Date.parse(valida.iniciada_em ?? valida.pedida_em) < ESPERA_DA_NOTA_MS) return { tipo: 'gerando' }
  if (p.status_pagamento !== 'pago') return null

  const motivo = !cpfValido(p.cpf)
    ? 'Sem CPF'
    : p.caixa === 'aberta'
      ? 'Caixa aberta'
      : p.frete === 'a_cotar'
        ? 'Frete a cotar'
        : faltaNoEndereco(p.endereco_entrega).length
          ? 'Endereço incompleto'
          : null
  if (motivo) return { tipo: 'bloqueado', motivo }

  // Envio que parou sem resposta da Olist (pode ter criado o pedido lá): só pelo pedido, com a conferência.
  const semResposta = Boolean(valida && (valida.erro_incerto || (valida.situacao === 'enviando' && !valida.olist_pedido_id)))
  if (semResposta) {
    return { tipo: 'erro', erro: 'O envio anterior ficou sem resposta da Olist. Abra o pedido e confira na Olist antes de tentar de novo.', emLote: false }
  }
  if (valida?.erro) return { tipo: 'erro', erro: valida.erro, emLote: true }
  if (emAndamento) return { tipo: 'erro', erro: 'O envio anterior parou. Tente de novo.', emLote: true }
  return { tipo: 'pronto' }
}

/** Entra na emissão em lote: pronto para emitir, ou tentar de novo o que falhou com certeza. */
export function podeEmitirEmLote(nota: NotaNaLista | null | undefined): boolean {
  return nota?.tipo === 'pronto' || (nota?.tipo === 'erro' && nota.emLote)
}
