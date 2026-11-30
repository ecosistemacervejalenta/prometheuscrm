import type { Component, Editor, ProjectData } from 'grapesjs'

import { IMAGEM_DE_EXEMPLO } from '../base-template'
import { normalizarVariaveis } from '../variaveis'

import { ACOES_DA_BARRA_DE_TEXTO, ajustarBlocoDoPlugin, BLOCOS_DO_PLUGIN, MENSAGENS_EXTRAS, mesclarMensagens, pluginCervejaLenta } from './blocos'
import { abrirTagsVazias, FORMATO_DESIGN, MJML_EM_BRANCO, temProjeto, type DesignEmail } from './design'
import { enviarImagemEmail, listarImagensEmail } from './upload'

/**
 * Sobe o GrapesJS + grapesjs-mjml SÓ no navegador (import dinâmico: as bibliotecas mexem em
 * `window` ao carregar). Quem chama (editor-email.tsx) faz `editor.destroy()` ao desmontar.
 *
 * Interface: os painéis do GrapesJS são desenhados dentro dos elementos que a tela passa
 * (blocos à esquerda; estilo, configurações e camadas à direita). A barra de cima é da tela.
 */

export type Dispositivo = 'computador' | 'celular'

export type PaineisDoEditor = {
  blocos: HTMLElement
  estilo: HTMLElement
  configuracoes: HTMLElement
  camadas: HTMLElement
}

export type OpcoesEditor = {
  container: HTMLElement
  paineis: PaineisDoEditor
  design: DesignEmail
  avisar: (mensagem: string, tom?: 'sucesso' | 'erro') => void
  /** ⌘S / Ctrl+S com o foco no editor. */
  aoPedirSalvar: () => void
  /** Algum bloco do e-mail foi selecionado (tipo do componente). */
  aoSelecionar?: (tipo: string) => void
  /** A tela saiu antes de terminar de carregar (StrictMode monta duas vezes): não sobe o editor. */
  cancelado?: () => boolean
}

export type Compilado = {
  html: string
  mjml: string
  design: DesignEmail
  /** Avisos de estrutura do MJML (não impedem salvar). */
  avisosMjml: string[]
}

type ResultadoMjml = { html?: string; errors?: Array<{ formattedMessage?: string; message?: string }> }

/** Módulo carregado por import dinâmico: o bundler pode entregar o default "embrulhado". */
function padrao<T>(modulo: unknown): T {
  const m = modulo as { default?: unknown }
  const valor = m && typeof m === 'object' && 'default' in m ? m.default : modulo
  const interno = valor as { default?: unknown; __esModule?: boolean } | null
  return (interno && typeof interno === 'object' && 'default' in interno && interno.default ? interno.default : valor) as T
}

/** Lê o que o usuário escolheu no campo de arquivo (ou soltou no gerenciador de imagens). */
function arquivosDoEvento(ev: Event): File[] {
  const arrastado = (ev as DragEvent).dataTransfer?.files
  const campo = (ev.target as HTMLInputElement | null)?.files
  return Array.from(arrastado ?? campo ?? [])
}

