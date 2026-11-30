import { exigirEquipe } from '@/lib/auth'

import { limitesDoResend } from '../cota'
import { colecoesParaEmail, configEmail, remetenteEmail } from '../queries'
import { listarTemplates } from '../templates/queries'
import type { RascunhoCampanhaEmail } from '../tipos'
import { NovaCampanhaEmail } from './nova-campanha-email'

/** Carrega o que o assistente da campanha precisa (layouts, collections, configuração) e o desenha. */
export async function PaginaAssistente({ rascunho, etapa }: { rascunho: RascunhoCampanhaEmail | null; etapa?: 1 | 2 | 3 | 4 }) {
  const { perfil } = await exigirEquipe()
  const [templates, colecoes, config] = await Promise.all([listarTemplates(), colecoesParaEmail(), configEmail()])

  return (
    <NovaCampanhaEmail
      rascunho={rascunho}
      etapaInicial={etapa}
      templates={templates.map((t) => ({ id: t.id, nome: t.nome, html: t.html, assunto: t.assunto, atualizado_em: t.atualizado_em }))}
      colecoes={colecoes}
      config={{
        modoTeste: config.modo_teste,
        emailsTeste: config.emails_teste,
        rodapeEmpresa: config.rodape_empresa,
        responderPara: config.responder_para,
        limites: limitesDoResend(config),
      }}
      remetente={remetenteEmail()}
      ehAdmin={perfil.papel === 'admin'}
    />
  )
}
