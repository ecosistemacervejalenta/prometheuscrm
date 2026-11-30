'use client'

import 'grapesjs/dist/css/grapes.min.css'
import './editor.css'

import type { Block, Component, Editor } from 'grapesjs'
import Link from 'next/link'
import {
  AlertTriangle,
  ArrowLeft,
  Code2,
  Eye,
  Layers,
  LoaderCircle,
  Monitor,
  Paintbrush,
  Redo2,
  Save,
  Settings2,
  Smartphone,
  Undo2,
  X,
} from 'lucide-react'
import { useEffect, useRef, useState, useSyncExternalStore, useTransition, type KeyboardEvent, type ReactNode } from 'react'

import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { useAvisos } from '@/components/ui/toaster'
import { cn } from '@/lib/utils'

import { PreviaEmail } from '../components/previa-email'
import { salvarTemplate } from '../templates/actions'
import { LIMITE_HTML, MENSAGEM_LAYOUT_GRANDE } from '../templates/schema'
import { ROTULO_VARIAVEL, temImagemEmbutida, temLinkDescadastro, type Variavel } from '../variaveis'

import { CLASSE_PROVISORIO, TIPO_DO_BLOCO_LOJA, type TipoBlocoLoja } from './blocos-loja'
import type { DesignEmail } from './design'
import { compilarEditor, iniciarEditor, mjmlDoEditor, trocarDispositivo, type Dispositivo } from './iniciar'
import { SeletorDaLoja } from './seletor-da-loja'

/**
 * Editor de layouts em tela cheia (GrapesJS + grapesjs-mjml). Só funciona em tela de computador
 * (≥ 1024 px); no celular a página mostra a prévia do que já foi salvo.
 *
 * Salvar: compila o MJML em HTML (comando mjml-code-to-html do plugin), passa as variáveis por
 * normalizarVariaveis e grava design + html. Faltando {{link_descadastro}}, salva e avisa (o
 * envio fica bloqueado até incluir).
 */

export type TemplateNoEditor = {
  id: string
  nome: string
  assunto: string | null
  base: boolean
  html: string
  design: DesignEmail
}

type Aba = 'estilo' | 'configuracoes' | 'camadas'

const CAMINHO_LISTA = '/email/templates'

const CONSULTA_TELA_GRANDE = '(min-width: 1024px)'

// A tela já foi grande alguma vez? (não desmonta o editor se a janela encolher depois).
let jaFoiTelaGrande = false

function assinarTela(aviso: () => void) {
  const consulta = window.matchMedia(CONSULTA_TELA_GRANDE)
  consulta.addEventListener('change', aviso)
  return () => consulta.removeEventListener('change', aviso)
}

function telaGrandeAlgumaVez() {
  if (window.matchMedia(CONSULTA_TELA_GRANDE).matches) jaFoiTelaGrande = true
  return jaFoiTelaGrande
}

/** O que falta no layout para o envio sair bem (não impede salvar). */
function avisosDoHtml(html: string, avisosMjml: string[] = []): string[] {
  const avisos: string[] = []
  if (!temLinkDescadastro(html)) {
    avisos.push(
      'Falta o link de descadastro ({{link_descadastro}}): sem ele o envio fica bloqueado. Arraste o bloco "Link de descadastro" ou o "Rodapé do Cerveja Lenta".',
    )
  }
  if (temImagemEmbutida(html)) {
    avisos.push('Ainda há a imagem de exemplo (ou uma imagem colada). Clique duas vezes nela e envie a imagem de verdade.')
  }
  if (avisosMjml.length) {
    avisos.push(`O MJML apontou ${avisosMjml.length} detalhe(s) de estrutura (o e-mail foi gerado mesmo assim): ${avisosMjml[0]}`)
  }
  return avisos
}

function avisosIniciais(html: string): string[] {
  if (!html.trim()) return ['Este layout ainda não foi salvo no editor: clique em Salvar para ele ficar pronto para envio.']
  return avisosDoHtml(html)
}

const ABAS: Array<{ id: Aba; rotulo: string; Icone: typeof Paintbrush }> = [
  { id: 'estilo', rotulo: 'Estilo', Icone: Paintbrush },
  { id: 'configuracoes', rotulo: 'Configurações', Icone: Settings2 },
  { id: 'camadas', rotulo: 'Camadas', Icone: Layers },
]

