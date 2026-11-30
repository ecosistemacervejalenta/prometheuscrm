import type { Metadata } from 'next'
import { notFound } from 'next/navigation'

import { PageHeader } from '@/components/ui/page-header'
import { LimiteDoDiaRotinas } from '@/features/email/components/cota-do-dia'
import { FormularioRotina } from '@/features/email/components/formulario-rotina'
import { limitesDoResend } from '@/features/email/cota'
import { colecoesParaEmail, configEmail, filaEsperandoEmail, obterRotinaEmail } from '@/features/email/queries'
import { listarTemplates } from '@/features/email/templates/queries'
import { exigirEquipe } from '@/lib/auth'

export const metadata: Metadata = { title: 'Editar rotina de e-mail' }

export default async function PaginaEditarRotinaEmail({ params }: PageProps<'/email/rotinas/[id]/editar'>) {
  const { perfil } = await exigirEquipe()
  const { id } = await params
  const rotina = await obterRotinaEmail(id)
  if (!rotina?.id || !rotina.gatilho || !rotina.nome) notFound()
  const [templates, colecoes, config, fila] = await Promise.all([listarTemplates(), colecoesParaEmail(), configEmail(), filaEsperandoEmail(id)])

  // Rotina ligada, ou com e-mails esperando na fila, só o administrador edita (o banco barra também).
  const naFila = fila.pendente + fila.emCampanha
  const bloqueio =
    perfil.papel === 'admin'
      ? null
      : rotina.ativa
        ? 'Esta rotina está ligada: só um administrador edita. Peça para desligar ou para fazer a alteração.'
        : naFila > 0
          ? `Esta rotina tem ${naFila === 1 ? '1 e-mail esperando' : `${naFila} e-mails esperando`} na fila: só um administrador edita até a fila esvaziar (ou um administrador pode parar a fila).`
          : null

  return (
    <>
      <PageHeader
        titulo={`Editar ${rotina.nome}`}
        contexto={
          rotina.ativa
            ? 'Rotina ligada · envia a cópia do layout feita ao ligar (trocar de layout aqui faz uma cópia nova)'
            : 'Rotina desligada'
        }
        voltar={{ href: `/email/rotinas/${id}`, rotulo: rotina.nome }}
      />
      <LimiteDoDiaRotinas limites={limitesDoResend(config)} className="mb-5 lg:mb-6" />
      <FormularioRotina
        rotina={{
          id: rotina.id,
          nome: rotina.nome,
          gatilho: rotina.gatilho,
          condicoes: rotina.condicoes,
          template_id: rotina.template_id,
          assunto: rotina.assunto,
          preview_texto: rotina.preview_texto,
          atraso_minutos: rotina.atraso_minutos,
          janela_inicio: rotina.janela_inicio,
          janela_fim: rotina.janela_fim,
          agenda_dias: rotina.agenda_dias,
          agenda_hora: rotina.agenda_hora,
        }}
        templates={templates.map((t) => ({ id: t.id, nome: t.nome, html: t.html, assunto: t.assunto, atualizado_em: t.atualizado_em }))}
        colecoes={colecoes}
        rodapeEmpresa={config.rodape_empresa}
        bloqueio={bloqueio}
      />
    </>
  )
}
