'use client'

import {
  ArrowLeft,
  ArrowRight,
  Check,
  CircleAlert,
  LoaderCircle,
  Lock,
  Mail,
  MapPin,
  MessageCircle,
  PackageOpen,
  Pencil,
  Phone,
  RotateCw,
  ShieldCheck,
  Truck,
  User,
} from 'lucide-react'
import { useEffect, useRef, useState, useTransition, type FormEvent, type ReactNode } from 'react'
import { flushSync } from 'react-dom'

import Link from 'next/link'

import { buscarCep, mascararCep } from '@/lib/cep'
import { formatarData, formatarMoeda } from '@/lib/format'
import { cn } from '@/lib/utils'
import { linkWhatsapp, mascararWhatsapp, normalizarWhatsapp, whatsappValido } from '@/lib/whatsapp'

import {
  confirmarCodigoWhatsapp,
  confirmarPedidoPreVenda,
  consultarFreteLink,
  identificarCliente,
  reenviarCodigo,
  sairDoAparelho,
  type CadastroDoCliente,
} from './actions'
import {
  CLIENTE_VAZIO,
  emailValido,
  esquecerCliente,
  esquecerPedido,
  lembrarCliente,
  lembrarPedido,
  useArmazenado,
  type DadosCliente,
  type PedidoFeito,
} from './armazenamento'
import { CLASSE_CAMPO, CLASSE_RESPOSTA, classeBotaoGrande } from './estilos'
import { CaixaIlustracao, ConteudoDaCaixa } from './caixa'
import { gruposDaCaixa, type CaixaPublica, type GrupoDaCaixa } from './caixa-dados'
import { TelaCaixa } from './final-caixa'
import { AberturaPreVenda, PerfilDaLoja } from './abertura'
import { AvisoPrivacidade } from './aviso-privacidade'
import { CartaoCervejaLink, textosDaEscolha } from './cartao-cerveja'
import { EditorDaCaixa, type CaixaAlterada } from './editar-caixa'
import type { PreVendaPublica } from './queries'

type Etapa = 'inicio' | 'cervejas' | 'whatsapp' | 'codigo' | 'caixa' | 'conferir' | 'nome' | 'sobrenome' | 'email' | 'cep' | 'numero' | 'revisao' | 'editar' | 'pago'
type Item = PreVendaPublica['itens'][number]
type ConsultaCep = { cep: string; buscando: boolean; naoEncontrado: boolean; vip: boolean | null }

/** Etapas que entram no histórico do navegador (#passo-nome...): o "voltar" do Android e o gesto do iPhone voltam uma pergunta. */
const NO_HISTORICO: Etapa[] = ['cervejas', 'whatsapp', 'codigo', 'caixa', 'conferir', 'nome', 'sobrenome', 'email', 'cep', 'numero', 'revisao', 'editar']

/** Etapas que contam na barra de progresso. */
const PROGRESSO: Etapa[] = ['cervejas', 'whatsapp', 'nome', 'sobrenome', 'email', 'cep', 'numero', 'revisao']
const TOTAL_PERGUNTAS = 6
const UFS = 'AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO'.split(' ')
const BUSCA_CEP_CORREIOS = 'https://buscacepinter.correios.com.br/app/endereco/index.php'

const maximoDo = (i: Item) => Math.min(i.limite_por_cliente ?? Infinity, i.restante ?? Infinity, 99)

const avisosDo = (i: Item) =>
  [i.restante !== null && i.restante <= 30 ? `restam ${i.restante}` : null, i.limite_por_cliente ? `máx. ${i.limite_por_cliente} por pessoa` : null]
    .filter(Boolean)
    .join(' · ')

const linhasDoEndereco = (c: DadosCliente) => [
  `${c.logradouro}${c.numero ? `, ${c.numero}` : ''}${c.complemento ? ` — ${c.complemento}` : ''}`,
  `${c.bairro} · ${c.cidade}/${c.uf} · CEP ${c.cep}`,
]

const temLetras = (v: string) => /[a-zA-ZÀ-ÿ]{2,}/.test(v)

/** Tem tudo para entregar? (O e-mail é conferido à parte: cadastros antigos não têm.) */
const dadosCompletos = (c: DadosCliente) =>
  temLetras(c.nome) &&
  temLetras(c.sobrenome) &&
  c.cep.replace(/\D/g, '').length === 8 &&
  [c.logradouro, c.numero, c.bairro, c.cidade, c.uf].every((v) => v.trim())

/**
 * Cadastro do CRM → campos do link. O CRM guarda o nome inteiro: a 1ª palavra vira o nome e o
 * resto o sobrenome — a não ser que o aparelho lembre o mesmo nome (aí vale a separação que o
 * próprio cliente digitou, ex.: "Ana Paula" + "Silva"). O endereço vem em bloco: o do CRM ou,
 * se o CRM não tiver, o que este aparelho lembra da mesma pessoa.
 */
function dadosDoCadastro(cadastro: CadastroDoCliente, atual: DadosCliente, mesmaPessoa: boolean): DadosCliente {
  const nomeDoCrm = cadastro.nome.trim().replace(/\s+/g, ' ')
  const nomeDoAparelho = `${atual.nome} ${atual.sobrenome}`.trim().replace(/\s+/g, ' ')
  const [primeiro = '', ...resto] = nomeDoCrm.split(' ')
  const nome =
    mesmaPessoa && nomeDoAparelho.toLocaleLowerCase('pt-BR') === nomeDoCrm.toLocaleLowerCase('pt-BR')
      ? { nome: atual.nome, sobrenome: atual.sobrenome }
      : { nome: primeiro, sobrenome: resto.join(' ') }
  const endereco = cadastro.logradouro.trim()
    ? {
        cep: mascararCep(cadastro.cep),
        logradouro: cadastro.logradouro,
        numero: cadastro.numero,
        complemento: cadastro.complemento,
        bairro: cadastro.bairro,
        cidade: cadastro.cidade,
        uf: cadastro.uf.toUpperCase(),
      }
    : mesmaPessoa
      ? { cep: atual.cep, logradouro: atual.logradouro, numero: atual.numero, complemento: atual.complemento, bairro: atual.bairro, cidade: atual.cidade, uf: atual.uf }
      : { cep: '', logradouro: '', numero: '', complemento: '', bairro: '', cidade: '', uf: '' }
  return { ...nome, ...endereco, whatsapp: atual.whatsapp, email: cadastro.email.trim() || (mesmaPessoa ? atual.email : '') }
}

/**
 * Link público da pré-venda, no estilo Typeform (mobile first):
 * boas-vindas → cervejas → WhatsApp → código no WhatsApp → (Caixa VIP aberta? mostra a caixa) →
 * nome → sobrenome → e-mail → CEP (endereço automático + frete) → número/complemento → revisão → Caixa VIP.
 * O WhatsApp identifica o cliente, mas só depois do código de 6 dígitos que chega nele (LGPD:
 * ninguém vê nem mexe no cadastro ou na caixa de outra pessoa). Confirmado, quem já comprou vê os
 * dados do CRM preenchidos e só confere — ou atualiza. Se ele tem uma caixa em andamento, as
 * cervejas de hoje entram nela (um frete só). O aparelho confirmado fica lembrado por 90 dias:
 * nele, nem o WhatsApp nem o código são pedidos de novo.
 */
export function CheckoutPreVenda({ dados, whatsappInicial }: { dados: PreVendaPublica; whatsappInicial?: string }) {
  const { noNavegador, cliente, pedido } = useArmazenado(dados.preVenda.slug)

  if (!dados.preVenda.ativa && !pedido) return <><PreVendaEncerrada dados={dados} /><div className="mx-auto max-w-xl px-5 pb-8"><Link className="block rounded-xl border border-linha bg-superficie p-4 text-center font-semibold" href={`/p/${dados.preVenda.slug}/pedidos`}>Acompanhar minhas caixas</Link></div></>

  // Ao hidratar, remonta o fluxo já com o que está guardado no aparelho.
  return (
    <Fluxo
      key={noNavegador ? 'aparelho' : 'servidor'}
      dados={dados}
      clienteSalvo={cliente}
      pedidoSalvo={pedido}
      whatsappInicial={whatsappInicial}
    />
  )
}

