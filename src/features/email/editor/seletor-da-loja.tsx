'use client'

import { Check, LoaderCircle, Search, X } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'

import { Button } from '@/components/ui/button'
import { plural } from '@/lib/format'
import { cn } from '@/lib/utils'

import { buscarColecoesLojaEmail, buscarProdutosLojaEmail, produtosDaColecaoLojaEmail } from '../actions-loja'
import { formatarPreco, type ColecaoDaLoja, type ProdutoDaLoja } from '../loja'
import { mjmlColecao, mjmlProduto, mjmlVitrine, type TipoBlocoLoja } from './blocos-loja'

/**
 * Janela que abre ao soltar um bloco de loja no editor: busca na Shopify e devolve o MJML do
 * escolhido (`aoEscolher`). Fechar sem escolher (Esc, X, fundo) chama `aoCancelar` e o bloco
 * provisório sai do e-mail. Enquanto ela está aberta, as teclas não chegam aos atalhos do editor
 * (salvar, desfazer…) e o foco não sai dela.
 */

const TEXTOS: Record<TipoBlocoLoja, { titulo: string; descricao: string; busca: string }> = {
  produto: {
    titulo: 'Produto da loja',
    descricao:
      'Escolha o produto: entram a foto, o nome, o preço e o botão “Comprar” com o link do site da loja. O preço é atualizado sozinho na campanha — escreva textos de oferta fora dele.',
    busca: 'Buscar por nome ou cervejaria (ex.: dogma, sour)',
  },
  vitrine: {
    titulo: 'Vitrine',
    descricao: 'Escolha de 2 a 4 produtos, na ordem em que vão aparecer (no celular, um embaixo do outro).',
    busca: 'Buscar por nome ou cervejaria (ex.: dogma, sour)',
  },
  colecao: {
    titulo: 'Coleção',
    descricao: 'Escolha um estilo ou cervejaria: entram os mais vendidos dela e o botão “Ver todos” para a página dela no site.',
    busca: 'Buscar estilo ou cervejaria (ex.: stout, dogma)',
  },
}

type Estado<T> = { carregando: true } | { carregando: false; itens: T[] } | { carregando: false; erro: string }

const FALHOU = 'A conexão falhou. Tente de novo.'

function Preco({ p }: { p: ProdutoDaLoja }) {
  return (
    <span className="text-[13px] font-semibold text-ink">
      {p.de !== null && (
        <s className="mr-1 font-normal text-sutil">
          <span className="sr-only">de </span>
          {formatarPreco(p.de)}
        </s>
      )}
      {p.de !== null && <span className="sr-only">por </span>}
      {formatarPreco(p.preco)}
    </span>
  )
}

function Foto({ src, tamanho = 'size-14' }: { src: string | null; tamanho?: string }) {
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element -- foto pública do CDN da Shopify
    <img src={src} alt="" className={cn(tamanho, 'shrink-0 rounded-lg bg-papel object-contain')} loading="lazy" />
  ) : (
    <span className={cn(tamanho, 'shrink-0 rounded-lg bg-papel')} aria-hidden />
  )
}

/** Os mais vendidos com estoque primeiro (mantém a ordem de vendas dentro de cada grupo). */
function paraAColecao(produtos: ProdutoDaLoja[]): ProdutoDaLoja[] {
  return [...produtos.filter((p) => p.disponivel), ...produtos.filter((p) => !p.disponivel)]
}

const FOCAVEIS = 'button:not([disabled]), input:not([disabled]), [href], [tabindex]:not([tabindex="-1"])'

