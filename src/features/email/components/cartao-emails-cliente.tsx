import Link from 'next/link'

import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { formatarDataHora, formatarHaQuanto } from '@/lib/format'

import { emailsDoCliente } from '../queries'
import { TOM_EVENTO, TOM_FILA } from '../rotulos'
import { ROTULO_CONSENTIMENTO, ROTULO_EVENTO, ROTULO_FILA, type ConsentimentoEmail } from '../schema'
import { ConsentimentoCliente } from './consentimento-cliente'

const TOM_CONSENTIMENTO: Record<ConsentimentoEmail, 'sucesso' | 'neutro' | 'alerta' | 'perigo'> = {
  inscrito: 'sucesso',
  nao_inscrito: 'neutro',
  pendente: 'alerta',
  recusou: 'perigo',
}

const ORIGEM_CONSENTIMENTO: Record<string, string> = { shopify: 'pela Shopify', manual: 'registrado pela equipe' }
const ORIGEM_DESCADASTRO: Record<string, string> = { link: 'pelo link do e-mail', resend: 'pelo Resend', equipe: 'pela equipe' }

/**
 * Perfil do cliente › E-mail: consentimento (Shopify ou registro manual), descadastro, bounce/spam,
 * se ele pode receber agora e o histórico (eventos das campanhas e rotinas + fila das rotinas).
 */
export async function CartaoEmailsCliente({ clienteId, email }: { clienteId: string; email: string | null }) {
  const dados = await emailsDoCliente(clienteId)
  if (!dados) return null
  const { contato, bloqueio, eventos, fila } = dados
  const consentimento = contato?.consentimento ?? 'nao_inscrito'
  const problema =
    contato && contato.status !== 'ativo' && contato.status_email?.toLowerCase() === email?.trim().toLowerCase() ? contato : null

  // Eventos e itens da fila numa linha do tempo só (mais novos primeiro).
  const historico = [
    ...eventos.map((e) => ({
      id: `e-${e.id}`,
      quando: e.ocorrido_em,
      origem: e.email_campanhas
        ? { nome: e.email_campanhas.nome, href: `/email/campanhas/${e.email_campanhas.id}`, tipo: 'Campanha' }
        : e.email_rotinas
          ? { nome: e.email_rotinas.nome, href: `/email/rotinas/${e.email_rotinas.id}`, tipo: 'Rotina' }
          : null,
      selo: <Badge tom={TOM_EVENTO[e.tipo]}>{ROTULO_EVENTO[e.tipo]}</Badge>,
      detalhe: e.link ? e.link.replace(/^https?:\/\//, '') : e.teste ? 'teste' : null,
    })),
    ...fila.map((f) => ({
      id: `f-${f.id}`,
      quando: f.enviado_em ?? f.agendado_para ?? f.criado_em,
      origem: f.email_rotinas ? { nome: f.email_rotinas.nome, href: `/email/rotinas/${f.email_rotinas.id}`, tipo: 'Rotina' } : null,
      selo: (
        <Badge tom={TOM_FILA[f.status]} ponto>
          {ROTULO_FILA[f.status]}
          {f.manual ? ' · manual' : ''}
        </Badge>
      ),
      detalhe: f.motivo,
    })),
  ]
    .sort((a, b) => (a.quando < b.quando ? 1 : -1))
    .slice(0, 15)

  return (
    <Card>
      <CardHeader
        titulo="E-mail"
        acoes={
          bloqueio === null ? (
            <Badge tom="sucesso" ponto>
              Pode receber
            </Badge>
          ) : bloqueio ? (
            <Badge tom="neutro">Não recebe</Badge>
          ) : undefined
        }
      />
      <CardContent className="space-y-4 text-sm">
        {bloqueio && <p className="rounded-xl bg-papel px-3 py-2 text-[13px] text-suave">Não recebe: {bloqueio}.</p>}

        <dl className="space-y-2.5">
          <div>
            <dt className="tipo-rotulo text-suave">Consentimento</dt>
            <dd className="mt-0.5 flex flex-wrap items-center gap-2">
              <Badge tom={TOM_CONSENTIMENTO[consentimento]} ponto>
                {ROTULO_CONSENTIMENTO[consentimento]}
              </Badge>
              {contato?.consentimento_origem && (
                <span className="text-[13px] text-suave">
                  {ORIGEM_CONSENTIMENTO[contato.consentimento_origem] ?? contato.consentimento_origem}
                  {contato.consentimento_em ? ` · ${formatarDataHora(contato.consentimento_em)}` : ''}
                </span>
              )}
            </dd>
            {contato?.consentimento_nota && <dd className="mt-1 text-[13px] text-suave">“{contato.consentimento_nota}”</dd>}
          </div>
          {contato?.descadastrado_em && (
            <div>
              <dt className="tipo-rotulo text-suave">Descadastro</dt>
              <dd className="mt-0.5 text-[13px]">
                Descadastrou {ORIGEM_DESCADASTRO[contato.descadastro_origem ?? ''] ?? ''} em {formatarDataHora(contato.descadastrado_em)}
              </dd>
            </div>
          )}
          {problema && (
            <div>
              <dt className="tipo-rotulo text-suave">Problema no endereço</dt>
              <dd className="mt-0.5 text-[13px] text-perigo">
                {problema.status === 'spam' ? 'Marcou como spam' : 'E-mail não existe (bounce)'}
                {problema.status_em ? ` · ${formatarDataHora(problema.status_em)}` : ''}
              </dd>
            </div>
          )}
        </dl>

        <ConsentimentoCliente
          clienteId={clienteId}
          semEmail={!email}
          podeAceitar={consentimento !== 'inscrito' || Boolean(contato?.descadastrado_em)}
          podeDescadastrar={!contato?.descadastrado_em}
        />

        <div className="border-t border-linha pt-3">
          <p className="tipo-rotulo mb-2 text-suave">Histórico de e-mails</p>
          {historico.length === 0 ? (
            <p className="text-[13px] text-suave">Nenhum e-mail enviado ainda.</p>
          ) : (
            <ul className="space-y-2.5">
              {historico.map((h) => (
                <li key={h.id} className="min-w-0">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    {h.selo}
                    <span className="text-[12px] text-sutil">{formatarHaQuanto(h.quando)}</span>
                  </div>
                  {h.origem && (
                    <p className="mt-0.5 truncate text-[13px]">
                      <span className="text-suave">{h.origem.tipo}: </span>
                      <Link href={h.origem.href} className="font-medium hover:text-volt-700">
                        {h.origem.nome}
                      </Link>
                    </p>
                  )}
                  {h.detalhe && <p className="truncate text-[12px] text-suave">{h.detalhe}</p>}
                </li>
              ))}
            </ul>
          )}
        </div>
      </CardContent>
    </Card>
  )
}
