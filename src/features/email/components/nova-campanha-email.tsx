'use client'

import { CalendarClock, Check, ChevronLeft, ChevronRight, FlaskConical, LoaderCircle, Lock, RefreshCw, Send, ShieldCheck } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useMemo, useState } from 'react'

import { classesControle } from '@/components/form/fields'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { useAvisos } from '@/components/ui/toaster'
import { isoParaLocal, localParaISO } from '@/lib/datas'
import { formatarDataHora, formatarNumero, plural } from '@/lib/format'
import { cn } from '@/lib/utils'

import { agendarCampanhaEmail, contarPublicoEmail, enviarTesteCampanhaEmail, salvarRascunhoCampanhaEmail } from '../actions'
import { conferirProdutosCampanhaEmail } from '../actions-loja'
import { chaveDoFiltro } from '../rotulos'
import { situacaoDosContatos, type LimitesDoResend } from '../cota'
import { htmlComparavel } from '../loja'
import { descreverFiltro, limparFiltro, type FiltroEmail } from '../schema'
import type { ColecaoParaEmail, RascunhoCampanhaEmail, ResultadoContagem, RevisaoCampanha, TemplateParaEscolher } from '../tipos'
import { AVISO_IMAGEM_EMBUTIDA, temImagemEmbutida, temLinkDescadastro } from '../variaveis'
import { ConferenciaDaLoja, contarSituacoes, type ResultadoConferencia } from './conferencia-loja'
import { ContagemPublico } from './contagem-publico'
import { LimitesDaCampanha } from './cota-do-dia'
import { FiltrosPublico } from './filtros-publico'
import { JanelaConfirmacao } from './janela-confirmacao'
import { PreviaEmail } from './previa-email'
import { SeletorDeTemplate } from './seletor-de-template'

type Etapa = 1 | 2 | 3 | 4

const ETAPAS: Array<{ numero: Etapa; titulo: string; descricao: string }> = [
  { numero: 1, titulo: 'Público', descricao: 'Para quem vai' },
  { numero: 2, titulo: 'Layout', descricao: 'Layout e assunto' },
  { numero: 3, titulo: 'Teste', descricao: 'Ver na caixa de entrada' },
  { numero: 4, titulo: 'Revisão', descricao: 'Enviar ou agendar' },
]

const MINUTO = 60_000
const SESSENTA_DIAS = 60 * 24 * 60 * MINUTO

/** Limites do campo de agendamento (horário de Brasília): de daqui a 5 minutos até 60 dias. */
function limitesDoAgendamento(): { minimo: string; maximo: string } {
  const agora = Date.now()
  return {
    minimo: isoParaLocal(new Date(agora + 5 * MINUTO).toISOString()),
    maximo: isoParaLocal(new Date(agora + SESSENTA_DIAS).toISOString()),
  }
}

/** Lê o "datetime-local" sem nunca quebrar a tela (data inválida vira mensagem, não RangeError). */
function lerAgendamento(valor: string): { iso: string | null; erro: string | null } {
  if (!valor) return { iso: null, erro: 'Escolha a data e a hora do envio.' }
  let iso: string | null = null
  try {
    iso = localParaISO(valor)
  } catch {
    iso = null
  }
  const quando = iso ? new Date(iso).getTime() : Number.NaN
  if (!iso || Number.isNaN(quando)) return { iso: null, erro: 'Data e hora inválidas. Escolha de novo no calendário.' }
  const agora = Date.now()
  if (quando < agora + MINUTO) return { iso: null, erro: 'Escolha uma data e hora no futuro.' }
  if (quando > agora + SESSENTA_DIAS) return { iso: null, erro: 'Agende para no máximo 60 dias à frente.' }
  return { iso, erro: null }
}

const SEM_VERSAO =
  'Não deu para conferir a versão salva desta campanha (alguém pode ter salvado enquanto a página abria). Recarregue para continuar de onde ela está.'
const MUDOU_NA_REVISAO =
  'A campanha mudou depois da revisão: outra aba ou outra pessoa salvou. Recarregue para ver o que está salvo agora e revise de novo.'
const GRAVOU_DIFERENTE =
  'O que ficou salvo na campanha (público ou layout) não é o que esta tela mandou. Recarregue para ver o que está salvo e revise de novo.'

function Contador({ atual, maximo }: { atual: number; maximo: number }) {
  return (
    <span className={cn('tipo-dado text-[12px]', atual > maximo ? 'text-perigo' : 'text-sutil')}>
      {atual}/{maximo}
    </span>
  )
}

/**
 * Assistente da campanha de e-mail em 4 etapas: público (contagem ao vivo) → layout e assunto →
 * teste → revisão (enviar agora ou agendar). Cada "Avançar" salva o rascunho em email_campanhas;
 * enviar e agendar são só do administrador (o banco confere de novo).
 */
