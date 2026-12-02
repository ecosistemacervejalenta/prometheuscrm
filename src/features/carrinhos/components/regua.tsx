import { Flag, Mail, MessageCircle, Pencil, ShoppingCart } from 'lucide-react'
import type { ReactNode } from 'react'

import { Badge } from '@/components/ui/badge'
import { ButtonLink } from '@/components/ui/button'
import { plural } from '@/lib/format'
import { cn } from '@/lib/utils'

import type { RotinaComNumeros } from '../queries'
import { brl, tempoDeEspera } from '../regras'
import { InterruptorDaRotina } from './automacao'

function Marco({ icone, tom, children, ultimo = false }: { icone: ReactNode; tom: 'ink' | 'ligada' | 'desligada' | 'fim'; children: ReactNode; ultimo?: boolean }) {
  return (
    <li className="relative pb-5 pl-12 last:pb-0">
      {!ultimo && <span className="absolute top-8 bottom-0 left-[15px] w-px bg-linha" aria-hidden />}
      <span
        className={cn(
          'absolute top-0 left-0 grid size-8 place-items-center rounded-full ring-4 ring-superficie',
          tom === 'ink' && 'bg-ink text-white',
          tom === 'ligada' && 'bg-sucesso text-white',
          tom === 'desligada' && 'bg-papel text-sutil ring-linha',
          tom === 'fim' && 'bg-papel text-suave',
        )}
        aria-hidden
      >
        {icone}
      </span>
      {children}
    </li>
  )
}

/** A régua como linha do tempo: do checkout abandonado até o carrinho vencer, com cada mensagem no meio. */
export function ReguaDoCarrinho({ rotinas, ehAdmin, validadeDias }: { rotinas: RotinaComNumeros[]; ehAdmin: boolean; validadeDias: number }) {
  return (
    <ol className="px-4 py-5 lg:px-5">
      <Marco icone={<ShoppingCart className="size-4" />} tom="ink">
        <p className="pt-1 text-[14px] font-semibold">O cliente deixa o checkout sem comprar</p>
        <p className="text-[13px] text-suave">Com e-mail ou WhatsApp preenchido. O tempo de cada mensagem conta a partir daqui.</p>
      </Marco>

      {rotinas.map((r) => {
        const Icone = r.canal === 'whatsapp' ? MessageCircle : Mail
        return (
          <Marco key={r.id} icone={<Icone className="size-4" />} tom={r.ligada ? 'ligada' : 'desligada'}>
            <div className="rounded-xl border border-linha bg-superficie px-4 py-3.5 transition-colors hover:border-linha-forte">
              <div className="flex flex-wrap items-start gap-x-4 gap-y-3">
                <div className="min-w-0 flex-1 basis-60">
                  <p className="tipo-dado text-[12px] font-semibold text-suave">
                    {tempoDeEspera(r.espera_minutos)} depois · {r.canal === 'whatsapp' ? 'WhatsApp da loja' : 'E-mail'}
                  </p>
                  <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="text-[15px] font-semibold break-words">{r.nome}</span>
                    {r.cupom && <Badge tom="vip">cupom {r.cupom}</Badge>}
                    {r.valor_minimo !== null && <Badge>a partir de {brl(r.valor_minimo)}</Badge>}
                    {r.canal === 'email' && r.publico === 'sem_whatsapp' && <Badge>só quem não deixou WhatsApp</Badge>}
                  </p>
                  <p className="mt-1 text-[13px] leading-5 text-suave">
                    {r.enviados === 0 ? (
                      'Ainda não enviou nada.'
                    ) : (
                      <>
                        {plural(r.enviados, 'enviada', 'enviadas')} · {plural(r.clicados, 'clique')} ·{' '}
                        {r.recuperados === 0 ? (
                          'nenhuma compra depois'
                        ) : (
                          <span className="font-semibold text-sucesso">
                            {plural(r.recuperados, 'compra')} depois ({brl(r.valorRecuperado)})
                          </span>
                        )}
                      </>
                    )}
                    <span className="text-sutil"> · últimos 90 dias</span>
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-3">
                  <span className={r.ligada ? 'text-[13px] font-semibold text-sucesso' : 'text-[13px] text-suave'}>{r.ligada ? 'Ligada' : 'Desligada'}</span>
                  <InterruptorDaRotina id={r.id} nome={r.nome} ligada={r.ligada} espera={tempoDeEspera(r.espera_minutos)} ehAdmin={ehAdmin} />
                  {ehAdmin && (
                    <ButtonLink href={`/carrinhos/rotinas/${r.id}`} tamanho="sm" variante="secundario" aria-label={`Editar a rotina ${r.nome}`}>
                      <Pencil aria-hidden /> Editar
                    </ButtonLink>
                  )}
                </div>
              </div>
            </div>
          </Marco>
        )
      })}

      <Marco icone={<Flag className="size-4" />} tom="fim" ultimo>
        <p className="pt-1 text-[14px] font-semibold text-suave">{validadeDias} {validadeDias === 1 ? 'dia' : 'dias'} parado: o carrinho vira “perdido”</p>
        <p className="text-[13px] text-suave">Sai da régua. Se o cliente voltar ao checkout, ele reabre sozinho.</p>
      </Marco>
    </ol>
  )
}
