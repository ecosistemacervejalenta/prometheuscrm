/**
 * Rastrear estoque (Lotes e validades) — a conta, sem rede nem banco (testável:
 * npm run test:rastreio).
 *
 * Pergunta da equipe: "a prateleira não bate com a Olist; por onde esta cerveja andou desde o
 * último balanço?". A conta parte do último balanço (o número contado) e segue o caminho:
 *
 *   No balanço  −  vendido (pedidos de cada canal)  −  pedidos cancelados  +  entradas
 *   =  ERA PARA TER  (o que a Olist deveria mostrar se todas as integrações funcionassem)
 *
 * Depois compara com o estoque da Olist agora. Cada diferença tem uma causa listada em
 * "problemas", com o efeito dela (quanto deixa a Olist acima ou abaixo do que era para ter):
 *   • Olist: saída sem pedido (ajuste manual lá), pedido que não baixou o estoque, pedido
 *     repetido (mesma venda importada duas vezes), mudança que o CRM não viu entre leituras.
 *   • Mercado Livre: venda que não virou pedido na Olist, venda cancelada no ML com pedido
 *     ativo na Olist, pedido da Olist sem a cerveja que o anúncio vendeu.
 *   • Grupo VIP: baixa da Caixa VIP que ainda não chegou à Olist.
 *
 * Fontes (todas já gravadas pelo CRM; nada aqui consulta a Olist ou o ML):
 *   • lote_movimentos: o balanço e cada leitura do estoque da Olist depois dele; cada baixa já
 *     vem cruzada com os pedidos da Olist (detalhes.vendas / vendas_sem_pedido).
 *   • pedidos_erp(_itens): pedidos da Olist com esta cerveja (sozinha ou dentro de kit).
 *   • ml_vendas(_itens): vendas do Mercado Livre (o número da venda é o numero_ecommerce do
 *     pedido na Olist). Vendas do Full saem do galpão do ML e não entram na conta.
 *   • movimentos_estoque_olist: baixas e devoluções das Caixas VIP que o CRM lança na Olist.
 *
 * Este arquivo não importa nada (roda no Node puro no teste e na janela, no navegador).
 */

// Entrada ------------------------------------------------------------------------------------------

export type PartidaDoRastreio = {
  /** balanco = contagem pelo CRM; cadastro = sem balanço ainda: o estoque da Olist quando a cerveja entrou no controle. */
  tipo: 'balanco' | 'cadastro'
  eventoId: number
  em: string
  /** Unidades contadas no balanço (ou o estoque da Olist ao entrar no controle). */
  quantidade: number
  /** O que a Olist mostrou logo depois do balanço (pode diferir se saiu uma venda no mesmo instante). */
  olistDepois: number | null
  autor: string | null
}

/** Um evento do histórico (lote_movimentos) depois da partida. */
export type EventoParaRastreio = {
  id: number
  tipo: string
  quantidade: number | null
  estoqueAntes: number | null
  estoqueDepois: number | null
  origem: string | null
  detalhes: Record<string, unknown>
  criadoEm: string
}

/** Esta cerveja num pedido da Olist (kit vira as cervejas de dentro: quantidade já multiplicada). */
export type ItemDePedidoOlist = {
  pedidoId: number
  numero: number | null
  canal: string
  ecommerce: string | null
  /** 0 aberta … 2 cancelada … (situação na Olist). */
  situacao: number
  /** Dia do pedido (YYYY-MM-DD, a Olist não informa a hora). */
  data: string
  numeroEcommerce: string | null
  itensLidosEm: string | null
  quantidade: number
  kitSku: string | null
  kitNome: string | null
  /** Baixa do histórico que este item explicou (null = nenhuma). */
  movimentoId: number | null
}

/** Uma venda do Mercado Livre com esta cerveja (sozinha ou em kit), depois da partida. */
export type VendaMlParaRastreio = {
  /** Número da venda (carrinho, ou o pedido quando não há carrinho) — é o numero_ecommerce na Olist. */
  id: string
  vendidaEm: string
  status: string
  logistica: string | null
  /** Unidades desta cerveja na venda (kit já multiplicado). */
  unidades: number
  kitSku: string | null
}

/** O pedido da Olist de uma venda do Mercado Livre. */
export type PedidoOlistDaVendaMl = {
  numeroEcommerce: string
  pedidoId: number
  numero: number | null
  situacao: number
  itensLidos: boolean
  /** Algum item do pedido é esta cerveja (sozinha ou dentro de kit). */
  temEstaCerveja: boolean
}

/** Lançamento de estoque de Caixa VIP (o CRM baixa/devolve na Olist). */
export type LancamentoVipParaRastreio = {
  id: number
  tipo: 'S' | 'E'
  quantidade: number
  status: string
  caixa: number | null
  criadoEm: string
  enviadoEm: string | null
}

export type CancelamentoParaRastreio = { id: string; pedidoId: number; status: string }

export type EntradaDoRastreio = {
  agora: string
  cerveja: { estoqueOlist: number | null; estoqueLidoEm: string | null; leituraErro: string | null }
  partida: PartidaDoRastreio | null
  /** Eventos do histórico depois da partida, do mais antigo para o mais novo. */
  eventos: EventoParaRastreio[]
  /** Esta cerveja nos pedidos da Olist desde a véspera da partida. */
  itensDePedidos: ItemDePedidoOlist[]
  /** null = não deu para ler as vendas do Mercado Livre. */
  vendasMl: VendaMlParaRastreio[] | null
  pedidosDasVendasMl: PedidoOlistDaVendaMl[]
  /** Dias (YYYY-MM-DD) com pedido do Mercado Livre na Olist ainda sem os itens lidos. */
  diasComPedidosMlSemItens: string[]
  /** Última vez que o CRM listou os pedidos da Olist. */
  pedidosListadosEm: string | null
  /** Lançamentos das Caixas VIP: os ainda não enviados (qualquer data) e os enviados depois da partida. */
  lancamentosVip: LancamentoVipParaRastreio[]
  cancelamentos: CancelamentoParaRastreio[]
  /** Unidades em Caixas VIP ainda não separadas (vendidas, ainda na prateleira). */
  caixaVip: { naOlist: number; aCaminho: number }
}