const DICAS_DAS_ABAS: Record<Aba, string> = {
  estilo: 'Selecione um bloco no e-mail para mudar cores, fontes e espaços.',
  configuracoes: 'Link do botão ou da imagem, texto alternativo da imagem e outras opções do bloco selecionado.',
  camadas: 'A estrutura do e-mail: clique para selecionar, arraste para reordenar.',
}

export function EditorEmail({
  template,
  rodapeEmpresa,
  novo = false,
}: {
  template: TemplateNoEditor
  rodapeEmpresa: string | null
  /** Acabou de ser criado: já seleciona o nome para renomear. */
  novo?: boolean
}) {
  const avisar = useAvisos()
  const telaGrande = useSyncExternalStore(assinarTela, telaGrandeAlgumaVez, () => false)

  // O design só é lido na abertura (se a página renderizar de novo, o editor não reinicia).
  const [designInicial] = useState(template.design)
  const [nome, setNome] = useState(template.nome)
  const [assunto, setAssunto] = useState(template.assunto ?? '')
  const [salvo, setSalvo] = useState({ nome: template.nome, assunto: template.assunto ?? '' })
  const [alteradoNoEditor, setAlteradoNoEditor] = useState(false)
  const [situacao, setSituacao] = useState<'carregando' | 'pronto' | 'erro'>('carregando')
  const [aba, setAba] = useState<Aba>('estilo')
  const [dispositivo, setDispositivo] = useState<Dispositivo>('computador')
  const [previa, setPrevia] = useState<string | null>(null)
  const [avisos, setAvisos] = useState<string[]>(() => avisosIniciais(template.html))
  // Bloco de loja solto no e-mail: a janela de busca na Shopify fica aberta até escolher ou cancelar.
  const [escolhaLoja, setEscolhaLoja] = useState<{ tipo: TipoBlocoLoja; componente: Component } | null>(null)
  const [salvando, iniciarSalvar] = useTransition()

  const areaCanvas = useRef<HTMLDivElement>(null)
  const painelBlocos = useRef<HTMLDivElement>(null)
  const painelEstilo = useRef<HTMLDivElement>(null)
  const painelConfiguracoes = useRef<HTMLDivElement>(null)
  const painelCamadas = useRef<HTMLDivElement>(null)
  const campoNome = useRef<HTMLInputElement>(null)
  const editorRef = useRef<Editor | null>(null)
  const mjmlSalvo = useRef('')
  const salvarRef = useRef<() => void>(() => {})

  const alterado = alteradoNoEditor || nome !== salvo.nome || assunto !== salvo.assunto

  // Sobe o GrapesJS (só no navegador, só em tela de computador) e destrói ao sair.
  useEffect(() => {
    if (!telaGrande) return
    const container = areaCanvas.current
    const blocos = painelBlocos.current
    const estilo = painelEstilo.current
    const configuracoes = painelConfiguracoes.current
    const camadas = painelCamadas.current
    if (!container || !blocos || !estilo || !configuracoes || !camadas) return

    let cancelado = false
    let instancia: Editor | null = null
    let espera: ReturnType<typeof setTimeout> | undefined

    iniciarEditor({
      container,
      paineis: { blocos, estilo, configuracoes, camadas },
      design: designInicial,
      avisar,
      aoPedirSalvar: () => salvarRef.current(),
      aoSelecionar: (tipo) => {
        // Link dentro do texto: o endereço se edita em Configurações.
        if (tipo === 'link') setAba('configuracoes')
      },
      cancelado: () => cancelado,
    })
      .then((editor) => {
        if (!editor) return
        if (cancelado) {
          editor.destroy()
          return
        }
        instancia = editor
        editorRef.current = editor
        mjmlSalvo.current = mjmlDoEditor(editor)
        // Mudou o e-mail? Compara o MJML com o salvo (o GrapesJS marca "sujo" até ao só redesenhar).
        editor.on('update', () => {
          clearTimeout(espera)
          espera = setTimeout(() => {
            if (!cancelado) setAlteradoNoEditor(mjmlDoEditor(editor) !== mjmlSalvo.current)
          }, 300)
        })
        // Bloco de loja (Produto, Vitrine, Coleção): ao soltar, abre a busca na loja.
        editor.on('block:drag:stop', (solto?: Component | Component[], bloco?: Block) => {
          const tipo = TIPO_DO_BLOCO_LOJA[String(bloco?.getId?.() ?? '')]
          const componente = Array.isArray(solto) ? solto[0] : solto
          if (tipo && componente && !cancelado) setEscolhaLoja({ tipo, componente })
        })
        setSituacao('pronto')
        if (novo) {
          campoNome.current?.focus()
          campoNome.current?.select()
        }
      })
      .catch((erro: unknown) => {
        console.error('[email] editor de layouts não abriu:', erro)
        if (!cancelado) setSituacao('erro')
      })

    return () => {
      cancelado = true
      clearTimeout(espera)
      instancia?.destroy()
      editorRef.current = null
      // A janela da loja apontava para um bloco deste editor (que acabou de ser destruído).
      setEscolhaLoja(null)
    }
  }, [telaGrande, designInicial, avisar, novo])

  // Saiu da página com alterações não salvas (fechar aba, recarregar).
  useEffect(() => {
    if (!alterado) return
    const avisarSaida = (evento: BeforeUnloadEvent) => evento.preventDefault()
    window.addEventListener('beforeunload', avisarSaida)
    return () => window.removeEventListener('beforeunload', avisarSaida)
  }, [alterado])

  function salvar() {
    const editor = editorRef.current
    if (!editor || salvando) return
    const nomeLimpo = nome.trim()
    if (!nomeLimpo) {
      avisar('Dê um nome para o layout.', 'erro')
      campoNome.current?.focus()
      return
    }

    let compilado: ReturnType<typeof compilarEditor>
    try {
      compilado = compilarEditor(editor)
    } catch (erro) {
      console.error('[email] falha ao compilar o MJML:', erro)
      avisar('Não foi possível gerar o HTML do e-mail. Desfaça a última mudança e tente de novo.', 'erro')
      return
    }
    if (!compilado.html.trim()) {
      avisar('O e-mail saiu vazio. Confira os blocos e tente de novo.', 'erro')
      return
    }
    // Bloco de loja sem produto escolhido (ex.: voltou com "desfazer"): não salva o "Escolhendo…".
    if (compilado.html.includes(CLASSE_PROVISORIO)) {
      avisar('Há um bloco da loja sem produto escolhido (“Escolhendo…”). Apague esse bloco ou arraste o bloco da loja de novo.', 'erro')
      return
    }
    if (compilado.html.length > LIMITE_HTML) {
      avisar(MENSAGEM_LAYOUT_GRANDE, 'erro')
      return
    }
    const mjmlAtual = mjmlDoEditor(editor)
    const assuntoLimpo = assunto.trim()
    const avisosAtuais = avisosDoHtml(compilado.html, compilado.avisosMjml)

    iniciarSalvar(async () => {
      const resultado = await salvarTemplate(template.id, {
        nome: nomeLimpo,
        assunto: assuntoLimpo,
        design: compilado.design,
        html: compilado.html,
      })
      if (!resultado.ok) {
        avisar(resultado.mensagem ?? 'Não foi possível salvar o layout.', 'erro')
        return
      }
      mjmlSalvo.current = mjmlAtual
      setAlteradoNoEditor(mjmlDoEditor(editor) !== mjmlAtual)
      setNome(nomeLimpo)
      setAssunto(assuntoLimpo)
      setSalvo({ nome: nomeLimpo, assunto: assuntoLimpo })
      setAvisos(avisosAtuais)
      avisar(avisosAtuais.length ? 'Layout salvo, com avisos (veja no alto da tela).' : 'Layout salvo.')
    })
  }

  // O atalho ⌘S do editor chama sempre a versão atual de salvar().
  useEffect(() => {
    salvarRef.current = salvar
  })

  function previsualizar() {
    const editor = editorRef.current
    if (!editor) return
    try {
      setPrevia(compilarEditor(editor).html)
    } catch (erro) {
      console.error('[email] falha ao compilar a prévia:', erro)
      avisar('Não foi possível montar a prévia. Desfaça a última mudança e tente de novo.', 'erro')
    }
  }

  function escolherDispositivo(novoDispositivo: Dispositivo) {
    setDispositivo(novoDispositivo)
    if (editorRef.current) trocarDispositivo(editorRef.current, novoDispositivo)
  }

  function atalhoSalvar(evento: KeyboardEvent<HTMLInputElement>) {
    if ((evento.metaKey || evento.ctrlKey) && evento.key.toLowerCase() === 's') {
      evento.preventDefault()
      salvar()
    }
  }

  const pronto = situacao === 'pronto'
  const editor = () => editorRef.current

  return (
    <>
      {/* Celular e tablet: o editor precisa de tela grande. */}
      <div className="space-y-4 lg:hidden">
        <Link href={CAMINHO_LISTA} className="inline-flex items-center gap-1 text-sm font-medium text-volt-700 hover:text-ink">
          <ArrowLeft className="size-4" aria-hidden /> Layouts
        </Link>
        <h1 className="tipo-h2 break-words">{template.nome}</h1>
        <Alert tom="info" titulo="O editor de layouts funciona no computador">
          Abra esta página numa tela de 1024 px ou mais para arrastar blocos e editar. Aqui você vê a prévia do que já foi salvo.
        </Alert>
        <PreviaEmail html={template.html} rodapeEmpresa={rodapeEmpresa} />
      </div>

      {/* Computador: editor em tela cheia, por cima do menu. */}
      <div className="editor-email fixed inset-0 z-40 hidden flex-col bg-ink-900 text-white lg:flex">
        <header className="flex h-16 shrink-0 items-center gap-3 border-b border-white/10 px-3">
          <Link
            href={CAMINHO_LISTA}
            onClick={(evento) => {
              if (alterado && !window.confirm('Há alterações não salvas. Sair do editor mesmo assim?')) evento.preventDefault()
            }}
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-[13px] font-semibold text-white/80 hover:bg-white/10 hover:text-white"
          >
            <ArrowLeft className="size-4" aria-hidden /> Voltar
          </Link>

          <div className="flex min-w-0 flex-1 items-center gap-3">
            <CampoDoTopo rotulo="Nome do layout" className="w-60 xl:w-72">
              <input
                ref={campoNome}
                value={nome}
                onChange={(e) => setNome(e.target.value)}
                onKeyDown={atalhoSalvar}
                maxLength={120}
                required
                className={classeCampoDoTopo}
              />
            </CampoDoTopo>
            <CampoDoTopo rotulo="Assunto sugerido" className="min-w-0 flex-1 max-w-md">
              <input
                value={assunto}
                onChange={(e) => setAssunto(e.target.value)}
                onKeyDown={atalhoSalvar}
                maxLength={200}
                placeholder="Opcional — a campanha pode trocar"
                className={classeCampoDoTopo}
              />
            </CampoDoTopo>
            {template.base && (
              <span className="hidden shrink-0 rounded-full bg-volt/15 px-2.5 py-1 text-[12px] font-semibold text-volt xl:inline">Layout base</span>
            )}
          </div>

          <div role="group" aria-label="Tela" className="flex shrink-0 rounded-lg bg-white/5 p-0.5">
            {(
              [
                { id: 'computador', rotulo: 'Computador', Icone: Monitor },
                { id: 'celular', rotulo: 'Celular', Icone: Smartphone },
              ] as const
            ).map(({ id, rotulo, Icone }) => (
              <button
                key={id}
                type="button"
                aria-pressed={dispositivo === id}
                disabled={!pronto}
                title={`Ver como no ${rotulo.toLowerCase()}`}
                onClick={() => escolherDispositivo(id)}
                className={cn(
                  'inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-[13px] font-semibold transition-colors disabled:opacity-40',
                  dispositivo === id ? 'bg-white text-ink' : 'text-white/70 hover:text-white',
                )}
              >
                <Icone className="size-4" aria-hidden />
                <span className="hidden xl:inline">{rotulo}</span>
              </button>
            ))}
          </div>

          <div className="flex shrink-0 items-center gap-0.5">
            <BotaoIcone titulo="Desfazer (⌘Z)" disabled={!pronto} onClick={() => editor()?.UndoManager.undo()}>
              <Undo2 />
            </BotaoIcone>
            <BotaoIcone titulo="Refazer (⌘⇧Z)" disabled={!pronto} onClick={() => editor()?.UndoManager.redo()}>
              <Redo2 />
            </BotaoIcone>
            <BotaoIcone titulo="Ver o código (MJML e HTML)" disabled={!pronto} onClick={() => editor()?.runCommand('export-template')}>
              <Code2 />
            </BotaoIcone>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <Button
              variante="fantasma"
              tamanho="sm"
              disabled={!pronto}
              onClick={previsualizar}
              className="text-white hover:bg-white/10"
            >
              <Eye /> Pré-visualizar
            </Button>
            <Button variante="primario" tamanho="sm" disabled={!pronto} carregando={salvando} onClick={salvar}>
              {!salvando && <Save />} Salvar
            </Button>
          </div>
        </header>

        {avisos.length > 0 && (
          <div role="status" className="flex shrink-0 items-start gap-3 border-b border-alerta/30 bg-alerta/15 px-4 py-2 text-[13px] text-white">
            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-alerta" aria-hidden />
            <ul className="min-w-0 flex-1 space-y-0.5">
              {avisos.map((aviso) => (
                <li key={aviso}>{aviso}</li>
              ))}
            </ul>
            <button type="button" onClick={() => setAvisos([])} className="text-white/60 hover:text-white" aria-label="Fechar avisos">
              <X className="size-4" />
            </button>
          </div>
        )}

        <div className="grid min-h-0 flex-1 grid-cols-[252px_minmax(0,1fr)_304px]">
          <aside className="flex min-h-0 flex-col border-r border-white/10 bg-ink-800" aria-label="Blocos">
            <div className="shrink-0 px-4 pt-3 pb-2">
              <p className="tipo-rotulo text-white/50">Blocos</p>
              <p className="mt-0.5 text-[12px] leading-4 text-white/60">Arraste para dentro do e-mail.</p>
            </div>
            <div ref={painelBlocos} className="painel-gjs min-h-0 flex-1 overflow-y-auto" />
          </aside>

          <section className="relative min-w-0 bg-ink-700" aria-label="E-mail">
            <div ref={areaCanvas} className="absolute inset-0" />
            {situacao !== 'pronto' && (
              <div className="absolute inset-0 grid place-items-center bg-ink-700 text-sm text-white/70">
                {situacao === 'erro' ? (
                  <div className="max-w-sm space-y-2 text-center">
                    <p className="font-semibold text-white">Não foi possível abrir o editor.</p>
                    <p>Recarregue a página. Se continuar, avise quem cuida do sistema.</p>
                  </div>
                ) : telaGrande ? (
                  <span className="inline-flex items-center gap-2">
                    <LoaderCircle className="size-4 animate-spin" aria-hidden /> Abrindo o editor…
                  </span>
                ) : (
                  <p className="max-w-sm text-center">Aumente a janela (1024 px ou mais) para abrir o editor.</p>
                )}
              </div>
            )}
          </section>

          <aside className="flex min-h-0 flex-col border-l border-white/10 bg-ink-800" aria-label="Ajustes do bloco">
            <div role="tablist" aria-label="Ajustes" className="flex shrink-0 gap-1 border-b border-white/10 p-1.5">
              {ABAS.map(({ id, rotulo, Icone }) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  id={`aba-${id}`}
                  aria-selected={aba === id}
                  aria-controls={`painel-${id}`}
                  onClick={() => setAba(id)}
                  className={cn(
                    'inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-md text-[12px] font-semibold transition-colors',
                    aba === id ? 'bg-white/10 text-white' : 'text-white/60 hover:text-white',
                  )}
                >
                  <Icone className="size-3.5" aria-hidden />
                  {rotulo}
                </button>
              ))}
            </div>
            <p className="shrink-0 px-4 pt-2.5 pb-1 text-[12px] leading-4 text-white/55">{DICAS_DAS_ABAS[aba]}</p>
            <div className="min-h-0 flex-1 overflow-y-auto">
              <div ref={painelEstilo} id="painel-estilo" role="tabpanel" aria-labelledby="aba-estilo" hidden={aba !== 'estilo'} className="painel-gjs" />
              <div
                ref={painelConfiguracoes}
                id="painel-configuracoes"
                role="tabpanel"
                aria-labelledby="aba-configuracoes"
                hidden={aba !== 'configuracoes'}
                className="painel-gjs"
              />
              <div ref={painelCamadas} id="painel-camadas" role="tabpanel" aria-labelledby="aba-camadas" hidden={aba !== 'camadas'} className="painel-gjs" />
            </div>
            <details className="group shrink-0 border-t border-white/10 px-4 py-2.5 text-[12px] leading-4 text-white/60">
              <summary className="tipo-rotulo cursor-pointer text-white/45 hover:text-white/70">Variáveis</summary>
              <div className="mt-2 space-y-1.5">
                {(Object.entries(ROTULO_VARIAVEL) as Array<[Variavel, string]>).map(([variavel, rotulo]) => (
                  <p key={variavel}>
                    <code className="tipo-dado text-[12px] text-volt">{variavel}</code> — {rotulo}
                  </p>
                ))}
                <p className="text-white/45">No texto, use os botões &quot;{'{{nome}}'}&quot; e &quot;Descadastro&quot; da barra de edição.</p>
              </div>
            </details>
          </aside>
        </div>
      </div>

      {previa !== null && <JanelaDePrevia html={previa} rodapeEmpresa={rodapeEmpresa} aoFechar={() => setPrevia(null)} />}
      {escolhaLoja && (
        <SeletorDaLoja
          tipo={escolhaLoja.tipo}
          aoEscolher={(mjml) => {
            // O bloco provisório vira o escolhido (mesmo lugar) e fica selecionado para ajustes. Se ele
            // já saiu do e-mail (ex.: desfeito), não há onde pôr: avisa para arrastar de novo.
            if (!escolhaLoja.componente.parent()) {
              setEscolhaLoja(null)
              avisar('O bloco saiu do e-mail antes da escolha. Arraste o bloco da loja de novo.', 'erro')
              return
            }
            const novos = escolhaLoja.componente.replaceWith(mjml)
            const primeiro = Array.isArray(novos) ? novos[0] : novos
            if (primeiro) editorRef.current?.select(primeiro)
            setEscolhaLoja(null)
          }}
          aoCancelar={() => {
            if (escolhaLoja.componente.parent()) escolhaLoja.componente.remove()
            setEscolhaLoja(null)
          }}
        />
      )}
    </>
  )
}