export function SeletorDaLoja({ tipo, aoEscolher, aoCancelar }: { tipo: TipoBlocoLoja; aoEscolher: (mjml: string) => void; aoCancelar: () => void }) {
  const textos = TEXTOS[tipo]
  const idTitulo = useId()
  const idDescricao = useId()
  const [busca, setBusca] = useState('')
  const [produtos, setProdutos] = useState<Estado<ProdutoDaLoja>>({ carregando: true })
  const [colecoes, setColecoes] = useState<Estado<ColecaoDaLoja>>({ carregando: true })
  const [selecionados, setSelecionados] = useState<ProdutoDaLoja[]>([])
  const [colecao, setColecao] = useState<ColecaoDaLoja | null>(null)
  const [daColecaoEstado, setDaColecaoEstado] = useState<Estado<ProdutoDaLoja> | null>(null)
  const [quantos, setQuantos] = useState(3)
  const janela = useRef<HTMLDivElement>(null)
  const campo = useRef<HTMLInputElement>(null)

  // A janela pode redesenhar a tela de trás: o Esc usa sempre o "cancelar" mais novo.
  const cancelar = useRef(aoCancelar)
  useEffect(() => {
    cancelar.current = aoCancelar
  }, [aoCancelar])

  // Ao abrir: foco na busca; ao fechar: o foco volta para onde estava. As teclas são pegas no
  // window, na captura (antes de tudo): os atalhos do GrapesJS (⌘S, ⌘Z…) escutam no document e não
  // recebem nada enquanto a janela está aberta. Digitar e clicar com Enter/Espaço seguem normais.
  useEffect(() => {
    const antes = document.activeElement as HTMLElement | null
    campo.current?.focus()
    const aoTeclar = (e: globalThis.KeyboardEvent) => {
      e.stopImmediatePropagation()
      if (e.key === 'Escape') {
        e.preventDefault()
        cancelar.current()
        return
      }
      if (e.key !== 'Tab' || !janela.current) return
      const focaveis = [...janela.current.querySelectorAll<HTMLElement>(FOCAVEIS)].filter((el) => el.offsetParent !== null)
      if (focaveis.length === 0) return
      const primeiro = focaveis[0]
      const ultimo = focaveis[focaveis.length - 1]
      const dentro = janela.current.contains(document.activeElement)
      if (e.shiftKey && (document.activeElement === primeiro || !dentro)) {
        e.preventDefault()
        ultimo.focus()
      } else if (!e.shiftKey && (document.activeElement === ultimo || !dentro)) {
        e.preventDefault()
        primeiro.focus()
      }
    }
    window.addEventListener('keydown', aoTeclar, true)
    return () => {
      window.removeEventListener('keydown', aoTeclar, true)
      antes?.focus?.()
    }
  }, [])

  // Busca com espera (cada tecla não vira uma consulta à Shopify); a resposta velha é descartada.
  useEffect(() => {
    let atual = true
    const espera = setTimeout(() => {
      if (tipo === 'colecao') {
        setColecoes({ carregando: true })
        buscarColecoesLojaEmail(busca)
          .then((r) => atual && setColecoes(r.ok ? { carregando: false, itens: r.itens } : { carregando: false, erro: r.mensagem }))
          .catch(() => atual && setColecoes({ carregando: false, erro: FALHOU }))
      } else {
        setProdutos({ carregando: true })
        buscarProdutosLojaEmail(busca)
          .then((r) => atual && setProdutos(r.ok ? { carregando: false, itens: r.itens } : { carregando: false, erro: r.mensagem }))
          .catch(() => atual && setProdutos({ carregando: false, erro: FALHOU }))
      }
    }, 450)
    return () => {
      atual = false
      clearTimeout(espera)
    }
  }, [busca, tipo])

  // Coleção escolhida: só então busca os produtos dela (consulta leve na Shopify).
  useEffect(() => {
    if (!colecao) return
    let atual = true
    produtosDaColecaoLojaEmail(colecao.id)
      .then((r) => atual && setDaColecaoEstado(r.ok ? { carregando: false, itens: paraAColecao(r.itens) } : { carregando: false, erro: r.mensagem }))
      .catch(() => atual && setDaColecaoEstado({ carregando: false, erro: FALHOU }))
    return () => {
      atual = false
    }
  }, [colecao])

  function escolherProduto(p: ProdutoDaLoja) {
    if (tipo === 'produto') {
      aoEscolher(mjmlProduto(p))
      return
    }
    setSelecionados((atuais) =>
      atuais.some((s) => s.id === p.id) ? atuais.filter((s) => s.id !== p.id) : atuais.length >= 4 ? atuais : [...atuais, p],
    )
  }

  const estado = tipo === 'colecao' ? colecoes : produtos
  const daColecao = daColecaoEstado && !daColecaoEstado.carregando && 'itens' in daColecaoEstado ? daColecaoEstado.itens : []
  const maximoDaColecao = Math.min(4, daColecao.length)
  const quantosNaColecao = Math.max(Math.min(quantos, maximoDaColecao), Math.min(2, maximoDaColecao))
  const status = estado.carregando
    ? 'Buscando na loja…'
    : 'erro' in estado
      ? estado.erro
      : estado.itens.length === 0
        ? 'Nada encontrado na loja com essa busca.'
        : tipo === 'colecao'
          ? `${plural(estado.itens.length, 'coleção encontrada', 'coleções encontradas')}.`
          : `${plural(estado.itens.length, 'produto encontrado', 'produtos encontrados')}.`

  return (
    <div
      className="animar-fundo fixed inset-0 z-[45] flex items-start justify-center overflow-y-auto bg-ink/70 p-4 sm:p-8"
      onClick={(e) => e.target === e.currentTarget && aoCancelar()}
    >
      <div
        ref={janela}
        role="dialog"
        aria-modal="true"
        aria-labelledby={idTitulo}
        aria-describedby={idDescricao}
        className="flex max-h-[calc(100vh-4rem)] w-full max-w-3xl flex-col rounded-cartao bg-superficie text-ink shadow-flutuante"
      >
        <header className="flex items-start justify-between gap-3 border-b border-linha px-5 py-3">
          <div className="min-w-0">
            <h2 id={idTitulo} className="tipo-h3">
              {textos.titulo}
            </h2>
            <p id={idDescricao} className="text-[13px] text-suave">
              {textos.descricao}
            </p>
          </div>
          <button
            type="button"
            onClick={aoCancelar}
            className="grid size-9 shrink-0 place-items-center rounded-lg text-suave hover:bg-ink/5 hover:text-ink"
            aria-label="Fechar sem inserir"
          >
            <X className="size-5" />
          </button>
        </header>

        <div className="border-b border-linha px-5 py-3">
          <label className="relative block">
            <span className="sr-only">{textos.busca}</span>
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-sutil" aria-hidden />
            <input
              ref={campo}
              type="search"
              value={busca}
              onChange={(e) => {
                setBusca(e.target.value)
                setColecao(null)
                setDaColecaoEstado(null)
              }}
              placeholder={textos.busca}
              className="h-11 w-full rounded-xl border border-linha bg-superficie pr-3 pl-9 text-[14px] outline-none focus:border-ink"
            />
          </label>
          <p className="sr-only" role="status" aria-live="polite">
            {status}
          </p>
        </div>

        <div className="min-h-[240px] flex-1 overflow-y-auto px-5 py-3">
          {estado.carregando ? (
            <p className="flex items-center gap-2 py-6 text-[14px] text-suave" aria-hidden>
              <LoaderCircle className="size-4 animate-spin" /> Buscando na loja…
            </p>
          ) : 'erro' in estado || estado.itens.length === 0 ? (
            <p className={cn('py-6 text-[14px]', 'erro' in estado ? 'font-medium text-perigo' : 'text-suave')} aria-hidden>
              {status}
            </p>
          ) : tipo === 'colecao' ? (
            <ul className="grid gap-2 sm:grid-cols-2">
              {(estado.itens as ColecaoDaLoja[]).map((c) => {
                const ativa = colecao?.id === c.id
                return (
                  <li key={c.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setColecao(ativa ? null : c)
                        setDaColecaoEstado(ativa ? null : { carregando: true })
                      }}
                      aria-pressed={ativa}
                      className={cn(
                        'flex w-full items-center gap-3 rounded-xl border p-3 text-left transition-colors',
                        ativa ? 'border-ink bg-ink/[0.03]' : 'border-linha hover:border-ink/40',
                      )}
                    >
                      <span className="min-w-0 flex-1 truncate text-[14px] font-semibold">{c.titulo}</span>
                      {ativa && <Check className="size-4 shrink-0 text-sucesso" aria-hidden />}
                    </button>
                  </li>
                )
              })}
            </ul>
          ) : (
            <ul className="grid gap-2 sm:grid-cols-2">
              {(estado.itens as ProdutoDaLoja[]).map((p) => {
                const ordem = selecionados.findIndex((s) => s.id === p.id)
                const marcado = ordem >= 0
                const cheio = tipo === 'vitrine' && !marcado && selecionados.length >= 4
                return (
                  <li key={p.id}>
                    <button
                      type="button"
                      onClick={() => escolherProduto(p)}
                      disabled={cheio}
                      aria-pressed={tipo === 'vitrine' ? marcado : undefined}
                      className={cn(
                        'flex w-full items-center gap-3 rounded-xl border p-2.5 text-left transition-colors disabled:opacity-50',
                        marcado ? 'border-ink bg-ink/[0.03]' : 'border-linha hover:border-ink/40',
                      )}
                    >
                      <Foto src={p.imagem} />
                      <span className="min-w-0 flex-1">
                        <span className="line-clamp-2 text-[13px] leading-5 font-medium">{p.titulo}</span>
                        <span className="mt-0.5 flex flex-wrap items-center gap-x-2">
                          <Preco p={p} />
                          {!p.disponivel && <span className="text-[12px] font-medium text-alerta">Esgotado na loja</span>}
                        </span>
                      </span>
                      {marcado && (
                        <span className="grid size-6 shrink-0 place-items-center rounded-full bg-ink text-[12px] font-bold text-white">
                          <span aria-hidden>{ordem + 1}</span>
                          <span className="sr-only">Escolhido em {ordem + 1}º lugar</span>
                        </span>
                      )}
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </div>

        {tipo === 'vitrine' && (
          <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-linha px-5 py-3">
            <p className="text-[13px] text-suave" aria-live="polite">
              {selecionados.length === 0 ? 'Nenhum produto escolhido.' : `${selecionados.length} de 4 escolhidos.`} A vitrine precisa de 2 a 4.
            </p>
            <Button variante="primario" disabled={selecionados.length < 2} onClick={() => aoEscolher(mjmlVitrine(selecionados))}>
              Inserir {selecionados.length >= 2 ? `${selecionados.length} produtos` : 'vitrine'}
            </Button>
          </footer>
        )}

        {tipo === 'colecao' && colecao && (
          <footer className="space-y-3 border-t border-linha px-5 py-3" aria-live="polite">
            {!daColecaoEstado || daColecaoEstado.carregando ? (
              <p className="flex items-center gap-2 text-[13px] text-suave">
                <LoaderCircle className="size-4 animate-spin" aria-hidden /> Buscando os mais vendidos de {colecao.titulo}…
              </p>
            ) : 'erro' in daColecaoEstado ? (
              <p className="text-[13px] font-medium text-perigo">{daColecaoEstado.erro}</p>
            ) : daColecao.length === 0 ? (
              <p className="text-[13px] text-suave">Nenhum produto desta coleção está à venda na loja agora.</p>
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[13px] font-semibold">Quantos produtos mostrar:</span>
                  {[2, 3, 4]
                    .filter((n) => n <= maximoDaColecao)
                    .map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => setQuantos(n)}
                        aria-pressed={quantosNaColecao === n}
                        className={cn(
                          'h-8 min-w-8 rounded-lg border px-2 text-[13px] font-semibold',
                          quantosNaColecao === n ? 'border-ink bg-ink text-white' : 'border-linha hover:border-ink/40',
                        )}
                      >
                        {n}
                      </button>
                    ))}
                </div>
                <ul className="flex flex-wrap gap-3">
                  {daColecao.slice(0, quantosNaColecao).map((p) => (
                    <li key={p.id} className="flex w-[calc(50%-0.375rem)] items-center gap-2 sm:w-[calc(25%-0.6rem)]">
                      <Foto src={p.imagem} tamanho="size-10" />
                      <span className="min-w-0">
                        <span className="line-clamp-2 text-[12px] leading-4">{p.titulo}</span>
                        <Preco p={p} />
                      </span>
                    </li>
                  ))}
                </ul>
                <div className="flex justify-end">
                  <Button variante="primario" onClick={() => aoEscolher(mjmlColecao(colecao, daColecao.slice(0, quantosNaColecao)))}>
                    Inserir coleção
                  </Button>
                </div>
              </>
            )}
          </footer>
        )}
      </div>
    </div>
  )
}
