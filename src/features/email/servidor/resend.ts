import 'server-only'

import { classificarErroResend, esperaDoLimite, mascararEmailsNoTexto, type TipoErroResend } from './regras'

/**
 * Cliente da API REST do Resend (fetch puro, sem SDK).
 *   • Limite: 10 req/s POR TIME (somando todas as chaves, inclusive da outra marca que divide a
 *     conta) → aqui no máximo ~4,5 req/s, em fila única por instância do servidor.
 *   • 429 de ritmo: espera retry-after/ratelimit-reset e tenta de novo (até 3 vezes). 429 de cota
 *     (daily/monthly_quota_exceeded) NÃO é repetido: quem segura a fila é o CRM.
 *   • Falha de rede/5xx: só repete o que é seguro repetir (GET/PATCH/DELETE ou com Idempotency-Key).
 * Nunca loga a chave nem o corpo enviado (tem e-mail de cliente).
 * Docs: https://resend.com/docs/api-reference/introduction
 */

const BASE = 'https://api.resend.com'
const INTERVALO_MS = 220
const ESPERA_MS = 20_000
const TENTATIVAS = 3

export class ErroResend extends Error {
  constructor(
    mensagem: string,
    readonly tipo: TipoErroResend,
    readonly status: number,
    readonly codigo: string | null,
    /** Mensagem original do Resend (inglês), para decidir casos como "já existe". */
    readonly original: string,
    /**
     * O pedido PODE ter sido feito no Resend: a última resposta foi timeout/rede/5xx, ou uma
     * repetição anterior desta mesma chamada foi (ex.: timeout e depois 429). Recusa certa = false.
     */
    readonly incerto: boolean = tipo === 'fora_do_ar',
  ) {
    super(mensagem)
    this.name = 'ErroResend'
  }
}

export const ehErroResend = (e: unknown, ...tipos: TipoErroResend[]): e is ErroResend =>
  e instanceof ErroResend && (tipos.length === 0 || tipos.includes(e.tipo))

const pausa = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

// Fila única: uma chamada a cada INTERVALO_MS (por instância).
let fila: Promise<void> = Promise.resolve()
let ultimaChamada = 0
function aguardarVez(): Promise<void> {
  const vez = fila.then(async () => {
    const espera = ultimaChamada + INTERVALO_MS - Date.now()
    if (espera > 0) await pausa(espera)
    ultimaChamada = Date.now()
  })
  fila = vez.catch(() => undefined)
  return vez
}

type Metodo = 'GET' | 'POST' | 'PATCH' | 'DELETE'
type Opcoes = { idempotencia?: string; esperaMs?: number }

export type ClienteResend = {
  get<T>(caminho: string, opcoes?: Opcoes): Promise<T>
  post<T>(caminho: string, corpo?: unknown, opcoes?: Opcoes): Promise<T>
  patch<T>(caminho: string, corpo?: unknown, opcoes?: Opcoes): Promise<T>
  delete<T>(caminho: string, opcoes?: Opcoes): Promise<T>
}

