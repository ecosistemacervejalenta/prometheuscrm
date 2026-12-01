import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Ban, Copy, Pencil, Trash2 } from 'lucide-react'
import { Suspense } from 'react'

import { ActionButton } from '@/components/ui/action-button'
import { Alert } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button, ButtonLink } from '@/components/ui/button'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { Kpi } from '@/components/ui/kpi'
import { PageHeader } from '@/components/ui/page-header'
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table'
import { cancelarCampanhaEmail, duplicarCampanhaEmail, enviarTesteCampanhaEmail, excluirCampanhaEmail } from '@/features/email/actions'
import { AtualizacaoAutomatica } from '@/features/email/components/atualizacao-automatica'
import { FormularioTeste } from '@/features/email/components/formulario-teste'
import { MotivoDesabilitado } from '@/features/email/components/interruptor'
import { PreviaEmail } from '@/features/email/components/previa-email'
import { EsqueletoVendasDaCampanha, VendasDaCampanha } from '@/features/email/components/vendas-da-campanha'
import { campanhaTemVendas } from '@/features/email/conversao'
import { configEmail, eventosDaCampanhaEmail, obterCampanhaEmail, type CampanhaEmail } from '@/features/email/queries'
import { campanhaExcluivel, mascararEmail, percentualSobre, TOM_EVENTO, TOM_STATUS_CAMPANHA } from '@/features/email/rotulos'
import { ROTULO_EVENTO, ROTULO_STATUS_CAMPANHA } from '@/features/email/schema'
import { comPonto } from '@/features/email/servidor/regras'
import { exigirEquipe } from '@/lib/auth'
import { formatarDataHora, formatarHaQuanto, formatarNumero, plural } from '@/lib/format'

export async function generateMetadata({ params }: PageProps<'/email/campanhas/[id]'>): Promise<Metadata> {
  await exigirEquipe()
  const campanha = await obterCampanhaEmail((await params).id)
  return { title: campanha?.nome ?? 'Campanha de e-mail' }
}

/** Enviando, ou agendada para os próximos 10 min: a tela se atualiza sozinha. */
function saiEmBreve(c: CampanhaEmail): boolean {
  if (c.status === 'enviando') return true
  return c.status === 'agendada' && Boolean(c.agendada_para) && new Date(c.agendada_para ?? 0).getTime() - Date.now() < 10 * 60_000
}

function Aviso({ campanha }: { campanha: CampanhaEmail }) {
  const teste = campanha.modo_teste ? ' Saiu em modo de teste: só os e-mails de teste receberam.' : ''
  switch (campanha.status) {
    case 'rascunho':
      return (
        <Alert tom="info" titulo="Rascunho">
          Ainda não foi enviada. Continue no assistente para escolher o layout, testar e enviar.
        </Alert>
      )
    case 'agendada':
      return (
        <Alert tom="info" titulo="Agendada">
          Sai em {formatarDataHora(campanha.agendada_para)}
          {campanha.confirmadaPor ? ` (confirmada por ${campanha.confirmadaPor})` : ''}. Dá para cancelar até lá — ela volta para rascunho.
        </Alert>
      )
    case 'enviando':
      // Ainda não saiu (o Resend recusou ou falta conferir os preços): nada de verde "Enviando".
      if (campanha.erro && !campanha.resend_broadcast_id) {
        return (
          <Alert tom="alerta" titulo="Ainda não saiu">
            {comPonto(campanha.erro)} O CRM tenta de novo a cada 5 minutos —
            nada foi enviado ainda. Se não der certo, a campanha fica como “Falhou” e o sino avisa.
          </Alert>
        )
      }
      return (
        <Alert tom="sucesso" titulo="Enviando">
          O Resend está entregando os e-mails. Esta tela se atualiza sozinha.
          {campanha.erro ? ` Última tentativa: ${campanha.erro}` : ''}
        </Alert>
      )
    case 'enviada':
      return (
        <Alert tom="sucesso" titulo="Enviada">
          Saiu em {formatarDataHora(campanha.enviada_em)}. Entregas, aberturas e cliques continuam chegando.{teste}
        </Alert>
      )
    case 'falhou':
      // O prazo de 72 h estourou com o Broadcast já saindo: houve entregas — duplicar mandaria de novo.
      if (campanha.resend_broadcast_id && campanha.metricas.entregues > 0) {
        return (
          <Alert tom="alerta" titulo="Saiu, mas o fim do envio não foi confirmado">
            O Resend entregou {plural(campanha.metricas.entregues, 'e-mail')} desta campanha, mas o CRM não conseguiu confirmar que o envio
            terminou. {comPonto(campanha.erro ?? 'Confira o envio no painel do Resend')} Não duplique para reenviar: quem já recebeu receberia de
            novo.
          </Alert>
        )
      }
      return (
        <Alert tom="erro" titulo="A campanha não saiu">
          {campanha.erro ?? 'O Resend recusou o envio.'} Duplique a campanha para tentar de novo.
        </Alert>
      )
    case 'cancelada':
      return <Alert tom="info">Campanha cancelada. Nada foi enviado.</Alert>
    default:
      return null
  }
}

