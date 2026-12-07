'use client'

import {
  ArrowRight,
  Beer,
  Boxes,
  CircleAlert,
  CircleCheck,
  ClipboardCheck,
  Crown,
  Database,
  Info,
  Route,
  ShoppingBag,
  TriangleAlert,
  X,
  type LucideIcon,
} from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState, type ReactNode } from 'react'

import { classesControle } from '@/components/form/fields'
import { Button, ButtonLink } from '@/components/ui/button'
import { CANAIS } from '@/features/vendas/canais'
import { formatarData, formatarDataHora, formatarHaQuanto, formatarHora, formatarNumero } from '@/lib/format'
import { cn } from '@/lib/utils'

import {
  conferirPrateleira,
  type Gravidade,
  type PassoDoCaminho,
  type ProblemaDoRastreio,
  type Rastreio,
  type ResultadoDoRastreio,
} from '../rastreio-conta'

/**
 * Janela "Rastrear estoque" (Lotes e validades): o caminho da cerveja desde o último balanço —
 * quanto foi contado, quanto saiu em cada canal, quanto era para ter e se a Olist bate. Cada
 * diferença aparece com a causa (falha da Olist, do Mercado Livre ou da Caixa VIP). A equipe pode
 * digitar o que contou na prateleira para ver de onde vem a diferença. Só mostra: nada é alterado.
 *
 * Abre pela URL (?rastrear=…), para o servidor montar a conta; fechar volta para `fecharHref`.
 */

export type CervejaDoRastreio = { id: string; nome: string; sku: string; foto_url: string | null; nosLotes: number; temLotes: boolean }

