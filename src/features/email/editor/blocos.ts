import type { Editor, RichTextEditorAction } from 'grapesjs'

import {
  ATRIBUTOS_TEXTO,
  CORES_CERVEJA_LENTA,
  FONTE_EMAIL,
  IMAGEM_DE_EXEMPLO,
  MJML_RODAPE,
  URL_LOJA,
} from '../base-template'
import { escaparHtml, VARIAVEIS } from '../variaveis'
import { BLOCOS_LOJA, CATEGORIA_LOJA } from './blocos-loja'

/**
 * Blocos do editor de layouts: os blocos MJML do grapesjs-mjml (com conteúdo em português e as
 * cores do Cerveja Lenta) + os blocos próprios (primeiro nome, link de descadastro, rodapé).
 * Também as ações da barra de texto (RTE) que inserem as variáveis.
 *
 * MJML sem tag auto-fechada (ver base-template.ts).
 */

const { verde, dourado, branco, textoSuave } = CORES_CERVEJA_LENTA

const CATEGORIAS = {
  cervejaLenta: { id: 'cerveja-lenta', label: 'Cerveja Lenta', open: true },
  estrutura: { id: 'estrutura', label: 'Estrutura', open: true },
  mais: { id: 'mais', label: 'Mais blocos', open: false },
} as const

type Categoria = keyof typeof CATEGORIAS

const categoria = (qual: Categoria) => ({ ...CATEGORIAS[qual] })

const ATRIBUTOS_BOTAO = `background-color="${verde}" color="${branco}" font-family="${FONTE_EMAIL}" font-size="15px" font-weight="700" border-radius="6px" inner-padding="14px 32px"`

const secao = (conteudo: string) =>
  `<mj-section background-color="${branco}" padding="16px 0"><mj-column>${conteudo}</mj-column></mj-section>`

/** Blocos do grapesjs-mjml que entram no editor (os demais ficam de fora para não confundir). */
export const BLOCOS_DO_PLUGIN = [
  'mj-1-column',
  'mj-2-columns',
  'mj-3-columns',
  'mj-text',
  'mj-button',
  'mj-image',
  'mj-divider',
  'mj-spacer',
  'mj-hero',
  'mj-social-group',
  'mj-navbar',
]

/** Sobrescreve rótulo, categoria e conteúdo dos blocos do plugin (opção `block` do grapesjs-mjml). */
export function ajustarBlocoDoPlugin(id: string): Record<string, unknown> {
  const texto = (conteudo: string) => `<mj-text ${ATRIBUTOS_TEXTO}>${conteudo}</mj-text>`
  switch (id) {
    case 'mj-1-column':
      return { label: '1 coluna', category: categoria('estrutura'), content: secao(texto('Escreva aqui.')) }
    case 'mj-2-columns':
      return {
        label: '2 colunas',
        category: categoria('estrutura'),
        content: `<mj-section background-color="${branco}" padding="16px 0"><mj-column>${texto('Coluna 1')}</mj-column><mj-column>${texto('Coluna 2')}</mj-column></mj-section>`,
      }
    case 'mj-3-columns':
      return {
        label: '3 colunas',
        category: categoria('estrutura'),
        content: `<mj-section background-color="${branco}" padding="16px 0"><mj-column>${texto('Coluna 1')}</mj-column><mj-column>${texto('Coluna 2')}</mj-column><mj-column>${texto('Coluna 3')}</mj-column></mj-section>`,
      }
    case 'mj-text':
      return { label: 'Texto', category: categoria('estrutura'), content: texto('Escreva o seu texto aqui.') }
    case 'mj-button':
      return {
        label: 'Botão',
        category: categoria('cervejaLenta'),
        content: `<mj-button href="${URL_LOJA}" ${ATRIBUTOS_BOTAO}>Ver na loja</mj-button>`,
      }
    case 'mj-image':
      return {
        label: 'Imagem',
        category: categoria('cervejaLenta'),
        content: `<mj-image src="${IMAGEM_DE_EXEMPLO}" alt="Descreva a imagem" padding="10px 25px"></mj-image>`,
      }
    case 'mj-divider':
      return {
        label: 'Separador',
        category: categoria('estrutura'),
        content: `<mj-divider border-color="${dourado}" border-width="1px" padding="10px 25px"></mj-divider>`,
      }
    case 'mj-spacer':
      return { label: 'Espaço', category: categoria('estrutura'), content: '<mj-spacer height="24px"></mj-spacer>' }
    case 'mj-hero':
      return {
        label: 'Destaque',
        category: categoria('mais'),
        content: `<mj-hero mode="fluid-height" background-color="${verde}" padding="48px 24px"><mj-text align="center" font-family="${FONTE_EMAIL}" font-size="30px" line-height="38px" font-weight="700" color="${branco}">Lançamento da semana</mj-text><mj-button href="${URL_LOJA}" background-color="${dourado}" color="${verde}" font-family="${FONTE_EMAIL}" font-size="15px" font-weight="700" border-radius="6px" inner-padding="14px 32px">Quero conhecer</mj-button></mj-hero>`,
      }
    case 'mj-social-group':
      return {
        label: 'Redes sociais',
        category: categoria('mais'),
        content: `<mj-social font-family="${FONTE_EMAIL}" font-size="13px" icon-size="24px" border-radius="12px" mode="horizontal"><mj-social-element name="instagram" href="https://www.instagram.com/">Instagram</mj-social-element><mj-social-element name="facebook" href="https://www.facebook.com/">Facebook</mj-social-element></mj-social>`,
      }
    case 'mj-navbar':
      return {
        label: 'Menu de links',
        category: categoria('mais'),
        content: `<mj-navbar><mj-navbar-link href="${URL_LOJA}" color="${verde}" font-family="${FONTE_EMAIL}">Loja</mj-navbar-link><mj-navbar-link href="${URL_LOJA}/cervejas" color="${verde}" font-family="${FONTE_EMAIL}">Cervejas</mj-navbar-link></mj-navbar>`,
      }
    default:
      return {}
  }
}

