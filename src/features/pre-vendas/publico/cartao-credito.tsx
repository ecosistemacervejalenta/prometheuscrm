'use client'

import { CircleAlert, CircleCheck, FlaskConical, LoaderCircle, Lock, Truck } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'

import type { ResultadoCartao, SituacaoCartao } from '@/features/mercado-pago/cobranca'
import { cartaoDoPedido, conferirPagamentoCartao, pagarComCartao } from '@/features/mercado-pago/publico'
import { formatarMoeda } from '@/lib/format'

/** De quanto em quanto tempo a tela pergunta o resultado de um cartão em análise. */
const INTERVALO_MS = 5_000
const SDK = 'https://sdk.mercadopago.com/js/v2'

/** O que o formulário do Mercado Pago entrega: o token de uso único, nunca o número do cartão. */
type DadosDoFormulario = {
  token: string
  payment_method_id: string
  installments: number
  payer?: { email?: string; identification?: { type?: string; number?: string } }
}
type DadosExtras = { lastFourDigits?: string; paymentTypeId?: string }
type Formulario = { unmount: () => void }
type MercadoPago = new (
  publicKey: string,
  opcoes?: { locale?: string },
) => { bricks: () => { create: (tipo: 'cardPayment', idDoAlvo: string, config: unknown) => Promise<Formulario> } }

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

/** Cor da marca lida de globals.css (o formulário do Mercado Pago só aceita o valor, não a variável). */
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

let proximoAlvo = 0