export async function iniciarEditor(opcoes: OpcoesEditor): Promise<Editor | null> {
  const [modGrapes, modMjml, modPtGrapes, modPtMjml] = await Promise.all([
    import('grapesjs'),
    import('grapesjs-mjml'),
    import('grapesjs/locale/pt.mjs'),
    import('grapesjs-mjml/locale/pt'),
  ])
  if (opcoes.cancelado?.()) return null
  const grapesjs = modGrapes.default
  const pluginMjml = padrao<typeof modMjml.default>(modMjml)
  const ptGrapes = padrao<Record<string, unknown>>(modPtGrapes)
  const ptMjml = padrao<Record<string, unknown>>(modPtMjml)

  const { design, paineis, avisar } = opcoes
  const comProjeto = temProjeto(design)
  // Referência preenchida logo abaixo; o envio de imagens só roda depois do editor pronto.
  let editor: Editor | null = null

  /** Envio de imagens pelo gerenciador (substitui o upload padrão do GrapesJS). */
  async function enviarImagens(this: { onUploadStart?: () => void; onUploadEnd?: (r: unknown) => void } | undefined, ev: DragEvent) {
    const arquivos = arquivosDoEvento(ev)
    if (!arquivos.length || !editor) return
    this?.onUploadStart?.()
    const am = editor.AssetManager
    const enviadas: Array<{ type: 'image'; src: string; name: string }> = []
    for (const arquivo of arquivos) {
      const resultado = await enviarImagemEmail(arquivo)
      if (resultado.ok) enviadas.push({ type: 'image', ...resultado.imagem })
      else avisar(resultado.mensagem, 'erro')
    }
    this?.onUploadEnd?.({ data: enviadas })
    if (!enviadas.length) return
    const adicionados = am.add(enviadas)
    avisar(enviadas.length === 1 ? 'Imagem enviada.' : `${enviadas.length} imagens enviadas.`)
    // Uma imagem só e o gerenciador aberto por uma imagem do e-mail: já aplica nela.
    if (enviadas.length === 1 && am.isOpen()) {
      try {
        const asset = Array.isArray(adicionados) ? adicionados[0] : adicionados
        const dados = (am as unknown as { __customData?: () => { select?: (a: unknown, completo?: boolean) => void } }).__customData?.()
        dados?.select?.(asset, true)
      } catch {
        // Sem alvo (gerenciador aberto por outro caminho): a imagem fica na lista para clicar.
      }
    }
  }

  const opcoesMjml = {
    blocks: BLOCOS_DO_PLUGIN,
    block: ajustarBlocoDoPlugin,
    imagePlaceholderSrc: IMAGEM_DE_EXEMPLO,
    resetDevices: false,
    useCustomTheme: false,
    i18n: { pt: mesclarMensagens(ptMjml, MENSAGENS_EXTRAS.mjml) },
  }

  const instancia = grapesjs.init({
    container: opcoes.container,
    height: '100%',
    width: 'auto',
    fromElement: false,
    storageManager: false,
    telemetry: false,
    noticeOnUnload: false,
    customUI: true,
    showDevices: false,
    // Sem os painéis padrão: a barra de cima e as laterais são da tela (React).
    panels: { defaults: [] },
    i18n: {
      locale: 'pt',
      detectLocale: false,
      localeFallback: 'en',
      messagesAdd: { pt: mesclarMensagens(ptGrapes, MENSAGENS_EXTRAS.core) },
    },
    plugins: [(ed: Editor) => pluginMjml(ed, opcoesMjml), pluginCervejaLenta],
    blockManager: { appendTo: paineis.blocos },
    styleManager: { appendTo: paineis.estilo },
    traitManager: { appendTo: paineis.configuracoes },
    layerManager: { appendTo: paineis.camadas },
    deviceManager: {
      default: 'computador',
      devices: [
        { id: 'computador', name: 'Computador', width: '' },
        { id: 'celular', name: 'Celular', width: '375px', widthMedia: '480px' },
      ],
    },
    assetManager: {
      assets: [],
      uploadFile: enviarImagens as unknown as (ev: DragEvent) => Promise<void>,
      multiUpload: true,
      showUrlInput: true,
      noAssets: 'Nenhuma imagem ainda. Envie uma pelo quadro ao lado ou cole o link de uma imagem.',
    },
    // O tipo diz string[], mas o GrapesJS aceita objetos de ação (e mescla com as padrão pelo nome).
    richTextEditor: { actions: ACOES_DA_BARRA_DE_TEXTO as unknown as string[] },
    ...(comProjeto ? { projectData: design.projectData as ProjectData } : { components: abrirTagsVazias(design.mjml || MJML_EM_BRANCO) }),
  })
  editor = instancia

  await new Promise<void>((pronto) => instancia.onReady(() => pronto()))

  // projectData que não carregou (formato antigo/corrompido): cai para o MJML guardado junto.
  if (comProjeto && instancia.getWrapper()?.components().length === 0) {
    instancia.setComponents(abrirTagsVazias(design.mjml || MJML_EM_BRANCO))
  }

  instancia.Keymaps.add('cl:salvar', '⌘+s, ctrl+s', () => opcoes.aoPedirSalvar(), { prevent: true })
  if (opcoes.aoSelecionar) {
    const aoSelecionar = opcoes.aoSelecionar
    instancia.on('component:selected', (componente?: Component) => aoSelecionar(String(componente?.get('type') ?? '')))
  }

  // Imagens já enviadas, para reaproveitar (sem travar a abertura do editor).
  listarImagensEmail()
    .then((imagens) => {
      if (editor && imagens.length) editor.AssetManager.add(imagens.map((i) => ({ type: 'image', ...i })))
    })
    .catch(() => {})

  return instancia
}

/** MJML atual do editor (o que o grapesjs-mjml exporta). */
export function mjmlDoEditor(editor: Editor): string {
  return String(editor.runCommand('mjml-code') ?? editor.getHtml()).trim()
}

/** Compila o layout atual: HTML para o envio + design para reabrir. */
export function compilarEditor(editor: Editor): Compilado {
  const mjml = mjmlDoEditor(editor)
  const resultado = (editor.runCommand('mjml-code-to-html', { mjml }) ?? {}) as ResultadoMjml
  const avisosMjml = (resultado.errors ?? []).map((e) => e.formattedMessage || e.message || 'Aviso do MJML').slice(0, 10)
  return {
    html: normalizarVariaveis(resultado.html ?? ''),
    mjml: normalizarVariaveis(mjml),
    design: { formato: FORMATO_DESIGN, projectData: editor.getProjectData() as Record<string, unknown>, mjml: normalizarVariaveis(mjml) },
    avisosMjml,
  }
}

export function trocarDispositivo(editor: Editor, dispositivo: Dispositivo) {
  editor.Devices.select(dispositivo)
}
