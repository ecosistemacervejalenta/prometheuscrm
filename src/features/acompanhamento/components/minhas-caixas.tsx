'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { Check, Package, PackageCheck, Truck, Clock, ExternalLink } from 'lucide-react'
import { formatarData, formatarMoeda, numeroPedido } from '@/lib/format'
import { confirmarAcesso, minhasCaixas, solicitarAcesso } from '../actions'
import { ETAPAS } from '../status'
import { linkDoRastreio } from '../rastreio'
import { CopiarCodigoRastreio } from './copiar-codigo-rastreio'
import { CarrosselPreVendas, type PreVendaAtiva } from './carrossel-pre-vendas'

type Caixa = NonNullable<Awaited<ReturnType<typeof minhasCaixas>>>[number]
const icones = [Clock, Package, Truck, PackageCheck]

export function MinhasCaixas({ preVendas, erroPreVendas }: { preVendas: PreVendaAtiva[]; erroPreVendas: boolean }) {
  const [caixas, setCaixas] = useState<Caixa[] | null>(null)
  const [numero, setNumero] = useState('')
  const [codigo, setCodigo] = useState('')
  const [etapa, setEtapa] = useState<'telefone' | 'codigo'>('telefone')
  const [ocupado, setOcupado] = useState(false)
  const [erro, setErro] = useState('')
  useEffect(() => { minhasCaixas().then(setCaixas).catch(() => setErro('Não foi possível carregar suas caixas. Tente novamente.')) }, [])
  async function enviar() {
    setOcupado(true); setErro('')
    try {
      if (etapa === 'telefone') {
        const r = await solicitarAcesso(numero)
        if (!r.ok) setErro(r.mensagem)
        else setEtapa('codigo')
      } else {
        const r = await confirmarAcesso(numero, codigo)
        if (!r.ok) setErro(r.mensagem)
        else setCaixas(await minhasCaixas())
      }
    } catch { setErro('Não foi possível concluir agora. Tente novamente.') }
    setOcupado(false)
  }
  return <main className="mx-auto min-h-dvh max-w-xl space-y-5 px-5 py-8">
    <header className="rounded-[28px] bg-ink p-7 text-white"><p className="tipo-rotulo text-volt">Cerveja Lenta · Grupo VIP</p><h1 className="tipo-h2 mt-2">Suas caixas</h1><p className="mt-2 text-white/75">Acompanhe cada etapa até suas cervejas chegarem.</p></header>
    {caixas === null ? <section className="rounded-3xl border border-linha bg-superficie p-6"><h2 className="text-xl font-semibold">Acesse seus pedidos</h2><p className="mt-2 text-sm leading-6 text-suave">Confirme seu WhatsApp para ver suas caixas com segurança.</p><label className="mt-5 block text-sm font-semibold">{etapa === 'telefone' ? 'Seu WhatsApp com DDD' : 'Código recebido no WhatsApp'}<input className="mt-2 h-12 w-full rounded-xl border border-linha px-4 text-ink" inputMode="numeric" value={etapa === 'telefone' ? numero : codigo} onChange={(e) => etapa === 'telefone' ? setNumero(e.target.value) : setCodigo(e.target.value)} /></label><button disabled={ocupado} onClick={enviar} className="mt-4 h-12 w-full rounded-xl bg-ink font-semibold text-white disabled:opacity-50">{ocupado ? 'Aguarde…' : etapa === 'telefone' ? 'Enviar código' : 'Ver minhas caixas'}</button>{etapa === 'codigo' && <button onClick={() => setEtapa('telefone')} className="mt-4 text-sm underline">Alterar número</button>}</section> : [...caixas].sort((a, b) => Number(b.caixa === 'fechada') - Number(a.caixa === 'fechada')).map((caixa) => {
      const indice = ETAPAS.findIndex((e) => e.id === caixa.status_acompanhamento)
      return <article key={caixa.id} className="rounded-3xl border border-linha bg-superficie p-6 shadow-sm"><div className="flex justify-between gap-3"><div><p className="tipo-rotulo text-suave">{caixa.caixa === 'aberta' ? 'Caixa VIP aberta' : 'Caixa VIP fechada'}</p><h2 className="mt-1 text-xl font-bold">{numeroPedido(caixa.numero)}</h2><p className="mt-1 text-sm text-suave">{formatarData(caixa.criado_em)} · {formatarMoeda(caixa.total)}</p></div><Package className="size-8 text-volt-700" aria-hidden /></div>
      {indice < 0 ? <p className="mt-5 rounded-xl bg-papel p-4 text-sm text-suave">{caixa.caixa === 'aberta' ? 'Sua caixa está aberta para receber cervejas de outras pré-vendas.' : 'Aguardando atualização do acompanhamento.'}</p> : <ol className="mt-6 space-y-4">{ETAPAS.map((e, i) => { const Icone = icones[i]; return <li key={e.id} className="flex items-start gap-3"><span className={`grid size-9 shrink-0 place-items-center rounded-full ${i <= indice ? 'bg-volt text-ink' : 'bg-papel text-suave'}`}>{i < indice ? <Check className="size-4" /> : <Icone className="size-4" />}</span><div><p className={`text-sm font-semibold ${i > indice ? 'text-suave' : 'text-ink'}`}>{e.titulo}</p>{i === indice && <p className="mt-1 text-sm text-suave">{e.descricao}</p>}</div></li> })}</ol>}
      {caixa.rastreio && <div className="mt-5 rounded-2xl border border-linha bg-papel p-4"><p className="text-sm font-semibold">Rastreio da entrega</p>{linkDoRastreio(caixa.rastreio) ? <a href={linkDoRastreio(caixa.rastreio)!} target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex items-center gap-2 rounded-xl bg-ink px-4 py-2.5 text-sm font-semibold text-white">Acompanhar entrega <ExternalLink className="size-4" aria-hidden /></a> : <CopiarCodigoRastreio codigo={caixa.rastreio} />}</div>}
      <Link className="mt-6 inline-block text-sm font-semibold text-volt-700 underline" href={`/pagar/${caixa.id}`}>Ver detalhes da caixa</Link></article>
    })}
    {caixas !== null && caixas.length === 0 && <p className="rounded-3xl border border-linha bg-superficie p-6 text-sm text-suave">Você ainda não tem caixas cadastradas.</p>}
    {caixas !== null && !caixas.some((caixa) => caixa.caixa === 'aberta') && <section className="rounded-3xl border border-linha bg-superficie p-6">
      <Package className="size-8 text-volt-700" aria-hidden />
      <h2 className="mt-3 text-xl font-semibold">Que tal abrir uma nova caixa?</h2>
      <p className="mt-2 text-sm leading-6 text-suave">Escolha uma pré-venda para começar uma nova Caixa VIP e reunir suas próximas cervejas em um só lugar.</p>
      {preVendas.length > 0 ? <CarrosselPreVendas preVendas={preVendas} /> : <p className="mt-5 rounded-xl bg-papel p-4 text-sm text-suave">{erroPreVendas ? 'Não foi possível carregar as pré-vendas agora. Tente novamente em instantes.' : 'No momento não há pré-vendas abertas. Volte em breve para conhecer as novidades.'}</p>}
    </section>}
    {erro && <p role="alert" className="text-sm text-perigo">{erro}</p>}
  </main>
}