// Saída ---------------------------------------------------------------------------------------------

export type SituacaoDaVenda =
  /** Pedido da Olist que baixou o estoque. */
  | 'normal'
  /** Pedido cancelado: o estoque saiu da Olist quando ele nasceu. */
  | 'cancelado'
  /** Pedido da Olist que NÃO baixou o estoque. */
  | 'sem_baixa'
  /** Venda do Mercado Livre que não chegou à Olist. */
  | 'fora_da_olist'
  /** Baixa da Olist ainda sendo cruzada com os pedidos (em geral, até 5 min). */
  | 'conferindo'
  /** Caixa VIP cuja baixa ainda não chegou à Olist. */
  | 'vip_pendente'

export type VendaRastreada = {
  chave: string
  canal: string
  nomeDoCanal: string
  /** "pedido 2314", "Caixa VIP #10001", "venda 2000… no ML". */
  referencia: string | null
  /** Número no próprio canal (ML, Shopee, Shopify). */
  numeroNoCanal: string | null
  quantidade: number
  quando: string
  /** Dia do pedido, quando é só o que se sabe. */
  dia: string | null
  kit: { sku: string | null; nome: string | null } | null
  situacao: SituacaoDaVenda
  cancelamento: { id: string; status: string } | null
}

export type Gravidade = 'perigo' | 'alerta' | 'info'

export type ProblemaDoRastreio = {
  chave: string
  gravidade: Gravidade
  /** De qual integração vem a falha. */
  origem: 'olist' | 'mercado_livre' | 'grupo_vip' | 'crm'
  titulo: string
  detalhe: string
  /** Quanto isto deixa a Olist acima (+) ou abaixo (−) do que era para ter (0 = não muda a conta). */
  efeito: number
  quando: string | null
  link: string | null
}

export type PassoDoCaminho = {
  chave: string
  quando: string
  /** Só o dia é conhecido (pedido sem baixa). */
  soDia: boolean
  tipo: 'partida' | 'venda' | 'cancelado' | 'entrada' | 'olist'
  canal: string | null
  titulo: string
  detalhe: string | null
  /** Variação no "era para ter" e no estoque da Olist. */
  esperado: number
  olist: number
  /** Saldos depois deste passo (Olist null = não informada). */
  saldoEsperado: number
  saldoOlist: number | null
  problema: boolean
}

export type CanalDoRastreio = { canal: string; nome: string; quantidade: number; pedidos: number }

export type Rastreio = {
  partida: PartidaDoRastreio
  vendido: number
  cancelado: number
  entrou: number
  esperado: number
  olist: { quantidade: number | null; lidoEm: string | null; atrasada: boolean; erro: string | null }
  /** Olist − era para ter (null = a Olist não informou). */
  diferenca: number | null
  /** Parte da diferença que nenhum problema explica. */
  semExplicacao: number
  porCanal: CanalDoRastreio[]
  vendas: VendaRastreada[]
  problemas: ProblemaDoRastreio[]
  caminho: PassoDoCaminho[]
  mercadoLivre: { disponivel: boolean; conferidas: number; aguardando: number; full: number }
  caixaVip: { naOlist: number; aCaminho: number }
  /** Unidades de pedidos cancelados ainda sem decisão (o produto pode ter voltado à prateleira). */
  canceladosSemDecisao: number
}

export type ResultadoDoRastreio =
  | { tipo: 'ok'; rastreio: Rastreio }
  /** Sem balanço e sem o registro de quando entrou no controle (ou a Olist não informou o estoque naquela hora). */
  | { tipo: 'sem_partida' }
  | { tipo: 'erro'; mensagem: string }

// Textos ---------------------------------------------------------------------------------------------

export const NOMES_DOS_CANAIS: Record<string, string> = {
  mercado_livre: 'Mercado Livre',
  shopee: 'Shopee',
  shopify: 'Shopify',
  grupo_vip: 'Grupo VIP',
  sem_ecommerce: 'Pedido direto na Olist',
  outro: 'Outro canal',
  conferindo: 'Em conferência',
  nao_conferido: 'Canal não conferido',
}

/** Situação do pedido cancelado em Lotes e validades › Cancelamentos. */
export const SITUACOES_DO_CANCELAMENTO: Record<string, string> = {
  pendente: 'esperando a decisão da equipe',
  em_transito: 'em trânsito: volta ao estoque quando chegar',
  devolvido: 'voltou à prateleira',
  sem_devolucao: 'não volta ao estoque',
  reativado: 'o pedido voltou a valer na Olist',
  devolvendo: 'esperando a decisão da equipe',
  conferir: 'esperando a decisão da equipe',
}

/** A rotina cruza com os pedidos da Olist as baixas dos últimos 30 dias. */
const PRAZO_DA_CONFERENCIA_MS = 30 * 24 * 3600_000
/** Leitura da Olist mais velha que isto: o número pode estar desatualizado. */
export const LEITURA_ATRASADA_MS = 3 * 3600_000
/** Venda do ML mais nova que isto (em relação à última listagem dos pedidos da Olist) ainda pode estar chegando. */
const ML_PRAZO_PARA_CHEGAR_MS = 45 * 60_000
/** Pedido com os itens lidos há menos disto antes da última leitura do estoque ainda pode baixar. */
const PEDIDO_PRAZO_PARA_BAIXAR_MS = 15 * 60_000

const FUSO = 'America/Sao_Paulo'
const fmtDia = new Intl.DateTimeFormat('en-CA', { timeZone: FUSO })
const fmtDiaCurto = new Intl.DateTimeFormat('pt-BR', { timeZone: FUSO, day: '2-digit', month: '2-digit' })
const fmtHora = new Intl.DateTimeFormat('pt-BR', { timeZone: FUSO, hour: '2-digit', minute: '2-digit' })

