import { Gauge } from 'lucide-react'

import { formatarHaQuanto, formatarHora, formatarNumero, plural } from '@/lib/format'
import { cn } from '@/lib/utils'

import { restamParaRotinas, type Limite, type LimitesDoResend, type SituacaoDosContatos } from '../cota'

/** Hora em que o limite do dia zera (00:00 UTC = 21h em Brasília quando o Resend não diz). */
function horaQueZera(dia: Limite): string {
  return dia.zeraEm ? formatarHora(dia.zeraEm) : '21:00'
}

function Medidor({ rotulo, nome, limite, resto }: { rotulo: string; nome: string; limite: Limite; resto: string }) {
  if (limite.usados === null || limite.restam === null) {
    return <p className="mt-2 text-[13px] text-suave">{nome}: ainda não lido no Resend (é lido a cada 5 minutos).</p>
  }
  const fracao = limite.limite > 0 ? Math.min(limite.usados / limite.limite, 1) : 0
  const cheio = limite.restam === 0
  const perto = fracao >= 0.8
  return (
    <div className="mt-2">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[13px] text-suave">
          {rotulo}: {formatarNumero(limite.usados)} de {formatarNumero(limite.limite)}
        </span>
        <span className={cn('tipo-dado shrink-0 text-[14px] font-semibold', cheio ? 'text-perigo' : perto ? 'text-alerta' : 'text-ink')}>
          {formatarNumero(limite.restam)} {resto}
        </span>
      </div>
      <div
        className="mt-1 h-2 overflow-hidden rounded-full bg-papel ring-1 ring-linha ring-inset"
        role="meter"
        aria-label={nome}
        aria-valuemin={0}
        aria-valuemax={limite.limite}
        aria-valuenow={limite.usados}
        aria-valuetext={`${formatarNumero(limite.usados)} de ${formatarNumero(limite.limite)} usados; ${formatarNumero(limite.restam)} ${resto}`}
      >
        <div
          className={cn('h-full rounded-full', cheio ? 'bg-perigo' : perto ? 'bg-alerta' : 'bg-volt')}
          style={{ width: `${Math.max(fracao * 100, limite.usados > 0 ? 2 : 0)}%` }}
        />
      </div>
    </div>
  )
}

function Lido({ lidaEm }: { lidaEm: string | null }) {
  if (!lidaEm) return null
  // "há X min" muda com o relógio: o texto do servidor e o do navegador podem diferir em 1 min.
  return (
    <p className="mt-3 text-[12px] text-sutil" suppressHydrationWarning>
      Números do Resend (conta dividida com a outra marca), lidos {formatarHaQuanto(lidaEm)}.
    </p>
  )
}

/**
 * Quadro "Limites do Resend" do assistente da campanha. A campanha sai por Broadcast: não gasta os
 * 100 e-mails do dia (esses são dos testes e das rotinas) — o limite dela é de contatos.
 */
