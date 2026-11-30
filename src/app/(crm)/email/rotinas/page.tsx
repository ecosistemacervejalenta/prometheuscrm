import type { Metadata } from 'next'
import Link from 'next/link'
import { CircleStop, Plus, Repeat } from 'lucide-react'

import { ActionButton } from '@/components/ui/action-button'
import { Alert } from '@/components/ui/alert'
import { ButtonLink } from '@/components/ui/button'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { ItemMobile, ListaMobile } from '@/components/ui/lista-mobile'
import { PageHeader } from '@/components/ui/page-header'
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table'
import {
  cancelarFilaRotinaEmail,
  contarAoLigarChaveGeral,
  contarAoLigarRotina,
  ligarAutomacoesEmail,
  ligarRotinaEmail,
} from '@/features/email/actions'
import { InterruptorComConfirmacao } from '@/features/email/components/interruptor-com-confirmacao'
import { configEmail, filaEsperandoEmail, listarRotinasEmail } from '@/features/email/queries'
import { LimiteDoDiaRotinas } from '@/features/email/components/cota-do-dia'
import { limitesDoResend } from '@/features/email/cota'
import { avisoAoDesligarEmail, descreverGatilho, rotuloAtraso } from '@/features/email/rotulos'
import { exigirEquipe } from '@/lib/auth'
import { formatarDataHora, formatarHora, formatarNumero } from '@/lib/format'
import { cn } from '@/lib/utils'

export const metadata: Metadata = { title: 'Rotinas de e-mail' }

/** Curto: aparece embaixo do interruptor de cada linha da tabela. */
const MOTIVO_ADMIN_ROTINA = 'Só administradores.'

/**
 * Rodada do envio automático: rotina_rodou_em = quando a última TERMINOU; rotina_trava_ate no
 * futuro = há uma rodada em curso (a trava vale até lá).
 */
function textoDaRodada(rodouEm: string | null, travaAte: string | null): string | null {
  const rodando = Boolean(travaAte) && new Date(travaAte ?? 0).getTime() > Date.now()
  if (rodando) {
    const anterior = rodouEm ? ` A rodada anterior terminou em ${formatarDataHora(rodouEm)}.` : ''
    return `Envio automático rodando agora (até ${formatarHora(travaAte)}).${anterior}`
  }
  return rodouEm ? `Última rodada do envio automático: terminou em ${formatarDataHora(rodouEm)}.` : null
}

