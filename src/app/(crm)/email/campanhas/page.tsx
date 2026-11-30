import type { Metadata } from 'next'
import Link from 'next/link'
import { LayoutTemplate, Mail, Plus, Send, Users } from 'lucide-react'

import { Alert } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { ButtonLink } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { ItemMobile, ListaMobile } from '@/components/ui/lista-mobile'
import { PageHeader } from '@/components/ui/page-header'
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table'
import { CotaResend } from '@/features/email/components/cota-resend'
import { configEmail, listarCampanhasEmail, type CampanhaEmailNaLista } from '@/features/email/queries'
import { percentualSobre, TOM_STATUS_CAMPANHA } from '@/features/email/rotulos'
import { ROTULO_STATUS_CAMPANHA } from '@/features/email/schema'
import { exigirEquipe } from '@/lib/auth'
import { formatarDataCurta, formatarNumero } from '@/lib/format'
import { param } from '@/lib/utils'

export const metadata: Metadata = { title: 'Campanhas de e-mail' }

const COMO_FUNCIONA = [
  { icone: Users, titulo: 'Escolha o público', texto: 'Estilos e cervejarias que o cliente comprou, clientes novos, sumidos, VIP, UF…' },
  { icone: LayoutTemplate, titulo: 'Escolha o layout', texto: 'Feito no editor de Layouts, com o nome do cliente e o link de descadastro.' },
  { icone: Send, titulo: 'Teste e envie', texto: 'Mande um teste para você, revise e envie agora ou agende.' },
]

/** Data que importa na lista: enviada, agendada ou criada. */
function dataDaCampanha(c: CampanhaEmailNaLista) {
  if (c.enviada_em) return `Enviada ${formatarDataCurta(c.enviada_em)}`
  if (c.status === 'agendada' && c.agendada_para) return `Agendada ${formatarDataCurta(c.agendada_para)}`
  return `Criada ${formatarDataCurta(c.criado_em)}`
}

