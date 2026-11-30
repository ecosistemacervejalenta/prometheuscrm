/**
 * Cota do Resend — leitura do uso gravado pelo servidor (email_config.uso, lido a cada rodada do
 * envio, a cada 5 min). Plano grátis (docs: resend.com/docs/knowledge-base/account-quotas-and-limits):
 *   • e-mails avulsos (API /emails — testes e rotinas): 100 por dia e 3.000 por mês; o dia zera
 *     00:00 UTC (21h em Brasília) e acima disso o Resend recusa o e-mail;
 *   • campanhas (Broadcast): NÃO entram nessa conta — o limite é de 1.000 contatos na conta.
 * A conta do Resend é dividida com a outra marca: os números são da conta inteira.
 * Arquivo puro (sem 'server-only'): a página lê no servidor e o navegador desenha.
 */

export type MedidaDeUso = { usado: number; limite: number; zeraEm: string | null }

const numero = (v: unknown): number | null => {
  const n = typeof v === 'string' ? Number(v) : v
  return typeof n === 'number' && Number.isFinite(n) ? n : null
}

/** Lê { used, limit, resets_at } de forma tolerante (o limite do plano entra quando o Resend não diz). */
export function lerMedida(valor: unknown, limitePadrao: number): MedidaDeUso | null {
  if (!valor || typeof valor !== 'object') return null
  const v = valor as Record<string, unknown>
  const usado = numero(v.used ?? v.usado)
  if (usado === null) return null
  const limite = numero(v.limit ?? v.limite) ?? limitePadrao
  const zera = v.resets_at ?? v.reset_at ?? null
  return { usado, limite: limite > 0 ? limite : limitePadrao, zeraEm: typeof zera === 'string' ? zera : null }
}

type Periodo = 'dia' | 'mes'

/** Dia ou mês do calendário UTC (o Resend zera a cota 00:00 UTC). */
function periodoUtc(ms: number, periodo: Periodo): number {
  if (periodo === 'dia') return Math.floor(ms / 86_400_000)
  const d = new Date(ms)
  return d.getUTCFullYear() * 12 + d.getUTCMonth()
}

/**
 * A leitura é de antes da virada? Pela hora que o Resend deu (`resets_at`) ou, sem ela, pelo dia
 * (ou mês) UTC da leitura — como o servidor faz (mesmoDiaUtc / mesmoMesUtc).
 */
function jaZerou(medida: MedidaDeUso, lidaEm: string | null, agora: number, periodo: Periodo): boolean {
  const zera = medida.zeraEm ? Date.parse(medida.zeraEm) : Number.NaN
  if (Number.isFinite(zera)) return agora >= zera
  const lida = lidaEm ? Date.parse(lidaEm) : Number.NaN
  return Number.isFinite(lida) && periodoUtc(lida, periodo) < periodoUtc(agora, periodo)
}

/** Depois da virada, até a próxima leitura: nada usado e sem hora de virada (a que havia passou). */
function aplicarVirada(medida: MedidaDeUso | null, lidaEm: string | null, agora: number, periodo: Periodo): MedidaDeUso | null {
  if (!medida || !jaZerou(medida, lidaEm, agora, periodo)) return medida
  return { usado: 0, limite: medida.limite, zeraEm: null }
}

type ConfigDeUso = { uso: unknown; uso_lido_em?: string | null; cota_diaria: number; cota_mensal: number; limite_contatos: number; limite_segments: number }

