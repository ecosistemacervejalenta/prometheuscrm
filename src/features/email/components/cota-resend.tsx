import { Gauge, RefreshCw } from 'lucide-react'
import Link from 'next/link'

import { ActionButton } from '@/components/ui/action-button'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { formatarHaQuanto, formatarHora, formatarNumero } from '@/lib/format'
import { cn } from '@/lib/utils'

import { atualizarCotaResend } from '../actions'
import type { ConfigEmail } from '../queries'
import { MotivoDesabilitado } from './interruptor'

/**
 * Indicador da cota do Resend (lido de email_config.uso pelo servidor): e-mails do dia e do mês,
 * contatos e segments. Alerta a partir de 80% ("perto do limite").
 */

type Medida = { usado: number; limite: number; zeraEm: string | null }

const numero = (v: unknown): number | null => {
  const n = typeof v === 'string' ? Number(v) : v
  return typeof n === 'number' && Number.isFinite(n) ? n : null
}

/** Lê { used, limit, resets_at } de forma tolerante (o limite do plano entra quando o Resend não diz). */
function lerMedida(valor: unknown, limitePadrao: number): Medida | null {
  if (!valor || typeof valor !== 'object') return null
  const v = valor as Record<string, unknown>
  const usado = numero(v.used ?? v.usado)
  if (usado === null) return null
  const limite = numero(v.limit ?? v.limite) ?? limitePadrao
  const zera = v.resets_at ?? v.reset_at ?? null
  return { usado, limite: limite > 0 ? limite : limitePadrao, zeraEm: typeof zera === 'string' ? zera : null }
}

export function lerUso(config: Pick<ConfigEmail, 'uso' | 'cota_diaria' | 'cota_mensal' | 'limite_contatos' | 'limite_segments'>) {
  const uso = (config.uso ?? null) as Record<string, unknown> | null
  if (!uso || typeof uso !== 'object') return null
  const emails = (uso.emails ?? {}) as Record<string, unknown>
  const medidas = [
    { chave: 'dia', rotulo: 'E-mails hoje', medida: lerMedida(emails.daily, config.cota_diaria) },
    { chave: 'mes', rotulo: 'E-mails no mês', medida: lerMedida(emails.monthly, config.cota_mensal) },
    { chave: 'contatos', rotulo: 'Contatos no Resend', medida: lerMedida(uso.contacts, config.limite_contatos) },
    { chave: 'segments', rotulo: 'Segments', medida: lerMedida(uso.segments, config.limite_segments) },
  ]
  const lidas = medidas.filter((m): m is (typeof medidas)[number] & { medida: Medida } => m.medida !== null)
  return lidas.length ? lidas : null
}

function Barra({ rotulo, medida }: { rotulo: string; medida: Medida }) {
  const fracao = medida.limite > 0 ? Math.min(medida.usado / medida.limite, 1) : 0
  const perto = fracao >= 0.8
  const cheio = medida.usado >= medida.limite
  return (
    <div className="min-w-0">
      <div className="mb-1 flex items-baseline justify-between gap-2 text-[13px]">
        <span className="truncate font-semibold">{rotulo}</span>
        <span className={cn('tipo-dado shrink-0', perto ? 'font-semibold text-alerta' : 'text-suave')}>
          {formatarNumero(medida.usado)} / {formatarNumero(medida.limite)}
        </span>
      </div>
      <div
        className="h-2 overflow-hidden rounded-full bg-papel ring-1 ring-linha ring-inset"
        role="meter"
        aria-label={rotulo}
        aria-valuemin={0}
        aria-valuemax={medida.limite}
        aria-valuenow={medida.usado}
      >
        <div
          className={cn('h-full rounded-full transition-[width]', cheio ? 'bg-perigo' : perto ? 'bg-alerta' : 'bg-volt')}
          style={{ width: `${Math.max(fracao * 100, medida.usado > 0 ? 2 : 0)}%` }}
        />
      </div>
      <p className={cn('mt-1 text-[12px]', perto ? 'font-medium text-alerta' : 'text-sutil')}>
        {cheio ? 'limite atingido' : perto ? 'perto do limite' : `${Math.round(fracao * 100)}% usado`}
        {medida.zeraEm ? ` · zera ${formatarHora(medida.zeraEm)}` : ''}
      </p>
    </div>
  )
}

/** `compacta`: faixa para o topo da lista de campanhas; senão, cartão com título (Configurações). */
export function CotaResend({
  config,
  ehAdmin,
  compacta = false,
}: {
  config: Pick<ConfigEmail, 'uso' | 'uso_lido_em' | 'cota_diaria' | 'cota_mensal' | 'limite_contatos' | 'limite_segments' | 'resend_conectado_em'>
  ehAdmin: boolean
  compacta?: boolean
}) {
  const medidas = lerUso(config)
  // Sem permissão, o motivo vai em texto ao lado do botão (o `title` não aparece no celular).
  const idMotivo = `motivo-cota-resend-${compacta ? 'faixa' : 'cartao'}`
  const botao = ehAdmin ? (
    <ActionButton acao={atualizarCotaResend} tamanho="sm">
      <RefreshCw /> Atualizar
    </ActionButton>
  ) : (
    <span className="flex flex-wrap items-center justify-end gap-x-2 gap-y-1">
      <MotivoDesabilitado id={idMotivo}>Só administradores atualizam a cota.</MotivoDesabilitado>
      <Button tamanho="sm" disabled aria-describedby={idMotivo}>
        <RefreshCw /> Atualizar
      </Button>
    </span>
  )

  const vazio = (
    <p className="text-[13px] text-suave">
      {config.resend_conectado_em
        ? ehAdmin
          ? 'A cota ainda não foi lida. Clique em “Atualizar”.'
          : 'A cota ainda não foi lida. Peça a um administrador para atualizar.'
        : 'Conecte o Resend para ver a cota.'}{' '}
      {!config.resend_conectado_em && (
        <Link href="/configuracoes/email" className="font-semibold text-volt-700 hover:text-ink">
          Configurações › E-mail
        </Link>
      )}
    </p>
  )

  const corpo = medidas ? (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {medidas.map((m) => (
        <Barra key={m.chave} rotulo={m.rotulo} medida={m.medida} />
      ))}
    </div>
  ) : (
    vazio
  )

  if (compacta) {
    return (
      <section aria-label="Cota do Resend" className="rounded-cartao border border-linha bg-superficie p-4 shadow-cartao lg:px-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <p className="flex items-center gap-2 text-[14px] font-semibold">
            <Gauge className="size-4 text-suave" aria-hidden /> Cota do Resend
            {config.uso_lido_em && <span className="text-[12px] font-normal text-sutil">lido {formatarHaQuanto(config.uso_lido_em)}</span>}
          </p>
          {config.resend_conectado_em && botao}
        </div>
        {corpo}
      </section>
    )
  }

  return (
    <Card>
      <CardHeader
        titulo="Cota do Resend"
        descricao={
          config.uso_lido_em
            ? `Lido ${formatarHaQuanto(config.uso_lido_em)}. Plano grátis: 100 e-mails por dia, 3.000 por mês, 1.000 contatos e 3 segments.`
            : 'Plano grátis: 100 e-mails por dia, 3.000 por mês, 1.000 contatos e 3 segments.'
        }
        acoes={config.resend_conectado_em ? botao : undefined}
      />
      <CardContent>{corpo}</CardContent>
    </Card>
  )
}