export function LimitesDaCampanha({
  limites,
  situacao,
  modoTeste,
  className,
}: {
  limites: LimitesDoResend
  situacao: SituacaoDosContatos | null
  modoTeste: boolean
  className?: string
}) {
  let aviso: { texto: string; tom: 'ok' | 'alerta' | 'neutro' } | null = null
  if (situacao) {
    const pessoas = plural(situacao.envios, 'pessoa', 'pessoas')
    if (modoTeste) aviso = { tom: 'neutro', texto: `Modo de teste: a campanha vai só para ${pessoas} (os e-mails de teste).` }
    else if (situacao.tipo === 'cabe') aviso = { tom: 'ok', texto: `Cabe: a campanha vai para ${pessoas} e há ${formatarNumero(situacao.livres)} vagas de contato.` }
    else if (situacao.tipo === 'pode_nao_caber')
      aviso = {
        tom: 'alerta',
        texto: `A campanha vai para ${pessoas} e há ${formatarNumero(situacao.livres)} vagas de contato. Quem já é contato no Resend não conta de novo; se ainda assim não couber, ela não sai e avisa aqui. Diminua o público ou libere contatos no Resend.`,
      }
    else aviso = { tom: 'neutro', texto: `A campanha vai para ${pessoas}.` }
  }

  return (
    <section aria-label="Limites do Resend" className={cn('rounded-xl border border-linha bg-superficie p-4', className)}>
      <p className="flex items-center gap-2 text-[14px] font-semibold">
        <Gauge className="size-4 text-suave" aria-hidden /> Limites do Resend (plano grátis)
      </p>

      <p className="mt-3 text-[13px] font-semibold">Campanhas</p>
      <p className="text-[13px] text-suave">Sem limite de e-mails por dia: o limite é de {formatarNumero(limites.contatos.limite)} contatos.</p>
      <Medidor rotulo="Contatos" nome="Contatos no Resend (limite das campanhas)" limite={limites.contatos} resto="livres" />
      {aviso &&
        (aviso.tom === 'neutro' ? (
          <p className="mt-2 text-[13px] text-suave">{aviso.texto}</p>
        ) : (
          <p className={cn('mt-2 rounded-lg px-3 py-2 text-[13px] font-medium', aviso.tom === 'ok' ? 'bg-sucesso-50 text-sucesso' : 'bg-alerta-50 text-alerta')}>
            {aviso.texto}
          </p>
        ))}

      <p className="mt-4 text-[13px] font-semibold">Testes e rotinas automáticas</p>
      <p className="text-[13px] text-suave">
        {formatarNumero(limites.dia.limite)} e-mails por dia; zera às {horaQueZera(limites.dia)}. Cada “Enviar teste” gasta 1.
      </p>
      <Medidor rotulo="Hoje" nome="E-mails de hoje (testes e rotinas)" limite={limites.dia} resto="restam" />

      <Lido lidaEm={limites.lidaEm} />
    </section>
  )
}

/** Quadro "Limite do dia" das rotinas: os e-mails delas saem um a um e gastam os 100 do dia. */
export function LimiteDoDiaRotinas({ limites, className }: { limites: LimitesDoResend; className?: string }) {
  const paraRotinas = restamParaRotinas(limites)
  return (
    <section aria-label="Limite de e-mails do dia" className={cn('rounded-xl border border-linha bg-superficie p-4', className)}>
      <p className="flex items-center gap-2 text-[14px] font-semibold">
        <Gauge className="size-4 text-suave" aria-hidden /> Limite do dia (plano grátis do Resend)
      </p>
      <p className="mt-0.5 text-[13px] text-suave">
        As rotinas mandam um e-mail por vez: {formatarNumero(limites.dia.limite)} por dia (e {formatarNumero(limites.mes.limite)} por mês), somando os
        testes e a outra marca da conta.
        {limites.reservaTestes > 0 && ` ${plural(limites.reservaTestes, 'fica guardado', 'ficam guardados')} para testes.`} Zera às{' '}
        {horaQueZera(limites.dia)}.
      </p>
      <Medidor rotulo="Hoje" nome="E-mails de hoje (testes e rotinas)" limite={limites.dia} resto="restam" />
      {paraRotinas !== null && (
        <p className={cn('mt-2 text-[13px] font-medium', paraRotinas.quantos === 0 ? 'text-alerta' : 'text-ink')}>
          {paraRotinas.quantos === 0
            ? paraRotinas.porMes
              ? 'O limite do mês acabou: as rotinas só voltam a mandar quando ele zerar. O que entrar na fila espera.'
              : `Hoje as rotinas não mandam mais nada: o que entrar na fila espera a virada das ${horaQueZera(limites.dia)} e sai na ordem da fila, conforme a cota.`
            : `As rotinas ainda podem mandar ${formatarNumero(paraRotinas.quantos)} hoje. Passou disso, o resto espera a virada (${horaQueZera(limites.dia)}) e sai na ordem da fila, conforme a cota.`}
        </p>
      )}
      <Lido lidaEm={limites.lidaEm} />
    </section>
  )
}