/** As quatro medidas do painel (e-mails do dia e do mês, contatos, segments) que vieram na leitura. */
export function lerUso(config: ConfigDeUso, agora = Date.now()) {
  const uso = (config.uso ?? null) as Record<string, unknown> | null
  if (!uso || typeof uso !== 'object') return null
  const emails = (uso.emails ?? {}) as Record<string, unknown>
  const lidaEm = config.uso_lido_em ?? null
  const medidas = [
    {
      chave: 'dia',
      rotulo: 'E-mails hoje',
      resto: 'restam hoje',
      medida: aplicarVirada(lerMedida(emails.daily, config.cota_diaria), lidaEm, agora, 'dia'),
    },
    {
      chave: 'mes',
      rotulo: 'E-mails no mês',
      resto: 'restam no mês',
      medida: aplicarVirada(lerMedida(emails.monthly, config.cota_mensal), lidaEm, agora, 'mes'),
    },
    { chave: 'contatos', rotulo: 'Contatos no Resend', resto: 'livres', medida: lerMedida(uso.contacts, config.limite_contatos) },
    { chave: 'segments', rotulo: 'Segments', resto: 'livres', medida: lerMedida(uso.segments, config.limite_segments) },
  ]
  const lidas = medidas.filter((m): m is (typeof medidas)[number] & { medida: MedidaDeUso } => m.medida !== null)
  return lidas.length ? lidas : null
}

/** Limite de um tipo como as telas mostram. `usados`/`restam` nulos = uso ainda não lido. */
export type Limite = { limite: number; usados: number | null; restam: number | null; zeraEm: string | null }

/** Os dois limites que importam para quem cria campanha ou rotina, já com a virada do dia. */
export type LimitesDoResend = {
  /** E-mails avulsos do dia (testes e rotinas): 100 no plano grátis. */
  dia: Limite
  /** E-mails avulsos do mês: 3.000 no plano grátis. */
  mes: Limite
  /** Guardados para testes: as rotinas não usam (email_config.reserva_testes). */
  reservaTestes: number
  /** Contatos na conta (limite das campanhas): 1.000 no plano grátis. */
  contatos: Limite
  lidaEm: string | null
}

export function limitesDoResend(config: ConfigDeUso & { reserva_testes: number }, agora = Date.now()): LimitesDoResend {
  const medidas = lerUso(config, agora) ?? []
  const achar = (chave: string) => medidas.find((m) => m.chave === chave)?.medida ?? null
  const montar = (medida: MedidaDeUso | null, limitePadrao: number): Limite =>
    medida
      ? { limite: medida.limite, usados: medida.usado, restam: Math.max(medida.limite - medida.usado, 0), zeraEm: medida.zeraEm }
      : { limite: limitePadrao, usados: null, restam: null, zeraEm: null }
  return {
    dia: montar(achar('dia'), config.cota_diaria),
    mes: montar(achar('mes'), config.cota_mensal),
    reservaTestes: config.reserva_testes,
    contatos: montar(achar('contatos'), config.limite_contatos),
    lidaEm: config.uso_lido_em ?? null,
  }
}

/**
 * A campanha cabe nos contatos do Resend? Aviso, nunca bloqueio: quem já é contato no Resend não
 * conta de novo, e se não couber a rodada do envio não manda e avisa na campanha (não sai pela metade).
 */
export type SituacaoDosContatos =
  | { tipo: 'sem_leitura'; envios: number }
  | { tipo: 'cabe'; envios: number; livres: number }
  | { tipo: 'pode_nao_caber'; envios: number; livres: number }

export function situacaoDosContatos(contatos: Limite, envios: number | null): SituacaoDosContatos | null {
  if (envios === null) return null
  if (contatos.restam === null) return { tipo: 'sem_leitura', envios }
  return envios <= contatos.restam ? { tipo: 'cabe', envios, livres: contatos.restam } : { tipo: 'pode_nao_caber', envios, livres: contatos.restam }
}

/**
 * Quanto as rotinas ainda podem mandar hoje: o menor entre o que resta no dia e no mês, menos a
 * reserva dos testes (igual ao cotaDisponivel do servidor). `porMes`: o que trava é o mês.
 */
export function restamParaRotinas(limites: LimitesDoResend): { quantos: number; porMes: boolean } | null {
  if (limites.dia.restam === null) return null
  const dia = limites.dia.restam
  const mes = limites.mes.restam ?? Number.POSITIVE_INFINITY
  return { quantos: Math.max(Math.min(dia, mes) - limites.reservaTestes, 0), porMes: mes < dia }
}