function Fluxo({
  dados,
  clienteSalvo,
  pedidoSalvo,
  whatsappInicial,
}: {
  dados: PreVendaPublica
  clienteSalvo: DadosCliente | null
  pedidoSalvo: PedidoFeito | null
  whatsappInicial?: string
}) {
  const { preVenda, itens, loja } = dados
  const [etapa, setEtapa] = useState<Etapa>(pedidoSalvo ? 'pago' : 'inicio')
  const [pedido, setPedido] = useState<PedidoFeito | null>(pedidoSalvo)
  const [quantidades, setQuantidades] = useState<Record<string, number>>({})
  const [cliente, setCliente] = useState<DadosCliente>(
    () => clienteSalvo ?? { ...CLIENTE_VAZIO, whatsapp: whatsappInicial ? mascararWhatsapp(whatsappInicial.replace(/^55/, '')) : '' },
  )
  const [lembrado, setLembrado] = useState(clienteSalvo !== null)
  const [consulta, setConsulta] = useState<ConsultaCep | null>(null)
  const [editandoEndereco, setEditandoEndereco] = useState(false)
  const [observacoes, setObservacoes] = useState('')
  const [erro, setErro] = useState<string | null>(null)
  const [enviando, iniciar] = useTransition()
  const ultimoCep = useRef('')
  const armadilha = useRef<HTMLInputElement>(null)
  const soFaltaEmail = useRef(false)
  /** Caixa VIP em andamento do WhatsApp informado (antes desta compra). */
  const [caixa, setCaixa] = useState<CaixaPublica | null>(null)
  /** Caixa devolvida ao confirmar (já com as cervejas de hoje). */
  const [caixaFinal, setCaixaFinal] = useState<CaixaPublica | null>(null)
  const [identificando, setIdentificando] = useState(false)
  /** Cliente com caixa que pediu para trocar o endereço. */
  const [enderecoNovo, setEnderecoNovo] = useState(false)
  /** WhatsApp (normalizado) da pessoa cujos dados preenchem o formulário — o aparelho pode lembrar outra pessoa. */
  const donoDosDados = useRef(clienteSalvo ? normalizarWhatsapp(clienteSalvo.whatsapp) : null)
  /** CEP do cadastro no CRM: se o cliente com caixa mantém o CEP, o frete da caixa continua o mesmo. */
  const [cepDoCadastro, setCepDoCadastro] = useState('')
  /** Código de confirmação do WhatsApp. */
  const [codigo, setCodigo] = useState('')
  const [esperaCodigo, setEsperaCodigo] = useState(0)
  const [avisoCodigo, setAvisoCodigo] = useState<string | null>(null)
  const [conferindo, setConferindo] = useState(false)
  const [reenviando, setReenviando] = useState(false)
  /** WhatsApp (normalizado) que recebeu o código; null = nenhum código pendente. */
  const codigoPara = useRef<string | null>(null)
  const conferindoAgora = useRef(false)

  const selecionados = itens.filter((i) => (quantidades[i.produto_id] ?? 0) > 0)
  const unidades = selecionados.reduce((s, i) => s + quantidades[i.produto_id], 0)
  const subtotal = selecionados.reduce((s, i) => s + i.preco * quantidades[i.produto_id], 0)
  const cepDigitos = cliente.cep.replace(/\D/g, '')
  const frete = consulta?.cep === cepDigitos ? consulta : null
  const freteVip = frete?.vip === true
  // Caixa VIP prevista: o que já está na caixa + as cervejas de hoje, com um frete só.
  const freteNovo = !caixa || (enderecoNovo && cepDigitos !== cepDoCadastro) // o frete sai do CEP digitado agora
  /**
   * Frete calculado pelo peso (Olist Envios): com as cervejas de hoje ele é refeito para a caixa
   * inteira. Até lá a conta mostra o frete de agora — o "já pago" da caixa inclui esse frete, então
   * tirá-lo da conta faria o "falta pagar" aparecer menor do que é.
   */
  const freteRefeito = !freteNovo && Boolean(caixa?.freteCalculado)
  const valorFrete = !freteNovo && caixa ? caixa.taxaEntrega : freteVip ? loja.freteVip : 0
  const freteACotar = !freteNovo && caixa ? caixa.frete === 'a_cotar' : !freteVip
  /** Sem valor ainda: o link calcula sozinho (Shopify conectada) ou a equipe cota. */
  const freteSemValor = loja.freteAutomatico ? 'a calcular' : 'a cotar'
  const totalPrevisto = (caixa ? caixa.subtotal - caixa.desconto : 0) + subtotal + valorFrete
  const devidoPrevisto = Math.max(totalPrevisto - (caixa?.pago ?? 0), 0)
  const previsaoEnvio = [caixa?.previsaoEnvio, preVenda.previsao_entrega].filter((d): d is string => Boolean(d)).sort().at(-1) ?? null
  const rotuloFrete = freteRefeito ? 'Frete da caixa até agora' : caixa ? 'Frete (um só para a caixa)' : 'Frete'
  const linhaDoFrete =
    freteNovo && frete?.buscando
      ? { rotulo: rotuloFrete, valor: '…' }
      : { rotulo: rotuloFrete, valor: freteACotar ? freteSemValor : formatarMoeda(valorFrete) }
  const grupoDeHoje: GrupoDaCaixa = {
    chave: 'hoje',
    titulo: preVenda.titulo,
    previsao: preVenda.previsao_entrega,
    itens: selecionados.map((i) => ({
      id: null,
      descricao: i.nome,
      quantidade: quantidades[i.produto_id],
      total: i.preco * quantidades[i.produto_id],
      preVendaId: null,
      preVendaTitulo: preVenda.titulo,
      previsaoEntrega: preVenda.previsao_entrega,
      imagemUrl: i.imagem_url,
      editavel: false,
      maximo: 0,
    })),
  }
  /** Nada escolhido hoje (o cliente tirou tudo ao alterar a caixa): a caixa aparece sem o "Entrando agora". */
  const novosDeHoje = selecionados.length > 0 ? grupoDeHoje : null
  const enderecoCompleto = [cliente.logradouro, cliente.bairro, cliente.cidade, cliente.uf].every((v) => v.trim())
  const nomeCompleto = `${cliente.nome} ${cliente.sobrenome}`.trim().replace(/\s+/g, ' ')
  const escolha = textosDaEscolha(itens)
  const primeiroNome = cliente.nome.trim().split(/\s+/)[0] || caixa?.cliente.primeiroNome || ''
  /** Caixa sem o cadastro em mãos (ex.: falha ao buscar): vale o cadastro do WhatsApp no banco (o endereço não é redigitado). */
  const usandoCadastro = Boolean(caixa) && !lembrado && !enderecoNovo

  const alterar = (campo: keyof DadosCliente) => (valor: string) => setCliente((c) => ({ ...c, [campo]: valor }))

  /**
   * Avança (ou volta) uma etapa. Cada pergunta vira uma entrada no histórico do navegador, e o
   * campo da próxima pergunta recebe o foco ainda dentro do toque — no iPhone é o único jeito
   * de o teclado continuar aberto entre uma pergunta e outra.
   */
  function ir(proxima: Etapa, { substituir = false } = {}) {
    flushSync(() => {
      setErro(null)
      setEtapa(proxima)
    })
    const url = NO_HISTORICO.includes(proxima) ? `#passo-${proxima}` : window.location.pathname + window.location.search
    if (substituir) window.history.replaceState(null, '', url)
    else window.history.pushState(null, '', url)
    window.scrollTo({ top: 0 })
    document.querySelector<HTMLElement>('[data-foco]')?.focus({ preventScroll: true })
  }

  // Botão "voltar" do Android / gesto do iPhone → etapa anterior (sem sair do link).
  const atual = useRef({ pedido, lembrado, caixa })
  useEffect(() => {
    atual.current = { pedido, lembrado, caixa }
  })
  useEffect(() => {
    if (window.location.hash.startsWith('#passo-')) window.history.replaceState(null, '', window.location.pathname + window.location.search)
    function aoNavegar() {
      const alvo = window.location.hash.replace('#passo-', '') as Etapa
      setErro(null)
      if (atual.current.pedido) setEtapa('pago')
      else if (!NO_HISTORICO.includes(alvo)) setEtapa('inicio')
      else if (alvo === 'conferir' && !atual.current.lembrado) setEtapa('whatsapp')
      else if ((alvo === 'caixa' || alvo === 'editar') && !atual.current.caixa) setEtapa('whatsapp')
      else if (alvo === 'codigo' && !codigoPara.current) setEtapa('whatsapp')
      else setEtapa(alvo)
      window.scrollTo({ top: 0 })
    }
    window.addEventListener('popstate', aoNavegar)
    return () => window.removeEventListener('popstate', aoNavegar)
  }, [])

  // Contagem para poder pedir outro código.
  useEffect(() => {
    if (esperaCodigo <= 0) return
    const t = window.setTimeout(() => setEsperaCodigo((s) => Math.max(s - 1, 0)), 1000)
    return () => window.clearTimeout(t)
  }, [esperaCodigo])

  // Android: "puxar para atualizar" recarregaria a página no meio do pedido.
  useEffect(() => {
    const raiz = document.documentElement
    raiz.style.overscrollBehaviorY = 'none'
    return () => {
      raiz.style.overscrollBehaviorY = ''
    }
  }, [])

  function definirQuantidade(item: Item, quantidade: number) {
    const valor = Math.max(0, Math.min(Number.isFinite(quantidade) ? quantidade : 0, maximoDo(item)))
    setQuantidades((atual) => ({ ...atual, [item.produto_id]: valor }))
  }

  /** Endereço pela ViaCEP + frete pela lista de CEPs VIP, ao mesmo tempo. */
  async function consultarCep(cep: string, buscarEndereco: boolean) {
    ultimoCep.current = cep
    setConsulta({ cep, buscando: true, naoEncontrado: false, vip: null })
    const [endereco, resposta] = await Promise.all([
      buscarEndereco ? buscarCep(cep) : Promise.resolve(null),
      consultarFreteLink(preVenda.slug, cep).catch(() => null),
    ])
    if (ultimoCep.current !== cep) return // o cliente já digitou outro CEP
    if (endereco) {
      setCliente((c) => ({
        ...c,
        logradouro: endereco.logradouro || c.logradouro,
        bairro: endereco.bairro || c.bairro,
        cidade: endereco.cidade || c.cidade,
        uf: endereco.uf || c.uf,
      }))
    }
    setConsulta({ cep, buscando: false, naoEncontrado: buscarEndereco && !endereco, vip: resposta?.ok ? resposta.vip : null })
    // CEP geral da cidade (sem rua) ou não encontrado: o cliente completa à mão.
    if (buscarEndereco) setEditandoEndereco(!endereco || !endereco.logradouro || !endereco.bairro)
  }

  function aoDigitarCep(valor: string) {
    const cep = mascararCep(valor)
    const digitos = cep.replace(/\D/g, '')
    if (digitos === cepDigitos) return setCliente((c) => ({ ...c, cep }))
    setErro(null)
    setCliente((c) => ({ ...c, cep, logradouro: '', bairro: '', cidade: '', uf: '' }))
    if (digitos.length === 8) {
      consultarCep(digitos, true)
    } else {
      ultimoCep.current = ''
      setConsulta(null)
      setEditandoEndereco(false)
    }
  }

  function aposPergunta(evento: FormEvent, valido: boolean, mensagem: string, proxima: Etapa) {
    evento.preventDefault()
    if (!valido) return setErro(mensagem)
    ir(proxima)
  }

  function aposEmail(evento: FormEvent) {
    evento.preventDefault()
    if (!emailValido(cliente.email)) return setErro('Confira o e-mail, ex.: voce@gmail.com.')
    // Só faltava o e-mail (cadastro de antes desta pergunta): segue para a revisão.
    if (soFaltaEmail.current) {
      soFaltaEmail.current = false
      return lembrado ? continuarConferido() : ir('revisao')
    }
    if (cepDigitos.length === 8 && consulta?.cep !== cepDigitos) consultarCep(cepDigitos, !enderecoCompleto)
    ir('cep')
  }

  /**
   * WhatsApp → o servidor manda um código nesse número (ou, se este aparelho já confirmou o
   * número, devolve direto o cadastro do CRM e a Caixa VIP em andamento).
   */
  async function identificar(whatsapp: string) {
    setErro(null)
    setIdentificando(true)
    try {
      const r = await identificarCliente(preVenda.slug, whatsapp)
      setIdentificando(false)
      if (!r.ok) return setErro(r.mensagem)
      if (r.precisaCodigo) {
        codigoPara.current = normalizarWhatsapp(whatsapp)
        setCodigo('')
        setEsperaCodigo(r.espera)
        setAvisoCodigo(r.aviso ?? (r.enviado ? null : 'Já mandamos um código para este número há pouco. Use o que chegou no seu WhatsApp.'))
        return ir('codigo')
      }
      aplicarIdentificacao(whatsapp, r.cadastro, r.caixa)
    } catch {
      setIdentificando(false)
      setErro('Sem conexão com a internet. Confira e tente de novo.')
    }
  }

  /** Código digitado (o 6º número já envia). */
  async function conferirCodigoDigitado(valor: string) {
    const digitos = valor.replace(/\D/g, '')
    if (digitos.length !== 6) return setErro('Digite os 6 números do código.')
    if (conferindoAgora.current) return
    conferindoAgora.current = true
    setErro(null)
    setConferindo(true)
    try {
      const r = await confirmarCodigoWhatsapp(preVenda.slug, cliente.whatsapp, digitos)
      conferindoAgora.current = false
      setConferindo(false)
      if (!r.ok) {
        setCodigo('')
        if (r.pedirOutro) setEsperaCodigo(0)
        return setErro(r.mensagem)
      }
      codigoPara.current = null
      // Código aceito: o contador "Reenviar em Xs" para (ele redesenhava a tela a cada segundo).
      setEsperaCodigo(0)
      aplicarIdentificacao(cliente.whatsapp, r.cadastro, r.caixa, { substituir: true })
    } catch {
      conferindoAgora.current = false
      setConferindo(false)
      setErro('Sem conexão com a internet. Confira e tente de novo.')
    }
  }

  async function pedirOutroCodigo() {
    setErro(null)
    setAvisoCodigo(null)
    setReenviando(true)
    try {
      const r = await reenviarCodigo(preVenda.slug, cliente.whatsapp)
      if (!r.ok) setErro(r.mensagem)
      else if (r.precisaCodigo) {
        setCodigo('')
        setEsperaCodigo(r.espera)
        setAvisoCodigo(r.aviso ?? (r.enviado ? 'Pronto! Mandamos um código novo no seu WhatsApp.' : null))
      }
    } catch {
      setErro('Sem conexão com a internet. Confira e tente de novo.')
    }
    setReenviando(false)
  }

  function trocarNumero() {
    codigoPara.current = null
    setCodigo('')
    ir('whatsapp')
  }

  /**
   * WhatsApp confirmado → dados do CRM e Caixa VIP em andamento.
   * Já comprou: os dados vêm preenchidos (de qualquer aparelho). Com caixa: mostra a caixa e as
   * cervejas de hoje entram nela. Dados completos: só confere. Faltando algo: as perguntas vêm
   * com o que já existe e ele completa.
   */
  function aplicarIdentificacao(whatsapp: string, cadastro: CadastroDoCliente | null, achada: CaixaPublica | null, opcoes?: { substituir?: boolean }) {
    const numero = normalizarWhatsapp(whatsapp)
    const mesmaPessoa = lembrado && donoDosDados.current === numero
    let dadosAgora = cliente
    if (cadastro) dadosAgora = dadosDoCadastro(cadastro, cliente, mesmaPessoa)
    else if (donoDosDados.current && donoDosDados.current !== numero) dadosAgora = { ...CLIENTE_VAZIO, whatsapp: cliente.whatsapp } // dados de outra pessoa
    const conhecido = Boolean(cadastro) || mesmaPessoa
    donoDosDados.current = conhecido ? numero : null

    setCliente(dadosAgora)
    setLembrado(conhecido)
    setCepDoCadastro(conhecido ? dadosAgora.cep.replace(/\D/g, '') : '')
    setCaixa(achada)
    setEnderecoNovo(false)
    if (achada) ir('caixa', opcoes)
    else if (conhecido && dadosCompletos(dadosAgora)) ir('conferir', opcoes)
    else ir('nome', opcoes)
  }

  function continuarDasCervejas() {
    if (lembrado && whatsappValido(cliente.whatsapp)) return identificar(cliente.whatsapp)
    ir('whatsapp')
  }

  function aposWhatsapp(evento: FormEvent) {
    evento.preventDefault()
    if (!whatsappValido(cliente.whatsapp)) return setErro('Confira o número: DDD + celular, ex.: (11) 98765-4321.')
    identificar(cliente.whatsapp)
  }

  /** "Colocar na minha caixa": com o cadastro em mãos, confere os dados (ou completa o que faltar); sem ele, só falta o e-mail (se faltar). */
  function continuarNaCaixa() {
    if (lembrado) {
      if (dadosCompletos(cliente)) return continuarConferido()
      setEnderecoNovo(true)
      return ir('nome')
    }
    if (caixa && !caixa.cliente.temEmail && !emailValido(cliente.email)) {
      soFaltaEmail.current = true
      return ir('email')
    }
    ir('revisao')
  }

  function mudarEnderecoDaCaixa() {
    setEnderecoNovo(true)
    setCliente((c) => ({ ...c, cep: '', logradouro: '', numero: '', complemento: '', bairro: '', cidade: '', uf: '' }))
    setConsulta(null)
    ultimoCep.current = ''
    ir('cep')
  }

  function aposCep(evento: FormEvent) {
    evento.preventDefault()
    if (cepDigitos.length !== 8) return setErro('Digite os 8 números do CEP.')
    if (frete?.buscando) return
    if (!enderecoCompleto) {
      setEditandoEndereco(true)
      return setErro('Complete o endereço: rua, bairro, cidade e UF.')
    }
    ir('numero')
  }

  function aposNumero(evento: FormEvent) {
    aposPergunta(evento, Boolean(cliente.numero.trim()), 'Digite o número da casa ou do prédio (ou toque em “Sem número”).', 'revisao')
  }

  function continuarConferido() {
    if (!emailValido(cliente.email)) {
      soFaltaEmail.current = true
      return ir('email')
    }
    if (cepDigitos.length === 8 && consulta?.cep !== cepDigitos) consultarCep(cepDigitos, false)
    ir('revisao')
  }

  function corrigirDados() {
    soFaltaEmail.current = false
    if (usandoCadastro) return mudarEnderecoDaCaixa()
    // Com caixa: o endereço pode mudar, então o frete passa a sair do CEP digitado agora.
    if (caixa) setEnderecoNovo(true)
    ir('nome')
  }

  function naoSouEu() {
    soFaltaEmail.current = false
    sairDoAparelho().catch(() => {})
    codigoPara.current = null
    esquecerCliente()
    setCliente(CLIENTE_VAZIO)
    setLembrado(false)
    donoDosDados.current = null
    setCepDoCadastro('')
    setCaixa(null)
    setEnderecoNovo(false)
    setConsulta(null)
    ultimoCep.current = ''
    ir('whatsapp')
  }

  function confirmar() {
    setErro(null)
    iniciar(async () => {
      try {
        const r = await confirmarPedidoPreVenda({
          slug: preVenda.slug,
          whatsapp: cliente.whatsapp,
          itens: selecionados.map((i) => ({ produto_id: i.produto_id, quantidade: quantidades[i.produto_id] })),
          observacoes: observacoes.trim() || undefined,
          armadilha: armadilha.current?.value || undefined,
          email: emailValido(cliente.email) ? cliente.email : undefined,
          cliente: usandoCadastro
            ? undefined
            : {
                nome: nomeCompleto || primeiroNome,
                cep: cliente.cep,
                logradouro: cliente.logradouro,
                numero: cliente.numero,
                complemento: cliente.complemento || undefined,
                bairro: cliente.bairro,
                cidade: cliente.cidade,
                uf: cliente.uf,
              },
        })
        if (!r.ok) {
          // O aparelho não está confirmado (ex.: o cookie venceu no meio do pedido): pede o código de novo.
          if (r.precisaCodigo) {
            ir('whatsapp')
            return setErro(r.mensagem)
          }
          return setErro(r.mensagem)
        }

        const feito: PedidoFeito = {
          pedidoId: r.pedidoId,
          numero: r.numero,
          total: r.total,
          subtotal: r.subtotal,
          taxaEntrega: r.taxaEntrega,
          frete: r.frete,
          nome: nomeCompleto || primeiroNome,
          itens: selecionados.map((i) => ({ nome: i.nome, quantidade: quantidades[i.produto_id], total: i.preco * quantidades[i.produto_id] })),
        }
        // Cadastro completo digitado (ou já lembrado) neste aparelho: lembra para a próxima.
        if (!usandoCadastro && nomeCompleto) {
          lembrarCliente(cliente)
          setLembrado(true)
          donoDosDados.current = normalizarWhatsapp(cliente.whatsapp)
          setCepDoCadastro(cepDigitos)
        }
        lembrarPedido(preVenda.slug, feito)
        setCaixaFinal(r.caixa)
        setPedido(feito)
        ir('pago', { substituir: true })
      } catch {
        setErro(`Sem conexão com a internet. Confira e toque em “${caixa ? 'Colocar na caixa' : 'Confirmar pedido'}” de novo.`)
      }
    })
  }

  function fazerOutroPedido() {
    esquecerPedido(preVenda.slug)
    setPedido(null)
    setCaixa(null)
    setCaixaFinal(null)
    setQuantidades({})
    setObservacoes('')
    ir(preVenda.ativa ? 'cervejas' : 'pago', { substituir: true })
  }

  /** Alterou a caixa: a caixa nova vem do servidor; as cervejas de hoje mudam só aqui. */
  function aplicarAlteracao({ caixa: nova, hoje }: CaixaAlterada) {
    setCaixa(nova)
    setQuantidades((atual) => ({ ...atual, ...hoje }))
  }

  /** Mudou só o que já estava na caixa e não quer mais nada hoje: vai para a tela da caixa (pagar ou deixar aberta). */
  function verMinhaCaixa() {
    if (!caixa) return
    setCaixaFinal(caixa)
    setPedido({
      pedidoId: caixa.pedidoId,
      numero: caixa.numero,
      total: caixa.total,
      subtotal: caixa.subtotal,
      taxaEntrega: caixa.taxaEntrega,
      frete: caixa.frete === 'vip' ? 'vip' : 'a_cotar',
      nome: nomeCompleto || primeiroNome,
      itens: [],
    })
    ir('pago', { substituir: true })
  }

  function guardarEscolha(escolha: 'aberta' | 'pagar') {
    if (!pedido) return
    const atualizado = { ...pedido, escolha }
    setPedido(atualizado)
    lembrarPedido(preVenda.slug, atualizado)
  }

  // ---------------------------------------------------------------------------
  if (etapa === 'pago' && pedido) {
    return (
      <Moldura>
        <TelaCaixa
          key={pedido.pedidoId ?? pedido.numero}
          pedido={pedido}
          caixaInicial={caixaFinal}
          loja={loja}
          whatsapp={cliente.whatsapp || 'informado'}
          aoEscolher={guardarEscolha}
          aoComprarMais={preVenda.ativa ? fazerOutroPedido : null}
        />
      </Moldura>
    )
  }

  if (!preVenda.ativa) return <PreVendaEncerrada dados={dados} />

  const indice = PROGRESSO.indexOf(etapa === 'conferir' ? 'numero' : etapa === 'codigo' ? 'whatsapp' : etapa === 'editar' ? 'revisao' : etapa)

  return (
    <Moldura
      progresso={indice >= 0 ? (indice + 1) / PROGRESSO.length : undefined}
      aoVoltar={etapa === 'inicio' ? undefined : () => window.history.back()}
      naCaixa={caixa && etapa !== 'caixa' ? caixa.unidades + unidades : undefined}
    >
      <div key={etapa} className="animar-passo">
        {/* Boas-vindas ------------------------------------------------------ */}
        {etapa === 'inicio' && (
          <><Link className="mb-4 block rounded-xl border border-linha bg-superficie p-4 text-center font-semibold" href={`/p/${preVenda.slug}/pedidos`}>Acompanhar minhas caixas</Link><AberturaPreVenda
            preVenda={preVenda}
            itens={itens}
            nomeLoja={loja.nome}
            freteVip={loja.freteVip}
            freteAutomatico={loja.freteAutomatico}
            aoComecar={() => ir('cervejas')}
          /></>
        )}

        {/* Cervejas ---------------------------------------------------------- */}
        {etapa === 'cervejas' && (
          <div className="pb-32">
            <Titulo rotulo="Sua escolha" titulo={escolha.titulo} descricao={escolha.descricao} />
            <ul className="mt-6 space-y-3">
              {itens.map((item) => (
                <CartaoCervejaLink
                  key={item.produto_id}
                  cerveja={item}
                  quantidade={quantidades[item.produto_id] ?? 0}
                  aoDefinir={(n) => definirQuantidade(item, n)}
                  maximo={maximoDo(item)}
                  esgotado={item.restante !== null && item.restante <= 0}
                  avisos={avisosDo(item)}
                />
              ))}
            </ul>
            <BarraInferior erro={erro}>
              <div className="min-w-0 flex-1">
                <p className="text-[13px] text-white/60">{unidades === 0 ? escolha.vazio : escolha.contar(unidades)}</p>
                <p className="tipo-numero text-2xl whitespace-nowrap text-white max-[360px]:text-lg">{formatarMoeda(subtotal)}</p>
              </div>
              <button type="button" disabled={unidades === 0 || identificando} onClick={continuarDasCervejas} className={classeBotaoGrande('volt')}>
                {identificando ? <LoaderCircle className="animate-spin" aria-hidden /> : null}
                Continuar {!identificando && <ArrowRight className="max-[360px]:hidden" aria-hidden />}
              </button>
            </BarraInferior>
          </div>
        )}

        {/* Caixa VIP em andamento: as cervejas de hoje entram nela ---------------- */}
        {etapa === 'caixa' && caixa && (
          <div className="pb-6">
            <section className="rounded-[28px] bg-ink px-6 pt-6 pb-7 text-center text-white">
              <CaixaIlustracao estado="aberta" quantidade={caixa.unidades + unidades} animar className="max-w-[210px]" />
              <p className="tipo-rotulo mt-3 text-volt">Sua Caixa VIP · #PRM-{caixa.numero}</p>
              <h1 className="tipo-h2 mt-1.5 text-balance">
                Oi, {caixa.cliente.primeiroNome}!{' '}
                {caixa.statusPagamento === 'pago'
                  ? 'Sua caixa já está paga'
                  : caixa.situacao === 'aberta'
                    ? 'Sua caixa está aberta'
                    : 'Sua caixa está esperando o pagamento'}
              </h1>
              <p className="mt-2 text-[16px] leading-6 text-white/75">
                {caixa.statusPagamento === 'pago'
                  ? freteRefeito
                    ? 'Ela ainda não saiu para entrega: as cervejas de hoje entram nela e você paga só a diferença. O frete continua um só, recalculado pelo peso.'
                    : 'Ela ainda não saiu para entrega: as cervejas de hoje entram nela sem frete novo e você paga só a diferença.'
                  : `Você já tem ${caixa.unidades} ${caixa.unidades === 1 ? 'cerveja guardada' : 'cervejas guardadas'} nela. As de hoje entram junto — e tudo chega com um frete só.`}
              </p>
            </section>

            <ConteudoDaCaixa
              className="mt-4"
              numero={caixa.numero}
              grupos={gruposDaCaixa(caixa.itens)}
              novos={novosDeHoje}
              acao={<BotaoAlterar aoAlterar={() => ir('editar')} />}
              frete={linhaDoFrete}
              total={totalPrevisto}
              rotuloTotal={freteACotar ? 'Total da caixa (sem frete)' : 'Total da caixa'}
              pago={caixa.pago}
              devido={devidoPrevisto}
              previsaoEnvio={previsaoEnvio}
            />

            <button type="button" onClick={continuarNaCaixa} className={classeBotaoGrande('volt', 'mt-6 w-full')}>
              <PackageOpen aria-hidden /> Colocar na minha caixa
            </button>
            <button type="button" onClick={naoSouEu} className="mt-4 block w-full py-2 text-center text-[15px] font-semibold text-suave hover:text-ink">
              Não sou {caixa.cliente.primeiroNome}
            </button>
          </div>
        )}

        {/* Quem já comprou neste aparelho só confere ---------------------------- */}
        {etapa === 'conferir' && (
          <>
            <Titulo
              rotulo="Seus dados"
              titulo={`Que bom te ver de novo, ${primeiroNome}!`}
              descricao="Seus dados já estão aqui. Confira se está tudo certo para a entrega."
            />
            <div className="mt-6 space-y-3 rounded-[24px] border border-linha bg-superficie p-5 text-[16px]">
              <p className="flex items-center gap-3">
                <User className="size-5 shrink-0 text-suave" aria-hidden /> <span className="font-semibold">{nomeCompleto}</span>
              </p>
              <p className="flex items-center gap-3">
                <Phone className="size-5 shrink-0 text-suave" aria-hidden /> <span className="tipo-dado text-[16px]">{cliente.whatsapp}</span>
              </p>
              {cliente.email && (
                <p className="flex items-center gap-3">
                  <Mail className="size-5 shrink-0 text-suave" aria-hidden /> <span className="min-w-0 break-all">{cliente.email}</span>
                </p>
              )}
              <p className="flex items-start gap-3">
                <MapPin className="mt-0.5 size-5 shrink-0 text-suave" aria-hidden />
                <span>
                  {linhasDoEndereco(cliente).map((linha) => (
                    <span key={linha} className="block">
                      {linha}
                    </span>
                  ))}
                </span>
              </p>
            </div>
            <button type="button" onClick={continuarConferido} className={classeBotaoGrande('volt', 'mt-6 w-full')}>
              Está tudo certo <Check aria-hidden />
            </button>
            <button type="button" onClick={corrigirDados} className={classeBotaoGrande('claro', 'mt-3 w-full')}>
              <Pencil aria-hidden /> Atualizar meus dados
            </button>
            <button type="button" onClick={naoSouEu} className="mt-4 block w-full py-2 text-center text-[15px] font-semibold text-suave hover:text-ink">
              Não sou {primeiroNome}
            </button>
          </>
        )}

        {/* 2 · Nome ----------------------------------------------------------- */}
        {etapa === 'nome' && (
          <Pergunta
            numero={2}
            htmlFor="nome"
            titulo="Qual é o seu nome?"
            erro={erro}
            aoEnviar={(e) => aposPergunta(e, /[a-zA-ZÀ-ÿ]{2,}/.test(cliente.nome), 'Digite seu nome.', 'sobrenome')}
          >
            <input
              id="nome"
              autoFocus
              data-foco
              autoComplete="given-name"
              autoCapitalize="words"
              autoCorrect="off"
              spellCheck={false}
              enterKeyHint="next"
              maxLength={60}
              placeholder="Digite aqui…"
              value={cliente.nome}
              onChange={(e) => alterar('nome')(e.target.value)}
              className={CLASSE_RESPOSTA}
            />
          </Pergunta>
        )}

        {/* 3 · Sobrenome ------------------------------------------------------ */}
        {etapa === 'sobrenome' && (
          <Pergunta
            numero={3}
            htmlFor="sobrenome"
            titulo={`Prazer, ${primeiroNome}! E o seu sobrenome?`}
            erro={erro}
            aoEnviar={(e) => aposPergunta(e, /[a-zA-ZÀ-ÿ]{2,}/.test(cliente.sobrenome), 'Digite seu sobrenome.', 'email')}
          >
            <input
              id="sobrenome"
              autoFocus
              data-foco
              autoComplete="family-name"
              autoCapitalize="words"
              autoCorrect="off"
              spellCheck={false}
              enterKeyHint="next"
              maxLength={60}
              placeholder="Digite aqui…"
              value={cliente.sobrenome}
              onChange={(e) => alterar('sobrenome')(e.target.value)}
              className={CLASSE_RESPOSTA}
            />
          </Pergunta>
        )}

        {/* 4 · E-mail --------------------------------------------------------- */}
        {etapa === 'email' && (
          <Pergunta
            numero={4}
            htmlFor="email"
            titulo="Qual é o seu e-mail?"
            descricao="O Mercado Pago pede o e-mail para gerar o seu pagamento e manda o recibo por lá."
            erro={erro}
            aoEnviar={aposEmail}
          >
            <input
              id="email"
              type="email"
              inputMode="email"
              autoFocus
              data-foco
              autoComplete="email"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              enterKeyHint="next"
              maxLength={120}
              placeholder="voce@email.com"
              value={cliente.email}
              onChange={(e) => alterar('email')(e.target.value.trim())}
              className={cn(CLASSE_RESPOSTA, 'text-[24px] sm:text-[30px]')}
            />
          </Pergunta>
        )}

        {/* 1 · WhatsApp: identifica o cliente e a Caixa VIP dele --------------------- */}
        {etapa === 'whatsapp' && (
          <Pergunta
            numero={1}
            htmlFor="whatsapp"
            titulo="Qual é o seu WhatsApp?"
            descricao="Com DDD. Vamos mandar um código nesse número para confirmar que é você."
            erro={erro}
            aoEnviar={aposWhatsapp}
            ocupado={identificando}
            rodape={<AvisoPrivacidade />}
          >
            <input
              id="whatsapp"
              type="tel"
              inputMode="tel"
              autoFocus
              data-foco
              autoComplete="tel-national"
              enterKeyHint="next"
              placeholder="(11) 98765-4321"
              value={cliente.whatsapp}
              onChange={(e) => alterar('whatsapp')(mascararWhatsapp(e.target.value))}
              className={cn(CLASSE_RESPOSTA, 'tipo-dado')}
            />
          </Pergunta>
        )}

        {/* 1 · Código no WhatsApp: só depois dele o link mostra o cadastro e a caixa ---------- */}
        {etapa === 'codigo' && (
          <Pergunta
            numero={1}
            rotulo="Confirmação"
            htmlFor="codigo"
            titulo="Digite o código que mandamos no seu WhatsApp"
            descricao={`Enviamos para ${cliente.whatsapp}. Ele tem 6 números e vale por 10 minutos.`}
            erro={erro}
            aoEnviar={(e) => {
              e.preventDefault()
              conferirCodigoDigitado(codigo)
            }}
            ocupado={conferindo}
            rodape={
              <div className="space-y-3 text-[15px]">
                <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                  <button
                    type="button"
                    onClick={pedirOutroCodigo}
                    disabled={esperaCodigo > 0 || reenviando || conferindo}
                    className="inline-flex items-center gap-1.5 font-semibold text-volt-700 hover:text-ink disabled:text-suave"
                  >
                    {reenviando ? <LoaderCircle className="size-4 animate-spin" aria-hidden /> : <RotateCw className="size-4" aria-hidden />}
                    {esperaCodigo > 0 ? `Reenviar em ${esperaCodigo}s` : 'Reenviar código'}
                  </button>
                  <button type="button" onClick={trocarNumero} className="font-semibold text-suave hover:text-ink">
                    Trocar número
                  </button>
                </div>
                {loja.whatsapp && (
                  <a
                    href={linkWhatsapp(loja.whatsapp, `Oi! Não recebi o código da pré-venda "${preVenda.titulo}" no meu WhatsApp.`)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-suave hover:text-ink"
                  >
                    <MessageCircle className="size-4" aria-hidden /> Não chegou? Fale com a loja
                  </a>
                )}
              </div>
            }
          >
            <input
              id="codigo"
              autoFocus
              data-foco
              inputMode="numeric"
              autoComplete="one-time-code"
              enterKeyHint="done"
              maxLength={6}
              placeholder="000000"
              value={codigo}
              readOnly={conferindo}
              onChange={(e) => {
                const digitos = e.target.value.replace(/\D/g, '').slice(0, 6)
                setCodigo(digitos)
                if (digitos.length === 6) conferirCodigoDigitado(digitos)
              }}
              className={cn(CLASSE_RESPOSTA, 'tipo-dado tracking-[0.3em]')}
            />
            {avisoCodigo && (
              <p className="mt-4 flex items-start gap-2 rounded-2xl bg-volt-50 px-4 py-3 text-[15px] text-ink" role="status">
                <ShieldCheck className="mt-0.5 size-4 shrink-0 text-volt-700" aria-hidden /> {avisoCodigo}
              </p>
            )}
            {conferindo && (
              <p className="mt-4 flex items-center gap-2 text-[15px] text-suave" role="status">
                <LoaderCircle className="size-4 animate-spin" aria-hidden /> Conferindo…
              </p>
            )}
          </Pergunta>
        )}

        {/* 5 · CEP → endereço automático + frete ---------------------------------- */}
        {etapa === 'cep' && (
          <Pergunta
            numero={5}
            htmlFor="cep"
            titulo="Qual é o CEP de entrega?"
            descricao="A gente preenche o endereço pra você."
            erro={erro}
            aoEnviar={aposCep}
            ocupado={frete?.buscando}
          >
            <input
              id="cep"
              inputMode="numeric"
              autoFocus
              data-foco
              autoComplete="postal-code"
              enterKeyHint="next"
              placeholder="00000-000"
              value={cliente.cep}
              onChange={(e) => aoDigitarCep(e.target.value)}
              className={cn(CLASSE_RESPOSTA, 'tipo-dado')}
            />
            <a href={BUSCA_CEP_CORREIOS} target="_blank" rel="noopener noreferrer" className="mt-3 inline-block text-[14px] font-semibold text-volt-700 hover:text-ink">
              Não sei meu CEP
            </a>

            {frete?.buscando ? (
              <p className="mt-5 flex items-center gap-2 text-[16px] text-suave" role="status">
                <LoaderCircle className="size-5 animate-spin" aria-hidden /> Buscando endereço…
              </p>
            ) : (
              cepDigitos.length === 8 && (
                <div className="mt-5 space-y-3">
                  {frete?.naoEncontrado && (
                    <p className="text-[15px] text-alerta">Não achamos esse CEP. Confira os números ou preencha o endereço abaixo.</p>
                  )}
                  {editandoEndereco || !enderecoCompleto ? (
                    <CamposEndereco cliente={cliente} alterar={alterar} />
                  ) : (
                    <div className="flex items-start gap-3 rounded-[20px] bg-superficie p-4 ring-1 ring-linha">
                      <MapPin className="mt-0.5 size-5 shrink-0 text-volt-700" aria-hidden />
                      <div className="min-w-0 flex-1 text-[16px] leading-6">
                        <p className="font-semibold">{cliente.logradouro}</p>
                        <p className="text-suave">
                          {cliente.bairro} · {cliente.cidade}/{cliente.uf}
                        </p>
                      </div>
                      <button type="button" onClick={() => setEditandoEndereco(true)} className="shrink-0 text-[14px] font-semibold text-volt-700 hover:text-ink">
                        Editar
                      </button>
                    </div>
                  )}
                  <AvisoFrete vip={frete?.vip ?? null} valor={loja.freteVip} automatico={loja.freteAutomatico} />
                </div>
              )
            )}
          </Pergunta>
        )}

        {/* 6 · Número e complemento --------------------------------------------- */}
        {etapa === 'numero' && (
          <Pergunta
            numero={6}
            htmlFor="numero"
            titulo="E o número?"
            descricao={`${cliente.logradouro} · ${cliente.bairro}`}
            erro={erro}
            aoEnviar={aposNumero}
          >
            <div className="flex items-end gap-3">
              <input
                id="numero"
                inputMode="numeric"
                autoFocus
                data-foco
                enterKeyHint="next"
                maxLength={20}
                placeholder="123"
                value={cliente.numero}
                onChange={(e) => alterar('numero')(e.target.value)}
                className={cn(CLASSE_RESPOSTA, 'tipo-dado')}
              />
              <button
                type="button"
                onClick={() => alterar('numero')('S/N')}
                className="mb-3 shrink-0 rounded-full border border-linha bg-superficie px-3 py-1.5 text-[14px] font-semibold hover:border-ink"
              >
                Sem número
              </button>
            </div>
            <label htmlFor="complemento" className="mt-8 block text-[15px] font-semibold">
              Complemento <span className="font-normal text-suave">(opcional)</span>
            </label>
            <input
              id="complemento"
              autoComplete="address-line2"
              enterKeyHint="done"
              maxLength={80}
              placeholder="Apto, bloco, casa…"
              value={cliente.complemento}
              onChange={(e) => alterar('complemento')(e.target.value)}
              className={cn(CLASSE_CAMPO, 'mt-2')}
            />
          </Pergunta>
        )}

        {/* Revisão e confirmação ------------------------------------------------ */}
        {etapa === 'revisao' && (
          <div className="pb-32">
            <Titulo
              rotulo="Quase lá"
              titulo={caixa ? 'Confira sua Caixa VIP' : 'Confira seu pedido'}
              descricao={
                caixa && unidades === 0
                  ? 'Sua caixa ficou assim. Toque em “Ver minha caixa” para pagar ou deixá-la aberta.'
                  : caixa
                    ? freteRefeito
                      ? 'As cervejas de hoje entram na caixa que você já tem — com um frete só, recalculado pelo peso.'
                      : 'As cervejas de hoje entram na caixa que você já tem — com o mesmo frete.'
                    : 'Suas cervejas vão para a sua Caixa VIP. No fim você escolhe: pagar agora ou deixar a caixa aberta para as próximas pré-vendas.'
              }
            />

            <ConteudoDaCaixa
              className="mt-6"
              numero={caixa?.numero}
              grupos={caixa ? gruposDaCaixa(caixa.itens) : []}
              novos={novosDeHoje}
              frete={linhaDoFrete}
              total={totalPrevisto}
              rotuloTotal={freteACotar ? 'Total da caixa (sem frete)' : 'Total da caixa'}
              pago={caixa?.pago ?? 0}
              devido={devidoPrevisto}
              previsaoEnvio={previsaoEnvio}
              acao={<BotaoAlterar aoAlterar={() => ir(caixa ? 'editar' : 'cervejas')} />}
            />
            {freteRefeito && (
              <p className="mt-3 rounded-2xl bg-volt-50 p-3 text-[14px] leading-5 text-ink/80">
                O frete é um só e calculado pelo peso: com as cervejas de hoje ele é refeito para a caixa inteira. O valor final aparece
                no próximo passo, antes de você pagar.
              </p>
            )}
            {freteACotar && !(freteNovo && frete?.buscando) && (
              <p className="mt-3 rounded-2xl bg-alerta-50 p-3 text-[14px] leading-5 text-ink/80">
                {loja.freteAutomatico
                  ? 'O frete é um só para a caixa inteira, calculado pelo peso para o seu CEP. O valor aparece no próximo passo, antes de você pagar.'
                  : 'Seu CEP está fora da área de frete fixo. Vamos cotar um frete só para a caixa inteira e te mandar no WhatsApp, antes do fechamento.'}
              </p>
            )}

            <section className="mt-4 rounded-[24px] border border-linha bg-superficie p-5">
              <div className="flex items-center justify-between gap-3">
                <h2 className="tipo-h3">Entrega</h2>
                <button type="button" onClick={corrigirDados} className="text-[14px] font-semibold text-volt-700 hover:text-ink">
                  Alterar
                </button>
              </div>
              <p className="mt-2 text-[16px] font-semibold">{nomeCompleto || primeiroNome}</p>
              <p className="tipo-dado text-[14px] text-suave">{cliente.whatsapp}</p>
              {cliente.email && <p className="text-[14px] break-all text-suave">{cliente.email}</p>}
              {usandoCadastro && caixa ? (
                <p className="text-[15px] text-suave">
                  Endereço da sua caixa: {[caixa.cliente.bairro, [caixa.cliente.cidade, caixa.cliente.uf].filter(Boolean).join('/')].filter(Boolean).join(' · ')}
                </p>
              ) : (
                linhasDoEndereco(cliente).map((linha) => (
                  <p key={linha} className="text-[15px] text-suave">
                    {linha}
                  </p>
                ))
              )}
              {preVenda.previsao_entrega && (
                <p className="mt-2 text-[14px] text-suave">Previsão de entrega: {formatarData(preVenda.previsao_entrega)}</p>
              )}
            </section>

            <section className="mt-4 rounded-[24px] border border-linha bg-superficie p-5">
              <label htmlFor="observacoes" className="tipo-h3 block">
                Alguma observação? <span className="text-[15px] font-normal text-suave">(opcional)</span>
              </label>
              <textarea
                id="observacoes"
                rows={2}
                maxLength={500}
                value={observacoes}
                onChange={(e) => setObservacoes(e.target.value)}
                placeholder="Ex.: entregar depois das 18h, interfone 32"
                className="mt-3 block w-full rounded-2xl border border-linha bg-papel px-4 py-3 text-[16px] outline-none focus:border-ink focus:ring-4 focus:ring-volt/25"
              />
            </section>

            {/* Campo invisível anti-robô */}
            <input ref={armadilha} type="text" name="site" tabIndex={-1} autoComplete="off" className="hidden" aria-hidden />

            <BarraInferior erro={erro}>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] text-white/60">
                  {caixa && caixa.pago > 0 ? 'Falta pagar na caixa' : freteACotar ? 'Total sem frete' : caixa ? 'Total da caixa' : 'Total com frete'}
                </p>
                <p className="tipo-numero text-2xl whitespace-nowrap text-white max-[360px]:text-lg">
                  {formatarMoeda(caixa && caixa.pago > 0 ? devidoPrevisto : totalPrevisto)}
                </p>
              </div>
              {caixa && unidades === 0 ? (
                <button type="button" onClick={verMinhaCaixa} className={classeBotaoGrande('volt')}>
                  <PackageOpen className="max-[360px]:hidden" aria-hidden /> Ver<span className="max-sm:hidden"> minha</span> caixa
                </button>
              ) : (
                <button
                  type="button"
                  onClick={confirmar}
                  disabled={enviando || frete?.buscando || unidades === 0}
                  className={classeBotaoGrande('volt')}
                >
                  {enviando ? <LoaderCircle className="animate-spin" aria-hidden /> : <Check className="max-[360px]:hidden" aria-hidden />}
                  {caixa ? (
                    <>
                      Colocar<span className="max-sm:hidden"> na caixa</span>
                    </>
                  ) : (
                    <>
                      Confirmar<span className="max-sm:hidden"> pedido</span>
                    </>
                  )}
                </button>
              )}
            </BarraInferior>
          </div>
        )}

        {/* Alterar a Caixa VIP: o que já está nela e as cervejas de hoje ------------------ */}
        {etapa === 'editar' && caixa && (
          <div className="pb-6">
            <Titulo
              rotulo="Alterar"
              titulo="Mude as quantidades"
              descricao="Vale para o que já está na sua caixa e para as cervejas que você está escolhendo agora."
            />
            <div className="mt-6">
              <EditorDaCaixa
                caixa={caixa}
                hoje={{
                  titulo: preVenda.titulo,
                  itens: selecionados.map((i) => ({
                    produtoId: i.produto_id,
                    descricao: i.nome,
                    quantidade: quantidades[i.produto_id],
                    maximo: maximoDo(i),
                    preco: i.preco,
                  })),
                }}
                whatsappLoja={loja.whatsapp}
                aoAtualizar={setCaixa}
                aoCancelar={() => window.history.back()}
                aoSalvar={(r) => {
                  aplicarAlteracao(r)
                  window.history.back()
                }}
                aoEscolherMais={(r) => {
                  aplicarAlteracao(r)
                  ir('cervejas', { substituir: true })
                }}
              />
            </div>
          </div>
        )}
      </div>
    </Moldura>
  )
}

