import type { Metadata } from 'next'
import Link from 'next/link'
import { ExternalLink, MessagesSquare, Plus, UserSearch } from 'lucide-react'

import { Avatar } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { ButtonLink } from '@/components/ui/button'
import { Card, CardHeader } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { FilterBar, FilterSelect, SearchField } from '@/components/ui/filter-bar'
import { ItemMobile, ListaMobile } from '@/components/ui/lista-mobile'
import { PageHeader } from '@/components/ui/page-header'
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table'
import { AbasInfluenciadores } from '@/features/influenciadores/components/selos'
import { ListaDeContatos } from '@/features/influenciadores/prospeccao/components/historico'
import { SeloEtapa, SeloResposta, SeloRetorno } from '@/features/influenciadores/prospeccao/components/selos'
import {
  equipeDaProspeccao,
  historicoDaEquipe,
  listarProspeccao,
  listasDaProspeccao,
  retornosPendentes,
  visaoValida,
  type VisaoProspeccao,
} from '@/features/influenciadores/prospeccao/queries'
import { ETAPAS, formatarSeguidores, nomeDoPerfil } from '@/features/influenciadores/prospeccao/rotulos'
import { exigirEquipe } from '@/lib/auth'
import { hojeISO, somarDias } from '@/lib/datas'
import { formatarDataCurta, formatarNumero, formatarRelativo, primeiroNome } from '@/lib/format'
import { cn, param } from '@/lib/utils'

export const metadata: Metadata = { title: 'Prospecção de influenciadores' }

const CAMINHO = '/influenciadores/prospeccao'

const ATALHOS: Array<{ chave: VisaoProspeccao; rotulo: string }> = [
  { chave: 'abertos', rotulo: 'Em aberto' },
  { chave: 'retornos', rotulo: 'Retornar hoje' },
  { chave: 'a_contatar', rotulo: ETAPAS.a_contatar.rotulo },
  { chave: 'aguardando', rotulo: 'Aguardando' },
  { chave: 'em_conversa', rotulo: ETAPAS.em_conversa.rotulo },
  { chave: 'fechado', rotulo: 'Fechados' },
  { chave: 'recusou', rotulo: 'Recusaram' },
  { chave: 'arquivado', rotulo: 'Arquivados' },
  { chave: 'todos', rotulo: 'Todos' },
]

const PERIODOS = [
  { chave: '7d', rotulo: '7 dias', dias: 7 },
  { chave: '30d', rotulo: '30 dias', dias: 30 },
  { chave: '90d', rotulo: '90 dias', dias: 90 },
  { chave: 'tudo', rotulo: 'Tudo', dias: null },
] as const

function urlCom(base: Record<string, string | undefined>, troca: Record<string, string | undefined>) {
  const busca = new URLSearchParams()
  Object.entries({ ...base, ...troca }).forEach(([k, v]) => v && busca.set(k, v))
  const texto = busca.toString()
  return texto ? `${CAMINHO}?${texto}` : CAMINHO
}

/** Controle segmentado simples (links). */
function Segmentos({ itens, rotulo }: { itens: Array<{ href: string; rotulo: string; ativo: boolean; contagem?: number }>; rotulo: string }) {
  return (
    <nav aria-label={rotulo} className="flex max-w-full overflow-x-auto rounded-xl border border-linha bg-papel p-1 [scrollbar-width:none]">
      {itens.map((i) => (
        <Link
          key={i.href}
          href={i.href}
          scroll={false}
          aria-current={i.ativo ? 'page' : undefined}
          className={cn(
            'flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-semibold whitespace-nowrap transition-colors lg:flex-none',
            i.ativo ? 'bg-superficie text-ink shadow-cartao ring-1 ring-linha' : 'text-suave hover:text-ink',
          )}
        >
          {i.rotulo}
          {i.contagem !== undefined && <span className="tipo-dado text-[11px] text-suave">{formatarNumero(i.contagem)}</span>}
        </Link>
      ))}
    </nav>
  )
}