async function chamar<T>(chave: string, metodo: Metodo, caminho: string, corpo: unknown, opcoes: Opcoes = {}): Promise<T> {
  const podeRepetir = metodo !== 'POST' || Boolean(opcoes.idempotencia)
  // Alguma repetição desta chamada ficou sem resposta certa (o pedido pode ter sido feito).
  let incerto = false
  for (let tentativa = 0; ; tentativa++) {
    await aguardarVez()
    let resposta: Response
    try {
      resposta = await fetch(`${BASE}${caminho}`, {
        method: metodo,
        headers: {
          Authorization: `Bearer ${chave}`,
          Accept: 'application/json',
          'User-Agent': 'prometheus-crm',
          ...(corpo === undefined ? {} : { 'Content-Type': 'application/json' }),
          ...(opcoes.idempotencia ? { 'Idempotency-Key': opcoes.idempotencia } : {}),
        },
        body: corpo === undefined ? undefined : JSON.stringify(corpo),
        cache: 'no-store',
        redirect: 'manual',
        signal: AbortSignal.timeout(opcoes.esperaMs ?? ESPERA_MS),
      })
    } catch (e) {
      if (podeRepetir && tentativa < TENTATIVAS - 1) {
        incerto = true
        await pausa(1000 * 2 ** tentativa)
        continue
      }
      const demorou = e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError')
      throw new ErroResend(demorou ? 'O Resend demorou demais para responder.' : 'Não foi possível falar com o Resend.', 'fora_do_ar', 0, null, '')
    }

    const textoResposta = await resposta.text().catch(() => '')
    let json: unknown = null
    try {
      json = textoResposta ? JSON.parse(textoResposta) : null
    } catch {
      json = null
    }
    if (resposta.ok) return (json ?? {}) as T

    const erroBruto = (json && typeof json === 'object' ? json : {}) as { name?: unknown; message?: unknown }
    const codigo = typeof erroBruto.name === 'string' ? erroBruto.name : null
    const original = typeof erroBruto.message === 'string' ? erroBruto.message : textoResposta.slice(0, 300)
    const { tipo, mensagem } = classificarErroResend(resposta.status, codigo, original)

    if (tipo === 'limite' && tentativa < TENTATIVAS - 1) {
      const espera = esperaDoLimite({ retryAfter: resposta.headers.get('retry-after'), reset: resposta.headers.get('ratelimit-reset') }, tentativa)
      await pausa(espera + Math.floor(Math.random() * 200))
      continue
    }
    if (tipo === 'fora_do_ar' && podeRepetir && tentativa < TENTATIVAS - 1) {
      incerto = true
      await pausa(1000 * 2 ** tentativa)
      continue
    }
    throw new ErroResend(mensagem, tipo, resposta.status, codigo, original, incerto || tipo === 'fora_do_ar')
  }
}

export function clienteResend(chave: string): ClienteResend {
  return {
    get: (caminho, opcoes) => chamar(chave, 'GET', caminho, undefined, opcoes),
    post: (caminho, corpo, opcoes) => chamar(chave, 'POST', caminho, corpo ?? {}, opcoes),
    patch: (caminho, corpo, opcoes) => chamar(chave, 'PATCH', caminho, corpo ?? {}, opcoes),
    delete: (caminho, opcoes) => chamar(chave, 'DELETE', caminho, undefined, opcoes),
  }
}

/**
 * Para mensagens de erro na tela, no banco, nos logs e no resumo da rodada (ErroResend já vem em
 * português). E-mails no meio do texto (do Resend ou do banco) saem mascarados.
 */
export function mensagemDoErro(e: unknown, padrao = 'Erro inesperado ao falar com o Resend.'): string {
  if (e instanceof ErroResend) return mascararEmailsNoTexto(e.message)
  if (e instanceof Error && e.message) return mascararEmailsNoTexto(e.message.slice(0, 300))
  return padrao
}

/** Para console.error: status/código do Resend ou a mensagem (mascarada), nunca o objeto inteiro. */
export function resumoDoErro(e: unknown): string {
  if (e instanceof ErroResend) return `${e.status} ${e.codigo ?? e.tipo} ${mensagemDoErro(e)}`
  return mensagemDoErro(e, mascararEmailsNoTexto(String(e).slice(0, 300)))
}

/** Lista paginada do Resend ({ data, has_more }), até `maximo` itens. */
export async function listarTudo<T extends { id: string }>(cliente: ClienteResend, caminho: string, maximo = 1000): Promise<T[]> {
  const itens: T[] = []
  let depois: string | null = null
  const separador = caminho.includes('?') ? '&' : '?'
  do {
    const pagina: { data?: T[]; has_more?: boolean } = await cliente.get(
      `${caminho}${separador}limit=100${depois ? `&after=${encodeURIComponent(depois)}` : ''}`,
    )
    const dados = pagina.data ?? []
    itens.push(...dados)
    depois = pagina.has_more && dados.length > 0 ? dados[dados.length - 1].id : null
  } while (depois && itens.length < maximo)
  return itens
}