// -----------------------------------------------------------------------------
// Peças do fluxo
// -----------------------------------------------------------------------------

function Moldura({
  progresso,
  aoVoltar,
  naCaixa,
  children,
}: {
  progresso?: number
  aoVoltar?: () => void
  /** Cervejas na Caixa VIP (já guardadas + as de hoje): selo no canto do cabeçalho. */
  naCaixa?: number
  children: ReactNode
}) {
  const comCabecalho = Boolean(aoVoltar) || progresso !== undefined
  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-xl flex-col px-5 pb-[max(24px,env(safe-area-inset-bottom))]">
      {comCabecalho && (
        <header className="sticky top-0 z-30 -mx-5 flex items-center gap-3 bg-papel px-5 pt-[max(8px,env(safe-area-inset-top))] pb-2">
          {aoVoltar ? (
            <button type="button" onClick={aoVoltar} aria-label="Voltar" className="-ml-2.5 grid size-11 shrink-0 place-items-center rounded-full active:bg-ink/10 lg:hover:bg-ink/5">
              <ArrowLeft className="size-5" aria-hidden />
            </button>
          ) : (
            <span className="size-11 shrink-0" />
          )}
          {progresso !== undefined && (
            <div
              className="h-1.5 flex-1 overflow-hidden rounded-full bg-ink/10"
              role="progressbar"
              aria-label="Progresso do pedido"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(progresso * 100)}
            >
              <div className="h-full rounded-full bg-ink transition-[width] duration-500 ease-out" style={{ width: `${progresso * 100}%` }} />
            </div>
          )}
          {naCaixa ? (
            <span
              className="tipo-dado inline-flex shrink-0 items-center gap-1.5 rounded-full bg-vip px-2.5 py-1 text-[13px] font-semibold text-ink"
              title="Cervejas na sua Caixa VIP"
            >
              <PackageOpen className="size-4" aria-hidden /> {naCaixa}
              <span className="sr-only">cervejas na sua Caixa VIP</span>
            </span>
          ) : (
            <span className="w-2 shrink-0" />
          )}
        </header>
      )}
      <main className={cn('flex-1', comCabecalho ? 'pt-4' : 'pt-[max(16px,env(safe-area-inset-top))]')}>{children}</main>
    </div>
  )
}