export default async function PaginaProspeccao({ searchParams }: PageProps<'/influenciadores/prospeccao'>) {
  const { perfil } = await exigirEquipe()
  const admin = perfil.papel === 'admin'
  const busca = await searchParams
  const hoje = hojeISO()
  // "Contatos da equipe" é a visão do administrador: para os demais, o endereço cai na lista de perfis.
  const ver = admin && param(busca.ver) === 'equipe' ? 'equipe' : 'perfis'

  const filtros = {
    visao: visaoValida(param(busca.visao)),
    busca: param(busca.q),
    responsavel: param(busca.responsavel),
    lista: param(busca.lista),
  }
  const periodo = PERIODOS.find((p) => p.chave === param(busca.periodo)) ?? PERIODOS[1]
  const autor = param(busca.autor)

  const [{ itens, contagens }, equipe, listas, retornos, historico] = await Promise.all([
    listarProspeccao(ver === 'perfis' ? filtros : { visao: 'abertos' }),
    equipeDaProspeccao(),
    listasDaProspeccao(),
    retornosPendentes(),
    ver === 'equipe' ? historicoDaEquipe({ desde: periodo.dias ? somarDias(hoje, -(periodo.dias - 1)) : null, autor }) : null,
  ])

  const base = { visao: filtros.visao === 'abertos' ? undefined : filtros.visao, q: filtros.busca, responsavel: filtros.responsavel, lista: filtros.lista }
  const filtrado = Boolean(filtros.busca || filtros.responsavel || filtros.lista)

  return (
    <>
      <PageHeader
        titulo="Prospecção"
        contexto={`${formatarNumero(contagens.abertos)} perfil(is) em aberto · ${formatarNumero(contagens.retornos)} retorno(s) para hoje`}
        acoes={
          <ButtonLink href={`${CAMINHO}/novo`} variante="primario">
            <Plus /> Adicionar perfis
          </ButtonLink>
        }
      />
      <AbasInfluenciadores ativa="prospeccao" retornos={retornos} />

      {admin && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <Segmentos
            rotulo="Visão"
            itens={[
              { href: CAMINHO, rotulo: 'Perfis', ativo: ver === 'perfis' },
              { href: `${CAMINHO}?ver=equipe`, rotulo: 'Contatos da equipe', ativo: ver === 'equipe' },
            ]}
          />
          {ver === 'equipe' && (
            <Segmentos
              rotulo="Período"
              itens={PERIODOS.map((p) => ({
                href: `${CAMINHO}?${new URLSearchParams({ ver: 'equipe', periodo: p.chave, ...(autor ? { autor } : {}) })}`,
                rotulo: p.rotulo,
                ativo: p.chave === periodo.chave,
              }))}
            />
          )}
        </div>
      )}

      {ver === 'equipe' && historico ? (
        <div className="space-y-5 lg:space-y-6">
          {historico.pessoas.length > 0 && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 lg:gap-4">
              {historico.pessoas.map((p) => {
                const ativo = autor && autor === p.autor_id
                return (
                  <Link
                    key={p.autor_id ?? 'sem-autor'}
                    href={`${CAMINHO}?${new URLSearchParams({ ver: 'equipe', periodo: periodo.chave, ...(p.autor_id && !ativo ? { autor: p.autor_id } : {}) })}`}
                    className={cn(
                      'flex items-center gap-3 rounded-cartao bg-superficie p-4 shadow-cartao ring-1 transition-colors',
                      ativo ? 'ring-2 ring-ink' : 'ring-linha hover:ring-linha-forte',
                    )}
                  >
                    <Avatar nome={p.autor_nome} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold">{p.autor_nome}</p>
                      <p className="tipo-dado text-[12px] text-suave">
                        {formatarNumero(p.contatos)} contato(s) · {formatarNumero(p.perfis)} perfil(is)
                      </p>
                      <p className="tipo-dado text-[12px] text-suave">
                        {formatarNumero(p.positivas)} resposta(s) boa(s) · {formatarNumero(p.fechados)} fechado(s)
                      </p>
                    </div>
                  </Link>
                )
              })}
            </div>
          )}

          <Card>
            <CardHeader
              titulo={autor ? `Contatos de ${historico.pessoas.find((p) => p.autor_id === autor)?.autor_nome ?? 'uma pessoa'}` : 'Contatos feitos pela equipe'}
              descricao={`${periodo.dias ? `Últimos ${periodo.rotulo}` : 'Desde o início'} · quem falou com quem, a resposta e a nota${historico.limitado ? ' (os 1.000 mais recentes)' : ''}.`}
              acoes={autor ? <ButtonLink href={`${CAMINHO}?ver=equipe&periodo=${periodo.chave}`} tamanho="sm">Ver todos</ButtonLink> : undefined}
            />
            {historico.contatos.length === 0 ? (
              <EmptyState
                icone={MessagesSquare}
                titulo="Nenhum contato neste período"
                descricao="Cada contato registrado na ficha de um perfil aparece aqui, com quem falou, a resposta e a nota."
              />
            ) : (
              <div className="border-t border-linha">
                <ListaDeContatos contatos={historico.contatos} usuarioId={perfil.id} admin={admin} comPerfil />
              </div>
            )}
          </Card>
        </div>
      ) : (
        <Card>
          <div className="space-y-3 border-b border-linha p-3 lg:p-4">
            <Segmentos
              rotulo="Etapa"
              itens={ATALHOS.map((a) => ({
                href: urlCom(base, { visao: a.chave === 'abertos' ? undefined : a.chave }),
                rotulo: a.rotulo,
                ativo: a.chave === filtros.visao,
                contagem: contagens[a.chave],
              }))}
            />
            <FilterBar caminho={CAMINHO}>
              {base.visao && <input type="hidden" name="visao" value={base.visao} />}
              <SearchField valor={filtros.busca} placeholder="@, nome, nicho ou potencial" />
              <FilterSelect
                name="responsavel"
                valor={filtros.responsavel}
                rotulo="Qualquer responsável"
                opcoes={[{ valor: 'eu', rotulo: 'Os meus' }, { valor: 'ninguem', rotulo: 'Sem responsável' }, ...equipe.map((p) => ({ valor: p.id, rotulo: p.nome }))]}
              />
              {listas.length > 0 && <FilterSelect name="lista" valor={filtros.lista} rotulo="Todas as listas" opcoes={listas.map((l) => ({ valor: l, rotulo: l }))} />}
            </FilterBar>
          </div>

          {itens.length === 0 ? (
            <EmptyState
              icone={UserSearch}
              titulo={filtros.visao === 'retornos' ? 'Nenhum retorno para hoje' : filtrado ? 'Nenhum perfil encontrado' : 'Nenhum perfil nesta etapa'}
              descricao={
                filtros.visao === 'retornos'
                  ? 'Quando um contato tiver “retornar em” vencido ou para hoje, ele aparece aqui.'
                  : filtrado
                    ? 'Tente outra busca, responsável ou lista.'
                    : 'Adicione os perfis que a equipe vai procurar: um por vez ou vários colados de uma lista.'
              }
              acao={
                !filtrado &&
                filtros.visao !== 'retornos' && (
                  <ButtonLink href={`${CAMINHO}/novo`} variante="primario">
                    <Plus /> Adicionar perfis
                  </ButtonLink>
                )
              }
            />
          ) : (
            <>
              <ListaMobile>
                {itens.map((p) => (
                  <ItemMobile
                    key={p.id}
                    href={`${CAMINHO}/${p.id}`}
                    inicio={<Avatar nome={p.nome ?? p.instagram ?? '?'} />}
                    titulo={nomeDoPerfil({ nome: p.nome, instagram: p.instagram })}
                    subtitulo={
                      p.ultimo_contato_em
                        ? `${primeiroNome(p.ultimo_autor_nome) || 'Alguém'} · ${formatarRelativo(p.ultimo_contato_em)}${p.ultima_nota ? ` · ${p.ultima_nota}` : ''}`
                        : [p.nicho, p.potencial].filter(Boolean).join(' · ') || 'Ninguém falou ainda'
                    }
                    extra={
                      <div className="flex flex-wrap items-center gap-1.5">
                        <SeloEtapa etapa={p.etapa} />
                        {p.retornar_em && <SeloRetorno data={p.retornar_em} hoje={hoje} etapa={p.etapa} />}
                      </div>
                    }
                  />
                ))}
              </ListaMobile>
              <Table somenteDesktop>
                <THead>
                  <TR>
                    <TH>Perfil</TH>
                    <TH>Etapa</TH>
                    <TH>Responsável</TH>
                    <TH>Último contato</TH>
                    <TH>Retornar</TH>
                    <TH className="w-10"><span className="sr-only">Instagram</span></TH>
                  </TR>
                </THead>
                <TBody>
                  {itens.map((p) => (
                    <TR key={p.id} className={cn('hover:bg-papel/60', p.retorno_pendente && 'bg-volt-50/40')}>
                      <TD>
                        <Link href={`${CAMINHO}/${p.id}`} className="block min-w-0">
                          <span className="block truncate font-semibold hover:text-volt-700">{nomeDoPerfil({ nome: p.nome, instagram: p.instagram })}</span>
                          <span className="block truncate text-[12px] text-suave">
                            {[p.nome && p.instagram ? `@${p.instagram}` : null, p.nicho, formatarSeguidores(p.seguidores)].filter(Boolean).join(' · ') || '—'}
                          </span>
                        </Link>
                      </TD>
                      <TD>
                        <SeloEtapa etapa={p.etapa} />
                        {p.influenciador_cupom && <p className="tipo-dado mt-1 text-[11px] text-suave">cupom {p.influenciador_cupom}</p>}
                      </TD>
                      <TD className="whitespace-nowrap">{p.responsavel_nome ? primeiroNome(p.responsavel_nome) : <span className="text-sutil">—</span>}</TD>
                      <TD className="max-w-[340px]">
                        {p.ultimo_contato_em ? (
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <SeloResposta valor={p.ultima_resposta} />
                              <span className="tipo-dado text-[12px] text-suave">
                                {primeiroNome(p.ultimo_autor_nome) || 'Alguém'} · {formatarDataCurta(p.ultimo_contato_em)}
                              </span>
                              {Number(p.contatos) > 1 && <Badge tom="neutro">{p.contatos}×</Badge>}
                            </div>
                            {p.ultima_nota && <p className="mt-1 truncate text-[13px] text-ink/75" title={p.ultima_nota}>{p.ultima_nota}</p>}
                          </div>
                        ) : (
                          <span className="text-[13px] text-sutil">Ninguém falou ainda</span>
                        )}
                      </TD>
                      <TD className="whitespace-nowrap">
                        <SeloRetorno data={p.retornar_em} hoje={hoje} etapa={p.etapa} />
                      </TD>
                      <TD>
                        {p.instagram && (
                          <a
                            href={`https://www.instagram.com/${p.instagram}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            title={`Abrir @${p.instagram} no Instagram`}
                            aria-label={`Abrir @${p.instagram} no Instagram`}
                            className="grid size-8 place-items-center rounded-lg text-suave transition-colors hover:bg-papel hover:text-ink"
                          >
                            <ExternalLink className="size-4" aria-hidden />
                          </a>
                        )}
                      </TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            </>
          )}
        </Card>
      )}
    </>
  )
}