export function NovaCampanhaEmail({
  rascunho,
  templates,
  colecoes,
  config,
  remetente,
  ehAdmin,
  etapaInicial = 1,
}: {
  rascunho: RascunhoCampanhaEmail | null
  templates: TemplateParaEscolher[]
  colecoes: ColecaoParaEmail[]
  config: { modoTeste: boolean; emailsTeste: string[]; rodapeEmpresa: string | null; responderPara: string | null; limites: LimitesDoResend }
  remetente: string | null
  ehAdmin: boolean
  etapaInicial?: Etapa
}) {
  const router = useRouter()
  const avisar = useAvisos()

  const [id, setId] = useState<string | null>(rascunho?.id ?? null)
  const [etapa, setEtapa] = useState<Etapa>(rascunho ? etapaInicial : 1)
  const [nome, setNome] = useState(rascunho?.nome ?? '')
  const [filtro, setFiltro] = useState<FiltroEmail>(rascunho?.filtro ?? {})
  const [templateId, setTemplateId] = useState<string | null>(rascunho?.template_id ?? null)
  const [assunto, setAssunto] = useState(rascunho?.assunto ?? '')
  const [preview, setPreview] = useState(rascunho?.preview_texto ?? '')
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [errosCampo, setErrosCampo] = useState<{ nome?: string; template?: string; assunto?: string }>({})

  // Teste
  const [para, setPara] = useState(config.emailsTeste[0] ?? '')
  const [testando, setTestando] = useState(false)
  const [resultadoTeste, setResultadoTeste] = useState<{ ok: boolean; mensagem: string } | null>(null)
  const [ultimoTeste, setUltimoTeste] = useState<{ em: string; para: string | null } | null>(
    rascunho?.teste_enviado_em ? { em: rascunho.teste_enviado_em, para: rascunho.teste_enviado_para } : null,
  )

  // Revisão: o conteúdo GRAVADO e a versão dele (o que o admin vê é o que o banco confirma).
  // versaoBase = a versão que esta tela tem: o banco recusa salvar por cima de outra aba/pessoa.
  const [versaoBase, setVersaoBase] = useState<string | null>(rascunho?.versao ?? null)
  const [revisao, setRevisao] = useState<RevisaoCampanha | null>(
    rascunho?.versao
      ? {
          versao: rascunho.versao,
          nome: rascunho.nome,
          html: rascunho.html,
          assunto: rascunho.assunto,
          preview_texto: rascunho.preview_texto,
          filtro: limparFiltro(rascunho.filtro ?? {}),
          template_id: rascunho.template_id,
          publico_descricao: rascunho.publico_descricao,
        }
      : null,
  )
  // Revisão vencida (outra aba salvou, ou o gravado não é o que a tela mandou): só recarregando.
  const [vencida, setVencida] = useState<string | null>(rascunho && !rascunho.versao ? SEM_VERSAO : null)
  // 1ª gravação sem resposta conferível (o rascunho pode já existir): trava a tela e vai para a lista.
  const [criacaoIncerta, setCriacaoIncerta] = useState(false)
  const [erroJanela, setErroJanela] = useState<string | null>(null)
  const [quando, setQuando] = useState<'agora' | 'agendar'>('agora')
  const [agendarPara, setAgendarPara] = useState('')
  const [confirmando, setConfirmando] = useState(false)
  const [enviando, setEnviando] = useState(false)

  // Contagem ao vivo (Server Action com espera de 400 ms entre as mudanças). Só vale a contagem do
  // filtro ATUAL: enquanto conta, ou se falhou, enviar e confirmar ficam travados. Na revisão conta o
  // público GRAVADO (o que o banco devolveu ao salvar). A contagem traz também o modo de teste de agora.
  const filtroLimpo = useMemo(() => limparFiltro(filtro), [filtro])
  const chaveFiltro = chaveDoFiltro(etapa === 4 && revisao ? revisao.filtro : filtroLimpo)
  const [tentativa, setTentativa] = useState(0)
  const chaveContagem = `${chaveFiltro}#${tentativa}`
  const [contagem, setContagem] = useState<{ chave: string; resultado: ResultadoContagem } | null>(null)
  const contagemAtual = contagem?.chave === chaveContagem ? contagem.resultado : null
  const contando = contagemAtual === null
  const contagemOk = contagemAtual?.ok ? contagemAtual : null
  const publicoAtual = contagemOk?.contagem ?? null
  const erroContagem = contagemAtual && !contagemAtual.ok ? contagemAtual.mensagem : null
  // Última contagem que deu certo (mesmo de outro filtro): o quadro segue com ela enquanto conta.
  const ultimoResultado = contagem?.resultado
  const ultimaContagem = ultimoResultado?.ok ? ultimoResultado : null
  const publicoNoQuadro = publicoAtual ?? (contando ? (ultimaContagem?.contagem ?? null) : null)
  // Modo de teste lido na última contagem (o da página só até a 1ª contagem chegar).
  const modoTesteAgora = ultimaContagem?.modoTeste ?? config.modoTeste
  const emailsTesteAgora = ultimaContagem?.emailsTeste ?? config.emailsTeste
  const recontar = () => setTentativa((t) => t + 1)

  useEffect(() => {
    let atual = true
    const espera = setTimeout(() => {
      contarPublicoEmail(JSON.parse(chaveFiltro) as FiltroEmail)
        .catch((): ResultadoContagem => ({ ok: false, mensagem: 'A conexão falhou ao contar o público. Tente de novo.' }))
        .then((resultado) => {
          if (atual) setContagem({ chave: chaveContagem, resultado })
        })
    }, 400)
    return () => {
      atual = false
      clearTimeout(espera)
    }
  }, [chaveFiltro, chaveContagem])

  const template = templates.find((t) => t.id === templateId) ?? null
  // Etapa 2 (escolhendo): o layout carregado no navegador. Etapas 3 e 4: o que ficou GRAVADO.
  const html = template?.html ?? rascunho?.html ?? ''
  const layoutVazio = Boolean(templateId) && !html.trim()
  const semDescadastro = Boolean(templateId) && !layoutVazio && !temLinkDescadastro(html)
  const comImagemEmbutida = Boolean(templateId) && !layoutVazio && temImagemEmbutida(html)
  const htmlRevisado = revisao?.html ?? ''
  const revisadoVazio = !htmlRevisado.trim()
  const revisadoSemDescadastro = !revisadoVazio && !temLinkDescadastro(htmlRevisado)
  const revisadoComImagemEmbutida = !revisadoVazio && temImagemEmbutida(htmlRevisado)
  // Revisão: layout e público do que ficou GRAVADO (não do que está escolhido na tela).
  const templateRevisado = revisao ? (templates.find((t) => t.id === revisao.template_id) ?? null) : null
  // Sem o que a campanha muda sozinha (preços da loja, links, utm_campaign): só acusa mudança de verdade.
  const layoutMudouDepois = Boolean(
    revisao && templateRevisado && templateRevisado.html.trim() && htmlComparavel(templateRevisado.html) !== htmlComparavel(revisao.html ?? ''),
  )
  const titulos = useMemo(() => Object.fromEntries(colecoes.map((c) => [c.id, c.titulo])), [colecoes])
  const descricaoPublico = descreverFiltro(filtroLimpo, titulos)
  const descricaoRevisada = revisao ? revisao.publico_descricao || descreverFiltro(revisao.filtro, titulos) : descricaoPublico
  const nomeLayoutRevisado = revisao
    ? (templateRevisado?.nome ?? (revisao.template_id ? 'Layout não encontrado' : '—'))
    : (template?.nome ?? '—')
  const layoutPronto = Boolean(id && templateId && assunto.trim())

  /** Etapas já liberadas: 2 depois de salvar o público; 3 e 4 com layout e assunto. */
  const liberada = (n: Etapa) => n === 1 || (n === 2 && Boolean(id)) || (n >= 3 && layoutPronto)

  function validar(ate: Etapa): boolean {
    const erros: typeof errosCampo = {}
    if (!nome.trim()) erros.nome = 'Dê um nome para a campanha (só a equipe vê).'
    if (ate >= 2) {
      if (!templateId) erros.template = 'Escolha um layout.'
      if (!assunto.trim()) erros.assunto = 'Escreva o assunto do e-mail.'
    }
    setErrosCampo(erros)
    if (erros.nome) setEtapa(1)
    return Object.keys(erros).length === 0
  }

  /** A 1ª gravação pode ter criado o rascunho sem a tela saber: não grava de novo (criaria outro). */
  function irParaListaAposCriacaoIncerta(mensagem: string) {
    setCriacaoIncerta(true)
    setErro(mensagem)
    avisar(mensagem, 'erro')
    router.push('/email/campanhas?conferir=rascunho')
  }

  async function salvar(): Promise<string | null> {
    if (criacaoIncerta) return null
    setErro(null)
    setSalvando(true)
    try {
      const r = await salvarRascunhoCampanhaEmail({
        id,
        versaoBase: id ? versaoBase : null,
        nome,
        assunto,
        preview_texto: preview,
        template_id: templateId,
        filtro: filtroLimpo,
      })
      if (!r.ok) {
        if (r.criacaoIncerta) {
          irParaListaAposCriacaoIncerta(r.mensagem)
        } else if (r.vencida) {
          setRevisao(null)
          setVencida(r.mensagem)
        } else {
          setErro(r.mensagem)
        }
        return null
      }
      setVersaoBase(r.revisao.versao)
      if (!id) {
        setId(r.id)
        // O endereço passa a ser o do rascunho (recarregar continua de onde parou), sem remontar a tela.
        window.history.replaceState(null, '', `/email/campanhas/${r.id}/editar`)
      }
      if (r.vencida) {
        setRevisao(null)
        setVencida(GRAVOU_DIFERENTE)
        return null
      }
      setRevisao(r.revisao)
      setVencida(null)
      return r.id
    } catch {
      if (!id) {
        // Sem resposta da 1ª gravação: o rascunho pode ter sido criado. Gravar de novo criaria outro.
        irParaListaAposCriacaoIncerta(
          'A conexão falhou ao criar o rascunho. Confira na lista de campanhas antes de criar de novo: ele pode já estar lá.',
        )
      } else {
        setErro('A conexão falhou. Tente de novo — nada foi perdido.')
      }
      return null
    } finally {
      setSalvando(false)
    }
  }

  async function irPara(destino: Etapa) {
    if (vencida || criacaoIncerta) return
    if (destino <= etapa) {
      setEtapa(destino)
      return
    }
    // Para frente: valida e salva o que está na tela antes.
    if (!validar(destino > 2 ? 2 : (etapa as Etapa))) return
    const salvo = await salvar()
    if (!salvo) return
    setEtapa(destino)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  async function enviarTeste() {
    if (!id) return
    setResultadoTeste(null)
    setTestando(true)
    try {
      // Salva antes: o teste usa o layout e o assunto gravados.
      const salvo = await salvar()
      if (!salvo) return
      const r = await enviarTesteCampanhaEmail(salvo, para)
      setResultadoTeste({ ok: r.ok, mensagem: r.mensagem })
      if (r.ok && r.enviadoEm) setUltimoTeste({ em: r.enviadoEm, para: r.para ?? para })
    } catch {
      setResultadoTeste({ ok: false, mensagem: 'A conexão falhou. Tente de novo.' })
    } finally {
      setTestando(false)
    }
  }

  const agendamento = quando === 'agendar' ? lerAgendamento(agendarPara) : { iso: null, erro: null }
  // Limites do Resend: a campanha (Broadcast) não gasta os e-mails do dia; o limite dela é de contatos.
  // Quantas pessoas ela alcança (no teste, só os e-mails de teste) — só aviso, nunca bloqueia.
  const enviosDaCampanha = modoTesteAgora ? emailsTesteAgora.length : (publicoAtual?.elegiveis ?? null)
  const situacaoContatos = situacaoDosContatos(config.limites.contatos, enviosDaCampanha)
  const quandoIso = agendamento.iso
  // Produtos da loja no e-mail: a revisão confere o HTML GRAVADO com a Shopify (a cada versão salva).
  const versaoRevisada = revisao?.versao ?? null
  const temProdutos = Boolean(revisao?.html?.includes('data-cl-produto'))
  const [tentativaConferencia, setTentativaConferencia] = useState(0)
  const [conferencia, setConferencia] = useState<{ versao: string; tentativa: number; resultado: ResultadoConferencia } | null>(null)
  useEffect(() => {
    if (etapa !== 4 || !id || !versaoRevisada || !temProdutos) return
    let atual = true
    conferirProdutosCampanhaEmail(id)
      .catch((): ResultadoConferencia => ({ ok: false, mensagem: 'A conexão falhou ao conferir os produtos.' }))
      .then((resultado) => {
        if (atual) setConferencia({ versao: versaoRevisada, tentativa: tentativaConferencia, resultado })
      })
    return () => {
      atual = false
    }
  }, [etapa, id, versaoRevisada, temProdutos, tentativaConferencia])
  const conferenciaAtual =
    temProdutos && conferencia?.versao === versaoRevisada && conferencia.tentativa === tentativaConferencia ? conferencia.resultado : null
  const situacoesLoja = contarSituacoes(conferenciaAtual)

  const pendencias = [
    !nome.trim() && 'Dê um nome para a campanha (etapa 1).',
    !templateId && 'Escolha o layout (etapa 2).',
    !assunto.trim() && 'Escreva o assunto (etapa 2).',
    revisao &&
      revisadoVazio &&
      'O layout salvo na campanha está vazio. Abra e salve o layout em E-mail › Layouts, volte à etapa 2 e avance de novo.',
    revisao &&
      revisadoComImagemEmbutida &&
      'O layout salvo na campanha tem imagem que não aparece no e-mail (a imagem de exemplo ou uma imagem colada). Troque a imagem em E-mail › Layouts e avance de novo a partir da etapa 2.',
    revisao &&
      revisadoSemDescadastro &&
      'O layout salvo na campanha não tem o link de descadastro ({{link_descadastro}}). Sem ele o envio fica bloqueado — ajuste o layout e avance de novo a partir da etapa 2.',
    agendamento.erro,
    revisao && temProdutos && !conferenciaAtual && 'Conferindo os preços dos produtos na loja…',
    conferenciaAtual &&
      !conferenciaAtual.ok &&
      'Não deu para conferir os preços na loja. Clique em “Conferir de novo” (Produtos da loja, na revisão) — sem conferir, o e-mail pode sair com preço velho.',
    conferenciaAtual?.ok &&
      conferenciaAtual.quebrados > 0 &&
      'Há preço de produto editado à mão no layout: não dá para conferir. Insira o produto de novo pelo bloco da loja e avance de novo a partir da etapa 2.',
    situacoesLoja.preco_mudou > 0 &&
      `O preço de ${plural(situacoesLoja.preco_mudou, 'produto', 'produtos')} mudou na loja. Clique em “Atualizar preços” (Produtos da loja, na revisão).`,
    situacoesLoja.link_mudou > 0 &&
      `${situacoesLoja.link_mudou === 1 ? 'O link de 1 produto mudou' : `Os links de ${situacoesLoja.link_mudou} produtos mudaram`} na loja (o endereço antigo não abre). Insira o produto de novo no layout e avance de novo a partir da etapa 2.`,
    situacoesLoja.fora_da_loja > 0 &&
      `${plural(situacoesLoja.fora_da_loja, 'produto do e-mail não está', 'produtos do e-mail não estão')} mais à venda na loja (o link não abre). Troque no layout e avance de novo a partir da etapa 2.`,
    modoTesteAgora &&
      emailsTesteAgora.length === 0 &&
      'Modo de teste ligado e nenhum e-mail de teste cadastrado: nada sairia. Cadastre em Configurações › E-mail.',
    !modoTesteAgora && publicoAtual?.elegiveis === 0 && 'Ninguém deste público pode receber. Mude os filtros (etapa 1).',
  ].filter((p): p is string => Boolean(p))

  /** Enviar/Agendar só com a revisão em dia e a contagem do filtro atual (nunca "0 clientes" por falha). */
  const podeConfirmar = ehAdmin && !vencida && pendencias.length === 0 && Boolean(revisao) && Boolean(publicoAtual)

  function abrirConfirmacao() {
    if (!validar(2) || !podeConfirmar) return
    setErroJanela(null)
    // Conta de novo ao abrir: a janela mostra o público e o modo de teste de AGORA, não os de quando a
    // página abriu (e o envio só libera quando essa contagem chegar).
    recontar()
    setConfirmando(true)
  }

  function fecharConfirmacao() {
    setConfirmando(false)
    setErroJanela(null)
  }

  /** Recarrega a página com o rascunho do banco (depois que outra aba ou pessoa mudou a campanha). */
  function recarregarCampanha() {
    if (id) window.history.replaceState(null, '', `/email/campanhas/${id}/editar?etapa=${etapa}`)
    window.location.reload()
  }

  async function confirmarEnvio() {
    if (!id || !revisao || !contagemOk) return
    // O modo de teste que a janela mostrou: o banco recusa se mudou desde a contagem.
    const modoMostrado = contagemOk.modoTeste
    setErroJanela(null)
    setEnviando(true)
    try {
      const r = await agendarCampanhaEmail(id, revisao.versao, modoMostrado, quandoIso)
      if (!r.ok) {
        if (r.revisar) {
          // O aviso da revisão explica e oferece recarregar o que está salvo.
          setConfirmando(false)
          setRevisao(null)
          setVencida(MUDOU_NA_REVISAO)
        } else if (r.recusada) {
          // Qualquer recusa do banco: a janela continua aberta com a mensagem dele e conta de novo
          // (passa a mostrar o público e o modo de teste de agora).
          setErroJanela(r.mensagem)
          recontar()
        } else {
          setConfirmando(false)
          setErro(r.mensagem)
        }
        return
      }
      avisar(r.mensagem)
      router.push(`/email/campanhas/${id}`)
    } catch {
      setErro('A conexão falhou. Confira na lista de campanhas se ela foi confirmada antes de tentar de novo.')
      setConfirmando(false)
    } finally {
      setEnviando(false)
    }
  }

  const destinatarios = publicoAtual?.elegiveis ?? null
  const limites = limitesDoAgendamento()
  const rotuloContagem = contando ? 'contando…' : erroContagem ? 'sem contagem' : `${formatarNumero(destinatarios ?? 0)}`

  return (
    <div className="space-y-5 lg:space-y-6">
      {/* Etapas */}
      <nav aria-label="Etapas da campanha">
        <ol className="grid grid-cols-4 gap-1 rounded-xl bg-ink/[0.06] p-1">
          {ETAPAS.map((e) => {
            const atual = e.numero === etapa
            const feita = e.numero < etapa
            return (
              <li key={e.numero}>
                <button
                  type="button"
                  disabled={salvando || Boolean(vencida) || criacaoIncerta || (!liberada(e.numero) && e.numero !== etapa + 1)}
                  aria-current={atual ? 'step' : undefined}
                  onClick={() => irPara(e.numero)}
                  className={cn(
                    'flex w-full items-center justify-center gap-2 rounded-lg px-2 py-2 text-[13px] font-semibold transition-colors disabled:opacity-50',
                    atual ? 'bg-superficie text-ink shadow-sm' : 'text-suave hover:text-ink',
                  )}
                >
                  <span
                    className={cn(
                      'tipo-dado grid size-5 shrink-0 place-items-center rounded-full text-[11px]',
                      feita ? 'bg-volt text-ink' : atual ? 'bg-ink text-white' : 'bg-ink/10 text-suave',
                    )}
                  >
                    {feita ? <Check className="size-3" aria-label="Concluída" /> : e.numero}
                  </span>
                  <span className="max-sm:sr-only">{e.titulo}</span>
                </button>
              </li>
            )
          })}
        </ol>
      </nav>

      {erro && <Alert tom="erro">{erro}</Alert>}
      {vencida && (
        <Alert tom="erro" titulo="A revisão não vale mais">
          <p>{vencida}</p>
          <p className="mt-1">O que você mudou nesta aba e não foi salvo se perde ao recarregar.</p>
          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
            <Button tamanho="sm" onClick={recarregarCampanha}>
              <RefreshCw /> Recarregar a campanha
            </Button>
            {/* Se recarregar não resolver (a versão continua sem dar para conferir), há saída. */}
            {id && (
              <Link href={`/email/campanhas/${id}`} className="text-[13px] font-semibold underline underline-offset-2">
                Abrir a página da campanha
              </Link>
            )}
            <Link href="/email/campanhas" className="text-[13px] font-semibold underline underline-offset-2">
              Ir para a lista de campanhas
            </Link>
          </div>
        </Alert>
      )}

      {/* 1 · Público */}
      {etapa === 1 && (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px] lg:gap-6">
          <Card className="min-w-0">
            <CardHeader titulo="Para quem enviar" descricao="Sem filtro, vai para todos os clientes que podem receber e-mail." />
            <CardContent className="space-y-5">
              <div>
                <label htmlFor="nome-campanha" className="mb-1.5 block text-[13px] font-semibold text-ink">
                  Nome da campanha
                </label>
                <input
                  id="nome-campanha"
                  value={nome}
                  onChange={(e) => setNome(e.target.value)}
                  maxLength={120}
                  placeholder="Ex.: Lançamento das Sours de dezembro"
                  aria-invalid={errosCampo.nome ? true : undefined}
                  className={cn(classesControle, 'h-11')}
                />
                {errosCampo.nome ? (
                  <p className="mt-1.5 text-[13px] font-medium text-perigo">{errosCampo.nome}</p>
                ) : (
                  <p className="mt-1.5 text-[13px] text-suave">Só a equipe vê. O cliente vê o assunto.</p>
                )}
              </div>
              <FiltrosPublico valor={filtro} aoMudar={setFiltro} colecoes={colecoes} prefixo="campanha" />
            </CardContent>
          </Card>
          <aside className="space-y-3 lg:sticky lg:top-8 lg:self-start">
            <ContagemPublico
              contagem={publicoNoQuadro}
              contando={contando}
              erro={erroContagem}
              aoRecontar={recontar}
              modoTeste={modoTesteAgora}
              emailsTeste={emailsTesteAgora}
            />
            <p className="text-[13px] text-suave">{descricaoPublico}</p>
            <LimitesDaCampanha limites={config.limites} situacao={situacaoContatos} modoTeste={modoTesteAgora} />
          </aside>
        </div>
      )}

      {/* 2 · Layout */}
      {etapa === 2 && (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,420px)] lg:gap-6">
          <div className="min-w-0 space-y-5 lg:space-y-6">
            <Card>
              <CardHeader
                titulo="Layout"
                descricao={
                  <>
                    O HTML do layout é copiado para a campanha. Para mudar o desenho, edite em{' '}
                    <Link href="/email/templates" className="font-semibold text-volt-700 hover:text-ink">
                      Layouts
                    </Link>
                    .
                  </>
                }
              />
              <CardContent className="space-y-3">
                {templates.length === 0 ? (
                  <Alert tom="alerta" titulo="Nenhum layout ainda">
                    Crie o primeiro layout em{' '}
                    <Link href="/email/templates" className="font-semibold underline underline-offset-2">
                      E-mail › Layouts
                    </Link>{' '}
                    e volte aqui — o rascunho fica salvo.
                  </Alert>
                ) : (
                  <SeletorDeTemplate
                    templates={templates}
                    valor={templateId}
                    aoEscolher={(novo: string) => {
                      setTemplateId(novo)
                      setErrosCampo((e) => ({ ...e, template: undefined }))
                      const t = templates.find((x) => x.id === novo)
                      if (t?.assunto && !assunto.trim()) setAssunto(t.assunto)
                    }}
                  />
                )}
                {errosCampo.template && <p className="text-[13px] font-medium text-perigo">{errosCampo.template}</p>}
                {layoutVazio && (
                  <Alert tom="alerta" titulo="Layout ainda vazio">
                    Este layout ainda não foi salvo no editor. Abra em E-mail › Layouts, salve e volte — o rascunho fica guardado.
                  </Alert>
                )}
                {comImagemEmbutida && (
                  <Alert tom="erro" titulo="Imagem que não aparece no e-mail">
                    {AVISO_IMAGEM_EMBUTIDA} Depois volte aqui e avance de novo: a campanha guarda uma cópia do layout.
                  </Alert>
                )}
                {semDescadastro && (
                  <Alert tom="erro" titulo="Falta o link de descadastro">
                    Este layout não tem {'{{link_descadastro}}'}. O banco bloqueia o envio sem ele — edite o layout e acrescente o link
                    “Não quero mais receber”.
                  </Alert>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader titulo="Assunto e texto de prévia" descricao="O que o cliente vê na caixa de entrada antes de abrir." />
              <CardContent className="space-y-4">
                <div>
                  <div className="mb-1.5 flex items-baseline justify-between gap-2">
                    <label htmlFor="assunto" className="text-[13px] font-semibold">
                      Assunto
                    </label>
                    <Contador atual={assunto.length} maximo={200} />
                  </div>
                  <input
                    id="assunto"
                    value={assunto}
                    onChange={(e) => {
                      setAssunto(e.target.value)
                      setErrosCampo((x) => ({ ...x, assunto: undefined }))
                    }}
                    maxLength={200}
                    placeholder="Ex.: Chegaram as Sours que você pediu 🍋"
                    aria-invalid={errosCampo.assunto ? true : undefined}
                    className={cn(classesControle, 'h-11')}
                  />
                  {errosCampo.assunto ? (
                    <p className="mt-1.5 text-[13px] font-medium text-perigo">{errosCampo.assunto}</p>
                  ) : (
                    <p className="mt-1.5 text-[13px] text-suave">Curto e direto: até uns 50 caracteres aparecem inteiros no celular.</p>
                  )}
                </div>
                <div>
                  <div className="mb-1.5 flex items-baseline justify-between gap-2">
                    <label htmlFor="preview-texto" className="text-[13px] font-semibold">
                      Texto de prévia <span className="font-normal text-suave">(opcional)</span>
                    </label>
                    <Contador atual={preview.length} maximo={200} />
                  </div>
                  <input
                    id="preview-texto"
                    value={preview}
                    onChange={(e) => setPreview(e.target.value)}
                    maxLength={200}
                    placeholder="Ex.: Só até domingo, com frete fixo para o Grupo VIP"
                    className={cn(classesControle, 'h-11')}
                  />
                  <p className="mt-1.5 text-[13px] text-suave">Aparece depois do assunto, na lista de e-mails.</p>
                </div>
              </CardContent>
            </Card>
          </div>

          <aside className="min-w-0 space-y-2 lg:sticky lg:top-8 lg:self-start">
            <p className="tipo-rotulo text-suave">Prévia</p>
            {html ? (
              <PreviaEmail html={html} rodapeEmpresa={config.rodapeEmpresa} primeiroNome="Maria" alturaMinima={520} />
            ) : (
              <p className="rounded-xl bg-papel px-4 py-10 text-center text-[13px] text-suave">Escolha um layout para ver a prévia.</p>
            )}
          </aside>
        </div>
      )}

      {/* 3 · Teste */}
      {etapa === 3 && (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,420px)] lg:gap-6">
          <Card className="min-w-0 self-start">
            <CardHeader
              titulo="Mandar um teste"
              descricao="Chega como o cliente vai receber. No lugar do primeiro nome vai o do cliente dono desse e-mail (ou “amigo”, se não for cliente). Não conta na campanha."
            />
            <CardContent className="space-y-4">
              <div>
                <label htmlFor="email-teste" className="mb-1.5 block text-[13px] font-semibold">
                  E-mail para o teste
                </label>
                {!ehAdmin && config.emailsTeste.length === 0 ? (
                  <p className="text-[13px] text-suave">
                    Nenhum e-mail de teste cadastrado. Peça a um administrador para cadastrar em Configurações › E-mail — só administradores
                    mandam teste para outros endereços.
                  </p>
                ) : (
                  <>
                    <div className="flex flex-wrap gap-2">
                      {ehAdmin ? (
                        <input
                          id="email-teste"
                          type="email"
                          inputMode="email"
                          autoComplete="email"
                          value={para}
                          onChange={(e) => setPara(e.target.value)}
                          placeholder="voce@exemplo.com"
                          className={cn(classesControle, 'h-11 min-w-0 flex-1 basis-60')}
                        />
                      ) : (
                        <select
                          id="email-teste"
                          value={para}
                          onChange={(e) => setPara(e.target.value)}
                          className={cn(classesControle, 'h-11 min-w-0 flex-1 basis-60')}
                        >
                          {config.emailsTeste.map((e) => (
                            <option key={e} value={e}>
                              {e}
                            </option>
                          ))}
                        </select>
                      )}
                      <Button onClick={enviarTeste} carregando={testando} disabled={!para.trim() || salvando || Boolean(vencida)}>
                        <FlaskConical /> Enviar teste
                      </Button>
                    </div>
                    {ehAdmin && config.emailsTeste.length > 1 && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {config.emailsTeste.map((e) => (
                          <button
                            key={e}
                            type="button"
                            onClick={() => setPara(e)}
                            className={cn(
                              'h-7 rounded-full border px-2.5 text-[12px] font-medium',
                              para === e ? 'border-ink bg-ink text-white' : 'border-linha text-suave hover:text-ink',
                            )}
                          >
                            {e}
                          </button>
                        ))}
                      </div>
                    )}
                    {!ehAdmin && (
                      <p className="mt-1.5 text-[13px] text-suave">Só administradores mandam teste para outros endereços.</p>
                    )}
                  </>
                )}
              </div>
              {resultadoTeste && <Alert tom={resultadoTeste.ok ? 'sucesso' : 'erro'}>{resultadoTeste.mensagem}</Alert>}
              <p className="rounded-xl bg-papel px-3.5 py-2.5 text-[13px] text-suave">
                {ultimoTeste
                  ? `Último teste: ${formatarDataHora(ultimoTeste.em)}${ultimoTeste.para ? ` para ${ultimoTeste.para}` : ''}.`
                  : 'Nenhum teste enviado ainda. Recomendado: confira no celular antes de enviar.'}
              </p>
            </CardContent>
          </Card>
          <aside className="min-w-0 space-y-2 lg:sticky lg:top-8 lg:self-start">
            <p className="tipo-rotulo text-suave">Prévia (o que o teste manda)</p>
            <PreviaEmail html={htmlRevisado || html} rodapeEmpresa={config.rodapeEmpresa} primeiroNome="Maria" alturaMinima={520} />
          </aside>
        </div>
      )}

      {/* 4 · Revisão */}
      {etapa === 4 && (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,420px)] lg:gap-6">
          <div className="min-w-0 space-y-5 lg:space-y-6">
            <Card>
              <CardHeader titulo="Revisão" descricao="Confira tudo antes de enviar: é exatamente o que está salvo na campanha." />
              <CardContent className="space-y-4">
                {!revisao && !vencida && (
                  <Alert tom="alerta" titulo="Revisão desatualizada">
                    Volte à etapa 3 e clique em “Revisar” para salvar e revisar o que está na campanha.
                  </Alert>
                )}
                {layoutMudouDepois && (
                  <Alert tom="info" titulo="O layout mudou depois que o rascunho foi salvo">
                    A prévia e o envio usam a cópia salva na campanha. Para usar a versão nova do layout, volte à etapa 2 e avance de novo.
                  </Alert>
                )}
                <dl className="grid gap-3 rounded-xl bg-papel p-4 text-[14px] sm:grid-cols-2">
                  <div className="sm:col-span-2">
                    <dt className="tipo-rotulo text-suave">Público</dt>
                    <dd className="mt-0.5 font-semibold">{descricaoRevisada}</dd>
                    <dd className={cn('text-[13px]', erroContagem ? 'text-perigo' : 'text-suave')}>
                      {publicoAtual
                        ? plural(publicoAtual.elegiveis, 'cliente pode receber', 'clientes podem receber')
                        : erroContagem
                          ? erroContagem
                          : 'Contando…'}
                      {publicoAtual && publicoAtual.total > publicoAtual.elegiveis
                        ? ` · ${formatarNumero(publicoAtual.total - publicoAtual.elegiveis)} bloqueados`
                        : ''}
                      {erroContagem && (
                        <>
                          {' '}
                          <button type="button" onClick={recontar} className="font-semibold text-ink underline underline-offset-2">
                            Contar de novo
                          </button>
                        </>
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt className="tipo-rotulo text-suave">Layout</dt>
                    <dd className="mt-0.5 font-semibold">{nomeLayoutRevisado}</dd>
                    {revisao && (
                      <dd className={cn('text-[13px]', revisadoSemDescadastro || revisadoVazio || revisadoComImagemEmbutida ? 'text-perigo' : 'text-suave')}>
                        {revisadoVazio
                          ? 'Layout vazio'
                          : revisadoSemDescadastro
                            ? 'Sem link de descadastro'
                            : revisadoComImagemEmbutida
                              ? 'Com imagem que não aparece no e-mail'
                              : 'Com link de descadastro'}
                      </dd>
                    )}
                  </div>
                  <div>
                    <dt className="tipo-rotulo text-suave">Remetente</dt>
                    <dd className="mt-0.5 font-semibold break-all">{remetente ?? 'Definido no servidor (EMAIL_REMETENTE)'}</dd>
                    {config.responderPara && <dd className="text-[13px] break-all text-suave">Respostas para {config.responderPara}</dd>}
                  </div>
                  <div className="sm:col-span-2">
                    <dt className="tipo-rotulo text-suave">Assunto</dt>
                    <dd className="mt-0.5 font-semibold break-words">{(revisao ? revisao.assunto : assunto) || '—'}</dd>
                    {(revisao ? revisao.preview_texto : preview) && (
                      <dd className="text-[13px] break-words text-suave">{revisao ? revisao.preview_texto : preview}</dd>
                    )}
                  </div>
                  <div className="sm:col-span-2">
                    <dt className="tipo-rotulo text-suave">Teste</dt>
                    <dd className="mt-0.5 text-[13px] text-suave">
                      {ultimoTeste
                        ? `Enviado ${formatarDataHora(ultimoTeste.em)}${ultimoTeste.para ? ` para ${ultimoTeste.para}` : ''}.`
                        : 'Nenhum teste enviado (etapa 3).'}
                    </dd>
                  </div>
                </dl>

                <fieldset className="space-y-2" disabled={!ehAdmin}>
                  <legend className="mb-1.5 text-[13px] font-semibold">Quando enviar</legend>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {(
                      [
                        { valor: 'agora', titulo: 'Enviar agora', descricao: 'Sai na próxima rodada do envio automático (a cada 5 minutos).', icone: Send },
                        { valor: 'agendar', titulo: 'Agendar', descricao: 'Escolha o dia e a hora (horário de Brasília).', icone: CalendarClock },
                      ] as const
                    ).map((o) => (
                      <label
                        key={o.valor}
                        className={cn(
                          'flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition-colors',
                          quando === o.valor ? 'border-ink bg-ink/[0.03]' : 'border-linha hover:border-ink/40',
                        )}
                      >
                        <input
                          type="radio"
                          name="quando"
                          value={o.valor}
                          checked={quando === o.valor}
                          onChange={() => setQuando(o.valor)}
                          className="mt-1 size-4 accent-[#0a0e14]"
                        />
                        <span>
                          <span className="flex items-center gap-1.5 text-sm font-semibold">
                            <o.icone className="size-4" aria-hidden /> {o.titulo}
                          </span>
                          <span className="block text-[13px] text-suave">{o.descricao}</span>
                        </span>
                      </label>
                    ))}
                  </div>
                  {quando === 'agendar' && (
                    <div>
                      <input
                        type="datetime-local"
                        aria-label="Data e hora do envio"
                        value={agendarPara}
                        min={limites.minimo}
                        max={limites.maximo}
                        aria-invalid={agendarPara && agendamento.erro ? true : undefined}
                        onChange={(e) => setAgendarPara(e.target.value)}
                        className={cn(classesControle, 'h-11 sm:max-w-xs')}
                      />
                      {agendarPara && agendamento.erro ? (
                        <p className="mt-1.5 text-[13px] font-medium text-perigo">{agendamento.erro}</p>
                      ) : (
                        <p className="mt-1.5 text-[13px] text-suave">No máximo 60 dias à frente. Dá para cancelar até a hora marcada.</p>
                      )}
                    </div>
                  )}
                </fieldset>

                {temProdutos && (
                  <ConferenciaDaLoja
                    conferencia={conferenciaAtual}
                    aoAtualizar={() => void salvar()}
                    aoConferir={() => setTentativaConferencia((t) => t + 1)}
                    atualizando={salvando}
                    agendada={quando === 'agendar'}
                  />
                )}

                <LimitesDaCampanha limites={config.limites} situacao={situacaoContatos} modoTeste={modoTesteAgora} />

                <div>
                  <p className="mb-2 flex items-center gap-1.5 text-[13px] font-semibold">
                    <ShieldCheck className="size-4 text-sucesso" aria-hidden /> Quem não recebe, nunca
                  </p>
                  <ul className="space-y-1 text-[13px] text-suave">
                    <li>• Quem descadastrou, recusou na Shopify, marcou spam ou tem e-mail que não existe fica de fora.</li>
                    <li>• O mesmo e-mail em dois cadastros recebe uma vez só.</li>
                    <li>• Todo e-mail sai com o link “Não quero mais receber”.</li>
                  </ul>
                </div>
              </CardContent>
            </Card>
          </div>

          <aside className="min-w-0 space-y-2 lg:sticky lg:top-8 lg:self-start">
            <p className="tipo-rotulo text-suave">Prévia (o que está salvo na campanha)</p>
            {revisao && htmlRevisado ? (
              <PreviaEmail html={htmlRevisado} rodapeEmpresa={config.rodapeEmpresa} primeiroNome="Maria" alturaMinima={520} />
            ) : (
              <p className="rounded-xl bg-papel px-4 py-10 text-center text-[13px] text-suave">
                {revisao ? 'O layout salvo na campanha está vazio.' : 'Recarregue a campanha para ver a prévia do que está salvo.'}
              </p>
            )}
          </aside>
        </div>
      )}

      {/* Barra de ações */}
      <div className="space-y-3 rounded-cartao border border-linha bg-superficie p-4 shadow-cartao lg:p-5">
        {etapa === 4 && !vencida && pendencias.length > 0 && (
          <Alert tom="alerta" titulo="Antes de enviar">
            <ul className="mt-0.5 space-y-0.5">
              {pendencias.map((p) => (
                <li key={p}>• {p}</li>
              ))}
            </ul>
          </Alert>
        )}
        {etapa === 4 && !ehAdmin && (
          <p id="motivo-enviar-campanha" className="flex items-center gap-2 text-[13px] text-suave">
            <Lock className="size-4 shrink-0 text-sutil" aria-hidden />
            Só administradores enviam ou agendam campanhas. O rascunho fica salvo para um administrador revisar e enviar.
          </p>
        )}
        <div className="flex flex-wrap items-center justify-between gap-3 *:grow sm:*:grow-0">
          {vencida ? (
            // Revisão vencida: nem Voltar nem Avançar (salvariam por cima ou revisariam o que não está salvo).
            <>
              <p className="text-[13px] text-perigo">A revisão não vale mais: recarregue a campanha para continuar.</p>
              <Button variante="primario" tamanho="lg" onClick={recarregarCampanha}>
                <RefreshCw /> Recarregar a campanha
              </Button>
            </>
          ) : (
            <>
              {etapa > 1 ? (
                <Button onClick={() => setEtapa((etapa - 1) as Etapa)} disabled={salvando || enviando}>
                  <ChevronLeft /> Voltar
                </Button>
              ) : (
                <span className="max-sm:hidden" />
              )}
              {etapa < 4 ? (
                <Button
                  variante="primario"
                  tamanho="lg"
                  carregando={salvando}
                  disabled={criacaoIncerta}
                  onClick={() => irPara((etapa + 1) as Etapa)}
                >
                  {etapa === 3 ? 'Revisar' : 'Salvar e avançar'} <ChevronRight />
                </Button>
              ) : (
                <Button
                  variante="primario"
                  tamanho="lg"
                  carregando={salvando}
                  disabled={!podeConfirmar}
                  aria-describedby={!ehAdmin ? 'motivo-enviar-campanha' : undefined}
                  onClick={abrirConfirmacao}
                >
                  {quando === 'agendar' ? <CalendarClock /> : <Send />}
                  {quando === 'agendar' ? 'Agendar campanha' : 'Enviar agora'} · {rotuloContagem}
                </Button>
              )}
            </>
          )}
        </div>
        {etapa === 4 && ehAdmin && !vencida && (contando || erroContagem) && (
          <p className={cn('flex items-center justify-end gap-1.5 text-[13px]', erroContagem ? 'text-perigo' : 'text-suave')}>
            {contando ? (
              <>
                <LoaderCircle className="size-3.5 animate-spin" aria-hidden /> Contando o público… o envio libera quando a contagem chegar.
              </>
            ) : (
              <>
                {erroContagem} Sem a contagem o envio fica travado.{' '}
                <button type="button" onClick={recontar} className="font-semibold text-ink underline underline-offset-2">
                  Contar de novo
                </button>
              </>
            )}
          </p>
        )}
      </div>

      <JanelaConfirmacao
        aberta={confirmando}
        aoFechar={fecharConfirmacao}
        titulo={quando === 'agendar' ? 'Agendar a campanha?' : 'Enviar a campanha agora?'}
        descricao={revisao?.nome || '—'}
        rotuloConfirmar={
          <>
            {quando === 'agendar' ? <CalendarClock /> : <Send />}
            {quando === 'agendar' ? 'Agendar' : 'Enviar'}
          </>
        }
        aoConfirmar={confirmarEnvio}
        carregando={enviando}
        desabilitarConfirmar={!podeConfirmar}
      >
        {erroJanela && <Alert tom="erro">{erroJanela}</Alert>}
        {contagemOk && destinatarios !== null ? (
          <p>
            {contagemOk.modoTeste ? 'O público tem ' : 'Vai para '}
            <strong>{plural(destinatarios, 'cliente', 'clientes')}</strong>
            {contagemOk.modoTeste ? ' que podem receber' : ''}
            {quandoIso ? ` em ${formatarDataHora(quandoIso)}` : ', na próxima rodada do envio'}.
            {!contagemOk.modoTeste && ' Depois que começar a sair, não dá para desfazer.'}
          </p>
        ) : contando ? (
          <p className="flex items-center gap-2 text-suave">
            <LoaderCircle className="size-4 animate-spin" aria-hidden /> Contando o público do filtro atual…
          </p>
        ) : (
          <Alert tom="erro">{erroContagem ?? 'Não foi possível contar o público.'} Feche e conte de novo antes de enviar.</Alert>
        )}
        {contagemOk?.modoTeste && (
          <Alert tom="alerta" titulo="Modo de teste ligado">
            Sai de fato só para {contagemOk.emailsTeste.length ? contagemOk.emailsTeste.join(', ') : 'os e-mails de teste'} — os clientes reais
            não recebem.
          </Alert>
        )}
        {contagemOk && pendencias.length > 0 && (
          <Alert tom="alerta" titulo="Antes de enviar">
            <ul className="mt-0.5 space-y-0.5">
              {pendencias.map((p) => (
                <li key={p}>• {p}</li>
              ))}
            </ul>
          </Alert>
        )}
        <p className="text-[13px] text-suave">Assunto: {revisao?.assunto || '—'}</p>
      </JanelaConfirmacao>
    </div>
  )
}