function Titulo({ rotulo, titulo, descricao }: { rotulo: string; titulo: string; descricao?: string }) {
  return (
    <header>
      <p className="tipo-rotulo text-volt-700">{rotulo}</p>
      <h1 className="tipo-h2 mt-2 text-balance sm:tipo-h1">{titulo}</h1>
      {descricao && <p className="mt-2 text-[16px] text-suave">{descricao}</p>}
    </header>
  )
}

/** Uma pergunta por tela, com letra grande; Enter (ou OK) avança. */
function Pergunta({
  numero,
  rotulo,
  htmlFor,
  titulo,
  descricao,
  erro,
  aoEnviar,
  ocupado,
  rodape,
  children,
}: {
  numero: number
  /** Substitui "Pergunta X de 6" (ex.: "Confirmação"). */
  rotulo?: string
  htmlFor: string
  titulo: string
  descricao?: string
  erro: string | null
  aoEnviar: (evento: FormEvent) => void
  ocupado?: boolean
  /** Abaixo do botão OK (links e avisos pequenos). */
  rodape?: ReactNode
  children: ReactNode
}) {
  return (
    <form onSubmit={aoEnviar} noValidate className="pt-[4vh] lg:pt-[10vh]">
      <p className="tipo-rotulo flex items-center gap-1.5 text-volt-700">
        {rotulo ?? `Pergunta ${numero} de ${TOTAL_PERGUNTAS}`}
      </p>
      <h1 className="tipo-h2 mt-3 text-balance sm:tipo-h1">
        <label htmlFor={htmlFor}>{titulo}</label>
      </h1>
      {descricao && <p className="mt-2 text-[16px] text-suave">{descricao}</p>}
      <div className="mt-8">{children}</div>
      <MensagemErro erro={erro} />
      <div className="mt-8 flex items-center gap-4">
        <button type="submit" disabled={ocupado} className={classeBotaoGrande('volt', 'max-sm:w-full sm:min-w-40')}>
          OK <Check aria-hidden />
        </button>
        <span className="hidden text-[13px] text-suave lg:inline">
          ou aperte <b className="text-ink">Enter ↵</b>
        </span>
      </div>
      {rodape && <div className="mt-6">{rodape}</div>}
    </form>
  )
}


