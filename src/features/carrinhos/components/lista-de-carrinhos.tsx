import { ChevronDown, CircleAlert, CircleCheck, Clock, ExternalLink, Mail, MessageCircle, MousePointerClick, ShoppingCart } from 'lucide-react'
import Link from 'next/link'

import { Badge } from '@/components/ui/badge'
import { CopyButton } from '@/components/ui/copy-button'
import { formatarDataHora, formatarHaQuanto, formatarHora, formatarWhatsapp, plural } from '@/lib/format'
import { cn } from '@/lib/utils'

import type { CarrinhoNaTela, ConfigCarrinho, EnvioNaTela } from '../queries'
import { brl, emSilencio, proximoLembrete, resumoDosItens, type RotinaDaRegua } from '../regras'
import { noCheckoutAgora, ROTULO_CANAL, ROTULO_ENVIO } from '../rotulos'
import { AcoesDoCarrinho } from './acoes-do-carrinho'

type Automacao = Pick<ConfigCarrinho, 'automacoes_ligadas' | 'modo_teste' | 'emails_teste' | 'whatsapps_teste' | 'silencio_inicio' | 'silencio_fim'>

type Props = {
  carrinhos: CarrinhoNaTela[]
  rotinas: RotinaDaRegua[]
  automacao: Automacao
  modeloWhatsapp: string
  whatsappPronto: boolean
  emailPronto: boolean
  /** minhaloja de minhaloja.myshopify.com (links do admin da Shopify). */
  loja: string | null
}

const nomeDe = (c: CarrinhoNaTela) => c.nomeCliente?.trim() || c.email || (c.whatsapp ? formatarWhatsapp(c.whatsapp) : 'Cliente')

/** "às 14:30" hoje; "amanhã às 08:00"; senão a data. */
function quandoSai(data: Date): string {
  const dia = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(d)
  const hoje = dia(new Date())
  const amanha = dia(new Date(Date.now() + 24 * 3_600_000))
  const iso = data.toISOString()
  if (dia(data) === hoje) return `às ${formatarHora(iso)}`
  if (dia(data) === amanha) return `amanhã às ${formatarHora(iso)}`
  return formatarDataHora(iso)
}

/**
 * A foto da primeira cerveja do carrinho (largura fixa: as linhas ficam alinhadas) e, no canto,
 * quantos produtos diferentes há além dela.
 */
function Miniatura({ c }: { c: CarrinhoNaTela }) {
  const foto = c.itens.map((i) => (i.produto_id ? c.imagens[i.produto_id] : undefined)).find((f): f is string => Boolean(f))
  const outros = c.itens.length - 1
  return (
    <span className="relative shrink-0" aria-hidden>
      {foto ? (
        // eslint-disable-next-line @next/next/no-img-element -- foto do CDN da Shopify, já no tamanho certo
        <img src={foto} alt="" width={56} height={56} loading="lazy" className="size-14 rounded-xl bg-white object-contain p-1 ring-1 ring-linha" />
      ) : (
        <span className="grid size-14 place-items-center rounded-xl bg-papel text-sutil ring-1 ring-linha">
          <ShoppingCart className="size-5" />
        </span>
      )}
      {outros > 0 && (
        <span className="tipo-dado absolute -right-1.5 -bottom-1.5 grid h-5 min-w-5 place-items-center rounded-full bg-ink px-1 text-[11px] font-semibold text-white ring-2 ring-superficie">
          +{outros}
        </span>
      )}
    </span>
  )
}

/** A hora do lembrete já passou (sai na próxima rodada, ou depois do silêncio). */
const jaVenceu = (data: Date) => data.getTime() <= Date.now()

/** O que o cliente fez com a última mensagem que recebeu. */
function reacao(e: EnvioNaTela): string {
  if (e.problema === 'bounce') return ' · o e-mail não existe'
  if (e.problema === 'spam') return ' · marcou como spam'
  if (e.clicou) return ' · clicou no link'
  if (e.canal === 'email' && e.abriu) return ' · abriu o e-mail'
  return ''
}