export default async function PaginaCampanhaEmail({ params }: PageProps<'/email/campanhas/[id]'>) {
  const { perfil } = await exigirEquipe()
  const { id } = await params
  const campanha = await obterCampanhaEmail(id)
  if (!campanha) notFound()

  const [eventos, config] = await Promise.all([eventosDaCampanhaEmail(id), configEmail()])
  const ehAdmin = perfil.papel === 'admin'
  const m = campanha.metricas
  const destinatarios = campanha.total_destinatarios
  const html = campanha.html_snapshot ?? campanha.html ?? ''
  const vaiSairLogo = saiEmBreve(campanha)
  // Agendada, ou "enviando" que ainda não virou Broadcast no Resend (o banco confere o mesmo).
  const podeCancelar = campanha.status === 'agendada' || (campanha.status === 'enviando' && !campanha.resend_broadcast_id)

  return (
    <>
      {vaiSairLogo && <AtualizacaoAutomatica />}
      <PageHeader
        voltar={{ href: '/email/campanhas', rotulo: 'Campanhas de e-mail' }}
        contexto={`Criada em ${formatarDataHora(campanha.criado_em)}${campanha.autor ? ` por ${campanha.autor}` : ''}`}
        titulo={campanha.nome}
        acoes={
          <>
            {campanha.status === 'rascunho' && (
              <ButtonLink href={`/email/campanhas/${id}/editar`} variante="primario">
                <Pencil /> Continuar editando
              </ButtonLink>
            )}
            {podeCancelar &&
              (ehAdmin ? (
                <ActionButton
                  acao={cancelarCampanhaEmail.bind(null, id)}
                  variante="perigo"
                  tamanho="md"
                  confirmar={
                    campanha.status === 'agendada'
                      ? 'Cancelar o agendamento? A campanha volta para rascunho e não sai.'
                      : 'Cancelar o envio? Ainda não saiu para o Resend: a campanha fica cancelada e ninguém recebe.'
                  }
                >
                  <Ban /> {campanha.status === 'agendada' ? 'Cancelar agendamento' : 'Cancelar envio'}
                </ActionButton>
              ) : (
                <span className="flex flex-col gap-1 sm:items-end">
                  <Button variante="perigo" disabled aria-describedby="motivo-cancelar-campanha">
                    <Ban /> {campanha.status === 'agendada' ? 'Cancelar agendamento' : 'Cancelar envio'}
                  </Button>
                  <MotivoDesabilitado id="motivo-cancelar-campanha">Só administradores cancelam campanhas.</MotivoDesabilitado>
                </span>
              ))}
            <ActionButton acao={duplicarCampanhaEmail.bind(null, id)} tamanho="md">
              <Copy /> Duplicar
            </ActionButton>
            {campanhaExcluivel(campanha) && (
              <ActionButton acao={excluirCampanhaEmail.bind(null, id)} variante="perigo" tamanho="md" confirmar="Excluir esta campanha?">
                <Trash2 /> Excluir
              </ActionButton>
            )}
          </>
        }
      />

      <div className="space-y-5 lg:space-y-6">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tom={TOM_STATUS_CAMPANHA[campanha.status]} ponto>
            {ROTULO_STATUS_CAMPANHA[campanha.status]}
          </Badge>
          {campanha.modo_teste && <Badge tom="alerta">Modo de teste</Badge>}
          {campanha.origem === 'rotina' && campanha.rotina_id && (
            <Link href={`/email/rotinas/${campanha.rotina_id}`} className="text-[13px] font-medium text-volt-700 hover:text-ink">
              Saiu de uma rotina
            </Link>
          )}
        </div>
        <Aviso campanha={campanha} />
        {campanha.erro && campanha.status !== 'falhou' && campanha.status !== 'enviando' && (
          <Alert tom="alerta" titulo="Aviso do envio">
            {campanha.erro}
          </Alert>
        )}

        {campanha.status !== 'rascunho' && (
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-7 lg:gap-3">
            <Kpi rotulo="Destinatários" valor={destinatarios === null ? '—' : formatarNumero(destinatarios)} detalhe={campanha.modo_teste ? 'e-mails de teste' : 'clientes'} />
            <Kpi rotulo="Entregues" valor={formatarNumero(m.entregues)} detalhe={`${percentualSobre(m.entregues, destinatarios)} dos destinatários`} tendencia="positiva" />
            <Kpi rotulo="Aberturas" valor={percentualSobre(m.aberturas, m.entregues)} detalhe={`${formatarNumero(m.aberturas)} abriram`} />
            <Kpi rotulo="Cliques" valor={percentualSobre(m.cliques, m.entregues)} detalhe={`${formatarNumero(m.cliques)} clicaram`} />
            <Kpi
              rotulo="Bounces"
              valor={percentualSobre(m.bounces, m.entregues)}
              detalhe={`${formatarNumero(m.bounces)} voltaram`}
              tendencia={m.bounces ? 'negativa' : 'neutra'}
            />
            <Kpi rotulo="Spam" valor={percentualSobre(m.spam, m.entregues)} detalhe={`${formatarNumero(m.spam)} marcaram`} tendencia={m.spam ? 'negativa' : 'neutra'} />
            <Kpi
              rotulo="Descadastros"
              valor={percentualSobre(m.descadastros, m.entregues)}
              detalhe={`${formatarNumero(m.descadastros)} saíram`}
              tendencia={m.descadastros ? 'negativa' : 'neutra'}
            />
          </div>
        )}

        {campanhaTemVendas(campanha) && (
          <Suspense fallback={<EsqueletoVendasDaCampanha />}>
            <VendasDaCampanha campanha={campanha} entregues={m.entregues} />
          </Suspense>
        )}

        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,420px)] lg:gap-6">
          <div className="min-w-0 space-y-5 lg:space-y-6">
            <Card>
              <CardHeader titulo="Público e envio" />
              <CardContent>
                <dl className="grid gap-3 rounded-xl bg-papel p-4 text-[14px] sm:grid-cols-2">
                  <div className="sm:col-span-2">
                    <dt className="tipo-rotulo text-suave">Público</dt>
                    <dd className="mt-0.5 font-semibold">{campanha.publico_descricao ?? 'Todos os clientes que podem receber'}</dd>
                  </div>
                  <div>
                    <dt className="tipo-rotulo text-suave">Assunto</dt>
                    <dd className="mt-0.5 font-semibold break-words">{campanha.assunto ?? '—'}</dd>
                    {campanha.preview_texto && <dd className="text-[13px] break-words text-suave">{campanha.preview_texto}</dd>}
                  </div>
                  <div>
                    <dt className="tipo-rotulo text-suave">Layout</dt>
                    <dd className="mt-0.5 font-semibold">
                      {campanha.layout ? (
                        <Link href={`/email/templates/${campanha.layout.id}`} className="hover:text-volt-700">
                          {campanha.layout.nome}
                        </Link>
                      ) : (
                        '—'
                      )}
                    </dd>
                    {campanha.html_snapshot && <dd className="text-[13px] text-suave">Cópia congelada no envio</dd>}
                  </div>
                  <div>
                    <dt className="tipo-rotulo text-suave">{campanha.enviada_em ? 'Enviada em' : 'Agendada para'}</dt>
                    <dd className="mt-0.5 font-semibold">{formatarDataHora(campanha.enviada_em ?? campanha.agendada_para)}</dd>
                    {campanha.iniciada_em && <dd className="text-[13px] text-suave">Começou {formatarDataHora(campanha.iniciada_em)}</dd>}
                  </div>
                  <div>
                    <dt className="tipo-rotulo text-suave">Confirmada</dt>
                    <dd className="mt-0.5 font-semibold">{campanha.confirmada_em ? formatarDataHora(campanha.confirmada_em) : '—'}</dd>
                    {campanha.confirmadaPor && <dd className="text-[13px] text-suave">por {campanha.confirmadaPor}</dd>}
                  </div>
                </dl>
              </CardContent>
            </Card>

            <Card>
              <CardHeader titulo="Eventos recentes" descricao="O que o Resend contou, do mais novo ao mais antigo (últimos 50)." />
              {eventos.length === 0 ? (
                <p className="px-4 pb-5 text-sm text-suave lg:px-5">
                  {campanha.status === 'rascunho' || campanha.status === 'agendada' ? 'Os eventos aparecem depois do envio.' : 'Nenhum evento ainda.'}
                </p>
              ) : (
                <Table className="border-t border-linha">
                  <THead>
                    <TR>
                      <TH>Evento</TH>
                      <TH>E-mail</TH>
                      <TH>Link</TH>
                      <TH className="text-right">Quando</TH>
                    </TR>
                  </THead>
                  <TBody>
                    {eventos.map((e) => (
                      <TR key={e.id}>
                        <TD>
                          <Badge tom={TOM_EVENTO[e.tipo]}>{ROTULO_EVENTO[e.tipo]}</Badge>
                          {e.teste && <span className="ml-1.5 text-[11px] font-medium text-alerta">teste</span>}
                        </TD>
                        <TD className="tipo-dado text-[13px]">{mascararEmail(e.email)}</TD>
                        <TD className="max-w-[220px]">
                          {e.link ? (
                            <span className="block truncate text-[13px] text-suave" title={e.link}>
                              {e.link.replace(/^https?:\/\//, '')}
                            </span>
                          ) : (
                            <span className="text-sutil">—</span>
                          )}
                        </TD>
                        <TD className="tipo-dado text-right text-[13px] whitespace-nowrap text-suave">{formatarHaQuanto(e.ocorrido_em)}</TD>
                      </TR>
                    ))}
                  </TBody>
                </Table>
              )}
            </Card>
          </div>

          <div className="min-w-0 space-y-5 lg:space-y-6">
            <Card>
              <CardHeader titulo="Enviar um teste" />
              <CardContent>
                {campanha.html && campanha.assunto ? (
                  <FormularioTeste
                    enviar={enviarTesteCampanhaEmail.bind(null, id)}
                    emailsTeste={config.emails_teste}
                    ehAdmin={ehAdmin}
                    ultimo={{ em: campanha.teste_enviado_em, para: campanha.teste_enviado_para }}
                  />
                ) : (
                  <p className="text-[13px] text-suave">Escolha o layout e o assunto no assistente para mandar um teste.</p>
                )}
              </CardContent>
            </Card>
            <div className="space-y-2">
              <p className="tipo-rotulo text-suave">Prévia</p>
              {html ? (
                <PreviaEmail html={html} rodapeEmpresa={config.rodape_empresa} primeiroNome="Maria" alturaMinima={520} />
              ) : (
                <p className="rounded-xl bg-papel px-4 py-10 text-center text-[13px] text-suave">Sem layout escolhido.</p>
              )}
            </div>
          </div>
        </div>
      </div>
    </>
  )
}