const un = (n: number) => `${formatarNumero(n)} un.`
const comSinal = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${formatarNumero(Math.abs(n))}`

/** Cor de cada canal (a mesma do painel de vendas). */
const COR_DO_CANAL = new Map<string, string>(CANAIS.map((c) => [c.id, c.cor]))
const corDoCanal = (canal: string | null) => (canal ? (COR_DO_CANAL.get(canal) ?? 'var(--color-sutil)') : 'var(--color-sutil)')

const ICONE_DA_ORIGEM: Record<ProblemaDoRastreio['origem'], LucideIcon> = {
  olist: Boxes,
  mercado_livre: ShoppingBag,
  grupo_vip: Crown,
  crm: Database,
}
const NOME_DA_ORIGEM: Record<ProblemaDoRastreio['origem'], string> = {
  olist: 'Olist',
  mercado_livre: 'Mercado Livre',
  grupo_vip: 'Caixa VIP',
  crm: 'CRM',
}
const TOM_DA_GRAVIDADE: Record<Gravidade, string> = {
  perigo: 'bg-perigo-50 text-perigo',
  alerta: 'bg-alerta-50 text-alerta',
  info: 'bg-papel text-suave ring-1 ring-inset ring-linha',
}

export function JanelaRastreio({ cerveja, resultado, fecharHref }: { cerveja: CervejaDoRastreio; resultado: ResultadoDoRastreio; fecharHref: string }) {
  const janela = useRef<HTMLDialogElement>(null)
  const router = useRouter()

  useEffect(() => {
    const dialogo = janela.current
    if (dialogo && !dialogo.open) dialogo.showModal()
  }, [])

  return (
    <dialog
      ref={janela}
      aria-label={`Rastrear o estoque de ${cerveja.nome}`}
      onClose={() => router.replace(fecharHref, { scroll: false })}
      // Clique fora da caixa (no fundo escuro) fecha.
      onClick={(e) => e.target === e.currentTarget && janela.current?.close()}
      className="m-auto max-h-[min(92dvh,960px)] w-[min(780px,calc(100vw-16px))] overflow-y-auto overscroll-contain rounded-cartao bg-superficie text-ink shadow-flutuante backdrop:bg-ink/50"
    >
      <header className="sticky top-0 z-10 flex items-start gap-3 border-b border-linha bg-superficie/95 px-4 py-3 backdrop-blur lg:px-6 lg:py-4">
        <div className="grid size-11 shrink-0 place-items-center overflow-hidden rounded-xl bg-volt-50 text-volt-700">
          {cerveja.foto_url ? (
            // eslint-disable-next-line @next/next/no-img-element -- imagem pública do Supabase Storage
            <img src={cerveja.foto_url} alt="" className="size-full object-cover" />
          ) : (
            <Beer className="size-5" aria-hidden />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <p className="tipo-rotulo flex items-center gap-1.5 text-suave">
            <Route className="size-3.5" aria-hidden /> Rastrear estoque
          </p>
          <h2 className="tipo-h3 truncate text-[17px] leading-6">{cerveja.nome}</h2>
          <p className="tipo-dado text-[12px] text-suave">SKU {cerveja.sku}</p>
        </div>
        <Button variante="fantasma" tamanho="icone" aria-label="Fechar" onClick={() => janela.current?.close()}>
          <X aria-hidden />
        </Button>
      </header>

      <div className="space-y-5 px-4 py-4 lg:px-6 lg:py-5">
        {resultado.tipo === 'erro' ? (
          <Aviso tom="perigo" titulo="Não deu para montar o rastreio">
            {resultado.mensagem}
          </Aviso>
        ) : resultado.tipo === 'sem_partida' ? (
          <Aviso tom="info" titulo="Ainda não há de onde partir">
            Esta cerveja não tem balanço nem o registro do estoque de quando entrou no controle. Faça o primeiro balanço: a partir dele o CRM
            mostra o caminho de cada garrafa.
            <span className="mt-3 block">
              <ButtonLink href={`/lotes/${cerveja.id}/balanco`} variante="escuro" tamanho="sm">
                <ClipboardCheck /> Fazer o balanço
              </ButtonLink>
            </span>
          </Aviso>
        ) : (
          <Conteudo r={resultado.rastreio} cerveja={cerveja} />
        )}
      </div>

      <footer className="border-t border-linha px-4 py-3 text-[12px] leading-[18px] text-suave lg:px-6">
        A conta usa o que o CRM já registrou: as leituras do estoque da Olist, os pedidos da Olist (com o canal de cada um) e as vendas do Mercado
        Livre. Só consulta: nada é alterado na Olist nem no CRM.
      </footer>
    </dialog>
  )
}

function Conteudo({ r, cerveja }: { r: Rastreio; cerveja: CervejaDoRastreio }) {
  const atencao = r.problemas.filter((p) => p.gravidade !== 'info')
  const informacoes = r.problemas.filter((p) => p.gravidade === 'info')
  return (
    <>
      <Conta r={r} />
      <ComparacaoOlist r={r} cerveja={cerveja} />

      <section aria-labelledby="rastreio-problemas">
        <h3 id="rastreio-problemas" className="tipo-rotulo mb-2 text-suave">
          {atencao.length ? `O que não bate (${atencao.length})` : 'Integrações'}
        </h3>
        {atencao.length ? (
          <ul className="divide-y divide-linha overflow-hidden rounded-xl border border-linha">
            {atencao.map((p) => (
              <LinhaProblema key={p.chave} p={p} />
            ))}
          </ul>
        ) : (
          <p className="flex items-start gap-2.5 rounded-xl border border-sucesso/20 bg-sucesso-50 px-3.5 py-3 text-[14px] leading-5 text-sucesso">
            <CircleCheck className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>
              <span className="font-semibold">Nenhuma falha nas integrações da Olist e do Mercado Livre.</span>
              <span className="block text-ink/70">
                {[
                  'Cada saída da Olist tem pedido',
                  r.mercadoLivre.disponivel && r.mercadoLivre.conferidas > 0
                    ? `${r.mercadoLivre.conferidas === 1 ? 'a venda do Mercado Livre bate' : `as ${r.mercadoLivre.conferidas} vendas do Mercado Livre batem`} com a Olist`
                    : null,
                ]
                  .filter(Boolean)
                  .join(' e ')}
                .
              </span>
            </span>
          </p>
        )}
        {informacoes.length > 0 && (
          <ul className="mt-2 space-y-1.5">
            {informacoes.map((p) => (
              <LinhaInformacao key={p.chave} p={p} />
            ))}
          </ul>
        )}
        {r.mercadoLivre.aguardando > 0 && (
          <p className="mt-2 flex items-start gap-2 text-[12px] leading-[18px] text-suave">
            <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden />
            {r.mercadoLivre.aguardando === 1 ? '1 venda recente do Mercado Livre ainda' : `${r.mercadoLivre.aguardando} vendas recentes do Mercado Livre ainda`}{' '}
            não foi conferida com a Olist (o CRM lê os pedidos de lá aos poucos).
          </p>
        )}
      </section>

      <Prateleira r={r} cervejaId={cerveja.id} />
      <Caminho passos={r.caminho} />
    </>
  )
}

/** No balanço − vendido (− cancelados) (+ entrou) = era para ter, com a barra dos canais. */
function Conta({ r }: { r: Rastreio }) {
  const { partida } = r
  const total = partida.quantidade + r.entrou
  const canais = r.porCanal.filter((c) => c.quantidade > 0)
  const restante = Math.max(r.esperado, 0)
  // A barra mostra o que havia (balanço + entradas) dividido entre os canais e o que ficou.
  const somaDaBarra = canais.reduce((s, c) => s + c.quantidade, 0) + r.cancelado + restante
  const pedidos = canais.filter((c) => c.canal !== 'conferindo' && c.canal !== 'nao_conferido').reduce((s, c) => s + c.pedidos, 0)
  // No celular as caixas vão em 2 colunas e o sinal entra no rótulo; com número ímpar de caixas, "Era para ter" ocupa a linha.
  const caixas = 3 + (r.cancelado > 0 ? 1 : 0) + (r.entrou > 0 ? 1 : 0)

  return (
    <section aria-label="A conta desde o último balanço" className="rounded-2xl border border-linha bg-papel/60 p-3 lg:p-4">
      <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-stretch">
        <Numero
          rotulo={partida.tipo === 'balanco' ? 'No balanço' : 'Ao entrar no controle'}
          valor={formatarNumero(partida.quantidade)}
          nota={`${formatarDataHora(partida.em)}${partida.autor ? ` · ${partida.autor}` : ''}`}
        />
        <Operador simbolo="−" />
        <Numero sinal="−" rotulo="Vendido" valor={formatarNumero(r.vendido)} nota={pedidos ? `${pedidos} pedido${pedidos === 1 ? '' : 's'}` : 'nenhuma venda'} />
        {r.cancelado > 0 && (
          <>
            <Operador simbolo="−" />
            <Numero sinal="−" rotulo="Cancelados" valor={formatarNumero(r.cancelado)} nota="saíram da Olist" />
          </>
        )}
        {r.entrou > 0 && (
          <>
            <Operador simbolo="+" />
            <Numero sinal="+" rotulo="Entrou" valor={formatarNumero(r.entrou)} nota="fora do balanço" />
          </>
        )}
        <Operador simbolo="=" />
        <Numero sinal="=" rotulo="Era para ter" valor={formatarNumero(r.esperado)} nota="unidades" destaque largo={caixas % 2 === 1} />
      </div>

      {total > 0 && somaDaBarra > 0 && (
        <div className="mt-4">
          <div className="flex h-3 w-full overflow-hidden rounded-full bg-linha" role="img" aria-label="Para onde foram as unidades">
            {canais.map((c) => (
              <span
                key={c.canal}
                className={cn('h-full', c.canal === 'conferindo' && 'animate-pulse')}
                style={{ width: `${(c.quantidade / somaDaBarra) * 100}%`, backgroundColor: corDoCanal(c.canal) }}
                title={`${c.nome}: ${un(c.quantidade)}`}
              />
            ))}
            {r.cancelado > 0 && (
              <span
                className="h-full bg-[repeating-linear-gradient(135deg,var(--color-alerta)_0_4px,var(--color-alerta-50)_4px_8px)]"
                style={{ width: `${(r.cancelado / somaDaBarra) * 100}%` }}
                title={`Pedidos cancelados: ${un(r.cancelado)}`}
              />
            )}
            {restante > 0 && <span className="h-full bg-ink" style={{ width: `${(restante / somaDaBarra) * 100}%` }} title={`Era para ter: ${un(restante)}`} />}
          </div>
          <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[12px] leading-[18px] text-suave">
            {canais.map((c) => (
              <li key={c.canal} className="flex items-center gap-1.5">
                <span className="size-2 rounded-full" style={{ backgroundColor: corDoCanal(c.canal) }} aria-hidden />
                <span className="font-medium text-ink">{c.nome}</span> {un(c.quantidade)}
              </li>
            ))}
            {r.cancelado > 0 && (
              <li className="flex items-center gap-1.5">
                <span className="size-2 rounded-full bg-alerta" aria-hidden />
                <span className="font-medium text-ink">Cancelados</span> {un(r.cancelado)}
              </li>
            )}
            <li className="flex items-center gap-1.5">
              <span className="size-2 rounded-full bg-ink" aria-hidden />
              <span className="font-medium text-ink">Era para ter</span> {un(restante)}
            </li>
          </ul>
        </div>
      )}
      {r.esperado < 0 && (
        <p className="mt-3 text-[13px] font-medium text-perigo">Saiu mais do que havia: pode ter sido vendida garrafa sem estoque (veja abaixo), a contagem pode ter ficado errada ou entrou mercadoria sem registro.</p>
      )}
    </section>
  )
}

function Numero({
  rotulo,
  valor,
  nota,
  sinal,
  destaque,
  largo,
}: {
  rotulo: string
  valor: string
  nota: string
  /** Sinal da conta, mostrado no rótulo só no celular (no computador vai entre as caixas). */
  sinal?: string
  destaque?: boolean
  /** No celular, ocupa as 2 colunas. */
  largo?: boolean
}) {
  return (
    <div
      className={cn(
        'min-w-0 rounded-xl px-3 py-2.5 sm:min-w-[104px] sm:flex-1',
        largo && 'col-span-2',
        destaque ? 'bg-ink text-white' : 'bg-superficie ring-1 ring-inset ring-linha',
      )}
    >
      <p className={cn('tipo-rotulo', destaque ? 'text-white/70' : 'text-suave')}>
        {sinal && <span className="sm:hidden">{sinal} </span>}
        {rotulo}
      </p>
      <p className="tipo-numero mt-0.5 text-[30px] leading-9">{valor}</p>
      <p className={cn('text-[11px] leading-4', destaque ? 'text-white/70' : 'text-suave')}>{nota}</p>
    </div>
  )
}

function Operador({ simbolo }: { simbolo: string }) {
  return (
    <span className="tipo-numero hidden w-4 shrink-0 place-items-center text-[20px] text-sutil sm:grid" aria-hidden>
      {simbolo}
    </span>
  )
}

/** Na Olist agora × era para ter. */
function ComparacaoOlist({ r, cerveja }: { r: Rastreio; cerveja: CervejaDoRastreio }) {
  const { olist, diferenca } = r
  const lida = olist.lidoEm ? `lido ${formatarHaQuanto(olist.lidoEm)}` : 'ainda não lido'
  const bate = diferenca === 0
  const tom = olist.quantidade === null ? 'neutro' : bate ? 'sucesso' : 'perigo'
  return (
    <section
      aria-label="Estoque na Olist agora"
      className={cn(
        'flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl border px-4 py-3',
        tom === 'sucesso' && 'border-sucesso/25 bg-sucesso-50',
        tom === 'perigo' && 'border-perigo/25 bg-perigo-50',
        tom === 'neutro' && 'border-linha bg-papel',
      )}
    >
      <div className="flex items-center gap-3">
        <span
          className={cn(
            'grid size-10 shrink-0 place-items-center rounded-xl',
            tom === 'sucesso' ? 'bg-sucesso text-white' : tom === 'perigo' ? 'bg-perigo text-white' : 'bg-superficie text-suave ring-1 ring-inset ring-linha',
          )}
          aria-hidden
        >
          {tom === 'sucesso' ? <CircleCheck className="size-5" /> : tom === 'perigo' ? <TriangleAlert className="size-5" /> : <Boxes className="size-5" />}
        </span>
        <div>
          <p className="tipo-rotulo text-suave">Na Olist agora</p>
          <p className="tipo-numero text-[24px] leading-7">{olist.quantidade === null ? '—' : un(olist.quantidade)}</p>
        </div>
      </div>
      <div className="min-w-[200px] flex-1 text-[14px] leading-5">
        {olist.quantidade === null ? (
          <p className="text-suave">A Olist não informou o estoque desta cerveja: não dá para comparar.</p>
        ) : bate ? (
          <p className="font-semibold text-sucesso">Bate com o que era para ter.</p>
        ) : (
          <p className="font-semibold text-perigo">
            {un(Math.abs(diferenca ?? 0))} a {(diferenca ?? 0) > 0 ? 'mais' : 'menos'} do que era para ter.{' '}
            <span className="font-normal text-ink/70">{r.semExplicacao === 0 ? 'Veja abaixo por quê.' : 'Veja abaixo o que já dá para explicar.'}</span>
          </p>
        )}
        <p className="mt-0.5 text-[12px] text-suave">
          {lida}
          {olist.atrasada || olist.erro ? ' · pode estar desatualizado' : ''}
          {cerveja.temLotes ? ` · nos lotes do CRM: ${un(cerveja.nosLotes)}` : ''}
        </p>
      </div>
    </section>
  )
}

function Efeito({ efeito }: { efeito: number }) {
  if (!efeito) return null
  return (
    <span
      className={cn('tipo-dado shrink-0 rounded-md px-1.5 py-0.5 text-[11px] font-semibold', efeito > 0 ? 'bg-alerta-50 text-alerta' : 'bg-perigo-50 text-perigo')}
      title={efeito > 0 ? 'Deixa a Olist com unidades a mais do que era para ter' : 'Deixa a Olist com unidades a menos do que era para ter'}
    >
      {comSinal(efeito)} na Olist
    </span>
  )
}

function LinhaProblema({ p }: { p: ProblemaDoRastreio }) {
  const Icone = ICONE_DA_ORIGEM[p.origem]
  return (
    <li className="flex items-start gap-3 bg-superficie px-3.5 py-3">
      <span className={cn('mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg', TOM_DA_GRAVIDADE[p.gravidade])} aria-hidden>
        {p.gravidade === 'perigo' ? <CircleAlert className="size-4" /> : <Icone className="size-4" />}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
          <p className="min-w-0 flex-1 text-[14px] leading-5 font-semibold">{p.titulo}</p>
          <Efeito efeito={p.efeito} />
        </div>
        <p className="mt-0.5 text-[13px] leading-[18px] text-suave">{p.detalhe}</p>
        <p className="mt-1 flex flex-wrap items-center gap-x-3 text-[11px] text-sutil">
          <span className="inline-flex items-center gap-1">
            <Icone className="size-3" aria-hidden /> {NOME_DA_ORIGEM[p.origem]}
          </span>
          {p.link && (
            <Link href={p.link} className="inline-flex items-center gap-0.5 font-semibold text-ink underline-offset-2 hover:underline">
              Abrir <ArrowRight className="size-3" aria-hidden />
            </Link>
          )}
        </p>
      </div>
    </li>
  )
}

function LinhaInformacao({ p }: { p: ProblemaDoRastreio }) {
  return (
    <li className="flex items-start gap-2 text-[12px] leading-[18px] text-suave">
      <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden />
      <span>
        <span className="font-medium text-ink">{p.titulo}.</span> {p.detalhe}
        {p.link && (
          <>
            {' '}
            <Link href={p.link} className="font-semibold text-ink underline underline-offset-2">
              Abrir
            </Link>
          </>
        )}
      </span>
    </li>
  )
}

/** A equipe digita o que contou na prateleira e vê a diferença para o que era para ter. */
function Prateleira({ r, cervejaId }: { r: Rastreio; cervejaId: string }) {
  const [texto, setTexto] = useState('')
  const contado = texto.trim() === '' ? null : Math.floor(Number(texto))
  const valido = contado !== null && Number.isFinite(contado) && contado >= 0
  const conferencia = valido ? conferirPrateleira(r, contado) : null
  return (
    <section aria-labelledby="rastreio-prateleira" className="rounded-2xl border border-linha p-3.5 lg:p-4">
      <div className="flex flex-wrap items-end gap-3">
        <label htmlFor="rastreio-contado" className="min-w-[200px] flex-1">
          <span id="rastreio-prateleira" className="block text-[14px] font-semibold">
            Conferir com a prateleira
          </span>
          <span className="block text-[12px] leading-[18px] text-suave">Quantas garrafas há agora? Não conte as separadas para Caixa VIP.</span>
        </label>
        {/* O campo é w-full (classesControle): a largura fica no invólucro. */}
        <div className="w-32 shrink-0">
          <input
            id="rastreio-contado"
            type="number"
            inputMode="numeric"
            min={0}
            step={1}
            placeholder="Contei…"
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            className={cn(classesControle, 'tipo-numero h-11 text-center text-[18px]')}
          />
        </div>
      </div>
      {conferencia && (
        <div
          className={cn(
            'mt-3 rounded-xl px-3.5 py-3 text-[14px] leading-5',
            conferencia.diferenca === 0 ? 'bg-sucesso-50 text-sucesso' : 'bg-alerta-50 text-alerta',
          )}
          role="status"
        >
          <p className="font-semibold">
            {conferencia.titulo} <span className="tipo-dado font-normal text-ink/60">(era para ter {un(r.esperado)})</span>
          </p>
          {conferencia.dicas.length > 0 && (
            <ul className="mt-1 list-disc space-y-0.5 pl-5 text-[13px] leading-[18px] text-ink/75">
              {conferencia.dicas.map((d) => (
                <li key={d}>{d}</li>
              ))}
            </ul>
          )}
          {(conferencia.diferenca !== 0 || (r.diferenca ?? 0) !== 0) && (
            <p className="mt-2.5">
              <ButtonLink href={`/lotes/${cervejaId}/balanco`} variante="escuro" tamanho="sm">
                <ClipboardCheck /> Fazer o balanço com a contagem
              </ButtonLink>
            </p>
          )}
        </div>
      )}
    </section>
  )
}

/** "−2"; "−13 só na Olist"; "−1, a Olist não baixou"; ou as duas variações quando diferem. */
function variacaoDoPasso(p: PassoDoCaminho) {
  if (p.esperado === p.olist) return comSinal(p.esperado)
  if (p.esperado === 0) return `${comSinal(p.olist)} só na Olist`
  if (p.olist === 0) return `${comSinal(p.esperado)}, a Olist não ${p.esperado < 0 ? 'baixou' : 'recebeu'}`
  return `${comSinal(p.esperado)}; Olist ${comSinal(p.olist)}`
}

/** Cada passo desde o balanço, com o "era para ter" e o estoque da Olist depois dele. */
/** 30/11/26: a data curta da tabela do caminho (a hora vai embaixo). */
const diaCurto = (iso: string) => formatarData(iso).replace(/\/\d{2}(\d{2})$/, '/$1')

function Caminho({ passos }: { passos: PassoDoCaminho[] }) {
  const comProblema = passos.filter((p) => p.problema).length
  return (
    <details className="group rounded-2xl border border-linha">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-3.5 py-3 text-[14px] font-semibold [&::-webkit-details-marker]:hidden lg:px-4">
        <span className="flex items-center gap-2">
          <Route className="size-4 text-suave" aria-hidden /> Ver o caminho completo
          <span className="tipo-dado text-[12px] font-normal text-suave">
            {passos.length - 1} passo{passos.length - 1 === 1 ? '' : 's'}
            {comProblema ? ` · ${comProblema} com problema` : ''}
          </span>
        </span>
        <span className="text-[12px] font-medium text-suave group-open:hidden">Abrir</span>
        <span className="hidden text-[12px] font-medium text-suave group-open:inline">Fechar</span>
      </summary>
      <div className="overflow-x-auto border-t border-linha">
        <table className="w-full text-left text-[13px] leading-[18px] sm:min-w-[520px]">
          <thead className="tipo-rotulo bg-papel text-suave">
            <tr>
              <th className="px-3 py-2 font-medium lg:px-4">Quando</th>
              <th className="px-2 py-2 font-medium">O que aconteceu</th>
              <th className="px-2 py-2 text-right font-medium sm:whitespace-nowrap">Era para ter</th>
              <th className="px-3 py-2 text-right font-medium lg:px-4">Olist</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-linha">
            {passos.map((p) => {
              const divergiu = p.saldoOlist !== null && p.saldoOlist !== p.saldoEsperado
              return (
                <tr key={p.chave} className={cn(p.tipo === 'partida' && 'bg-papel/60 font-semibold', p.problema && 'bg-alerta-50/50')}>
                  <td className="tipo-dado px-3 py-2 whitespace-nowrap text-suave lg:px-4">
                    <span className="block">{diaCurto(p.quando)}</span>
                    <span className="block text-[12px]">{p.soDia ? 'no dia' : formatarHora(p.quando)}</span>
                  </td>
                  <td className="px-2 py-2">
                    <span className="flex items-start gap-1.5">
                      {p.tipo !== 'partida' && (
                        <span
                          className={cn('mt-[5px] size-2 shrink-0 rounded-full', p.tipo === 'cancelado' && 'bg-alerta', p.tipo === 'olist' && 'bg-perigo')}
                          style={p.tipo === 'venda' || p.tipo === 'entrada' ? { backgroundColor: corDoCanal(p.canal) } : undefined}
                          aria-hidden
                        />
                      )}
                      <span>
                        {p.titulo}
                        {p.detalhe && <span className="text-suave"> · {p.detalhe}</span>}
                        {p.tipo !== 'partida' && (p.esperado !== 0 || p.olist !== 0) && (
                          <span className="tipo-dado ml-1 text-suave sm:whitespace-nowrap">({variacaoDoPasso(p)})</span>
                        )}
                      </span>
                    </span>
                  </td>
                  <td className="tipo-dado px-2 py-2 text-right font-semibold">{formatarNumero(p.saldoEsperado)}</td>
                  <td className={cn('tipo-dado px-3 py-2 text-right lg:px-4', divergiu ? 'font-semibold text-perigo' : 'text-suave')}>
                    {p.saldoOlist === null ? '—' : formatarNumero(p.saldoOlist)}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </details>
  )
}

function Aviso({ tom, titulo, children }: { tom: 'perigo' | 'info'; titulo: string; children: ReactNode }) {
  return (
    <div className={cn('flex gap-3 rounded-xl border px-4 py-3 text-sm', tom === 'perigo' ? 'border-perigo/20 bg-perigo-50 text-perigo' : 'border-linha bg-papel')}>
      {tom === 'perigo' ? <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden /> : <Info className="mt-0.5 size-4 shrink-0 text-suave" aria-hidden />}
      <div className="min-w-0">
        <p className="font-semibold">{titulo}</p>
        <div className="mt-0.5 text-ink/80">{children}</div>
      </div>
    </div>
  )
}