/** A linha que diz em que pé está o carrinho (uma só, para não confundir). */
function Situacao({ c, rotinas, automacao }: { c: CarrinhoNaTela; rotinas: RotinaDaRegua[]; automacao: Automacao }) {
  if (c.status === 'recuperado') {
    return (
      <p className="mt-1.5 flex items-start gap-1.5 text-[13px] leading-5 text-sucesso">
        <CircleCheck className="mt-0.5 size-4 shrink-0" aria-hidden />
        <span>
          Virou o pedido <strong className="font-semibold">{c.pedidoNumero ?? 'da loja'}</strong> {formatarHaQuanto(c.recuperadoEm)}
          <span className="text-suave">{c.comLembrete && c.recuperadoCanal ? ` · depois do lembrete por ${ROTULO_CANAL[c.recuperadoCanal]}` : ' · comprou sem lembrete'}</span>
        </span>
      </p>
    )
  }
  if (c.status === 'ignorado') return <p className="mt-1.5 text-[13px] leading-5 text-suave">Fora da régua: a equipe pediu para não insistir.</p>

  const enviados = c.envios.filter((e) => e.status === 'enviado')
  const ultimo = enviados.at(-1)
  const falha = c.envios.at(-1)?.status === 'falhou' ? c.envios.at(-1) : undefined
  const esperando = c.envios.find((e) => e.status === 'aguardando')
  // O automático vale para este carrinho? (chave geral ligada e, em modo de teste, contato de teste)
  const naRegua =
    c.status === 'aberto' &&
    !c.esgotadoAvisadoEm &&
    automacao.automacoes_ligadas &&
    (!automacao.modo_teste || (c.email !== null && automacao.emails_teste.includes(c.email)) || (c.whatsapp !== null && automacao.whatsapps_teste.includes(c.whatsapp)))
  const proximo = naRegua
    ? proximoLembrete(
        { atividade_em: c.atividadeEm, total: c.total, email: c.email, whatsapp: c.whatsapp, whatsapp_invalido: c.whatsappInvalido },
        rotinas,
        c.envios.filter((e) => !e.manual).map((e) => e.rotinaId),
      )
    : null
  const silencio = emSilencio(automacao.silencio_inicio, automacao.silencio_fim)

  return (
    <div className="mt-1.5 space-y-0.5 text-[13px] leading-5">
      {falha && (
        <p className="flex items-start gap-1.5 text-perigo">
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>
            {ROTULO_CANAL[falha.canal]} não saiu: {falha.motivo ?? 'falha no envio'}
          </span>
        </p>
      )}
      {ultimo ? (
        <p className="flex items-start gap-1.5 text-ink/80">
          {ultimo.clicou ? <MousePointerClick className="mt-0.5 size-4 shrink-0 text-sucesso" aria-hidden /> : <CircleCheck className="mt-0.5 size-4 shrink-0 text-sutil" aria-hidden />}
          <span>
            {ROTULO_CANAL[ultimo.canal]} enviado {formatarHaQuanto(ultimo.enviadoEm)}
            <span className={ultimo.clicou ? 'font-semibold text-sucesso' : 'text-suave'}>{reacao(ultimo)}</span>
            {enviados.length > 1 && <span className="text-suave"> · {plural(enviados.length, 'mensagem', 'mensagens')} no total</span>}
          </span>
        </p>
      ) : (
        !falha && !proximo && !esperando && <p className="text-suave">{c.status === 'perdido' ? 'Venceu sem nenhum lembrete.' : 'Nenhum lembrete enviado.'}</p>
      )}
      {c.esgotadoAvisadoEm && <p className="text-suave">Tudo do carrinho esgotou: o cliente foi avisado e convidado a ver outras opções.</p>}
      {esperando && (
        <p className="flex items-start gap-1.5 text-alerta">
          <Clock className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>
            {ROTULO_CANAL[esperando.canal]}: vai tentar de novo {esperando.tentarEm ? quandoSai(new Date(esperando.tentarEm)) : 'em instantes'}
          </span>
        </p>
      )}
      {proximo && !esperando && (
        <p className="flex items-start gap-1.5 text-suave">
          <Clock className="mt-0.5 size-4 shrink-0 text-sutil" aria-hidden />
          <span>
            Próximo lembrete: {ROTULO_CANAL[proximo.rotina.canal]}{' '}
            {jaVenceu(proximo.quando) ? (silencio ? `depois das ${automacao.silencio_fim.slice(0, 5)} (horário de silêncio)` : 'nos próximos minutos') : quandoSai(proximo.quando)}
          </span>
        </p>
      )}
    </div>
  )
}

