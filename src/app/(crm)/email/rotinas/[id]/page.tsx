import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { CircleStop, Pencil, Trash2 } from 'lucide-react'

import { ActionButton } from '@/components/ui/action-button'
import { Alert } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { ButtonLink } from '@/components/ui/button'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { Kpi } from '@/components/ui/kpi'
import { PageHeader } from '@/components/ui/page-header'
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table'
import { TabsLinks } from '@/components/ui/tabs'
import {
  cancelarFilaRotinaEmail,
  contarAoLigarRotina,
  contarExecutarAgora,
  enviarTesteRotinaEmail,
  excluirRotinaEmail,
  executarRotinaEmailAgora,
  ligarRotinaEmail,
} from '@/features/email/actions'
import { ExecutarAgora } from '@/features/email/components/executar-agora'
import { FormularioTeste } from '@/features/email/components/formulario-teste'
import { InterruptorComConfirmacao } from '@/features/email/components/interruptor-com-confirmacao'
import { PreviaEmail } from '@/features/email/components/previa-email'
import {
  candidatosRotinaEmail,
  configEmail,
  filaDaRotinaEmail,
  filaEsperandoEmail,
  obterRotinaEmail,
  titulosDasColecoes,
} from '@/features/email/queries'
import { avisoAoDesligarEmail, descreverGatilho, horaCurta, mascararEmail, percentualSobre, rotuloAtraso, TOM_FILA } from '@/features/email/rotulos'
import { descreverFiltro, GATILHOS, ROTULO_FILA, type StatusFilaEmail } from '@/features/email/schema'
import { AVISO_IMAGEM_EMBUTIDA, temImagemEmbutida, temLinkDescadastro } from '@/features/email/variaveis'
import { exigirEquipe } from '@/lib/auth'
import { formatarDataHora, formatarHaQuanto, formatarNumero } from '@/lib/format'
import { param } from '@/lib/utils'

export async function generateMetadata({ params }: PageProps<'/email/rotinas/[id]'>): Promise<Metadata> {
  await exigirEquipe()
  const rotina = await obterRotinaEmail((await params).id)
  return { title: rotina?.nome ?? 'Rotina de e-mail' }
}

const STATUS_FILA: StatusFilaEmail[] = ['pendente', 'em_campanha', 'enviado', 'pulado', 'falhou']
const PREVIA_MAXIMA = 100