/**
 * Cartão de crédito pelo Mercado Pago, dentro do link: o formulário é o do próprio Mercado Pago
 * (os dados do cartão não passam pela loja) e o valor vem do servidor. Aprovou, a tela troca para
 * "Pagamento aprovado" na hora — a baixa do pedido é a mesma do PIX.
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
  const [estado, setEstado] = useState<Estado>({ tipo: 'carregando' })
  /** Tentativa cujo formulário já apareceu (enquanto não aparece, a tela mostra "carregando"). */
  const [prontoEm, setProntoEm] = useState<number | null>(null)
  const moldura = useRef<HTMLDivElement>(null)
  const avisado = useRef<string | null>(null)
  const tentativas = useRef(0)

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

  const resolver = useCallback(
    (r: ResultadoCartao, cartao: Disponivel) => {
      if ('mensagem' in r) {
        // Recusado ou erro: formulário novo (o token do cartão vale uma vez só), com o motivo acima.
        setEstado({ tipo: 'formulario', cartao, aviso: r.mensagem, tentativa: ++tentativas.current })
      } else if (r.situacao === 'pago' || r.situacao === 'aguardando_frete' || r.situacao === 'em_analise') setEstado({ tipo: r.situacao })
      else if (r.situacao === 'muitas_tentativas') setEstado({ tipo: 'bloqueado' })
      else if (r.situacao === 'cancelado') setEstado({ tipo: 'indisponivel' })
      else {
        aoAlterar?.()
        void carregar('O valor do pedido mudou. Confira o novo valor e pague de novo — nada foi cobrado.')
      }
    },
    [aoAlterar, carregar],
  )

  // Desenha o formulário do Mercado Pago a cada tentativa (cada uma no seu próprio alvo).
  const formulario = estado.tipo === 'formulario' ? estado : null
  const cartao = formulario?.cartao
  const tentativa = formulario?.tentativa
  useEffect(() => {
    const base = moldura.current
    if (!cartao || tentativa === undefined || !base) return
    let ativo = true
    let controle: Formulario | null = null
    const alvo = document.createElement('div')
    alvo.id = `cartao-mercado-pago-${++proximoAlvo}`
    base.appendChild(alvo)

    const ink = cor('--color-ink', '#0a0e14')
    const config = {
      initialization: {
        amount: cartao.valor,
        ...(cartao.emailFormulario ? { payer: { email: cartao.emailFormulario } } : {}),
      },
      customization: {
        paymentMethods: { minInstallments: 1, maxInstallments: cartao.parcelasMax, types: { excluded: ['debit_card'] } },
        visual: {
          hideFormTitle: true,
          texts: { formSubmit: 'Pagar' },
          style: {
            theme: 'default',
            customVariables: {
              formBackgroundColor: cor('--color-superficie', '#ffffff'),
              inputBackgroundColor: cor('--color-superficie', '#ffffff'),
              textPrimaryColor: ink,
              textSecondaryColor: cor('--color-suave', '#6b7280'),
              baseColor: ink,
              baseColorFirstVariant: cor('--color-ink-700', '#212937'),
              baseColorSecondVariant: cor('--color-ink-600', '#343e4f'),
              buttonTextColor: '#ffffff',
              errorColor: cor('--color-perigo', '#e5484d'),
              successColor: cor('--color-sucesso', '#1fa36b'),
              outlinePrimaryColor: cor('--color-linha-forte', '#d5d9df'),
              outlineSecondaryColor: cor('--color-linha', '#e6e8ec'),
              borderRadiusSmall: '8px',
              borderRadiusMedium: '16px',
              borderRadiusLarge: '16px',
              formPadding: '0px',
            },
          },
        },
      },
      callbacks: {
        onReady: () => ativo && setProntoEm(tentativa),
        onError: (erro: { type?: string; message?: string; cause?: string }) => {
          console.error('[cartão] formulário do Mercado Pago', erro?.cause ?? erro?.message ?? erro)
          if (ativo && erro?.type === 'critical') setEstado({ tipo: 'indisponivel' })
        },
        onSubmit: async (dados: DadosDoFormulario, extras?: DadosExtras) => {
          if (extras?.paymentTypeId === 'debit_card') {
            resolver({ situacao: 'erro', mensagem: 'Este é um cartão de débito. Use um cartão de crédito ou pague com PIX.' }, cartao)
            return
          }
          const doc = dados.payer?.identification
          const numeroDoc = (doc?.number ?? '').replace(/\D/g, '')
          const resultado = await pagarComCartao(pedidoId, {
            valor: cartao.valor,
            token: dados.token,
            bandeira: dados.payment_method_id,
            tipo: extras?.paymentTypeId === 'prepaid_card' ? 'prepaid_card' : 'credit_card',
            parcelas: dados.installments,
            // E-mail já no cadastro: vale o do servidor (o formulário recebeu só um endereço do pedido).
            email: cartao.emailFormulario ? null : (dados.payer?.email ?? null),
            documento: (doc?.type === 'CPF' || doc?.type === 'CNPJ') && numeroDoc ? { tipo: doc.type, numero: numeroDoc } : null,
            finalCartao: extras?.lastFourDigits ?? null,
            aparelho: window.MP_DEVICE_SESSION_ID ?? null,
          }).catch(
            (): ResultadoCartao => ({ situacao: 'erro', mensagem: 'Sem conexão com a loja. Confira a internet e tente de novo — nada foi cobrado.' }),
          )
          if (ativo) resolver(resultado, cartao)
        },
      },
    }

    carregarSeguranca()
    carregarSdk()
      .then(async () => {
        if (!ativo || !window.MercadoPago) return
        const criado = await new window.MercadoPago(cartao.publicKey, { locale: 'pt-BR' }).bricks().create('cardPayment', alvo.id, config)
        if (ativo) controle = criado
        else criado.unmount()
      })
      .catch((e) => {
        console.error('[cartão] não foi possível abrir o formulário', e)
        if (ativo) setEstado({ tipo: 'indisponivel' })
      })

    return () => {
      ativo = false
      try {
        controle?.unmount()
      } catch {
        // formulário já removido pelo próprio Mercado Pago
      }
      alvo.remove()
    }
  }, [cartao, tentativa, pedidoId, resolver])

  // Cartão em análise: pergunta o resultado de tempos em tempos e quando o cliente volta para a aba.
  const emAnalise = estado.tipo === 'em_analise'
  useEffect(() => {
    if (!emAnalise) return
    let ativo = true
    let ocupado = false
    async function conferir() {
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
    const timer = window.setInterval(conferir, INTERVALO_MS)
    document.addEventListener('visibilitychange', conferir)
    return () => {
      ativo = false
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', conferir)
    }
  }, [emAnalise, pedidoId, carregar])

  useEffect(() => {
    if ((estado.tipo === 'pago' || estado.tipo === 'aguardando_frete') && avisado.current !== estado.tipo) {
      avisado.current = estado.tipo
      aoMudar?.(estado.tipo)
    }
  }, [estado.tipo, aoMudar])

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

  const pronto = formulario !== null && prontoEm === formulario.tentativa
  const acrescimo = cartao ? Math.round((cartao.valor - cartao.devido) * 100) / 100 : 0
  return (
    <section className="rounded-[24px] border border-linha bg-superficie p-5" aria-busy={!pronto}>
      <h2 className="tipo-h2">Pague com cartão de crédito</h2>

      {cartao && (
        <div className="mt-4 rounded-2xl bg-papel p-4">
          <p className="tipo-rotulo text-suave">{cartao.pago > 0 ? 'Falta pagar' : 'Valor no cartão'}</p>
          <p className="tipo-numero mt-1 text-[40px] leading-none">{formatarMoeda(cartao.valor)}</p>
          {acrescimo > 0 && (
            <p className="mt-2 text-[14px] text-suave">
              {formatarMoeda(cartao.devido)} do pedido + {formatarMoeda(acrescimo)} de acréscimo do cartão. No PIX não tem acréscimo.
            </p>
          )}
          {cartao.pago > 0 && <p className="mt-2 text-[14px] text-suave">Você já pagou {formatarMoeda(cartao.pago)} deste pedido.</p>}
          {cartao.parcelasMax > 1 && (
            <p className="mt-2 text-[14px] text-suave">Em até {cartao.parcelasMax}x — as parcelas e o total aparecem depois do número do cartão.</p>
          )}
        </div>
      )}

      {cartao?.teste && (
        <p className="mt-3 flex items-start gap-2 rounded-2xl border border-alerta/25 bg-alerta-50 p-3 text-[14px] text-ink/80">
          <FlaskConical className="mt-0.5 size-4 shrink-0 text-alerta" aria-hidden />
          <span>
            <b className="text-alerta">Modo de teste.</b> Use um cartão de teste do Mercado Pago — nada é cobrado de verdade.
          </span>
        </p>
      )}

      {formulario?.aviso && (
        <p className="mt-3 flex items-start gap-2 rounded-2xl border border-perigo/25 bg-perigo-50 p-3 text-[15px] text-ink/85" role="alert">
          <CircleAlert className="mt-0.5 size-5 shrink-0 text-perigo" aria-hidden />
          <span>{formulario.aviso}</span>
        </p>
      )}

      {!pronto && (
        <div className="mt-4 grid place-items-center gap-3 rounded-2xl bg-papel px-4 py-12 text-center">
          <LoaderCircle className="size-8 animate-spin text-suave" aria-hidden />
          <p className="text-[15px] text-suave">Abrindo o pagamento seguro…</p>
        </div>
      )}
      {/* O Mercado Pago desenha o formulário aqui dentro. */}
      <div ref={moldura} className={pronto ? 'mt-4' : 'h-0 overflow-hidden'} />

      <p className="mt-4 flex items-center justify-center gap-2 text-center text-[13px] text-sutil">
        <Lock className="size-3.5 shrink-0" aria-hidden /> Pagamento processado pelo Mercado Pago. Os dados do cartão não passam pela loja.
      </p>
    </section>
  )
}
