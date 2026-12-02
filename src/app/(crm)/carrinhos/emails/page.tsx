import type { Metadata } from 'next'
import { CalendarClock, MailCheck } from 'lucide-react'

import { Alert } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { ButtonLink } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { ItemMobile, ListaMobile } from '@/components/ui/lista-mobile'
import { PageHeader } from '@/components/ui/page-header'
import { Pagination } from '@/components/ui/pagination'
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table'
import { EMAILS_POR_PAGINA, listarEmailsEnviados, listarEmailsProgramados, type EmailEnviado, type EmailProgramado } from '@/features/carrinhos/emails'
import { AbasCarrinhos, AvisoEmDesenvolvimento } from '@/features/carrinhos/components/pecas'
import { estadoDosCarrinhos } from '@/features/carrinhos/queries'
import { Segmentos } from '@/features/conferencia-ml/components/pecas'
import { formatarDataHora, formatarHaQuanto } from '@/lib/format'
import type { Tom } from '@/lib/rotulos'
import { param } from '@/lib/utils'

export const metadata: Metadata = { title: 'E-mails · Carrinhos abandonados' }
export const maxDuration = 60

const CAMINHO = '/carrinhos/emails'

/** "em 25 min", "em 3 h" ou a data e hora (para os programados). */
function emQuanto(iso: string): string {
  const minutos = Math.round((Date.parse(iso) - Date.now()) / 60_000)
  if (minutos <= 1) return 'na próxima rodada'
  if (minutos < 60) return `em ${minutos} min`
  if (minutos < 24 * 60) return `em ${Math.round(minutos / 60)} h`
  return formatarDataHora(iso)
}

/** A situação do e-mail em uma etiqueta (a mais importante). */
function situacao(e: EmailEnviado): { rotulo: string; tom: Tom } {
  if (e.status === 'falhou') return { rotulo: 'Não saiu', tom: 'perigo' }
  if (e.problema === 'spam') return { rotulo: 'Marcado como spam', tom: 'perigo' }
  if (e.problema === 'bounce') return { rotulo: 'Não entregue', tom: 'perigo' }
  if (e.clicou) return { rotulo: 'Clicou', tom: 'sucesso' }
  if (e.abriu) return { rotulo: 'Abriu', tom: 'sucesso' }
  if (e.entregue) return { rotulo: 'Entregue', tom: 'neutro' }
  return { rotulo: 'Enviado', tom: 'neutro' }
}

const origem = (e: EmailEnviado) => (e.manual ? `À mão${e.por ? ` · ${e.por}` : ''}${e.rotina ? ` · ${e.rotina}` : ''}` : (e.rotina ?? 'Rotina excluída'))

function Situacao({ e }: { e: EmailEnviado }) {
  const s = situacao(e)
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <Badge tom={s.tom} ponto>
        {s.rotulo}
      </Badge>
      {e.teste && <Badge tom="alerta">Teste</Badge>}
    </span>
  )
}

export default async function PaginaEmailsDoCarrinho({ searchParams }: PageProps<'/carrinhos/emails'>) {
  const busca = await searchParams
  const ver = param(busca.ver) === 'programados' ? 'programados' : 'enviados'
  const pagina = Math.max(1, Number(param(busca.pagina) ?? 1) || 1)

  const estado = await estadoDosCarrinhos()
  const config = estado.config
  if (!config) {
    return (
      <>
        <PageHeader titulo="E-mails de recuperação" contexto="Carrinhos abandonados" />
        <AvisoEmDesenvolvimento />
        <Alert tom="erro" titulo="Falta atualizar o banco de dados">
          Esta tela precisa da atualização do banco (migration 20261202120000).
        </Alert>
      </>
    )
  }

  const [enviados, programados] = await Promise.all([listarEmailsEnviados(ver === 'enviados' ? pagina : 1), listarEmailsProgramados(config)])

  return (
    <>
      <PageHeader
        titulo="E-mails de recuperação"
        contexto="Carrinhos abandonados"
        descricao="Todo e-mail que saiu e o que a régua ainda vai mandar — com a hora e o e-mail exatamente como o cliente recebe."
      />
      <AvisoEmDesenvolvimento />
      <AbasCarrinhos ativa="emails" />

      <div className="mb-4">
        <Segmentos
          rotulo="Quais e-mails ver"
          opcoes={[
            { href: CAMINHO, rotulo: 'Enviados', ativo: ver === 'enviados', contagem: enviados.total },
            { href: `${CAMINHO}?ver=programados`, rotulo: 'Programados', ativo: ver === 'programados', contagem: programados.length },
          ]}
        />
      </div>

      {ver === 'enviados' ? <Enviados emails={enviados.emails} total={enviados.total} pagina={pagina} /> : <Programados emails={programados} config={config} />}
    </>
  )
}

