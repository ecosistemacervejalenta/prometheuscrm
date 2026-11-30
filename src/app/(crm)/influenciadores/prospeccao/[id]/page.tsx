import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ExternalLink, Hand, MessageCircle, MessagesSquare, Pencil, TicketPercent, Trash2, UserPlus } from 'lucide-react'

import { ActionButton } from '@/components/ui/action-button'
import { Alert } from '@/components/ui/alert'
import { ButtonExternal, ButtonLink } from '@/components/ui/button'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { PageHeader } from '@/components/ui/page-header'
import { Dado, Dados } from '@/features/configuracoes/components/blocos'
import { assumirProspecto, excluirProspecto, registrarContato, salvarSituacao } from '@/features/influenciadores/prospeccao/actions'
import { FormularioContato, FormularioSituacao } from '@/features/influenciadores/prospeccao/components/formularios'
import { ListaDeContatos } from '@/features/influenciadores/prospeccao/components/historico'
import { LinkInstagram, SeloEtapa, SeloRetorno } from '@/features/influenciadores/prospeccao/components/selos'
import { contatosDoProspecto, equipeDaProspeccao, obterProspecto } from '@/features/influenciadores/prospeccao/queries'
import { ETAPAS, formatarSeguidores, nomeDoPerfil } from '@/features/influenciadores/prospeccao/rotulos'
import { exigirEquipe } from '@/lib/auth'
import { hojeISO } from '@/lib/datas'
import { formatarData, formatarDataPorExtenso, formatarNumero, formatarWhatsapp } from '@/lib/format'
import { linkWhatsapp } from '@/lib/whatsapp'

export const metadata: Metadata = { title: 'Prospecção' }

const CAMINHO = '/influenciadores/prospeccao'