function BotaoAlterar({ aoAlterar }: { aoAlterar: () => void }) {
  return (
    <button type="button" onClick={aoAlterar} className="text-[14px] font-semibold text-volt-700 hover:text-ink">
      Alterar
    </button>
  )
}

function MensagemErro({ erro, className }: { erro: string | null; className?: string }) {
  if (!erro) return null
  return (
    <p role="alert" className={cn('mt-4 flex items-start gap-2 rounded-2xl bg-perigo-50 px-4 py-3 text-[15px] font-medium text-perigo', className)}>
      <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden /> {erro}
    </p>
  )
}

function AvisoFrete({ vip, valor, automatico }: { vip: boolean | null; valor: number; automatico: boolean }) {
  if (vip === null) return null
  return vip ? (
    <p className="flex items-start gap-3 rounded-[20px] bg-volt-50 p-4 text-[16px] leading-6 text-ink">
      <Truck className="mt-0.5 size-5 shrink-0 text-volt-700" aria-hidden />
      <span>
        Seu CEP tem <b>frete fixo de {formatarMoeda(valor)}</b>.
      </span>
    </p>
  ) : (
    <p className="flex items-start gap-3 rounded-[20px] bg-alerta-50 p-4 text-[16px] leading-6 text-ink">
      <Truck className="mt-0.5 size-5 shrink-0 text-alerta" aria-hidden />
      {automatico ? (
        <span>
          <b>Frete calculado pelo peso.</b> Assim que as cervejas entram na sua caixa, a gente mostra o valor do frete para o seu CEP —
          antes de você pagar.
        </span>
      ) : (
        <span>
          <b>Frete a cotar.</b> Vamos calcular e te mandar no WhatsApp o mais rápido possível, antes do fechamento do pedido.
        </span>
      )}
    </p>
  )
}