export default async function PaginaCampanhasEmail({ searchParams }: PageProps<'/email/campanhas'>) {
  const { perfil } = await exigirEquipe()
  const [campanhas, config] = await Promise.all([listarCampanhasEmail(), configEmail()])
  // Veio do assistente sem saber se a 1ª gravação criou o rascunho (sem resposta ou resposta incompleta).
  const conferirRascunho = param((await searchParams).conferir) === 'rascunho'
  const ehAdmin = perfil.papel === 'admin'

  return (
    <>
      <PageHeader
        contexto="E-mail marketing · Resend"
        titulo="Campanhas de e-mail"
        descricao="E-mails para os clientes do Cerveja Lenta, com o público montado pelo que cada um compra."
        acoes={
          <ButtonLink href="/email/campanhas/nova" variante="primario">
            <Plus /> Nova campanha
          </ButtonLink>
        }
      />

      <div className="space-y-5 lg:space-y-6">
        {conferirRascunho && (
          <Alert tom="alerta" titulo="Confira se o rascunho já foi criado">
            Não deu para confirmar se a campanha nova foi salva (a resposta não chegou ou veio incompleta) e ela pode ter sido criada
            mesmo assim. Procure o rascunho na lista abaixo, pelo nome, e continue de lá; crie outra só se ele não estiver aqui.
          </Alert>
        )}
        {!config.resend_conectado_em && (
          <Alert tom="alerta" titulo="Resend ainda não conectado">
            Você já pode montar campanhas; o envio é liberado depois da conexão.{' '}
            <Link href="/configuracoes/email" className="font-semibold underline underline-offset-2">
              Conectar o Resend
            </Link>
          </Alert>
        )}
        {config.resend_conectado_em && config.resend_erro && (
          <Alert tom="erro" titulo="A conexão com o Resend está com problema">
            {config.resend_erro}{' '}
            <Link href="/configuracoes/email" className="font-semibold underline underline-offset-2">
              Abrir a conexão
            </Link>
          </Alert>
        )}

        <CotaResend config={config} ehAdmin={ehAdmin} compacta />

        {campanhas.length === 0 ? (
          <>
            <ol className="grid gap-3 sm:grid-cols-3">
              {COMO_FUNCIONA.map((p, i) => (
                <li key={p.titulo} className="flex gap-3 rounded-cartao border border-linha bg-superficie p-4 shadow-cartao">
                  <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-volt-50 text-volt-700">
                    <p.icone className="size-5" aria-hidden />
                  </span>
                  <div className="min-w-0">
                    <p className="text-[15px] font-semibold">
                      <span className="tipo-dado mr-1.5 text-[13px] text-suave">{i + 1}.</span>
                      {p.titulo}
                    </p>
                    <p className="text-[13px] text-suave">{p.texto}</p>
                  </div>
                </li>
              ))}
            </ol>
            <Card>
              <EmptyState
                icone={Mail}
                titulo="Nenhuma campanha de e-mail ainda"
                descricao="As campanhas aparecem aqui com entregues, aberturas, cliques, bounces e descadastros."
                acao={
                  <ButtonLink href="/email/campanhas/nova">
                    <Plus /> Montar a primeira campanha
                  </ButtonLink>
                }
              />
            </Card>
          </>
        ) : (
          <Card>
            <ListaMobile className="border-t-0">
              {campanhas.map((c) => (
                <ItemMobile
                  key={c.id}
                  href={`/email/campanhas/${c.id}`}
                  titulo={c.nome}
                  subtitulo={`${dataDaCampanha(c)} · ${formatarNumero(c.total_destinatarios ?? 0)} destinatário(s) · ${percentualSobre(c.aberturas, c.entregues)} abriram`}
                  extra={
                    c.status && (
                      <Badge tom={TOM_STATUS_CAMPANHA[c.status]} ponto>
                        {ROTULO_STATUS_CAMPANHA[c.status]}
                        {c.modo_teste ? ' · teste' : ''}
                        {c.ainda_nao_saiu ? ' · ainda não saiu' : ''}
                      </Badge>
                    )
                  }
                />
              ))}
            </ListaMobile>
            <Table somenteDesktop>
              <THead>
                <TR>
                  <TH>Campanha</TH>
                  <TH>Situação</TH>
                  <TH>Público</TH>
                  <TH className="text-right">Destinatários</TH>
                  <TH className="text-right">Entregues</TH>
                  <TH className="text-right">Aberturas</TH>
                  <TH className="text-right">Cliques</TH>
                  <TH className="text-right">Bounces</TH>
                  <TH className="text-right">Descad.</TH>
                </TR>
              </THead>
              <TBody>
                {campanhas.map((c) => (
                  <TR key={c.id} className="hover:bg-papel/60">
                    <TD className="max-w-[260px]">
                      <Link href={`/email/campanhas/${c.id}`} className="block truncate font-semibold hover:text-volt-700">
                        {c.nome}
                      </Link>
                      <p className="tipo-dado text-[12px] text-suave">{dataDaCampanha(c)}</p>
                    </TD>
                    <TD>
                      {c.status && (
                        <Badge tom={TOM_STATUS_CAMPANHA[c.status]} ponto>
                          {ROTULO_STATUS_CAMPANHA[c.status]}
                        </Badge>
                      )}
                      {c.modo_teste && <p className="mt-1 text-[11px] font-medium text-alerta">modo de teste</p>}
                      {c.ainda_nao_saiu && (
                        <p className="mt-1 max-w-[200px] text-[11px] font-medium text-alerta" title={c.erro ?? undefined}>
                          ainda não saiu · tentando de novo
                        </p>
                      )}
                    </TD>
                    <TD className="max-w-[240px]">
                      <p className="truncate text-[13px] text-suave" title={c.publico_descricao ?? undefined}>
                        {c.publico_descricao ?? '—'}
                      </p>
                    </TD>
                    <TD className="tipo-dado text-right">{c.total_destinatarios === null ? '—' : formatarNumero(c.total_destinatarios)}</TD>
                    <TD className="tipo-dado text-right">{formatarNumero(c.entregues)}</TD>
                    <TD className="tipo-dado text-right">{percentualSobre(c.aberturas, c.entregues)}</TD>
                    <TD className="tipo-dado text-right">{percentualSobre(c.cliques, c.entregues)}</TD>
                    <TD className="tipo-dado text-right">{formatarNumero(c.bounces)}</TD>
                    <TD className="tipo-dado text-right">{formatarNumero(c.descadastros)}</TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </Card>
        )}
      </div>
    </>
  )
}
