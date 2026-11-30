import { CORES_CERVEJA_LENTA, FONTE_EMAIL } from '../base-template'
import { comUtm, htmlDoPreco, type ColecaoDaLoja, type ProdutoDaLoja } from '../loja'
import { escaparHtml } from '../variaveis'

/**
 * Blocos de loja do editor (Shopify): "Produto", "Vitrine" e "Coleção". Ao soltar o bloco, o
 * editor abre a busca na loja; o escolhido entra no lugar do bloco provisório (MJML abaixo).
 *
 * Regras: MJML sem tag auto-fechada (ver base-template.ts) e sem estilo inline dentro dos textos
 * (cor, fonte e tamanho vão nos atributos do mj-text — o GrapesJS mexe em estilo de elemento interno).
 * O preço vai marcado (htmlDoPreco): a campanha troca pelo de agora e a revisão confere. O texto do
 * preço é do CRM — oferta escrita à mão vai num texto à parte (o preço é reescrito na campanha).
 */

export type TipoBlocoLoja = 'produto' | 'vitrine' | 'colecao'

const { verde, branco, texto, textoSuave } = CORES_CERVEJA_LENTA

const icone = (caminho: string) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" style="fill:none">${caminho}</svg>`

const atributo = (valor: string) => escaparHtml(valor)

/** Marca do bloco provisório: o editor não deixa salvar o layout com ele (ver editor-email.tsx). */
export const CLASSE_PROVISORIO = 'cl-loja-provisorio'

/** Bloco provisório: some quando o produto é escolhido (ou quando a escolha é cancelada). */
const PROVISORIO = (rotulo: string) =>
  `<mj-section css-class="${CLASSE_PROVISORIO}" background-color="${branco}" padding="16px 0"><mj-column><mj-text align="center" font-family="${FONTE_EMAIL}" font-size="14px" line-height="22px" color="${textoSuave}">${rotulo}</mj-text></mj-column></mj-section>`

export const CATEGORIA_LOJA = { id: 'loja', label: 'Loja (Shopify)', open: true }

export const BLOCOS_LOJA: Array<{ id: string; tipo: TipoBlocoLoja; label: string; media: string; content: string }> = [
  {
    id: 'cl-loja-produto',
    tipo: 'produto',
    label: 'Produto da loja',
    media: icone('<path d="M6 2h12l2 6H4z"/><path d="M4 8v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8"/><path d="M9 12a3 3 0 0 0 6 0"/>'),
    content: PROVISORIO('Escolhendo o produto na loja…'),
  },
  {
    id: 'cl-loja-vitrine',
    tipo: 'vitrine',
    label: 'Vitrine (2 a 4)',
    media: icone('<rect x="2" y="4" width="6" height="16" rx="1"/><rect x="9" y="4" width="6" height="16" rx="1"/><rect x="16" y="4" width="6" height="16" rx="1"/>'),
    content: PROVISORIO('Escolhendo os produtos da vitrine…'),
  },
  {
    id: 'cl-loja-colecao',
    tipo: 'colecao',
    label: 'Coleção (estilo ou cervejaria)',
    media: icone('<path d="M3 7h18"/><path d="M5 7l1-4h12l1 4"/><rect x="3" y="7" width="18" height="14" rx="2"/><path d="M8 12h8M8 16h5"/>'),
    content: PROVISORIO('Escolhendo a coleção…'),
  },
]

export const TIPO_DO_BLOCO_LOJA: Record<string, TipoBlocoLoja> = Object.fromEntries(BLOCOS_LOJA.map((b) => [b.id, b.tipo]))

const botao = (href: string, rotulo: string, tamanho: 'grande' | 'pequeno', padding: string) =>
  `<mj-button href="${atributo(href)}" background-color="${verde}" color="${branco}" font-family="${FONTE_EMAIL}" font-size="${tamanho === 'grande' ? '15px' : '13px'}" font-weight="700" border-radius="6px" inner-padding="${tamanho === 'grande' ? '14px 32px' : '10px 18px'}" padding="${padding}">${escaparHtml(rotulo)}</mj-button>`

/** Cartão de um produto dentro de uma coluna (imagem com link, nome, preço marcado e "Comprar"). */
function cartao(p: ProdutoDaLoja, tamanho: 'grande' | 'pequeno'): string {
  const link = comUtm(p.url)
  const grande = tamanho === 'grande'
  const imagem = p.imagem
    ? `<mj-image src="${atributo(p.imagem)}" href="${atributo(link)}" alt="${atributo(p.titulo)}" ${grande ? 'width="260px" ' : ''}padding="${grande ? '8px 24px' : '8px'}"></mj-image>`
    : ''
  const nome = `<mj-text align="center" font-family="${FONTE_EMAIL}" font-size="${grande ? '18px' : '14px'}" line-height="${grande ? '26px' : '20px'}" font-weight="700" color="${texto}" padding="${grande ? '8px 24px 0' : '4px 8px 0'}">${escaparHtml(p.titulo)}</mj-text>`
  const preco = `<mj-text align="center" font-family="${FONTE_EMAIL}" font-size="${grande ? '20px' : '16px'}" line-height="${grande ? '28px' : '22px'}" font-weight="700" color="${verde}" padding="${grande ? '4px 24px 0' : '2px 8px 0'}">${htmlDoPreco(p)}</mj-text>`
  return imagem + nome + preco + botao(link, 'Comprar', tamanho, grande ? '16px 24px 8px' : '10px 8px 8px')
}

/** Bloco "Produto": um produto em destaque. */
export function mjmlProduto(p: ProdutoDaLoja): string {
  return `<mj-section background-color="${branco}" padding="16px 0"><mj-column>${cartao(p, 'grande')}</mj-column></mj-section>`
}

/** Linha de 2 a 4 produtos lado a lado (no celular, um embaixo do outro). */
function linhaDeProdutos(produtos: ProdutoDaLoja[], padding: string): string {
  const colunas = produtos.map((p) => `<mj-column padding="0 4px">${cartao(p, 'pequeno')}</mj-column>`).join('')
  return `<mj-section background-color="${branco}" padding="${padding}">${colunas}</mj-section>`
}

/** Bloco "Vitrine": 2 a 4 produtos escolhidos. */
export function mjmlVitrine(produtos: ProdutoDaLoja[]): string {
  return linhaDeProdutos(produtos.slice(0, 4), '16px 8px')
}

/** Bloco "Coleção": título, os mais vendidos escolhidos e o botão para ver a coleção inteira. */
export function mjmlColecao(colecao: ColecaoDaLoja, produtos: ProdutoDaLoja[]): string {
  const titulo = `<mj-section background-color="${branco}" padding="16px 0 0"><mj-column><mj-text align="center" font-family="${FONTE_EMAIL}" font-size="22px" line-height="30px" font-weight="700" color="${verde}" padding="8px 24px 0">${escaparHtml(colecao.titulo)}</mj-text><mj-text align="center" font-family="${FONTE_EMAIL}" font-size="14px" line-height="22px" color="${textoSuave}" padding="2px 24px 8px">Os mais pedidos no Cerveja Lenta.</mj-text></mj-column></mj-section>`
  const verTodos = `<mj-section background-color="${branco}" padding="0 0 16px"><mj-column>${botao(comUtm(colecao.url), 'Ver todos', 'grande', '8px 24px 8px')}</mj-column></mj-section>`
  return titulo + linhaDeProdutos(produtos.slice(0, 4), '0 8px') + verTodos
}