const icone = (caminho: string) =>
  // style="fill:none": o CSS do GrapesJS pinta todo svg de bloco (fill: currentColor).
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" style="fill:none">${caminho}</svg>`

/** Blocos próprios do Cerveja Lenta. */
const BLOCOS_PROPRIOS = [
  {
    id: 'cl-primeiro-nome',
    label: 'Primeiro nome',
    media: icone('<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7"/>'),
    content: `<mj-text font-family="${FONTE_EMAIL}" font-size="22px" line-height="30px" font-weight="700" color="${verde}">Olá, ${VARIAVEIS.primeiroNome}!</mj-text>`,
  },
  {
    id: 'cl-link-descadastro',
    label: 'Link de descadastro',
    media: icone('<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/><path d="m15 15 4 4m0-4-4 4"/>'),
    content: `<mj-text align="center" font-family="${FONTE_EMAIL}" font-size="12px" line-height="18px" color="${textoSuave}"><a href="${VARIAVEIS.linkDescadastro}" style="color:${verde};text-decoration:underline">Não quero mais receber e-mails</a></mj-text>`,
  },
  {
    id: 'cl-rodape',
    label: 'Rodapé do Cerveja Lenta',
    media: icone('<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 15h18"/><path d="M8 18h8"/>'),
    content: MJML_RODAPE,
  },
]

/** Ordem dos blocos na lateral (a categoria aparece na ordem do primeiro bloco dela). */
const ORDEM = [
  'cl-primeiro-nome',
  'mj-button',
  'mj-image',
  'cl-link-descadastro',
  'cl-rodape',
  'cl-loja-produto',
  'cl-loja-vitrine',
  'cl-loja-colecao',
  'mj-1-column',
  'mj-2-columns',
  'mj-3-columns',
  'mj-text',
  'mj-divider',
  'mj-spacer',
  'mj-hero',
  'mj-social-group',
  'mj-navbar',
]

/** Plugin do Cerveja Lenta: roda DEPOIS do grapesjs-mjml (os blocos dele já existem). */
export function pluginCervejaLenta(editor: Editor) {
  const blocos = editor.Blocks
  for (const bloco of BLOCOS_PROPRIOS) {
    blocos.add(bloco.id, { label: bloco.label, media: bloco.media, content: bloco.content, category: categoria('cervejaLenta') })
  }
  // Loja (Shopify): ao soltar, o editor abre a busca na loja (editor-email.tsx, evento block:drag:stop).
  for (const bloco of BLOCOS_LOJA) {
    blocos.add(bloco.id, { label: bloco.label, media: bloco.media, content: bloco.content, category: { ...CATEGORIA_LOJA } })
  }
  const colecao = blocos.getAll()
  const posicao = (id: string) => {
    const i = ORDEM.indexOf(id)
    return i === -1 ? ORDEM.length : i
  }
  const ordenados = [...colecao.models].sort((a, b) => posicao(String(a.getId())) - posicao(String(b.getId())))
  colecao.reset(ordenados)
}