/** Dia (YYYY-MM-DD) em Brasília. */
export const diaEmBrasilia = (iso: string) => fmtDia.format(new Date(iso))
/** Data pura vira meio-dia em Brasília (para ordenar junto com os horários). */
const meioDia = (dia: string) => `${dia}T15:00:00.000Z`
const somarDia = (dia: string, dias: number) => {
  const d = new Date(`${dia}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + dias)
  return d.toISOString().slice(0, 10)
}
const diaCurto = (iso: string) => fmtDiaCurto.format(new Date(iso.length === 10 ? meioDia(iso) : iso))
const quandoCurto = (iso: string) => `${diaCurto(iso)} às ${fmtHora.format(new Date(iso))}`
const ms = (iso: string) => new Date(iso).getTime()

const un = (n: number) => `${new Intl.NumberFormat('pt-BR').format(n)} un.`
const numero = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v !== '' && Number.isFinite(Number(v)) ? Number(v) : null
const texto = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : typeof v === 'number' ? String(v) : null)

const nomeDoCanal = (canal: string, ecommerce?: string | null) => NOMES_DOS_CANAIS[canal] ?? ecommerce ?? 'Outro canal'

function referenciaDoPedido(canal: string, numeroPedido: number | null, caixa: number | null): string | null {
  if (canal === 'grupo_vip') return caixa === null ? 'pré-venda' : `Caixa VIP #${caixa}`
  return numeroPedido === null ? null : `pedido ${numeroPedido}`
}

// A conta ----------------------------------------------------------------------------------------------

/**
 * Monta o rastreio. Devolve null se não há de onde partir (cerveja sem balanço e sem o registro
 * de quando entrou no controle).
 */
export function montarRastreio(e: EntradaDoRastreio): Rastreio | null {
  const { partida } = e
  if (!partida) return null
  const agora = ms(e.agora)
  const vendas: VendaRastreada[] = []
  const problemas: ProblemaDoRastreio[] = []
  const caminho: PassoDoCaminho[] = []
  let entrou = 0

  const partidaOlist = partida.olistDepois ?? partida.quantidade
  caminho.push({
    chave: `partida-${partida.eventoId}`,
    quando: partida.em,
    soDia: false,
    tipo: 'partida',
    canal: null,
    titulo: partida.tipo === 'balanco' ? `Balanço: contadas ${un(partida.quantidade)}` : `Entrou no controle com ${un(partida.quantidade)} na Olist`,
    detalhe: partida.autor ? `por ${partida.autor}` : null,
    esperado: 0,
    olist: 0,
    saldoEsperado: partida.quantidade,
    saldoOlist: partidaOlist,
    problema: false,
  })
  if (partida.olistDepois !== null && partida.olistDepois !== partida.quantidade) {
    const efeito = partida.olistDepois - partida.quantidade
    problemas.push({
      chave: `partida-olist-${partida.eventoId}`,
      gravidade: 'alerta',
      origem: 'olist',
      titulo: `Logo depois do balanço a Olist mostrou ${un(partida.olistDepois)}, não ${un(partida.quantidade)}`,
      detalhe: 'Pode ter saído uma venda no mesmo instante do balanço. Se não houve venda, refaça o balanço.',
      efeito,
      quando: partida.em,
      link: null,
    })
  }

  /** Pedidos já vistos (canal + número no canal) — o mesmo pedido duas vezes na Olist baixa duas vezes. */
  const pedidosVistos = new Map<string, number>()
  const cancelamentoDoPedido = new Map(e.cancelamentos.map((c) => [c.pedidoId, c]))
  /** A rotina só cruza com os pedidos as baixas dos últimos 30 dias: as mais velhas ficam sem canal. */
  const aindaVaiSerConferida = (ev: EventoParaRastreio) => agora - ms(ev.criadoEm) < PRAZO_DA_CONFERENCIA_MS
  const conferindo = e.eventos.some(
    (ev) => ev.tipo === 'leitura_olist' && (ev.quantidade ?? 0) < 0 && ev.origem !== 'alteracao_direta' && !ev.detalhes.vendas_conferidas_em && aindaVaiSerConferida(ev),
  )

  // Estoque da Olist conhecido a cada passo (null = a Olist deixou de informar).
  let olist: number | null = partidaOlist

  type Passo = Omit<PassoDoCaminho, 'saldoEsperado' | 'saldoOlist'>
  const passos: Passo[] = []

  for (const ev of e.eventos) {
    if (ev.tipo !== 'leitura_olist') continue
    const antes = ev.estoqueAntes
    const depois = ev.estoqueDepois
    if (depois === null) {
      problemas.push({
        chave: `sem-estoque-${ev.id}`,
        gravidade: 'alerta',
        origem: 'olist',
        titulo: 'A Olist deixou de informar o estoque desta cerveja',
        detalhe: `Em ${quandoCurto(ev.criadoEm)}. Confira o cadastro do produto na Olist.`,
        efeito: 0,
        quando: ev.criadoEm,
        link: null,
      })
      olist = null
      continue
    }
    // Mudança que o CRM não viu: a leitura começou de um número diferente do último conhecido.
    if (antes !== null && olist !== null && antes !== olist) {
      const salto = antes - olist
      problemas.push({
        chave: `salto-${ev.id}`,
        gravidade: 'alerta',
        origem: 'olist',
        titulo: `O estoque da Olist mudou ${salto > 0 ? '+' : '−'}${un(Math.abs(salto))} sem o CRM ver`,
        detalhe: `Antes da leitura de ${quandoCurto(ev.criadoEm)} a Olist já estava em ${un(antes)}, e o último número conhecido era ${un(olist)}.`,
        efeito: salto,
        quando: ev.criadoEm,
        link: null,
      })
      passos.push({ chave: `salto-${ev.id}`, quando: ev.criadoEm, soDia: false, tipo: 'olist', canal: null, titulo: 'Mudança na Olist que o CRM não viu', detalhe: null, esperado: 0, olist: salto, problema: true })
    }
    const base = antes ?? olist ?? depois
    const variacao = ev.quantidade ?? depois - base
    olist = depois
    if (variacao === 0) continue

    if (variacao > 0) {
      // Entrada: devolução de Caixa VIP lançada pelo CRM, ou lançamento direto na Olist.
      const lidoEm = texto(ev.detalhes.lido_em) ?? ev.criadoEm
      const anterior = texto(ev.detalhes.leitura_anterior_em) ?? new Date(ms(lidoEm) - 2 * 3600_000).toISOString()
      const devolucoesVip = e.lancamentosVip.filter(
        (l) => l.tipo === 'E' && l.status === 'enviado' && l.enviadoEm && ms(l.enviadoEm) > ms(anterior) && ms(l.enviadoEm) <= ms(lidoEm),
      )
      const doVip = Math.min(
        devolucoesVip.reduce((s, l) => s + l.quantidade, 0),
        variacao,
      )
      entrou += variacao
      if (doVip > 0) {
        const caixas = [...new Set(devolucoesVip.map((l) => l.caixa).filter((c): c is number => c !== null))]
        passos.push({
          chave: `entrada-vip-${ev.id}`,
          quando: ev.criadoEm,
          soDia: false,
          tipo: 'entrada',
          canal: 'grupo_vip',
          titulo: `Devolução de Caixa VIP${caixas.length ? ` ${caixas.map((c) => `#${c}`).join(', ')}` : ''}`,
          detalhe: null,
          esperado: doVip,
          olist: doVip,
          problema: false,
        })
      }
      const direta = variacao - doVip
      if (direta > 0) {
        passos.push({
          chave: `entrada-${ev.id}`,
          quando: ev.criadoEm,
          soDia: false,
          tipo: 'entrada',
          canal: null,
          titulo: ev.origem === 'alteracao_direta' ? 'Estoque aumentado direto no banco' : 'Entrada lançada direto na Olist',
          detalhe: null,
          esperado: direta,
          olist: direta,
          problema: true,
        })
        problemas.push({
          chave: `entrada-${ev.id}`,
          gravidade: 'info',
          origem: ev.origem === 'alteracao_direta' ? 'crm' : 'olist',
          titulo: `Entrou +${un(direta)} direto na Olist, fora do balanço do CRM`,
          detalhe: `Em ${quandoCurto(ev.criadoEm)}. Se chegou mercadoria, tudo certo (está na conta). Se não chegou, alguém lançou na Olist por engano ou a Olist devolveu o estoque de um pedido cancelado.`,
          efeito: 0,
          quando: ev.criadoEm,
          link: null,
        })
      }
      continue
    }

    // Saída do estoque da Olist.
    const saiu = -variacao
    if (ev.origem === 'alteracao_direta') {
      problemas.push({
        chave: `direta-${ev.id}`,
        gravidade: 'perigo',
        origem: 'crm',
        titulo: `O estoque foi baixado −${un(saiu)} direto no banco, fora da Olist`,
        detalhe: `Em ${quandoCurto(ev.criadoEm)}. Não é venda: confira com quem mexe no sistema.`,
        efeito: -saiu,
        quando: ev.criadoEm,
        link: null,
      })
      passos.push({ chave: `direta-${ev.id}`, quando: ev.criadoEm, soDia: false, tipo: 'olist', canal: null, titulo: 'Baixa direto no banco (não é venda)', detalhe: null, esperado: 0, olist: -saiu, problema: true })
      continue
    }
    if (!ev.detalhes.vendas_conferidas_em) {
      const canal = aindaVaiSerConferida(ev) ? 'conferindo' : 'nao_conferido'
      vendas.push({
        chave: `conferindo-${ev.id}`,
        canal,
        nomeDoCanal: NOMES_DOS_CANAIS[canal],
        referencia: null,
        numeroNoCanal: null,
        quantidade: saiu,
        quando: ev.criadoEm,
        dia: null,
        kit: null,
        situacao: canal === 'conferindo' ? 'conferindo' : 'normal',
        cancelamento: null,
      })
      passos.push({
        chave: `conferindo-${ev.id}`,
        quando: ev.criadoEm,
        soDia: false,
        tipo: 'venda',
        canal,
        titulo: canal === 'conferindo' ? 'Saída ainda sendo cruzada com os pedidos' : 'Saída antiga (canal não conferido)',
        detalhe: null,
        esperado: -saiu,
        olist: -saiu,
        problema: false,
      })
      continue
    }
    const lista = Array.isArray(ev.detalhes.vendas) ? (ev.detalhes.vendas as Array<Record<string, unknown>>) : []
    lista.forEach((v, i) => {
      const quantidade = numero(v.quantidade)
      const canal = texto(v.canal)
      if (!canal || !quantidade) return
      const pedidoId = numero(v.pedido_id)
      const numeroPedido = numero(v.numero)
      const numeroNoCanal = texto(v.numero_ecommerce)
      const cancelado = v.cancelado === true
      const referencia = referenciaDoPedido(canal, numeroPedido, numero(v.caixa))
      const kit = v.kit_sku || v.kit_nome ? { sku: texto(v.kit_sku), nome: texto(v.kit_nome) } : null
      // Mesma venda do canal em dois pedidos da Olist: o segundo baixou o estoque de novo.
      const chaveDoCanal = numeroNoCanal && pedidoId !== null ? `${canal}:${numeroNoCanal}` : null
      const primeiro = chaveDoCanal ? pedidosVistos.get(chaveDoCanal) : undefined
      if (chaveDoCanal && primeiro !== undefined && primeiro !== pedidoId) {
        problemas.push({
          chave: `repetido-${ev.id}-${i}`,
          gravidade: 'perigo',
          origem: 'olist',
          titulo: `Venda repetida na Olist: ${nomeDoCanal(canal)} ${numeroNoCanal} virou dois pedidos`,
          detalhe: `O ${referencia ?? 'pedido'} repete a mesma venda e baixou mais ${un(quantidade)}. Cancele o pedido repetido na Olist (sem devolver estoque à mão, ou conte duas vezes).`,
          efeito: -quantidade,
          quando: ev.criadoEm,
          link: null,
        })
        passos.push({ chave: `repetido-${ev.id}-${i}`, quando: ev.criadoEm, soDia: false, tipo: 'olist', canal, titulo: `Pedido repetido (${referencia ?? 'Olist'})`, detalhe: null, esperado: 0, olist: -quantidade, problema: true })
        return
      }
      if (chaveDoCanal && pedidoId !== null) pedidosVistos.set(chaveDoCanal, pedidoId)
      const caso = pedidoId === null ? undefined : cancelamentoDoPedido.get(pedidoId)
      vendas.push({
        chave: `venda-${ev.id}-${i}`,
        canal,
        nomeDoCanal: nomeDoCanal(canal, texto(v.ecommerce)),
        referencia,
        numeroNoCanal,
        quantidade,
        quando: ev.criadoEm,
        dia: texto(v.data),
        kit,
        situacao: cancelado ? 'cancelado' : 'normal',
        cancelamento: caso ? { id: caso.id, status: caso.status } : null,
      })
      passos.push({
        chave: `venda-${ev.id}-${i}`,
        quando: ev.criadoEm,
        soDia: false,
        tipo: cancelado ? 'cancelado' : 'venda',
        canal,
        titulo: `${nomeDoCanal(canal, texto(v.ecommerce))}${referencia ? ` · ${referencia}` : ''}${cancelado ? ' (cancelado)' : ''}`,
        detalhe: kit ? `em kit${kit.sku ? ` (SKU ${kit.sku})` : ''}` : null,
        esperado: -quantidade,
        olist: -quantidade,
        problema: false,
      })
    })
    const semPedido = numero(ev.detalhes.vendas_sem_pedido) ?? 0
    if (semPedido > 0) {
      problemas.push({
        chave: `sem-pedido-${ev.id}`,
        gravidade: 'perigo',
        origem: 'olist',
        titulo: `A Olist baixou −${un(semPedido)} sem pedido de venda`,
        detalhe: `Em ${quandoCurto(ev.criadoEm)}. Nenhum pedido da Olist explica esta saída: pode ser ajuste manual feito na Olist, avaria lançada lá ou um pedido apagado.`,
        efeito: -semPedido,
        quando: ev.criadoEm,
        link: null,
      })
      passos.push({ chave: `sem-pedido-${ev.id}`, quando: ev.criadoEm, soDia: false, tipo: 'olist', canal: null, titulo: 'Saída na Olist sem pedido', detalhe: null, esperado: 0, olist: -semPedido, problema: true })
    }
  }

  // Pedidos da Olist que não baixaram o estoque. Só os de depois do dia da partida, com os itens
  // lidos antes da última leitura do estoque (senão a baixa ainda pode chegar) e sem baixa em conferência.
  const diaDaPartida = diaEmBrasilia(partida.em)
  const lidoEm = e.cerveja.estoqueLidoEm ? ms(e.cerveja.estoqueLidoEm) : null
  if (!conferindo && lidoEm !== null) {
    for (const item of e.itensDePedidos) {
      if (item.movimentoId !== null || item.situacao === 2 || item.data <= diaDaPartida) continue
      if (!item.itensLidosEm || ms(item.itensLidosEm) + PEDIDO_PRAZO_PARA_BAIXAR_MS > lidoEm) continue
      const referencia = referenciaDoPedido(item.canal, item.numero, null)
      const chaveDoCanal = item.numeroEcommerce ? `${item.canal}:${item.numeroEcommerce}` : null
      if (chaveDoCanal && pedidosVistos.has(chaveDoCanal) && pedidosVistos.get(chaveDoCanal) !== item.pedidoId) continue // repetido que não baixou: nada a contar
      if (chaveDoCanal) pedidosVistos.set(chaveDoCanal, item.pedidoId)
      vendas.push({
        chave: `sem-baixa-${item.pedidoId}-${item.kitSku ?? ''}`,
        canal: item.canal,
        nomeDoCanal: nomeDoCanal(item.canal, item.ecommerce),
        referencia,
        numeroNoCanal: item.numeroEcommerce,
        quantidade: item.quantidade,
        quando: meioDia(item.data),
        dia: item.data,
        kit: item.kitSku || item.kitNome ? { sku: item.kitSku, nome: item.kitNome } : null,
        situacao: 'sem_baixa',
        cancelamento: null,
      })
      problemas.push({
        chave: `sem-baixa-${item.pedidoId}-${item.kitSku ?? ''}`,
        gravidade: 'perigo',
        origem: 'olist',
        titulo: `${referencia ? referencia.charAt(0).toUpperCase() + referencia.slice(1) : 'Pedido'} (${nomeDoCanal(item.canal, item.ecommerce)}) não baixou o estoque na Olist`,
        detalhe: `Pedido de ${diaCurto(item.data)} com ${un(item.quantidade)} desta cerveja${item.kitSku ? ` (no kit SKU ${item.kitSku})` : ''}, mas o estoque da Olist não caiu. A Olist pode vender a mesma garrafa duas vezes.`,
        efeito: item.quantidade,
        quando: meioDia(item.data),
        link: null,
      })
      passos.push({
        chave: `sem-baixa-${item.pedidoId}-${item.kitSku ?? ''}`,
        quando: meioDia(item.data),
        soDia: true,
        tipo: 'venda',
        canal: item.canal,
        titulo: `${nomeDoCanal(item.canal, item.ecommerce)}${referencia ? ` · ${referencia}` : ''}`,
        detalhe: 'a Olist não baixou o estoque',
        esperado: -item.quantidade,
        olist: 0,
        problema: true,
      })
    }
  }

  // Mercado Livre × Olist.
  const ml = { disponivel: e.vendasMl !== null, conferidas: 0, aguardando: 0, full: 0 }
  if (e.vendasMl === null) {
    problemas.push({
      chave: 'ml-indisponivel',
      gravidade: 'info',
      origem: 'mercado_livre',
      titulo: 'Não foi possível conferir com as vendas do Mercado Livre',
      detalhe: 'A conta acima usa só os pedidos da Olist.',
      efeito: 0,
      quando: null,
      link: null,
    })
  } else {
    const pedidoDaVenda = new Map(e.pedidosDasVendasMl.map((p) => [p.numeroEcommerce, p]))
    const diasSemItens = new Set(e.diasComPedidosMlSemItens)
    const listadosEm = e.pedidosListadosEm ? ms(e.pedidosListadosEm) : null
    // Uma venda pode ter várias linhas (a cerveja sozinha e num kit): junta por venda.
    const porVenda = new Map<string, VendaMlParaRastreio & { kits: string[] }>()
    for (const v of e.vendasMl) {
      const atual = porVenda.get(v.id)
      if (atual) {
        atual.unidades += v.unidades
        if (v.kitSku) atual.kits.push(v.kitSku)
      } else porVenda.set(v.id, { ...v, kits: v.kitSku ? [v.kitSku] : [] })
    }
    for (const v of porVenda.values()) {
      if (v.logistica === 'fulfillment') {
        if (v.status !== 'cancelada') ml.full += v.unidades
        continue
      }
      const pedido = pedidoDaVenda.get(v.id)
      if (v.status === 'cancelada') {
        if (pedido && pedido.situacao !== 2) {
          problemas.push({
            chave: `ml-cancelada-${v.id}`,
            gravidade: 'alerta',
            origem: 'mercado_livre',
            titulo: `Venda cancelada no Mercado Livre, mas o pedido ${pedido.numero ?? ''} segue ativo na Olist`.replace('  ', ' '),
            detalhe: `Venda ${v.id} de ${quandoCurto(v.vendidaEm)} (${un(v.unidades)}). A Olist baixou o estoque como se fosse venda: cancele o pedido lá e decida o estoque em Cancelamentos.`,
            efeito: 0,
            quando: v.vendidaEm,
            link: null,
          })
        }
        continue
      }
      if (pedido && (!pedido.itensLidos || pedido.temEstaCerveja)) {
        if (pedido.itensLidos) ml.conferidas++
        else ml.aguardando++
        continue
      }
      const recente = listadosEm === null || ms(v.vendidaEm) + ML_PRAZO_PARA_CHEGAR_MS > listadosEm
      const dia = diaEmBrasilia(v.vendidaEm)
      if (!pedido && (recente || diasSemItens.has(dia) || diasSemItens.has(somarDia(dia, 1)))) {
        ml.aguardando++
        continue
      }
      const kit = v.kits.length ? ` (no kit SKU ${v.kits.join(', ')})` : ''
      vendas.push({
        chave: `ml-${v.id}`,
        canal: 'mercado_livre',
        nomeDoCanal: NOMES_DOS_CANAIS.mercado_livre,
        referencia: `venda ${v.id}`,
        numeroNoCanal: v.id,
        quantidade: v.unidades,
        quando: v.vendidaEm,
        dia: null,
        kit: v.kits.length ? { sku: v.kits.join(', '), nome: null } : null,
        situacao: 'fora_da_olist',
        cancelamento: null,
      })
      problemas.push({
        chave: `ml-${v.id}`,
        gravidade: 'perigo',
        origem: 'mercado_livre',
        titulo: pedido
          ? `Venda do Mercado Livre virou o pedido ${pedido.numero ?? ''} na Olist sem esta cerveja`.replace('  ', ' ')
          : 'Venda do Mercado Livre que não chegou à Olist',
        detalhe: pedido
          ? `Venda ${v.id} de ${quandoCurto(v.vendidaEm)}: o anúncio vendeu ${un(v.unidades)} desta cerveja${kit}, mas o pedido da Olist baixou outro produto. Confira o vínculo do anúncio com o produto na Olist.`
          : `Venda ${v.id} de ${quandoCurto(v.vendidaEm)} com ${un(v.unidades)}${kit}: a Olist não tem o pedido, então o estoque de lá não baixou. Confira a integração do Mercado Livre na Olist.`,
        efeito: v.unidades,
        quando: v.vendidaEm,
        link: `/mercado-livre/${v.id}`,
      })
      passos.push({
        chave: `ml-${v.id}`,
        quando: v.vendidaEm,
        soDia: false,
        tipo: 'venda',
        canal: 'mercado_livre',
        titulo: `Mercado Livre · venda ${v.id}`,
        detalhe: pedido ? 'o pedido da Olist baixou outro produto' : 'não chegou à Olist',
        esperado: -v.unidades,
        olist: 0,
        problema: true,
      })
    }
    if (ml.full > 0) {
      problemas.push({
        chave: 'ml-full',
        gravidade: 'info',
        origem: 'mercado_livre',
        titulo: `${un(ml.full)} vendidas pelo Full do Mercado Livre`,
        detalhe: 'Saem do galpão do Mercado Livre, não da loja: não entram na conta.',
        efeito: 0,
        quando: null,
        link: null,
      })
    }
  }

  // Caixas VIP cuja baixa (ou devolução) ainda não chegou à Olist.
  for (const l of e.lancamentosVip) {
    if (!['pendente', 'enviando', 'erro', 'conferir'].includes(l.status)) continue
    const depoisDaPartida = ms(l.criadoEm) > ms(partida.em)
    const caixa = l.caixa === null ? 'pré-venda' : `Caixa VIP #${l.caixa}`
    const situacao = l.status === 'erro' ? 'a Olist recusou' : l.status === 'conferir' ? 'o envio ficou sem resposta' : 'ainda na fila'
    if (l.tipo === 'S') {
      if (depoisDaPartida) {
        vendas.push({
          chave: `vip-${l.id}`,
          canal: 'grupo_vip',
          nomeDoCanal: NOMES_DOS_CANAIS.grupo_vip,
          referencia: caixa,
          numeroNoCanal: null,
          quantidade: l.quantidade,
          quando: l.criadoEm,
          dia: null,
          kit: null,
          situacao: 'vip_pendente',
          cancelamento: null,
        })
        passos.push({ chave: `vip-${l.id}`, quando: l.criadoEm, soDia: false, tipo: 'venda', canal: 'grupo_vip', titulo: `Grupo VIP · ${caixa}`, detalhe: 'baixa ainda não chegou à Olist', esperado: -l.quantidade, olist: 0, problema: true })
      }
      problemas.push({
        chave: `vip-${l.id}`,
        gravidade: 'alerta',
        origem: 'grupo_vip',
        titulo: `Baixa da ${caixa} ainda não chegou à Olist (${situacao})`,
        detalhe: `${un(l.quantidade)} vendidas no Grupo VIP em ${quandoCurto(l.criadoEm)}. Enquanto não chegar, a Olist pode vender estas garrafas em outro canal. Veja em Configurações › Olist ERP.`,
        efeito: depoisDaPartida ? l.quantidade : 0,
        quando: l.criadoEm,
        link: '/configuracoes/olist',
      })
    } else {
      if (depoisDaPartida) {
        entrou += l.quantidade
        passos.push({ chave: `vip-${l.id}`, quando: l.criadoEm, soDia: false, tipo: 'entrada', canal: 'grupo_vip', titulo: `Devolução da ${caixa}`, detalhe: 'ainda não chegou à Olist', esperado: l.quantidade, olist: 0, problema: true })
      }
      problemas.push({
        chave: `vip-${l.id}`,
        gravidade: 'alerta',
        origem: 'grupo_vip',
        titulo: `Devolução da ${caixa} ainda não chegou à Olist (${situacao})`,
        detalhe: `${un(l.quantidade)} voltaram ao estoque no CRM em ${quandoCurto(l.criadoEm)}, mas a Olist ainda não recebeu. Veja em Configurações › Olist ERP.`,
        efeito: depoisDaPartida ? -l.quantidade : 0,
        quando: l.criadoEm,
        link: '/configuracoes/olist',
      })
    }
  }

  // Pedidos cancelados: o estoque saiu da Olist quando o pedido nasceu e não volta sozinho.
  let canceladosSemDecisao = 0
  for (const v of vendas) {
    if (v.situacao !== 'cancelado') continue
    const status = v.cancelamento?.status ?? null
    if (!status || status === 'pendente' || status === 'devolvendo' || status === 'conferir') canceladosSemDecisao += v.quantidade
    problemas.push({
      chave: `cancelado-${v.chave}`,
      gravidade: 'info',
      origem: 'olist',
      titulo: `${v.referencia ? v.referencia.charAt(0).toUpperCase() + v.referencia.slice(1) : 'Pedido'} (${v.nomeDoCanal}) cancelado: ${un(v.quantidade)} saíram da Olist`,
      detalhe: status ? `Situação: ${SITUACOES_DO_CANCELAMENTO[status] ?? status}.` : 'O estoque não volta sozinho na Olist.',
      efeito: 0,
      quando: v.quando,
      link: v.cancelamento ? `/lotes/cancelamentos/${v.cancelamento.id}` : null,
    })
  }

  // A leitura do estoque da Olist.
  const olistAgora = e.cerveja.estoqueOlist
  if (olistAgora !== null && olist !== null && olistAgora !== olist) {
    const salto = olistAgora - olist
    problemas.push({
      chave: 'salto-final',
      gravidade: 'alerta',
      origem: 'olist',
      titulo: `O estoque da Olist mudou ${salto > 0 ? '+' : '−'}${un(Math.abs(salto))} sem registro no histórico`,
      detalhe: `O último número do histórico é ${un(olist)} e a leitura guardada é ${un(olistAgora)}.`,
      efeito: salto,
      quando: e.cerveja.estoqueLidoEm,
      link: null,
    })
  }
  const atrasada = !e.cerveja.estoqueLidoEm || agora - ms(e.cerveja.estoqueLidoEm) > LEITURA_ATRASADA_MS
  if (e.cerveja.leituraErro) {
    problemas.push({
      chave: 'leitura-erro',
      gravidade: 'alerta',
      origem: 'olist',
      titulo: 'A última leitura da Olist falhou',
      detalhe: `${e.cerveja.leituraErro}. O número da Olist abaixo pode estar desatualizado.`,
      efeito: 0,
      quando: null,
      link: null,
    })
  } else if (atrasada) {
    problemas.push({
      chave: 'leitura-atrasada',
      gravidade: 'info',
      origem: 'olist',
      titulo: 'O estoque da Olist não é lido há mais de 3 horas',
      detalhe: 'Clique em “Atualizar da Olist” na tela da cerveja para ler agora.',
      efeito: 0,
      quando: e.cerveja.estoqueLidoEm,
      link: null,
    })
  }

  // Totais.
  const vendido = vendas.filter((v) => v.situacao !== 'cancelado').reduce((s, v) => s + v.quantidade, 0)
  const cancelado = vendas.filter((v) => v.situacao === 'cancelado').reduce((s, v) => s + v.quantidade, 0)
  const esperado = partida.quantidade - vendido - cancelado + entrou
  const diferenca = olistAgora === null ? null : olistAgora - esperado
  const explicado = problemas.reduce((s, p) => s + p.efeito, 0)
  const semExplicacao = diferenca === null ? 0 : diferenca - explicado
  if (semExplicacao !== 0) {
    problemas.push({
      chave: 'sem-explicacao',
      gravidade: 'alerta',
      origem: 'olist',
      titulo: `${semExplicacao > 0 ? '+' : '−'}${un(Math.abs(semExplicacao))} de diferença sem explicação`,
      detalhe: 'Nenhum pedido nem lançamento registrado explica esta parte. Confira o histórico de estoque do produto na Olist.',
      efeito: semExplicacao,
      quando: null,
      link: null,
    })
  }

  // Canais (sem os cancelados, que aparecem à parte).
  const canais = new Map<string, CanalDoRastreio & { refs: Set<string> }>()
  for (const v of vendas) {
    if (v.situacao === 'cancelado') continue
    const c = canais.get(v.canal) ?? { canal: v.canal, nome: v.nomeDoCanal, quantidade: 0, pedidos: 0, refs: new Set<string>() }
    c.quantidade += v.quantidade
    c.refs.add(v.referencia ?? v.chave)
    canais.set(v.canal, c)
  }
  const ORDEM = ['mercado_livre', 'shopee', 'shopify', 'grupo_vip', 'sem_ecommerce', 'outro', 'nao_conferido', 'conferindo']
  const porCanal = [...canais.values()]
    .map(({ refs, ...c }) => ({ ...c, pedidos: refs.size }))
    .sort((a, b) => b.quantidade - a.quantidade || ORDEM.indexOf(a.canal) - ORDEM.indexOf(b.canal))

  // Caminho em ordem de tempo, com os saldos.
  passos.sort((a, b) => ms(a.quando) - ms(b.quando))
  let saldoEsperado = partida.quantidade
  let saldoOlist: number | null = partidaOlist
  for (const p of passos) {
    // Pedido que não baixou porque a Olist já estava zerada: o canal vendeu uma garrafa que não havia.
    if (p.chave.startsWith('sem-baixa-') && saldoOlist !== null && saldoOlist <= 0) {
      const problema = problemas.find((x) => x.chave === p.chave)
      const item = vendas.find((v) => v.chave === p.chave)
      if (problema && item) {
        problema.titulo = `${item.referencia ? item.referencia.charAt(0).toUpperCase() + item.referencia.slice(1) : 'Pedido'} (${item.nomeDoCanal}) vendeu sem estoque`
        problema.detalhe = `Pedido de ${diaCurto(item.dia ?? p.quando)} com ${un(item.quantidade)}: quando ele chegou, a Olist já estava em ${un(saldoOlist)} e não baixou. O canal vendeu uma garrafa que não havia — confira a prateleira antes de despachar e veja por que o anúncio continuou com estoque.`
        p.detalhe = 'vendeu sem estoque na Olist'
      }
    }
    saldoEsperado += p.esperado
    // Depois que a Olist deixou de informar, os saldos de lá ficam desconhecidos.
    saldoOlist = saldoOlist === null ? null : saldoOlist + p.olist
    caminho.push({ ...p, saldoEsperado, saldoOlist })
  }

  const ordemGravidade: Record<Gravidade, number> = { perigo: 0, alerta: 1, info: 2 }
  problemas.sort((a, b) => ordemGravidade[a.gravidade] - ordemGravidade[b.gravidade] || (b.quando ?? '').localeCompare(a.quando ?? ''))

  return {
    partida,
    vendido,
    cancelado,
    entrou,
    esperado,
    olist: { quantidade: olistAgora, lidoEm: e.cerveja.estoqueLidoEm, atrasada, erro: e.cerveja.leituraErro },
    diferenca,
    semExplicacao,
    porCanal,
    vendas,
    problemas,
    caminho,
    mercadoLivre: ml,
    caixaVip: e.caixaVip,
    canceladosSemDecisao,
  }
}

// Conferência com a prateleira ---------------------------------------------------------------------

export type ConferenciaDaPrateleira = {
  /** Contado − era para ter. */
  diferenca: number
  titulo: string
  dicas: string[]
}

/**
 * A equipe contou a prateleira (sem as garrafas separadas para Caixa VIP, como no balanço):
 * compara com o que era para ter e sugere de onde pode vir a diferença.
 */
export function conferirPrateleira(r: Rastreio, contado: number): ConferenciaDaPrateleira {
  const diferenca = contado - r.esperado
  const dicas: string[] = []
  if (diferenca === 0) {
    if (r.diferenca) dicas.push('A prateleira está certa: quem está errada é a Olist. Faça o balanço com este número para corrigir lá.')
    return { diferenca, titulo: 'Bate com o que era para ter', dicas }
  }
  if (diferenca < 0) {
    dicas.push('Nenhuma venda registrada explica esta falta: pode ser avaria, extravio, garrafa guardada em outro lugar ou venda que não passou por canal nenhum (balcão, brinde).')
    if (r.problemas.some((p) => p.gravidade === 'perigo')) dicas.push('Veja também as falhas de integração acima: uma venda que não baixou na Olist já está descontada aqui, mas pode ter saído em dobro.')
    return { diferenca, titulo: `${-diferenca === 1 ? 'Falta' : 'Faltam'} ${un(-diferenca)} na prateleira`, dicas }
  }
  const vipNaPrateleira = r.caixaVip.naOlist + r.caixaVip.aCaminho
  if (vipNaPrateleira > 0) dicas.push(`${un(vipNaPrateleira)} estão separadas para Caixas VIP (já vendidas) e não entram na contagem: se contou alguma, desconte.`)
  if (r.canceladosSemDecisao > 0) dicas.push(`${un(r.canceladosSemDecisao)} de pedidos cancelados ainda sem decisão: se voltaram à prateleira, explicam a sobra. Decida em Cancelamentos.`)
  dicas.push('Pode ser mercadoria que chegou e não foi lançada, ou um pedido que saiu no sistema mas a garrafa ficou na loja.')
  return { diferenca, titulo: `${diferenca === 1 ? 'Sobra' : 'Sobram'} ${un(diferenca)} na prateleira`, dicas }
}