export default async function PaginaProspecto({ params }: PageProps<'/influenciadores/prospeccao/[id]'>) {
  const { id } = await params
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound()
  const { perfil } = await exigirEquipe()

  const [p, contatos, equipe] = await Promise.all([obterProspecto(id), contatosDoProspecto(id), equipeDaProspeccao()])
  if (!p?.id) notFound()

  const hoje = hojeISO()
  const etapa = p.etapa ?? 'a_contatar'
  const nome = nomeDoPerfil({ nome: p.nome, instagram: p.instagram })
  const admin = perfil.papel === 'admin'
  const souResponsavel = p.responsavel_id === perfil.id
  const novoInfluenciador = `/influenciadores/novo?${new URLSearchParams({ prospecto: id })}`

  return (
    <>
      <PageHeader
        titulo={nome}
        contexto={
          <span className="flex flex-wrap items-center gap-2">
            <SeloEtapa etapa={etapa} />
            {p.retornar_em && <SeloRetorno data={p.retornar_em} hoje={hoje} etapa={etapa} />}
            {p.nome && <LinkInstagram usuario={p.instagram} />}
            {p.lista && <span>{p.lista}</span>}
          </span>
        }
        voltar={{ href: CAMINHO, rotulo: 'Prospecção' }}
        acoes={
          <>
            {p.instagram && (
              <ButtonExternal href={`https://www.instagram.com/${p.instagram}`}>
                <ExternalLink /> Abrir Instagram
              </ButtonExternal>
            )}
            {p.whatsapp && (
              <ButtonExternal href={linkWhatsapp(p.whatsapp)} variante="whatsapp">
                <MessageCircle /> WhatsApp
              </ButtonExternal>
            )}
            <ButtonLink href={`${CAMINHO}/${id}/editar`}>
              <Pencil /> Editar
            </ButtonLink>
          </>
        }
      />

      {p.influenciador_id ? (
        <Alert tom="sucesso" titulo="Já é influenciador do programa" className="mb-5 lg:mb-6">
          {p.influenciador_nome} tem o cupom {p.influenciador_cupom}.{' '}
          <Link href={`/influenciadores/${p.influenciador_id}`} className="font-semibold underline">Abrir a ficha</Link>
        </Alert>
      ) : (
        etapa === 'fechado' && (
          <Alert tom="sucesso" titulo="Parceria fechada" className="mb-5 lg:mb-6">
            Cadastre como influenciador para criar o cupom e começar a contar as vendas.{' '}
            <Link href={novoInfluenciador} className="font-semibold underline">Cadastrar agora</Link>
          </Alert>
        )
      )}

      <div className="grid gap-5 lg:grid-cols-[1.6fr_1fr] lg:gap-6">
        <div className="min-w-0 space-y-5 lg:space-y-6">
          <Card>
            <CardHeader titulo="Registrar contato" descricao="Com quem falou, a resposta e quando retornar. Fica no histórico com o seu nome." />
            <CardContent>
              <FormularioContato acao={registrarContato.bind(null, id)} hoje={hoje} canalInicial={p.whatsapp && contatos[0]?.canal === 'whatsapp' ? 'whatsapp' : 'instagram'} />
            </CardContent>
          </Card>

          <Card>
            <CardHeader
              titulo="Histórico de contatos"
              descricao={contatos.length > 0 ? `${formatarNumero(contatos.length)} contato(s), do mais recente para o mais antigo.` : undefined}
            />
            {contatos.length === 0 ? (
              <EmptyState icone={MessagesSquare} titulo="Ninguém falou com este perfil ainda" descricao="Registre o primeiro contato acima: quem registra vira o responsável." />
            ) : (
              <div className="border-t border-linha">
                <ListaDeContatos contatos={contatos} usuarioId={perfil.id} admin={admin} />
              </div>
            )}
          </Card>
        </div>

        <div className="min-w-0 space-y-5 lg:space-y-6">
          <Card>
            <CardHeader titulo="Situação" descricao={ETAPAS[etapa].ajuda} />
            <CardContent className="space-y-4">
              {p.retornar_em && (
                <p className="rounded-xl bg-papel p-3 text-[14px]">
                  <span className="tipo-rotulo block text-suave">Próximo retorno</span>
                  {formatarDataPorExtenso(p.retornar_em)} ({formatarData(p.retornar_em)})
                </p>
              )}
              <FormularioSituacao
                key={`${etapa}-${p.responsavel_id ?? ''}-${p.retornar_em ?? ''}`}
                acao={salvarSituacao.bind(null, id)}
                etapa={etapa}
                responsavelId={p.responsavel_id}
                retornarEm={p.retornar_em}
                equipe={equipe}
                hoje={hoje}
              />
              {!souResponsavel && (
                <ActionButton acao={assumirProspecto.bind(null, id)} titulo="Ficar como responsável por este perfil">
                  <Hand aria-hidden /> {p.responsavel_id ? `Assumir (hoje é de ${p.responsavel_nome ?? 'outra pessoa'})` : 'Ficar com este perfil'}
                </ActionButton>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader titulo="Perfil" acoes={<ButtonLink href={`${CAMINHO}/${id}/editar`} tamanho="sm"><Pencil /> Editar</ButtonLink>} />
            <CardContent className="space-y-4">
              <Dados colunas={2}>
                <Dado rotulo="Instagram">{p.instagram ? <LinkInstagram usuario={p.instagram} /> : '—'}</Dado>
                <Dado rotulo="Seguidores">{formatarSeguidores(p.seguidores) ?? '—'}</Dado>
                <Dado rotulo="Nicho">{p.nicho ?? '—'}</Dado>
                <Dado rotulo="Público">{p.audiencia ?? '—'}</Dado>
                <Dado rotulo="Potencial">{p.potencial ?? '—'}</Dado>
                <Dado rotulo="Lista">{p.lista ?? '—'}</Dado>
                <Dado rotulo="WhatsApp">{p.whatsapp ? formatarWhatsapp(p.whatsapp) : '—'}</Dado>
                <Dado rotulo="E-mail" largo>{p.email ?? '—'}</Dado>
                <Dado rotulo="Responsável">{p.responsavel_nome ?? '—'}</Dado>
                <Dado rotulo="Na lista desde">{formatarData(p.criado_em)}</Dado>
              </Dados>
              {p.observacoes && (
                <div>
                  <p className="tipo-rotulo text-suave">Anotações da equipe</p>
                  <p className="mt-1 text-[14px] whitespace-pre-wrap text-ink/80">{p.observacoes}</p>
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader titulo="Parceria" descricao="Fechou? O cadastro cria o cupom na Shopify e liga este perfil à ficha do influenciador." />
            <CardContent className="flex flex-wrap gap-2">
              {p.influenciador_id ? (
                <ButtonLink href={`/influenciadores/${p.influenciador_id}`} variante="escuro" tamanho="sm">
                  <TicketPercent aria-hidden /> Ver ficha do influenciador
                </ButtonLink>
              ) : (
                <ButtonLink href={novoInfluenciador} variante={etapa === 'fechado' ? 'escuro' : 'secundario'} tamanho="sm">
                  <UserPlus aria-hidden /> Cadastrar como influenciador
                </ButtonLink>
              )}
              {admin && (
                <ActionButton
                  acao={excluirProspecto.bind(null, id)}
                  variante="perigo"
                  confirmar={`Excluir ${nome} da prospecção? O histórico de contatos também é apagado.`}
                >
                  <Trash2 aria-hidden /> Excluir
                </ActionButton>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </>
  )
}