export default async function PaginaRotinaEmail({ params, searchParams }: PageProps<'/email/rotinas/[id]'>) {
  const { perfil } = await exigirEquipe()
  const { id } = await params
  const statusPedido = param((await searchParams).status)
  const status = STATUS_FILA.find((s) => s === statusPedido)
  const rotina = await obterRotinaEmail(id)
  if (!rotina?.id || !rotina.gatilho) notFound()

  const [config, candidatos, fila, esperando] = await Promise.all([
    configEmail(),
    candidatosRotinaEmail(id, 'agora'),
    filaDaRotinaEmail(id, status),
    filaEsperandoEmail(id),
  ])
  const ehAdmin = perfil.papel === 'admin'
  const gatilho = GATILHOS[rotina.gatilho]
  const condicoes = rotina.condicoes

  // O que filtra o público (na compra concluída as collections filtram a compra, não o cliente).
  const filtroDoPublico = rotina.gatilho === 'compra_concluida' ? { ...condicoes, colecoes: undefined, periodo_dias: undefined } : condicoes
  const titulos = await titulosDasColecoes(condicoes.colecoes ?? [])
  const publico = descreverFiltro({ ...filtroDoPublico, clientes: undefined }, titulos)
  const colecoesDaCompra = rotina.gatilho === 'compra_concluida' ? (condicoes.colecoes ?? []).map((c) => titulos[c] ?? `collection ${c}`) : []

  const recebemAgora = candidatos.filter((c) => !c.motivo && !c.ja_na_fila).length
  const jaReceberam = candidatos.filter((c) => c.ja_na_fila).length
  const bloqueados = candidatos.filter((c) => c.motivo && !c.ja_na_fila).length
  // Ligada, a rotina envia a cópia do layout feita ao ligar (ou no último "Executar agora").
  const usaCopia = Boolean(rotina.ativa && rotina.html_congelado)
  const html = (usaCopia ? rotina.html_congelado : rotina.layout?.html) ?? ''
  const semDescadastro = Boolean(rotina.layout || usaCopia) && !temLinkDescadastro(html)
  const comImagemEmbutida = Boolean(html?.trim()) && temImagemEmbutida(html)
  const layoutMudouDepois = usaCopia && Boolean(rotina.layout?.html) && rotina.layout?.html !== rotina.html_congelado
  const temHistorico = (rotina.enviados ?? 0) + (rotina.pendentes ?? 0) + (rotina.pulados ?? 0) + (rotina.falhas ?? 0) > 0
  const contagemFila: Record<StatusFilaEmail, number> = {
    pendente: esperando.pendente,
    em_campanha: esperando.emCampanha,
    enviado: rotina.enviados ?? 0,
    pulado: rotina.pulados ?? 0,
    falhou: rotina.falhas ?? 0,
  }

  return (
    <>
      <PageHeader
        voltar={{ href: '/email/rotinas', rotulo: 'Rotinas de e-mail' }}
        contexto={
          rotina.ativa
            ? `Ligada${rotina.ativada_em ? ` em ${formatarDataHora(rotina.ativada_em)}` : ''}${rotina.ativadaPor ? ` por ${rotina.ativadaPor}` : ''}`
            : 'Desligada'
        }
        titulo={rotina.nome}
        acoes={
          <>
            <ExecutarAgora
              ehAdmin={ehAdmin}
              // O banco confere o layout de agora (salvo e com descadastro). Desligada, ele vira a cópia
              // da rotina; ligada, sai a cópia de quando foi ligada.
              ligada={Boolean(rotina.ativa)}
              semLayout={!rotina.layout?.html?.trim() || !temLinkDescadastro(rotina.layout.html)}
              contar={contarExecutarAgora.bind(null, id)}
              executar={executarRotinaEmailAgora.bind(null, id)}
            />
            {(!rotina.ativa || ehAdmin) && (
              <ButtonLink href={`/email/rotinas/${id}/editar`}>
                <Pencil /> Editar
              </ButtonLink>
            )}
            {ehAdmin && esperando.pendente > 0 && (
              <ActionButton
                acao={cancelarFilaRotinaEmail.bind(null, id)}
                variante="perigo"
                tamanho="md"
                confirmar={`Parar a fila desta rotina? ${esperando.pendente === 1 ? 'O e-mail que espera a hora não sai' : `Os ${esperando.pendente} e-mails que esperam a hora não saem`} (ficam como “pulado”). O que já saiu numa campanha da rotina segue com ela.`}
              >
                <CircleStop /> Parar a fila
              </ActionButton>
            )}
            {!rotina.ativa && !temHistorico && (
              <ActionButton acao={excluirRotinaEmail.bind(null, id)} variante="perigo" tamanho="md" confirmar="Excluir esta rotina? Ela ainda não tem histórico.">
                <Trash2 /> Excluir
              </ActionButton>
            )}
          </>
        }
      />

      <div className="space-y-5 lg:space-y-6">
        {!config.automacoes_ligadas && rotina.ativa && (
          <Alert tom="alerta" titulo="A chave geral está desligada">
            A rotina está ligada, mas só roda sozinha com a chave geral ligada em{' '}
            <Link href="/email/rotinas" className="font-semibold underline underline-offset-2">
              Rotinas
            </Link>
            . “Executar agora” funciona mesmo assim.
          </Alert>
        )}
        {rotina.ativa && (
          <Alert tom="info" titulo="Cópia do layout">
            Ligada, ela envia a cópia do layout feita ao ligar (ou no último “Executar agora”). Para mudar o layout, desligue e ligue de novo.
            {layoutMudouDepois && ' O layout foi editado depois disso: a prévia abaixo mostra a cópia que sai.'}
          </Alert>
        )}
        {comImagemEmbutida && (
          <Alert tom="erro" titulo="Imagem que não aparece no e-mail">
            {AVISO_IMAGEM_EMBUTIDA}
          </Alert>
        )}
        {semDescadastro && (
          <Alert tom="erro" titulo="O layout não tem o link de descadastro">
            Sem {'{{link_descadastro}}'} todos os envios desta rotina são pulados (e ela não pode ser ligada). Edite o layout{' '}
            {rotina.layout && (
              <Link href={`/email/templates/${rotina.layout.id}`} className="font-semibold underline underline-offset-2">
                {rotina.layout.nome}
              </Link>
            )}
            .
          </Alert>
        )}

        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6 lg:gap-3">
          <Kpi rotulo="Enviados" valor={formatarNumero(rotina.enviados)} tendencia="positiva" />
          <Kpi
            rotulo="Na fila"
            valor={formatarNumero(rotina.pendentes)}
            detalhe={esperando.emCampanha ? `${formatarNumero(esperando.emCampanha)} saindo numa campanha` : 'esperando a hora'}
          />
          <Kpi rotulo="Pulados" valor={formatarNumero(rotina.pulados)} detalhe="bloqueio ou limite" />
          <Kpi rotulo="Falhas" valor={formatarNumero(rotina.falhas)} tendencia={rotina.falhas ? 'negativa' : 'neutra'} />
          <Kpi rotulo="Aberturas" valor={percentualSobre(rotina.aberturas, rotina.enviados)} detalhe={`${formatarNumero(rotina.aberturas)} abriram`} />
          <Kpi rotulo="Cliques" valor={percentualSobre(rotina.cliques, rotina.enviados)} detalhe={`${formatarNumero(rotina.cliques)} clicaram`} />
        </div>

        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,420px)] lg:gap-6">
          <div className="min-w-0 space-y-5 lg:space-y-6">
            <Card>
              <CardHeader
                titulo="Resumo"
                descricao={gatilho.descricao}
                acoes={
                  <InterruptorComConfirmacao
                    ligado={Boolean(rotina.ativa)}
                    rotulo={rotina.ativa ? 'Desligar a rotina' : 'Ligar a rotina'}
                    ehAdmin={ehAdmin}
                    motivoAdmin="Só administradores ligam ou desligam rotinas."
                    contar={contarAoLigarRotina.bind(null, id)}
                    alternar={ligarRotinaEmail.bind(null, id)}
                    tituloConfirmacao={`Ligar “${rotina.nome}”?`}
                    tituloDesligar={`Desligar “${rotina.nome}”?`}
                    avisoAoDesligar={<p>{avisoAoDesligarEmail(esperando.pendente, 'rotina')}</p>}
                    descricaoConfirmacao={gatilho.evento ? 'Só conta o que acontecer depois de ligar: nada antigo dispara de uma vez.' : undefined}
                    avisoAoLigar={
                      !config.automacoes_ligadas ? (
                        <p className="text-[13px] text-suave">A chave geral está desligada: a rotina só roda sozinha depois que ela for ligada.</p>
                      ) : undefined
                    }
                    comTexto
                  />
                }
              />
              <CardContent>
                <dl className="grid gap-3 rounded-xl bg-papel p-4 text-[14px] sm:grid-cols-2">
                  <div>
                    <dt className="tipo-rotulo text-suave">Dispara</dt>
                    <dd className="mt-0.5 font-semibold">{descreverGatilho(rotina.gatilho, condicoes, { dias: rotina.agenda_dias, hora: rotina.agenda_hora })}</dd>
                    {colecoesDaCompra.length > 0 && <dd className="text-[13px] text-suave">{colecoesDaCompra.join(' · ')}</dd>}
                  </div>
                  <div>
                    <dt className="tipo-rotulo text-suave">Quando sai</dt>
                    <dd className="mt-0.5 font-semibold">{rotina.gatilho === 'agenda' ? `Às ${horaCurta(rotina.agenda_hora)}` : rotuloAtraso(rotina.atraso_minutos)}</dd>
                    <dd className="text-[13px] text-suave">
                      Janela das {horaCurta(rotina.janela_inicio)} às {horaCurta(rotina.janela_fim)}
                    </dd>
                  </div>
                  <div className="sm:col-span-2">
                    <dt className="tipo-rotulo text-suave">Público</dt>
                    <dd className="mt-0.5 font-semibold">{publico}</dd>
                  </div>
                  <div>
                    <dt className="tipo-rotulo text-suave">Layout</dt>
                    <dd className="mt-0.5 font-semibold">
                      {rotina.layout ? (
                        <Link href={`/email/templates/${rotina.layout.id}`} className="hover:text-volt-700">
                          {rotina.layout.nome}
                        </Link>
                      ) : (
                        '—'
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt className="tipo-rotulo text-suave">Assunto</dt>
                    <dd className="mt-0.5 font-semibold break-words">{rotina.assunto}</dd>
                    {rotina.preview_texto && <dd className="text-[13px] break-words text-suave">{rotina.preview_texto}</dd>}
                  </div>
                  <div>
                    <dt className="tipo-rotulo text-suave">Última varredura</dt>
                    <dd className="mt-0.5">{rotina.ultima_varredura_em ? formatarHaQuanto(rotina.ultima_varredura_em) : '—'}</dd>
                  </div>
                  <div>
                    <dt className="tipo-rotulo text-suave">Último “Executar agora”</dt>
                    <dd className="mt-0.5">{rotina.ultima_execucao_em ? formatarDataHora(rotina.ultima_execucao_em) : '—'}</dd>
                  </div>
                </dl>
                <p className="mt-3 text-[13px] text-suave">
                  Limite: no máximo 1 e-mail automático por cliente a cada {formatarNumero(config.limite_frequencia_dias)} dia(s) (Configurações › E-mail).
                </p>
                {!ehAdmin && (
                  <p className="mt-1 text-[13px] text-suave">
                    Só administradores ligam a rotina, usam o “Executar agora” e param a fila
                    {rotina.ativa ? ' — e editam rotina ligada' : esperando.pendente + esperando.emCampanha > 0 ? ' — e editam rotina com e-mails na fila' : ''}.
                  </p>
                )}
                {!rotina.ativa && temHistorico && (
                  <p className="mt-1 text-[13px] text-suave">Rotina com histórico não pode ser excluída — deixe desligada.</p>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader
                titulo="Prévia: quem receberia agora"
                descricao={
                  gatilho.evento
                    ? `Quem disparou a regra nos últimos ${formatarNumero(condicoes.janela_dias ?? 30)} dias (o que o “Executar agora” pega).`
                    : 'Quem está na situação agora (o que o “Executar agora” pega).'
                }
              />
              <CardContent className="pb-3">
                <p className="text-[14px]">
                  <span className="font-semibold">{formatarNumero(recebemAgora)} receberiam agora</span>
                  <span className="text-suave">
                    {' '}
                    · {formatarNumero(jaReceberam)} já receberam · {formatarNumero(bloqueados)} bloqueados
                  </span>
                </p>
                {config.modo_teste && (
                  <p className="mt-1 text-[13px] text-alerta">Modo de teste: o “Executar agora” só põe na fila os e-mails de teste.</p>
                )}
              </CardContent>
              {candidatos.length === 0 ? (
                <p className="px-4 pb-5 text-sm text-suave lg:px-5">Ninguém bate com a regra agora.</p>
              ) : (
                <>
                  <Table className="border-t border-linha">
                    <THead>
                      <TR>
                        <TH>Cliente</TH>
                        <TH>E-mail</TH>
                        <TH>Quando</TH>
                        <TH>Situação</TH>
                      </TR>
                    </THead>
                    <TBody>
                      {candidatos.slice(0, PREVIA_MAXIMA).map((c) => (
                        <TR key={`${c.cliente_id}-${c.referencia}`}>
                          <TD className="max-w-[200px]">
                            <Link href={`/clientes/${c.cliente_id}`} className="block truncate font-medium hover:text-volt-700">
                              {c.nome}
                            </Link>
                            {c.referencia && <p className="tipo-dado truncate text-[11px] text-sutil">ref. {c.referencia}</p>}
                          </TD>
                          <TD className="tipo-dado text-[13px]">{mascararEmail(c.email)}</TD>
                          <TD className="text-[13px] whitespace-nowrap text-suave">{formatarDataHora(c.disparado_em)}</TD>
                          <TD>
                            {c.ja_na_fila ? (
                              <Badge tom="neutro">Já recebeu</Badge>
                            ) : c.motivo ? (
                              <span className="text-[13px] text-perigo">{c.motivo}</span>
                            ) : (
                              <Badge tom="sucesso" ponto>
                                Recebe
                              </Badge>
                            )}
                          </TD>
                        </TR>
                      ))}
                    </TBody>
                  </Table>
                  {candidatos.length > PREVIA_MAXIMA && (
                    <p className="border-t border-linha px-4 py-3 text-[13px] text-suave lg:px-5">
                      Mostrando {PREVIA_MAXIMA} de {formatarNumero(candidatos.length)}.
                    </p>
                  )}
                </>
              )}
            </Card>

            <Card>
              <CardHeader titulo="Histórico da fila" descricao="O que entrou, saiu ou foi pulado (e por quê). Mais novos primeiro." />
              <div className="px-4 lg:px-5">
                <TabsLinks
                  ativa={status ?? 'todos'}
                  abas={[
                    { chave: 'todos', href: `/email/rotinas/${id}`, rotulo: 'Todos' },
                    ...STATUS_FILA.map((s) => ({
                      chave: s,
                      href: `/email/rotinas/${id}?status=${s}`,
                      rotulo: ROTULO_FILA[s],
                      contagem: contagemFila[s],
                    })),
                  ]}
                />
              </div>
              {fila.length === 0 ? (
                <p className="px-4 pb-5 text-sm text-suave lg:px-5">{status ? 'Nada com esta situação.' : 'A fila ainda está vazia.'}</p>
              ) : (
                <Table className="border-t border-linha">
                  <THead>
                    <TR>
                      <TH>Cliente</TH>
                      <TH>Situação</TH>
                      <TH>Agendado para</TH>
                      <TH>Enviado em</TH>
                    </TR>
                  </THead>
                  <TBody>
                    {fila.map((f) => (
                      <TR key={f.id}>
                        <TD className="max-w-[200px]">
                          {f.clientes ? (
                            <Link href={`/clientes/${f.clientes.id}`} className="block truncate font-medium hover:text-volt-700">
                              {f.clientes.nome}
                            </Link>
                          ) : (
                            <span className="text-suave">Cliente removido</span>
                          )}
                          <p className="tipo-dado truncate text-[11px] text-sutil">
                            {mascararEmail(f.email)}
                            {f.manual ? ' · manual' : ''}
                          </p>
                        </TD>
                        <TD className="max-w-[260px]">
                          <Badge tom={TOM_FILA[f.status]} ponto>
                            {ROTULO_FILA[f.status]}
                          </Badge>
                          {f.motivo && <p className="mt-1 text-[12px] text-suave">{f.motivo}</p>}
                        </TD>
                        <TD className="text-[13px] whitespace-nowrap text-suave">{formatarDataHora(f.agendado_para)}</TD>
                        <TD className="text-[13px] whitespace-nowrap text-suave">{f.enviado_em ? formatarDataHora(f.enviado_em) : '—'}</TD>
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
                {html ? (
                  <FormularioTeste
                    enviar={enviarTesteRotinaEmail.bind(null, id)}
                    emailsTeste={config.emails_teste}
                    ehAdmin={ehAdmin}
                    dica={
                      usaCopia
                        ? 'Manda a cópia do layout que a rotina ligada envia, com “Maria” no lugar do primeiro nome. Não conta nos números.'
                        : undefined
                    }
                  />
                ) : (
                  <p className="text-[13px] text-suave">O layout desta rotina está vazio.</p>
                )}
              </CardContent>
            </Card>
            <div className="space-y-2">
              <p className="tipo-rotulo text-suave">{usaCopia ? 'Prévia (cópia que a rotina envia)' : 'Prévia'}</p>
              {html ? (
                <PreviaEmail html={html} rodapeEmpresa={config.rodape_empresa} primeiroNome="Maria" alturaMinima={520} />
              ) : (
                <p className="rounded-xl bg-papel px-4 py-10 text-center text-[13px] text-suave">Sem layout.</p>
              )}
            </div>
          </div>
        </div>
      </div>
    </>
  )
}