function Enviados({ emails, total, pagina }: { emails: EmailEnviado[]; total: number; pagina: number }) {
  if (emails.length === 0) {
    return (
      <Card>
        <EmptyState icone={MailCheck} titulo="Nenhum e-mail enviado ainda" descricao="Quando a régua ou a equipe mandar um e-mail de recuperação, ele aparece aqui com a hora e o conteúdo." />
      </Card>
    )
  }
  return (
    <Card>
      <Table somenteDesktop>
        <THead>
          <TR>
            <TH>Quando</TH>
            <TH>Cliente</TH>
            <TH>Assunto</TH>
            <TH>Origem</TH>
            <TH>Situação</TH>
            <TH className="text-right">
              <span className="sr-only">Ver</span>
            </TH>
          </TR>
        </THead>
        <TBody>
          {emails.map((e) => (
            <TR key={e.id}>
              <TD className="whitespace-nowrap">
                <span className="tipo-dado block">{formatarDataHora(e.quando)}</span>
                <span className="text-[12px] text-suave">{formatarHaQuanto(e.quando)}</span>
              </TD>
              <TD className="max-w-[220px]">
                <span className="block truncate font-semibold">{e.cliente ?? e.para ?? '—'}</span>
                {e.cliente && <span className="block truncate text-[12px] text-suave">{e.para}</span>}
              </TD>
              <TD className="max-w-[280px]">
                <span className="block truncate">{e.assunto ?? '—'}</span>
                {e.status === 'falhou' && e.motivo && <span className="block truncate text-[12px] text-perigo">{e.motivo}</span>}
              </TD>
              <TD className="max-w-[220px]">
                <span className="block truncate text-[13px] text-suave">{origem(e)}</span>
              </TD>
              <TD>
                <Situacao e={e} />
              </TD>
              <TD className="text-right">
                {e.status === 'enviado' && (
                  <ButtonLink href={`${CAMINHO}/${e.id}`} tamanho="sm">
                    Ver e-mail
                  </ButtonLink>
                )}
              </TD>
            </TR>
          ))}
        </TBody>
      </Table>
      <ListaMobile>
        {emails.map((e) => (
          <ItemMobile
            key={e.id}
            href={e.status === 'enviado' ? `${CAMINHO}/${e.id}` : undefined}
            titulo={e.cliente ?? e.para ?? '—'}
            subtitulo={e.assunto ?? origem(e)}
            extra={<Situacao e={e} />}
            fim={<span className="tipo-dado text-[12px] text-suave">{formatarDataHora(e.quando)}</span>}
          />
        ))}
      </ListaMobile>
      <Pagination pagina={pagina} porPagina={EMAILS_POR_PAGINA} total={total} caminho={CAMINHO} parametros={{}} />
    </Card>
  )
}

function Programados({ emails, config }: { emails: EmailProgramado[]; config: NonNullable<Awaited<ReturnType<typeof estadoDosCarrinhos>>['config']> }) {
  const previa = (e: EmailProgramado) => `${CAMINHO}/previa?carrinho=${e.carrinhoId}&rotina=${e.rotinaId}`
  return (
    <>
      {!config.automacoes_ligadas ? (
        <Alert tom="info" className="mb-4">
          A régua automática está desligada: nenhum e-mail sai sozinho. Os enviados à mão aparecem em Enviados.
        </Alert>
      ) : (
        config.modo_teste && (
          <Alert tom="alerta" className="mb-4">
            Modo de teste ligado: os lembretes automáticos só saem para os contatos de teste — por isso só eles aparecem aqui.
          </Alert>
        )
      )}
      {emails.length === 0 ? (
        <Card>
          <EmptyState icone={CalendarClock} titulo="Nenhum e-mail programado agora" descricao="Quando um carrinho em aberto tiver um e-mail da régua para sair, ele aparece aqui com a hora prevista." />
        </Card>
      ) : (
        <Card>
          <Table somenteDesktop>
            <THead>
              <TR>
                <TH>Previsto para</TH>
                <TH>Cliente</TH>
                <TH>Rotina</TH>
                <TH className="text-right">
                  <span className="sr-only">Prévia</span>
                </TH>
              </TR>
            </THead>
            <TBody>
              {emails.map((e) => (
                <TR key={`${e.carrinhoId}-${e.rotinaId}-${e.tipo}`}>
                  <TD className="whitespace-nowrap">
                    <span className="tipo-dado block">{formatarDataHora(e.quando)}</span>
                    <span className="text-[12px] text-suave">
                      {emQuanto(e.quando)}
                      {e.depoisDoSilencio && ' · depois do horário de silêncio'}
                    </span>
                  </TD>
                  <TD className="max-w-[240px]">
                    <span className="block truncate font-semibold">{e.nome ?? e.para}</span>
                    {e.nome && <span className="block truncate text-[12px] text-suave">{e.para}</span>}
                  </TD>
                  <TD className="max-w-[300px]">
                    <span className="block truncate">{e.rotina}</span>
                    {e.tipo === 'nova_tentativa' && (
                      <span className="mt-0.5 inline-flex max-w-full items-center gap-1.5">
                        <Badge tom="alerta">Nova tentativa</Badge>
                        {e.motivo && <span className="truncate text-[12px] text-suave">{e.motivo}</span>}
                      </span>
                    )}
                  </TD>
                  <TD className="text-right">
                    <ButtonLink href={previa(e)} tamanho="sm">
                      Ver prévia
                    </ButtonLink>
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
          <ListaMobile>
            {emails.map((e) => (
              <ItemMobile
                key={`${e.carrinhoId}-${e.rotinaId}-${e.tipo}`}
                href={previa(e)}
                titulo={e.nome ?? e.para}
                subtitulo={e.rotina}
                fim={<span className="tipo-dado text-[12px] text-suave">{formatarDataHora(e.quando)}</span>}
              />
            ))}
          </ListaMobile>
          <p className="border-t border-linha px-4 py-3 text-[13px] text-suave">
            É a previsão da régua: na hora do envio o banco confere tudo de novo (se o cliente comprou, o estoque, o contato) e a rodada roda a cada 5 minutos.
          </p>
        </Card>
      )}
    </>
  )
}