export default async function PaginaRotinasEmail() {
  const { perfil } = await exigirEquipe()
  const [rotinas, config, fila] = await Promise.all([listarRotinasEmail(), configEmail(), filaEsperandoEmail()])
  const ehAdmin = perfil.papel === 'admin'
  const ligadas = rotinas.filter((r) => r.ativa).length
  const chave = config.automacoes_ligadas
  const rodada = textoDaRodada(config.rotina_rodou_em, config.rotina_trava_ate)

  const avisoChave = !chave ? (
    <p className="text-[13px] text-suave">A chave geral está desligada: a rotina fica pronta, mas só roda sozinha depois que a chave geral for ligada.</p>
  ) : undefined

  return (
    <>
      <PageHeader
        contexto="E-mail marketing · Resend"
        titulo="Rotinas de e-mail"
        descricao="E-mails automáticos: boas-vindas, pós-compra, reativação de quem sumiu e envios com dia e hora marcados."
        acoes={
          <ButtonLink href="/email/rotinas/nova" variante="primario">
            <Plus /> Nova rotina
          </ButtonLink>
        }
      />

      <div className="space-y-5 lg:space-y-6">
        <LimiteDoDiaRotinas limites={limitesDoResend(config)} />
        <Card className={cn(chave && 'border-sucesso/40')}>
          <CardHeader
            titulo="Chave geral das rotinas"
            descricao="Rotinas nascem desligadas e só rodam sozinhas com a rotina E a chave geral ligadas. “Executar agora” dispara na hora para quem bate com a regra."
            acoes={
              <InterruptorComConfirmacao
                ligado={chave}
                rotulo={chave ? 'Desligar a chave geral' : 'Ligar a chave geral'}
                ehAdmin={ehAdmin}
                motivoAdmin="Só administradores ligam ou desligam a chave geral."
                contar={contarAoLigarChaveGeral}
                alternar={ligarAutomacoesEmail}
                tituloConfirmacao="Ligar a chave geral?"
                descricaoConfirmacao={`As ${formatarNumero(ligadas)} rotina(s) ligada(s) passam a rodar sozinhas.`}
                avisoAoDesligar={<p>{avisoAoDesligarEmail(fila.pendente, 'todas')}</p>}
                comTexto
              />
            }
          />
          <CardContent className="space-y-3">
            <p className="text-[14px]">
              {chave ? (
                <>
                  <span className="font-semibold text-sucesso">Ligada</span> — {formatarNumero(ligadas)} de {formatarNumero(rotinas.length)} rotina(s) rodando sozinhas.
                </>
              ) : (
                <>
                  <span className="font-semibold">Desligada</span> — nenhuma rotina roda sozinha.
                  {ligadas > 0 && ` ${formatarNumero(ligadas)} rotina(s) ligada(s) esperando a chave.`}
                </>
              )}
              {config.automacoes_alterado_em && <span className="text-[13px] text-suave"> · alterada {formatarDataHora(config.automacoes_alterado_em)}</span>}
            </p>
            {rodada && <p className="text-[13px] text-suave">{rodada}</p>}
            {fila.pendente + fila.emCampanha > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-papel px-4 py-3">
                <p className="text-[13px]">
                  <span className="font-semibold">{formatarNumero(fila.pendente)}</span> e-mail(s) esperando a hora na fila das rotinas
                  {fila.emCampanha > 0 && <span className="text-suave"> · {formatarNumero(fila.emCampanha)} saindo numa campanha (seguem com ela)</span>}.
                </p>
                {ehAdmin && fila.pendente > 0 && (
                  <ActionButton
                    acao={cancelarFilaRotinaEmail.bind(null, null)}
                    variante="perigo"
                    tamanho="sm"
                    confirmar={`Parar toda a fila? ${fila.pendente === 1 ? 'O e-mail que espera a hora não sai' : `Os ${fila.pendente} e-mails que esperam a hora, de todas as rotinas, não saem`} (ficam como “pulado”). As rotinas continuam ligadas e põem na fila o que acontecer daqui para a frente.`}
                  >
                    <CircleStop /> Parar toda a fila
                  </ActionButton>
                )}
              </div>
            )}
            {!config.resend_conectado_em && (
              <Alert tom="alerta">
                O Resend ainda não está conectado: nada sai até conectar em{' '}
                <Link href="/configuracoes/email" className="font-semibold underline underline-offset-2">
                  Configurações › E-mail
                </Link>
                .
              </Alert>
            )}
            {!ehAdmin && (
              <p className="text-[13px] text-suave">Só administradores ligam rotinas, a chave geral, o “Executar agora” e param a fila.</p>
            )}
          </CardContent>
        </Card>

        {rotinas.length === 0 ? (
          <Card>
            <EmptyState
              icone={Repeat}
              titulo="Nenhuma rotina ainda"
              descricao="Comece pelas boas-vindas: um e-mail quando o cliente entra no CRM ou faz a primeira compra."
              acao={
                <ButtonLink href="/email/rotinas/nova">
                  <Plus /> Criar a primeira rotina
                </ButtonLink>
              }
            />
          </Card>
        ) : (
          <Card>
            <ListaMobile className="border-t-0">
              {rotinas.map((r) => (
                <ItemMobile
                  key={r.id}
                  href={`/email/rotinas/${r.id}`}
                  titulo={r.nome}
                  subtitulo={`${descreverGatilho(r.gatilho, r.condicoes, { dias: r.agenda_dias, hora: r.agenda_hora })} · ${formatarNumero(r.enviados)} enviado(s)`}
                  fim={<span className={cn('text-[12px] font-semibold', r.ativa ? 'text-sucesso' : 'text-suave')}>{r.ativa ? 'Ligada' : 'Desligada'}</span>}
                />
              ))}
            </ListaMobile>
            <Table somenteDesktop>
              <THead>
                <TR>
                  <TH>Rotina</TH>
                  <TH>Layout</TH>
                  <TH>Ligada</TH>
                  <TH className="text-right">Enviados</TH>
                  <TH className="text-right">Pulados</TH>
                  <TH className="text-right">Na fila</TH>
                  <TH className="text-right">Falhas</TH>
                  <TH className="text-right">Aberturas</TH>
                  <TH className="text-right">Cliques</TH>
                </TR>
              </THead>
              <TBody>
                {rotinas.map((r) => (
                  <TR key={r.id} className="hover:bg-papel/60">
                    <TD className="max-w-[280px]">
                      <Link href={`/email/rotinas/${r.id}`} className="block truncate font-semibold hover:text-volt-700">
                        {r.nome}
                      </Link>
                      <p className="truncate text-[12px] text-suave">
                        {descreverGatilho(r.gatilho, r.condicoes, { dias: r.agenda_dias, hora: r.agenda_hora })}
                        {r.gatilho !== 'agenda' && r.atraso_minutos ? ` · ${rotuloAtraso(r.atraso_minutos)}` : ''}
                      </p>
                    </TD>
                    <TD className="max-w-[180px]">
                      <span className="block truncate text-[13px]">{r.layout ?? '—'}</span>
                    </TD>
                    <TD>
                      {r.id && (
                        <InterruptorComConfirmacao
                          ligado={Boolean(r.ativa)}
                          rotulo={r.ativa ? `Desligar ${r.nome}` : `Ligar ${r.nome}`}
                          ehAdmin={ehAdmin}
                          motivoAdmin={MOTIVO_ADMIN_ROTINA}
                          contar={contarAoLigarRotina.bind(null, r.id)}
                          alternar={ligarRotinaEmail.bind(null, r.id)}
                          tituloConfirmacao={`Ligar “${r.nome}”?`}
                          avisoAoLigar={avisoChave}
                          tituloDesligar={`Desligar “${r.nome}”?`}
                          avisoAoDesligar={<p>{avisoAoDesligarEmail(r.pendentes ?? 0, 'rotina')}</p>}
                          tamanho="sm"
                        />
                      )}
                    </TD>
                    <TD className="tipo-dado text-right">{formatarNumero(r.enviados)}</TD>
                    <TD className="tipo-dado text-right">{formatarNumero(r.pulados)}</TD>
                    <TD className="tipo-dado text-right">{formatarNumero(r.pendentes)}</TD>
                    <TD className={cn('tipo-dado text-right', r.falhas ? 'text-perigo' : undefined)}>{formatarNumero(r.falhas)}</TD>
                    <TD className="tipo-dado text-right">{formatarNumero(r.aberturas)}</TD>
                    <TD className="tipo-dado text-right">{formatarNumero(r.cliques)}</TD>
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
