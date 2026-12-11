'use client'

import { CircleAlert, CircleCheck, FlaskConical, LoaderCircle, Lock, Truck } from 'lucide-react'
import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react'

import type { OpcoesDoCartao, ResultadoCartao, SituacaoCartao } from '@/features/mercado-pago/cobranca'
import { cartaoDoPedido, conferirPagamentoCartao, pagarComCartao, parcelasDoCartao } from '@/features/mercado-pago/publico'
import { documentoValido } from '@/lib/documento'
import { formatarMoeda } from '@/lib/format'
import { cn } from '@/lib/utils'

import { CLASSE_CAMPO, classeBotaoGrande } from './estilos'

/** De quanto em quanto tempo a tela pergunta o resultado de um cartão em análise. */
const INTERVALO_MS = 5_000
const SDK = 'https://sdk.mercadopago.com/js/v2'

/**
 * Campos seguros do Mercado Pago (Secure Fields): número, validade e código de segurança são
 * quadros do próprio Mercado Pago — o que o cliente digita ali não passa pela loja. O formulário
 * entrega só um token de uso único.
 */
type TipoCampo = 'cardNumber' | 'expirationDate' | 'securityCode'
type CampoSeguro = {
  mount: (idDoAlvo: string) => CampoSeguro
  unmount: () => void
  on: <T = unknown>(evento: string, callback: (dados: T) => void) => CampoSeguro
  update: (opcoes: { settings?: unknown }) => void
}
type TokenDoCartao = { id: string; first_six_digits?: string; last_four_digits?: string }
type InstanciaMercadoPago = {
  fields: {
    create: (tipo: TipoCampo, opcoes: Record<string, unknown>) => CampoSeguro
    createCardToken: (dados: { cardholderName: string; identificationType: string; identificationNumber: string }) => Promise<TokenDoCartao>
  }
  getPaymentMethods: (dados: { bin: string }) => Promise<{ results?: Array<{ settings?: Array<{ card_number?: unknown; security_code?: unknown }> }> }>
}
type MercadoPago = new (publicKey: string, opcoes?: { locale?: string }) => InstanciaMercadoPago

declare global {
  interface Window {
    MercadoPago?: MercadoPago
    /** Identificador do aparelho que o script do Mercado Pago gera (antifraude). */
    MP_DEVICE_SESSION_ID?: string
  }
}

let carregando: Promise<void> | null = null
/** Carrega o script do Mercado Pago uma vez só (ele desenha os campos do cartão em quadros protegidos). */
function carregarSdk(): Promise<void> {
  if (window.MercadoPago) return Promise.resolve()
  carregando ??= new Promise<void>((resolve, reject) => {
    const script = document.createElement('script')
    script.src = SDK
    script.async = true
    script.onload = () => resolve()
    script.onerror = () => {
      carregando = null
      script.remove()
      reject(new Error('script do Mercado Pago não carregou'))
    }
    document.head.appendChild(script)
  })
  return carregando
}

const SEGURANCA = 'https://www.mercadopago.com/v2/security.js'
/**
 * Script antifraude do Mercado Pago: identifica o aparelho (window.MP_DEVICE_SESSION_ID), que vai no
 * cabeçalho X-meli-session-id do pagamento e ajuda na aprovação. Se não carregar, o pagamento segue sem ele.
 */
function carregarSeguranca() {
  if (window.MP_DEVICE_SESSION_ID || document.querySelector(`script[src="${SEGURANCA}"]`)) return
  const script = document.createElement('script')
  script.src = SEGURANCA
  script.async = true
  script.setAttribute('view', 'checkout')
  document.head.appendChild(script)
}

/** Cor da marca lida de globals.css (os campos do Mercado Pago só aceitam o valor, não a variável). */
function cor(token: string, reserva: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(token).trim() || reserva
}

type Disponivel = Extract<SituacaoCartao, { situacao: 'disponivel' }>
type Estado =
  | { tipo: 'carregando' }
  | { tipo: 'formulario'; cartao: Disponivel; aviso: string | null; tentativa: number }
  | { tipo: 'em_analise' }
  | { tipo: 'pago' }
  | { tipo: 'aguardando_frete' }
  | { tipo: 'bloqueado' }
  | { tipo: 'indisponivel' }