const estiloAcao = 'width:auto;padding:0 7px;font-size:11px;font-weight:700;white-space:nowrap'

/** Ações da barra de texto: as padrão (com títulos em português) + as variáveis. */
export const ACOES_DA_BARRA_DE_TEXTO: Array<Partial<RichTextEditorAction> & { name: string }> = [
  { name: 'bold', attributes: { title: 'Negrito' } },
  { name: 'italic', attributes: { title: 'Itálico' } },
  { name: 'underline', attributes: { title: 'Sublinhado' } },
  { name: 'strikethrough', attributes: { title: 'Riscado' } },
  { name: 'link', attributes: { style: 'font-size:1.4rem;padding:0 4px 2px;', title: 'Link (o endereço fica em Configurações, à direita)' } },
  {
    name: 'primeiro-nome',
    icon: '{{nome}}',
    attributes: { style: estiloAcao, title: 'Inserir o primeiro nome do cliente ({{primeiro_nome}})' },
    result: (rte) => rte.insertHTML(VARIAVEIS.primeiroNome),
  },
  {
    name: 'link-descadastro',
    icon: 'Descadastro',
    attributes: { style: estiloAcao, title: 'Transformar o texto selecionado no link de descadastro ({{link_descadastro}})' },
    result: (rte) => {
      const selecionado = String(rte.selection() ?? '').trim()
      const texto = escaparHtml(selecionado || 'Não quero mais receber e-mails')
      rte.insertHTML(`<a href="${VARIAVEIS.linkDescadastro}" style="color:inherit;text-decoration:underline">${texto}</a>`)
    },
  },
]

/** Traduções que faltam (ou que ficam melhores) no português do GrapesJS e do grapesjs-mjml. */
export const MENSAGENS_EXTRAS = {
  core: {
    assetManager: {
      addButton: 'Usar este link',
      inputPlh: 'https://… (link de uma imagem)',
      modalTitle: 'Escolher imagem',
      uploadTitle: 'Solte as imagens aqui ou clique para enviar (PNG, JPG, GIF ou WEBP, até 5 MB)',
    },
    styleManager: {
      empty: 'Selecione um bloco no e-mail para mudar cores, fontes e espaços.',
      sectors: { dimension: 'Tamanho e espaços', typography: 'Texto', decorations: 'Fundo e borda', extra: 'Extra' },
      properties: {
        align: 'Alinhamento',
        'container-background-color': 'Fundo do bloco',
        'vertical-align': 'Alinhamento vertical',
        'icon-size': 'Tamanho do ícone',
        'background-url': 'Imagem de fundo (link)',
        'border-detached': 'Bordas separadas',
        'text-decoration': 'Decoração',
        'font-style': 'Estilo da fonte',
        'text-transform': 'Maiúsculas',
        'min-height': 'Altura mínima',
        padding: 'Espaçamento interno',
        'border-style': 'Estilo da borda',
        'border-color': 'Cor da borda',
        'border-width': 'Espessura da borda',
      },
    },
    traitManager: {
      empty: 'Selecione um bloco no e-mail para ver as configurações (link, texto alternativo…).',
      label: 'Configurações do bloco',
      traits: {
        labels: { alt: 'Texto alternativo', rel: 'Rel', name: 'Nome', 'full-width': 'Largura total', id: 'Id' },
      },
    },
    deviceManager: { device: 'Tela', devices: { computador: 'Computador', celular: 'Celular' } },
  },
  mjml: {
    'grapesjs-mjml': {
      components: {
        names: {
          body: 'Corpo do e-mail',
          hero: 'Destaque',
          navBar: 'Menu de links',
          navLink: 'Link do menu',
          raw: 'HTML puro',
          socialGroup: 'Redes sociais',
          socialElement: 'Rede social',
          wrapper: 'Moldura',
          spacer: 'Espaço',
        },
      },
      panels: { buttons: { desktop: 'Computador', mobile: 'Celular' }, export: { title: 'Código do e-mail (MJML e HTML)' } },
    },
  },
}

type Objeto = Record<string, unknown>

const ehObjeto = (v: unknown): v is Objeto => typeof v === 'object' && v !== null && !Array.isArray(v)

/** Junta duas árvores de mensagens (a segunda vence). */
export function mesclarMensagens(base: Objeto, extra: Objeto): Objeto {
  const resultado: Objeto = { ...base }
  for (const [chave, valor] of Object.entries(extra)) {
    const atual = resultado[chave]
    resultado[chave] = ehObjeto(atual) && ehObjeto(valor) ? mesclarMensagens(atual, valor) : valor
  }
  return resultado
}