function Detalhes({ c, loja }: { c: CarrinhoNaTela; loja: string | null }) {
  const admin = loja ? `https://admin.shopify.com/store/${encodeURIComponent(loja)}` : null
  return (
    <div className="mt-3 grid gap-x-8 gap-y-5 rounded-xl bg-papel/60 p-4 lg:grid-cols-2">
      <div className="min-w-0">
        <p className="tipo-rotulo mb-2 text-suave">No carrinho</p>
        <ul className="space-y-2">
          {c.itens.map((i, n) => {
            const foto = i.produto_id ? c.imagens[i.produto_id] : undefined
            return (
              <li key={n} className="flex items-center gap-3 text-[14px]">
                {foto ? (
                  // eslint-disable-next-line @next/next/no-img-element -- foto do CDN da Shopify, já no tamanho certo
                  <img src={foto} alt="" width={40} height={40} loading="lazy" className="size-10 shrink-0 rounded-lg bg-superficie object-contain ring-1 ring-linha" />
                ) : (
                  <span className="size-10 shrink-0 rounded-lg bg-superficie ring-1 ring-linha" aria-hidden />
                )}
                <span className="min-w-0 flex-1">
                  {i.quantidade}× {i.titulo}
                  {i.variante && <span className="text-suave"> · {i.variante}</span>}
                </span>
                <span className="tipo-dado shrink-0 text-[13px] text-suave">{brl(i.total)}</span>
              </li>
            )
          })}
          {c.itens.length === 0 && <li className="text-[14px] text-suave">A Shopify não informou os itens.</li>}
        </ul>
        {c.cupons.length > 0 && <p className="mt-3 text-[13px] text-suave">Cupom no carrinho: {c.cupons.join(', ')}</p>}
      </div>

      <div className="min-w-0 space-y-4">
        <div>
          <p className="tipo-rotulo mb-2 text-suave">Contato</p>
          <dl className="space-y-1 text-[14px]">
            {c.whatsapp && (
              <div className="flex gap-2">
                <dt className="text-suave">WhatsApp</dt>
                <dd className="tipo-dado min-w-0 break-all">
                  {formatarWhatsapp(c.whatsapp)}
                  {c.whatsappInvalido && <span className="ml-2 font-sans text-[13px] text-alerta">não tem WhatsApp</span>}
                </dd>
              </div>
            )}
            {c.email && (
              <div className="flex gap-2">
                <dt className="text-suave">E-mail</dt>
                <dd className="min-w-0 break-all">{c.email}</dd>
              </div>
            )}
            {(c.cidade || c.uf) && (
              <div className="flex gap-2">
                <dt className="text-suave">Entrega</dt>
                <dd>{[c.cidade, c.uf].filter(Boolean).join(' · ')}</dd>
              </div>
            )}
          </dl>
          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px]">
            {c.clienteId && (
              <Link href={`/clientes/${c.clienteId}`} className="font-semibold text-volt-700 hover:text-ink">
                Abrir o cliente no CRM
              </Link>
            )}
            {admin && ((c.status === 'recuperado' && c.pedidoShopifyId) || /^\d+$/.test(c.shopifyCheckoutId)) && (
              <a
                href={c.status === 'recuperado' && c.pedidoShopifyId ? `${admin}/orders/${c.pedidoShopifyId}` : `${admin}/checkouts/${c.shopifyCheckoutId}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-semibold text-volt-700 hover:text-ink"
              >
                {c.status === 'recuperado' && c.pedidoShopifyId ? 'Ver o pedido na Shopify' : 'Ver na Shopify'} <ExternalLink className="size-3.5" aria-hidden />
              </a>
            )}
            <span className="text-suave">Checkout criado em {formatarDataHora(c.criadoEm)}</span>
          </div>
        </div>

        {c.link && c.status !== 'recuperado' && (
          <div>
            <p className="tipo-rotulo mb-2 text-suave">Link do carrinho</p>
            <div className="flex flex-wrap items-center gap-2">
              <CopyButton texto={c.link} rotulo="Copiar link" />
              <a href={c.link} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-[13px] font-semibold text-volt-700 hover:text-ink">
                Ver o checkout <ExternalLink className="size-3.5" aria-hidden />
              </a>
            </div>
            <p className="mt-1.5 text-[12px] leading-4 text-suave">É o link da própria Shopify: abre o checkout com os itens e os dados que o cliente já preencheu.</p>
          </div>
        )}
      </div>

      <div className="min-w-0 lg:col-span-2">
        <p className="tipo-rotulo mb-2 text-suave">Mensagens</p>
        {c.envios.length === 0 ? (
          <p className="text-[14px] text-suave">Nada foi enviado para este carrinho.</p>
        ) : (
          <ul className="space-y-2">
            {c.envios.map((e) => (
              <li key={e.id} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-[14px]">
                <span className="tipo-dado text-[12px] text-suave">{formatarDataHora(e.enviadoEm ?? e.criadoEm)}</span>
                <span className="inline-flex items-center gap-1 font-medium">
                  {e.canal === 'whatsapp' ? <MessageCircle className="size-3.5 text-whatsapp-700" aria-hidden /> : <Mail className="size-3.5 text-suave" aria-hidden />}
                  {ROTULO_CANAL[e.canal]}
                </span>
                <span className="text-suave">{e.manual ? `à mão${e.por ? `, por ${e.por.split(' ')[0]}` : ''}` : e.rotina ? `rotina “${e.rotina}”` : 'rotina excluída'}</span>
                <Badge tom={ROTULO_ENVIO[e.status].tom}>{ROTULO_ENVIO[e.status].rotulo}</Badge>
                {e.teste && <Badge tom="alerta">teste</Badge>}
                {e.status === 'enviado' ? (
                  <span className="text-[13px] text-suave">
                    {[e.canal === 'email' && e.entregue ? 'entregue' : null, e.canal === 'email' && e.abriu ? 'abriu' : null, e.clicou ? 'clicou no link' : null, e.problema === 'bounce' ? 'e-mail não existe' : null, e.problema === 'spam' ? 'marcou como spam' : null]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                ) : (
                  e.motivo && <span className="min-w-0 text-[13px] text-suave">{e.motivo}</span>
                )}
                {e.status === 'enviado' && e.canal === 'email' && (
                  <Link href={`/carrinhos/emails/${e.id}`} className="w-full text-[12px] font-semibold text-volt-700 hover:text-ink">
                    Ver o e-mail{e.assunto ? ` · “${e.assunto}”` : ''}
                  </Link>
                )}
                {e.status === 'enviado' && e.canal === 'whatsapp' && e.mensagem && (
                  <details className="w-full">
                    <summary className="cursor-pointer text-[12px] font-semibold text-volt-700 hover:text-ink">Ver mensagem</summary>
                    <p className="mt-1 max-w-prose rounded-lg bg-superficie px-3 py-2 text-[13px] leading-5 whitespace-pre-wrap text-ink/80 ring-1 ring-linha">{e.mensagem}</p>
                  </details>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}

/** Lista de carrinhos: uma linha que decide (quem, o quê, quanto, em que pé está) e o resto em "Ver detalhes". */
export function ListaDeCarrinhos({ carrinhos, rotinas, automacao, modeloWhatsapp, whatsappPronto, emailPronto, loja }: Props) {
  const rotinasDeEmail = rotinas.filter((r) => r.canal === 'email').map((r) => ({ id: r.id, nome: r.nome }))
  return (
    <ul className="divide-y divide-linha">
      {carrinhos.map((c) => {
        const acoes = {
          carrinho: { id: c.id, nome: nomeDe(c).split(' ')[0], status: c.status, temWhatsapp: Boolean(c.whatsapp) && !c.whatsappInvalido, email: c.email, conversaAtendimentoId: c.conversaAtendimentoId },
          modeloWhatsapp,
          rotinasDeEmail,
          whatsappPronto,
          emailPronto,
        }
        const agora = c.status === 'aberto' && noCheckoutAgora(c.atividadeEm)
        return (
          <li key={c.id} className="px-4 py-4 lg:px-5">
            <div className="flex flex-wrap items-start gap-x-5 gap-y-3">
              <Miniatura c={c} />
              <div className="min-w-0 flex-1 basis-60">
                <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="text-[15px] font-semibold break-words">{nomeDe(c)}</span>
                  {agora && (
                    <Badge tom="sucesso" ponto>
                      No checkout agora
                    </Badge>
                  )}
                  <span className="inline-flex items-center gap-1.5 text-sutil">
                    {c.whatsapp && !c.whatsappInvalido && <MessageCircle className="size-4 text-whatsapp-700" aria-label="Deixou WhatsApp" />}
                    {c.email && <Mail className="size-4" aria-label="Deixou e-mail" />}
                  </span>
                </p>
                <p className="mt-0.5 text-[14px] leading-5 text-suave">{resumoDosItens(c.itens)}</p>
                <Situacao c={c} rotinas={rotinas} automacao={automacao} />
              </div>

              <div className={cn('shrink-0 text-right', c.status === 'recuperado' && 'text-sucesso')}>
                <p className="tipo-numero text-[19px] leading-6">{brl(c.status === 'recuperado' ? (c.valorRecuperado ?? c.total) : c.total)}</p>
                {c.status !== 'recuperado' && <p className="text-[12px] text-suave">parado {formatarHaQuanto(c.atividadeEm)}</p>}
              </div>

              <div className="flex w-full shrink-0 items-center gap-2 *:grow lg:w-auto lg:*:grow-0">
                <AcoesDoCarrinho {...acoes} modo="principal" />
              </div>
            </div>

            <details className="group mt-2 sm:pl-[76px]">
              <summary className="inline-flex cursor-pointer list-none items-center gap-1 text-[13px] font-semibold text-volt-700 hover:text-ink [&::-webkit-details-marker]:hidden">
                Ver detalhes <ChevronDown className="size-4 transition-transform group-open:rotate-180" aria-hidden />
              </summary>
              <Detalhes c={c} loja={loja} />
              <div className="mt-3">
                <AcoesDoCarrinho {...acoes} modo="secundarias" />
              </div>
            </details>
          </li>
        )
      })}
    </ul>
  )
}