const classeCampoDoTopo =
  'h-8 w-full rounded-md border border-white/10 bg-white/5 px-2.5 text-[14px] text-white outline-none placeholder:text-white/35 hover:border-white/20 focus:border-volt focus:ring-2 focus:ring-volt/30'

function CampoDoTopo({ rotulo, className, children }: { rotulo: string; className?: string; children: ReactNode }) {
  return (
    <label className={cn('flex flex-col gap-0.5', className)}>
      <span className="text-[10px] font-semibold tracking-[0.08em] text-white/50 uppercase">{rotulo}</span>
      {children}
    </label>
  )
}

function BotaoIcone({ titulo, disabled, onClick, children }: { titulo: string; disabled?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      title={titulo}
      aria-label={titulo}
      disabled={disabled}
      onClick={onClick}
      className="grid size-9 place-items-center rounded-lg text-white/75 transition-colors hover:bg-white/10 hover:text-white disabled:opacity-40 [&_svg]:size-4"
    >
      {children}
    </button>
  )
}

/** Pré-visualização do que está no editor agora (antes de salvar). */
function JanelaDePrevia({ html, rodapeEmpresa, aoFechar }: { html: string; rodapeEmpresa: string | null; aoFechar: () => void }) {
  const botaoFechar = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    botaoFechar.current?.focus()
    const aoTeclar = (evento: globalThis.KeyboardEvent) => {
      if (evento.key === 'Escape') aoFechar()
    }
    window.addEventListener('keydown', aoTeclar)
    return () => window.removeEventListener('keydown', aoTeclar)
  }, [aoFechar])

  return (
    <div
      className="animar-fundo fixed inset-0 z-[45] flex items-start justify-center overflow-y-auto bg-ink/70 p-4 sm:p-8"
      role="dialog"
      aria-modal="true"
      aria-label="Pré-visualização do e-mail"
      onClick={(evento) => evento.target === evento.currentTarget && aoFechar()}
    >
      <div className="w-full max-w-5xl rounded-cartao bg-superficie text-ink shadow-flutuante">
        <header className="flex items-center justify-between gap-3 border-b border-linha px-5 py-3">
          <div className="min-w-0">
            <h2 className="tipo-h3">Pré-visualização</h2>
            <p className="text-[13px] text-suave">Como o cliente vê, com nome de exemplo. O que está no editor agora, mesmo antes de salvar.</p>
          </div>
          <button
            ref={botaoFechar}
            type="button"
            onClick={aoFechar}
            className="grid size-9 shrink-0 place-items-center rounded-lg text-suave hover:bg-ink/5 hover:text-ink"
            aria-label="Fechar a pré-visualização"
          >
            <X className="size-5" />
          </button>
        </header>
        <div className="p-4 sm:p-5">
          <PreviaEmail html={html} rodapeEmpresa={rodapeEmpresa} alturaMinima={560} />
        </div>
      </div>
    </div>
  )
}