function CamposEndereco({ cliente, alterar }: { cliente: DadosCliente; alterar: (campo: keyof DadosCliente) => (valor: string) => void }) {
  const campo = (id: 'logradouro' | 'bairro' | 'cidade', rotulo: string, className: string, autoComplete?: string) => (
    <div className={className}>
      <label htmlFor={id} className="mb-1.5 block text-[14px] font-semibold">
        {rotulo}
      </label>
      <input id={id} autoComplete={autoComplete} value={cliente[id]} onChange={(e) => alterar(id)(e.target.value)} className={CLASSE_CAMPO} />
    </div>
  )
  return (
    <div className="grid grid-cols-6 gap-3">
      {campo('logradouro', 'Rua / Avenida', 'col-span-6', 'address-line1')}
      {campo('bairro', 'Bairro', 'col-span-6')}
      {campo('cidade', 'Cidade', 'col-span-4', 'address-level2')}
      <div className="col-span-2">
        <label htmlFor="uf" className="mb-1.5 block text-[14px] font-semibold">
          UF
        </label>
        <select id="uf" value={cliente.uf} onChange={(e) => alterar('uf')(e.target.value)} className={cn(CLASSE_CAMPO, 'px-3')}>
          <option value="">—</option>
          {UFS.map((uf) => (
            <option key={uf} value={uf}>
              {uf}
            </option>
          ))}
        </select>
      </div>
    </div>
  )
}