type CampoDoCartao = 'numero' | 'validade' | 'cvv'
const ERRO_DO_CAMPO: Record<CampoDoCartao, string> = {
  numero: 'Confira o número do cartão.',
  validade: 'Confira a validade (mês/ano).',
  cvv: 'Confira o código de segurança.',
}

/** Estado dos campos do Mercado Pago de uma tentativa (um formulário novo começa do zero). */
type Leitura = {
  tentativa: number
  pronto: boolean
  foco: CampoDoCartao | null
  erros: Partial<Record<CampoDoCartao, boolean>>
  /** Primeiros dígitos do cartão (o Mercado Pago avisa quando mudam): definem bandeira e parcelas. */
  bin: string | null
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
/**
 * O pagamento leva poucos segundos. Se o servidor demorar mais que isso (rede instável), a tela
 * passa para "Confirmando seu pagamento…" e confere sozinha — o cliente não fica preso num
 * botão girando nem é levado a pagar de novo.
 */
const ESPERA_PAGAMENTO_MS = 40_000
const SEM_CONEXAO = 'Sem conexão com a loja. Confira a internet e tente de novo — nada foi cobrado.'

/**
 * Cartão de crédito pelo Mercado Pago, dentro do link. Os campos do cartão são do Mercado Pago;
 * as parcelas e os valores vêm do servidor da loja (regra: o cliente paga os juros, a loja recebe
 * o valor integral). Aprovou, a tela troca para "Pagamento aprovado" na hora — a baixa é a mesma do PIX.
 */
export function CartaoCredito({
  pedidoId,
  aoMudar,
  aoAlterar,
}: {
  pedidoId: string
  aoMudar?: (situacao: 'pago' | 'aguardando_frete') => void
  /** O valor do pedido mudou enquanto a tela estava aberta: a página confere a caixa de novo. */
  aoAlterar?: () => void
}) {
  const prefixo = `cartao-${useId().replace(/[^\w-]/g, '')}`
  const [estado, setEstado] = useState<Estado>({ tipo: 'carregando' })
  /** O que os campos do Mercado Pago informam, preso ao formulário que os desenhou. */
  const [leitura, setLeitura] = useState<Leitura | null>(null)
  const [consulta, setConsulta] = useState<{ chave: string; resultado: OpcoesDoCartao } | null>(null)
  /** Aumenta para consultar as parcelas de novo (depois de um erro no pagamento). */
  const [rodada, setRodada] = useState(0)
  const [escolha, setEscolha] = useState(1)
  const [nome, setNome] = useState('')
  const [documento, setDocumento] = useState('')
  const [email, setEmail] = useState('')
  const [conferir, setConferir] = useState(false)
  const [enviando, setEnviando] = useState(false)
  const mercadoPago = useRef<InstanciaMercadoPago | null>(null)
  const avisado = useRef<string | null>(null)
  const tentativas = useRef(0)

  // Avisos para a página de fora guardados em ref: a página pode se redesenhar a qualquer momento
  // (ex.: o contador "Reenviar código" a cada segundo) com funções novas, e isso NUNCA pode
  // recriar os campos do cartão — no iPhone o formulário ficava piscando, como se recarregasse.
  const avisos = useRef({ aoMudar, aoAlterar })
  useEffect(() => {
    avisos.current = { aoMudar, aoAlterar }
  })

  const aplicar = useCallback((r: SituacaoCartao, aviso: string | null = null) => {
    if (r.situacao === 'disponivel') setEstado({ tipo: 'formulario', cartao: r, aviso, tentativa: ++tentativas.current })
    else if (r.situacao === 'pago' || r.situacao === 'aguardando_frete' || r.situacao === 'em_analise') setEstado({ tipo: r.situacao })
    else setEstado({ tipo: r.situacao === 'muitas_tentativas' ? 'bloqueado' : 'indisponivel' })
  }, [])

  const carregar = useCallback(
    (aviso: string | null = null) =>
      cartaoDoPedido(pedidoId)
        .then((r) => aplicar(r, aviso))
        .catch(() => setEstado({ tipo: 'indisponivel' })),
    [pedidoId, aplicar],
  )

  useEffect(() => {
    let ativo = true
    cartaoDoPedido(pedidoId)
      .then((r) => ativo && aplicar(r))
      .catch(() => ativo && setEstado({ tipo: 'indisponivel' }))
    return () => {
      ativo = false
    }
  }, [pedidoId, aplicar])

  /** Mostra um aviso acima do formulário sem apagar o que o cliente já digitou. */
  const avisar = useCallback((mensagem: string) => {
    setEstado((atual) => (atual.tipo === 'formulario' ? { ...atual, aviso: mensagem } : atual))
  }, [])

  const resolver = useCallback(
    (r: ResultadoCartao) => {
      if ('mensagem' in r) {
        // Recusado ou erro: os campos continuam preenchidos (cada tentativa gera um token novo).
        avisar(r.mensagem)
        setRodada((n) => n + 1)
      } else if (r.situacao === 'pago' || r.situacao === 'aguardando_frete' || r.situacao === 'em_analise') setEstado({ tipo: r.situacao })
      else if (r.situacao === 'muitas_tentativas') setEstado({ tipo: 'bloqueado' })
      else if (r.situacao === 'cancelado') setEstado({ tipo: 'indisponivel' })
      else {
        avisos.current.aoAlterar?.()
        void carregar('O valor do pedido mudou. Confira o novo valor e pague de novo — nada foi cobrado.')
      }
    },
    [avisar, carregar],
  )

  // Desenha os campos do Mercado Pago (número, validade, código) UMA vez por formulário: só uma
  // tentativa nova (valor do pedido mudou, volta da análise) ou outra Public Key os recria.
  const formulario = estado.tipo === 'formulario' ? estado : null
  const cartao = formulario?.cartao
  const publicKey = cartao?.publicKey
  const tentativa = formulario?.tentativa
  useEffect(() => {
    if (!publicKey || tentativa === undefined) return
    let ativo = true
    const campos: CampoSeguro[] = []

    carregarSeguranca()
    carregarSdk()
      .then(() => {
        if (!ativo || !window.MercadoPago) return
        const mp = new window.MercadoPago(publicKey, { locale: 'pt-BR' })
        const estilo = {
          height: '100%',
          fontSize: '18px',
          fontFamily: 'system-ui, -apple-system, Roboto, Helvetica, Arial, sans-serif',
          color: cor('--color-ink', '#0a0e14'),
          placeholderColor: cor('--color-sutil', '#9aa1ab'),
        }
        const ler = (mudar: (atual: Leitura) => Partial<Leitura>) => {
          if (!ativo) return
          setLeitura((anterior) => {
            const atual = anterior?.tentativa === tentativa ? anterior : { tentativa, pronto: false, foco: null, erros: {}, bin: null }
            return { ...atual, ...mudar(atual) }
          })
        }
        let prontos = 0
        const criar = (tipo: TipoCampo, chave: CampoDoCartao, opcoes: Record<string, unknown>) => {
          const campo = mp.fields.create(tipo, { ...opcoes, style: estilo }).mount(`${prefixo}-${chave}`)
          campos.push(campo)
          campo.on('ready', () => {
            if (++prontos === 3) ler(() => ({ pronto: true }))
          })
          campo.on('focus', () => ler(() => ({ foco: chave })))
          campo.on('blur', () => ler((atual) => ({ foco: atual.foco === chave ? null : atual.foco })))
          campo.on<{ errorMessages?: unknown[] }>('validityChange', ({ errorMessages }) => {
            ler((atual) => ({ erros: { ...atual.erros, [chave]: (errorMessages?.length ?? 0) > 0 } }))
          })
          campo.on('error', (erro) => console.error('[cartão] campo do Mercado Pago', chave, erro))
          return campo
        }
        const numero = criar('cardNumber', 'numero', { placeholder: '0000 0000 0000 0000', srLabel: 'Número do cartão', enableLuhnValidation: true })
        criar('expirationDate', 'validade', { placeholder: 'MM/AA', mode: 'short', srLabel: 'Validade do cartão' })
        const cvv = criar('securityCode', 'cvv', { placeholder: '123', srLabel: 'Código de segurança' })

        numero.on<{ bin?: string | null }>('binChange', async ({ bin: novo }) => {
          ler(() => ({ bin: novo ?? null }))
          if (!ativo || !novo) return
          try {
            // Tamanho do número e do código mudam por bandeira (Amex tem código de 4 dígitos).
            const ajuste = (await mp.getPaymentMethods({ bin: novo })).results?.[0]?.settings?.[0]
            if (!ativo || !ajuste) return
            if (ajuste.card_number) numero.update({ settings: ajuste.card_number })
            if (ajuste.security_code) cvv.update({ settings: ajuste.security_code })
          } catch {
            // sem o ajuste, os campos seguem com o padrão (16 dígitos e código de 3)
          }
        })
        mercadoPago.current = mp
      })
      .catch((e) => {
        console.error('[cartão] não foi possível abrir o formulário', e)
        if (ativo) setEstado({ tipo: 'indisponivel' })
      })

    return () => {
      ativo = false
      mercadoPago.current = null
      for (const campo of campos) {
        try {
          campo.unmount()
        } catch {
          // campo já removido pelo próprio Mercado Pago
        }
      }
    }
  }, [publicKey, tentativa, prefixo])

  // Parcelas do cartão digitado, calculadas pelo servidor (refaz se o valor do pedido mudar).
  const lido = leitura && leitura.tentativa === tentativa ? leitura : null
  const bin = lido?.bin ?? null
  const valorCartao = cartao?.valor
  const chaveParcelas = bin && valorCartao !== undefined ? `${bin}|${valorCartao}|${rodada}` : null
  useEffect(() => {
    if (!chaveParcelas || !bin) return
    let ativo = true
    parcelasDoCartao(pedidoId, bin)
      .then((resultado) => ativo && setConsulta({ chave: chaveParcelas, resultado }))
      .catch(() => ativo && setConsulta({ chave: chaveParcelas, resultado: { situacao: 'erro', mensagem: 'Sem conexão com a loja. Confira a internet.' } }))
    return () => {
      ativo = false
    }
  }, [chaveParcelas, bin, pedidoId])

  // Cartão em análise: pergunta o resultado de tempos em tempos e quando o cliente volta para a aba.
  const emAnalise = estado.tipo === 'em_analise'
  useEffect(() => {
    if (!emAnalise) return
    let ativo = true
    let ocupado = false
    async function conferirAnalise() {
      if (ocupado || document.visibilityState !== 'visible') return
      ocupado = true
      try {
        const r = await conferirPagamentoCartao(pedidoId)
        if (!ativo) return
        if (r === 'pago' || r === 'aguardando_frete') setEstado({ tipo: r })
        else if (r === 'expirado') void carregar('O pagamento no cartão não foi aprovado. Tente outro cartão ou pague com PIX.')
      } catch {
        // sem internet: tenta de novo na próxima volta
      } finally {
        ocupado = false
      }
    }
    const timer = window.setInterval(conferirAnalise, INTERVALO_MS)
    document.addEventListener('visibilitychange', conferirAnalise)
    return () => {
      ativo = false
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', conferirAnalise)
    }
  }, [emAnalise, pedidoId, carregar])

  useEffect(() => {
    if ((estado.tipo === 'pago' || estado.tipo === 'aguardando_frete') && avisado.current !== estado.tipo) {
      avisado.current = estado.tipo
      avisos.current.aoMudar?.(estado.tipo)
    }
  }, [estado.tipo])

  if (estado.tipo === 'pago') {
    return (
      <section className="animar-passo rounded-[24px] border-2 border-sucesso/30 bg-sucesso-50 p-6 text-center" role="status">
        <CircleCheck className="mx-auto size-12 text-sucesso" strokeWidth={1.75} aria-hidden />
        <h2 className="tipo-h2 mt-3">Pagamento aprovado!</h2>
        <p className="mt-1.5 text-[16px] text-ink/80">Seu cartão foi aprovado. Não precisa mandar comprovante — já está tudo certo por aqui. 🍺</p>
      </section>
    )
  }

  if (estado.tipo === 'aguardando_frete') {
    return (
      <section className="animar-passo rounded-[24px] border-2 border-sucesso/30 bg-sucesso-50 p-6" role="status">
        <p className="flex items-center gap-2 text-[18px] font-semibold text-sucesso">
          <CircleCheck className="size-6" aria-hidden /> Pagamento das cervejas aprovado!
        </p>
        <p className="mt-2 flex gap-2 text-[15px] text-ink/80">
          <Truck className="mt-0.5 size-5 shrink-0 text-suave" aria-hidden />
          Assim que cotarmos o frete, mandamos o valor e um novo link de pagamento no seu WhatsApp.
        </p>
      </section>
    )
  }

  if (estado.tipo === 'em_analise') {
    return (
      <section className="rounded-[24px] border border-linha bg-superficie p-6 text-center" role="status">
        <LoaderCircle className="mx-auto size-10 animate-spin text-suave" aria-hidden />
        <h2 className="tipo-h2 mt-3">Confirmando seu pagamento…</h2>
        <p className="mt-1.5 text-[15px] text-suave">
          O banco do cartão está analisando a compra. Esta tela atualiza sozinha — não pague de novo enquanto isso.
        </p>
      </section>
    )
  }

  if (estado.tipo === 'bloqueado' || estado.tipo === 'indisponivel') {
    return (
      <section className="rounded-[24px] border border-linha bg-superficie p-6 text-center">
        <CircleAlert className="mx-auto size-10 text-alerta" strokeWidth={1.75} aria-hidden />
        <h2 className="tipo-h2 mt-3">{estado.tipo === 'bloqueado' ? 'Muitas tentativas no cartão' : 'Cartão indisponível agora'}</h2>
        <p className="mt-1.5 text-[15px] text-suave">
          {estado.tipo === 'bloqueado'
            ? 'Por segurança, paramos as tentativas no cartão por enquanto. Pague com PIX ou tente o cartão mais tarde.'
            : 'Não conseguimos abrir o pagamento com cartão. Pague com PIX — a confirmação é na hora.'}
        </p>
      </section>
    )
  }

  if (!formulario || !cartao) {
    return (
      <section className="grid place-items-center gap-3 rounded-[24px] border border-linha bg-superficie px-4 py-12 text-center" aria-busy>
        <LoaderCircle className="size-8 animate-spin text-suave" aria-hidden />
        <p className="text-[15px] text-suave">Abrindo o pagamento seguro…</p>
      </section>
    )
  }

  const pronto = lido?.pronto ?? false
  const foco = lido?.foco ?? null
  const errosDoCartao = lido?.erros ?? {}
  const parcelas = consulta && consulta.chave === chaveParcelas ? consulta.resultado : null
  const buscandoParcelas = chaveParcelas !== null && parcelas === null
  const opcoes = parcelas?.situacao === 'ok' ? parcelas.opcoes : []
  const opcao = opcoes.find((o) => o.parcelas === escolha) ?? opcoes.find((o) => o.parcelas === 1) ?? null
  const total = opcao?.total ?? cartao.valor
  const acrescimo = Math.round((total - cartao.devido) * 100) / 100

  const digitosDoc = documento.replace(/\D/g, '')
  const erroNome = nome.trim().length < 3 ? 'Escreva o nome como está no cartão.' : null
  const erroDoc = documentoValido(digitosDoc) ? null : 'Confira o CPF ou CNPJ do titular do cartão.'
  const pedeEmail = !cartao.emailFormulario
  const erroEmail = pedeEmail && !EMAIL.test(email.trim()) ? 'Confira o e-mail.' : null

  async function pagar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!cartao || enviando) return
    setConferir(true)
    if (erroNome || erroDoc || erroEmail) return
    const mp = mercadoPago.current
    if (!mp || !bin || !opcao) {
      avisar('Digite o número do cartão e escolha as parcelas.')
      return
    }
    setEnviando(true)
    try {
      let token: TokenDoCartao
      try {
        token = await mp.fields.createCardToken({
          cardholderName: nome.trim(),
          identificationType: digitosDoc.length === 11 ? 'CPF' : 'CNPJ',
          identificationNumber: digitosDoc,
        })
      } catch (erro) {
        console.warn('[cartão] token do Mercado Pago', erro)
        avisar('Confira o número, a validade e o código de segurança do cartão.')
        return
      }
      // O número mudou depois das parcelas aparecerem: refaz a conta antes de cobrar.
      if (token.first_six_digits && token.first_six_digits !== bin.slice(0, 6)) {
        avisar('O número do cartão mudou. Confira as parcelas e toque em pagar de novo.')
        setRodada((n) => n + 1)
        return
      }
      let respondeu = false
      const espera = window.setTimeout(() => {
        if (!respondeu) setEstado((atual) => (atual.tipo === 'formulario' ? { tipo: 'em_analise' } : atual))
      }, ESPERA_PAGAMENTO_MS)
      const resultado = await pagarComCartao(pedidoId, {
        valor: opcao.cobrado,
        token: token.id,
        bin,
        parcelas: opcao.parcelas,
        // E-mail já no cadastro: vale o do servidor.
        email: pedeEmail ? email.trim() : null,
        documento: { tipo: digitosDoc.length === 11 ? 'CPF' : 'CNPJ', numero: digitosDoc },
        finalCartao: token.last_four_digits ?? null,
        aparelho: window.MP_DEVICE_SESSION_ID ?? null,
      }).catch((): ResultadoCartao => ({ situacao: 'erro', mensagem: SEM_CONEXAO }))
      respondeu = true
      window.clearTimeout(espera)
      resolver(resultado)
    } finally {
      setEnviando(false)
    }
  }

  const caixaSegura = (chave: CampoDoCartao) =>
    cn(
      'block h-14 w-full rounded-2xl border border-linha bg-superficie px-4 transition-colors [&_iframe]:block [&_iframe]:!h-full [&_iframe]:!w-full',
      foco === chave && 'border-ink ring-4 ring-volt/25',
      errosDoCartao[chave] && foco !== chave && 'border-perigo',
    )
  const erroSeguro = (chave: CampoDoCartao) =>
    errosDoCartao[chave] && foco !== chave ? <p className="mt-1.5 text-[14px] text-perigo">{ERRO_DO_CAMPO[chave]}</p> : null
  const erroDoCampo = (erro: string | null) => (conferir && erro ? <p className="mt-1.5 text-[14px] text-perigo">{erro}</p> : null)

  return (
    <section className="rounded-[24px] border border-linha bg-superficie p-5">
      <h2 className="tipo-h2">Pague com cartão de crédito</h2>

      <div className="mt-4 rounded-2xl bg-papel p-4">
        <p className="tipo-rotulo text-suave">{cartao.pago > 0 ? 'Falta pagar' : 'Valor no cartão'}</p>
        <p className="tipo-numero mt-1 text-[40px] leading-none">{formatarMoeda(total)}</p>
        {opcao && opcao.parcelas > 1 && (
          <p className="mt-1.5 text-[16px] font-semibold text-ink">
            em {opcao.parcelas}x de {formatarMoeda(opcao.valorParcela)}
          </p>
        )}
        {acrescimo > 0 && (
          <p className="mt-2 text-[14px] text-suave">
            {formatarMoeda(cartao.devido)} do pedido + {formatarMoeda(acrescimo)} de acréscimo do cartão. No PIX não tem acréscimo.
          </p>
        )}
        {cartao.pago > 0 && <p className="mt-2 text-[14px] text-suave">Você já pagou {formatarMoeda(cartao.pago)} deste pedido.</p>}
      </div>

      {cartao.teste && (
        <p className="mt-3 flex items-start gap-2 rounded-2xl border border-alerta/25 bg-alerta-50 p-3 text-[14px] text-ink/80">
          <FlaskConical className="mt-0.5 size-4 shrink-0 text-alerta" aria-hidden />
          <span>
            <b className="text-alerta">Modo de teste.</b> Use um cartão de teste do Mercado Pago — nada é cobrado de verdade.
          </span>
        </p>
      )}

      {formulario.aviso && (
        <p className="mt-3 flex items-start gap-2 rounded-2xl border border-perigo/25 bg-perigo-50 p-3 text-[15px] text-ink/85" role="alert">
          <CircleAlert className="mt-0.5 size-5 shrink-0 text-perigo" aria-hidden />
          <span>{formulario.aviso}</span>
        </p>
      )}

      <form onSubmit={pagar} noValidate className="mt-4 space-y-4">
        <div>
          <p className="mb-1.5 text-[15px] font-medium text-ink">Número do cartão</p>
          <div id={`${prefixo}-numero`} className={caixaSegura('numero')} />
          {erroSeguro('numero')}
          {parcelas && parcelas.situacao !== 'ok' && <p className="mt-1.5 text-[14px] text-perigo">{parcelas.mensagem}</p>}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <p className="mb-1.5 text-[15px] font-medium text-ink">Validade</p>
            <div id={`${prefixo}-validade`} className={caixaSegura('validade')} />
            {erroSeguro('validade')}
          </div>
          <div>
            <p className="mb-1.5 text-[15px] font-medium text-ink">Código de segurança</p>
            <div id={`${prefixo}-cvv`} className={caixaSegura('cvv')} />
            {erroSeguro('cvv')}
          </div>
        </div>

        <div>
          <label htmlFor={`${prefixo}-nome`} className="mb-1.5 block text-[15px] font-medium text-ink">
            Nome do titular (como está no cartão)
          </label>
          <input
            id={`${prefixo}-nome`}
            autoComplete="cc-name"
            value={nome}
            onChange={(e) => setNome(e.target.value)}
            maxLength={80}
            className={CLASSE_CAMPO}
          />
          {erroDoCampo(erroNome)}
        </div>

        <div>
          <label htmlFor={`${prefixo}-documento`} className="mb-1.5 block text-[15px] font-medium text-ink">
            CPF ou CNPJ do titular
          </label>
          <input
            id={`${prefixo}-documento`}
            inputMode="numeric"
            autoComplete="off"
            value={documento}
            onChange={(e) => setDocumento(e.target.value.replace(/[^\d.\-/ ]/g, ''))}
            maxLength={18}
            className={CLASSE_CAMPO}
          />
          {erroDoCampo(erroDoc)}
        </div>

        {pedeEmail && (
          <div>
            <label htmlFor={`${prefixo}-email`} className="mb-1.5 block text-[15px] font-medium text-ink">
              Seu e-mail
            </label>
            <input
              id={`${prefixo}-email`}
              type="email"
              inputMode="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              maxLength={120}
              className={CLASSE_CAMPO}
            />
            {erroDoCampo(erroEmail)}
          </div>
        )}

        <div>
          <label htmlFor={`${prefixo}-parcelas`} className="mb-1.5 block text-[15px] font-medium text-ink">
            Parcelas
          </label>
          <select
            id={`${prefixo}-parcelas`}
            value={opcao?.parcelas ?? ''}
            onChange={(e) => setEscolha(Number(e.target.value))}
            disabled={opcoes.length === 0}
            className={cn(CLASSE_CAMPO, 'px-3 disabled:text-sutil')}
          >
            {opcoes.length === 0 ? (
              <option value="">
                {buscandoParcelas ? 'Calculando as parcelas…' : `Em até ${cartao.parcelasMax}x — digite o número do cartão`}
              </option>
            ) : (
              opcoes.map((o) => (
                <option key={o.parcelas} value={o.parcelas}>
                  {o.parcelas === 1
                    ? `1x de ${formatarMoeda(o.total)}`
                    : `${o.parcelas}x de ${formatarMoeda(o.valorParcela)} (total ${formatarMoeda(o.total)})`}
                </option>
              ))
            )}
          </select>
        </div>

        <button type="submit" disabled={!pronto || enviando || buscandoParcelas} className={classeBotaoGrande('volt', 'w-full')}>
          {enviando ? (
            <>
              <LoaderCircle className="animate-spin" aria-hidden /> Processando…
            </>
          ) : !pronto ? (
            <>
              <LoaderCircle className="animate-spin" aria-hidden /> Abrindo o pagamento seguro…
            </>
          ) : opcao && opcao.parcelas > 1 ? (
            `Pagar ${opcao.parcelas}x de ${formatarMoeda(opcao.valorParcela)}`
          ) : (
            `Pagar ${formatarMoeda(total)}`
          )}
        </button>
      </form>

      <p className="mt-4 flex items-center justify-center gap-2 text-center text-[13px] text-sutil">
        <Lock className="size-3.5 shrink-0" aria-hidden /> Pagamento processado pelo Mercado Pago. Os dados do cartão não passam pela loja.
      </p>
    </section>
  )
}
