import { Gauge, RefreshCw } from 'lucide-react'
import Link from 'next/link'

import { ActionButton } from '@/components/ui/action-button'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { formatarDataHora, formatarHaQuanto, formatarHora, formatarNumero } from '@/lib/format'
import { cn } from '@/lib/utils'

import { atualizarCotaResend } from '../actions'
import { lerUso, type MedidaDeUso } from '../cota'
import type { ConfigEmail } from '../queries'
import { MotivoDesabilitado } from './interruptor'

/**
 * Indicador da cota do Resend (lido de email_config.uso pelo servidor): e-mails do dia e do mês,
 * contatos e segments. Alerta a partir de 80% ("perto do limite").
 */

/** Hora, se zera nas próximas 24 h (o dia); senão a data (o mês). */
function quandoZera(iso: string): string {
  const falta = Date.parse(iso) - Date.now()
  return Number.isFinite(falta) && falta > 24 * 3600_000 ? `em ${formatarDataHora(iso)}` : `às ${formatarHora(iso)}`
}

/** Onde vale cada limite (plano grátis do Resend; conta dividida com a outra marca). */
const EXPLICACAO =
  'Plano grátis: 100 e-mails por dia e 3.000 por mês para testes e rotinas; as campanhas não entram nessa conta, o limite delas é de 1.000 contatos. Conta dividida com a outra marca.'

function Barra({ rotulo, resto, medida }: { rotulo: string; resto: string; medida: MedidaDeUso }) {
  const sobra = Math.max(medida.limite - medida.usado, 0)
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
        {cheio ? 'limite atingido' : `${formatarNumero(sobra)} ${resto}${perto ? ' · perto do limite' : ''}`}
        {medida.zeraEm ? ` · zera ${quandoZera(medida.zeraEm)}` : ''}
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
        <Barra key={m.chave} rotulo={m.rotulo} resto={m.resto} medida={m.medida} />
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
        {medidas && <p className="mt-3 text-[12px] text-sutil">{EXPLICACAO}</p>}
      </section>
    )
  }

  return (
    <Card>
      <CardHeader
        titulo="Cota do Resend"
        descricao={
          config.uso_lido_em
            ? `Lido ${formatarHaQuanto(config.uso_lido_em)}. ${EXPLICACAO}`
            : EXPLICACAO
        }
        acoes={config.resend_conectado_em ? botao : undefined}
      />
      <CardContent>{corpo}</CardContent>
    </Card>
  )
}