/** Barra fixa no rodapé (total + ação). O erro aparece logo acima, sempre visível. */
function BarraInferior({ erro, children }: { erro: string | null; children: ReactNode }) {
  return (
    <div className="fixed inset-x-0 bottom-0 z-20 px-4 pb-[max(16px,env(safe-area-inset-bottom))] max-lg:[body:has(:is(input,textarea):focus)_&]:hidden">
      <div className="mx-auto max-w-xl">
        {erro && (
          <div className="animar-passo mb-2 shadow-flutuante">
            <MensagemErro erro={erro} className="mt-0 bg-perigo-50" />
          </div>
        )}
        <div className="flex items-center gap-3 rounded-[24px] bg-ink py-3 pr-3 pl-5 shadow-flutuante">{children}</div>
      </div>
    </div>
  )
}

function PreVendaEncerrada({ dados }: { dados: PreVendaPublica }) {
  const { preVenda, loja } = dados
  return (
    <Moldura>
      <PerfilDaLoja className="mb-5" />
      <div className="animar-passo rounded-[28px] bg-ink p-8 text-center text-white">
        <Lock className="mx-auto size-10 text-volt" aria-hidden />
        <h1 className="tipo-h2 mt-4">{preVenda.titulo}</h1>
        <p className="mt-2 text-white/70">Esta pré-venda foi encerrada. Fique de olho no grupo para a próxima!</p>
        {loja.whatsapp && (
          <a
            href={linkWhatsapp(loja.whatsapp, `Oi! Vi a pré-venda "${preVenda.titulo}" e queria saber das próximas.`)}
            target="_blank"
            rel="noopener noreferrer"
            className={classeBotaoGrande('volt', 'mt-6 w-full')}
          >
            <MessageCircle aria-hidden /> Falar com a loja
          </a>
        )}
      </div>
    </Moldura>
  )
}
