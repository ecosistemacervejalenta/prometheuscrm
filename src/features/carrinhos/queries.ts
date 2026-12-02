import 'server-only'

import { uazapiConfigurada } from '@/features/atendimento/uazapi'
import { temEscopo } from '@/features/influenciadores/shopify'
import { statusShopify } from '@/features/shopify/queries'
import { exigirEquipe } from '@/lib/auth'
import { termoBusca } from '@/lib/utils'
import type { Tables } from '@/types/database.types'

import { lerImagens, lerItens, resumoDosItens, type CanalDoCarrinho, type ItemDoCarrinho, type RotinaDaRegua } from './regras'
import { MINUTOS_NO_CHECKOUT } from './rotulos'

export type ConfigCarrinho = Tables<'carrinho_config'>
export type RotinaCarrinho = Tables<'carrinho_rotinas'>
export type StatusCarrinho = Tables<'carrinhos'>['status']
export type StatusEnvio = Tables<'carrinho_envios'>['status']

export const CARRINHOS_POR_PAGINA = 30
/** Período dos números do topo da tela (e da primeira leitura na Shopify). */
export const DIAS_DO_RESUMO = 90

/** Tabela ainda não criada (migration por aplicar): a tela avisa em vez de quebrar. */
const semTabela = (erro: { code?: string } | null) => erro?.code === 'PGRST205' || erro?.code === '42P01'

export type EstadoDosCarrinhos = {
  /** null = falta aplicar a migration do módulo. */
  config: ConfigCarrinho | null
  admin: boolean
  shopifyConectada: boolean
  /** Endereço da loja (minhaloja de minhaloja.myshopify.com), para os links do admin da Shopify. */
  loja: string | null
  /** O app tem read_orders (dá acesso aos carrinhos abandonados). */
  shopifyComPermissao: boolean
  /** Os três avisos em tempo real (checkout criado, checkout atualizado, pedido criado) estão ligados. */
  tempoReal: boolean
  whatsappPronto: boolean
  emailPronto: boolean
}

/** Conexões e travas do módulo (uma leitura por tela). */
export async function estadoDosCarrinhos(): Promise<EstadoDosCarrinhos> {
  const { supabase, perfil } = await exigirEquipe()
  const [config, shopify, email] = await Promise.all([
    supabase.from('carrinho_config').select('*').eq('id', 1).maybeSingle(),
    statusShopify(),
    supabase.from('email_config').select('resend_verificado_em').eq('id', 1).maybeSingle(),
  ])
  if (config.error && !semTabela(config.error)) throw config.error
  const dados = config.error ? null : config.data
  const avisos = Object.values((dados?.shopify_webhooks ?? {}) as Record<string, unknown>).filter((v) => typeof v === 'string')
  return {
    config: dados,
    admin: perfil.papel === 'admin',
    shopifyConectada: shopify.conectado,
    loja: shopify.loja,
    shopifyComPermissao: temEscopo(shopify.escopos, 'read_orders'),
    tempoReal: avisos.length >= 3,
    whatsappPronto: uazapiConfigurada(),
    emailPronto: Boolean(email.data?.resend_verificado_em),
  }
}

export type ResumoDosCarrinhos = {
  abertos: number
  valorAberto: number
  /** No checkout agora (mexeu há menos de 10 min): ainda não conta como abandonado. */
  noCheckout: number
  valorNoCheckout: number
  noPeriodo: number
  valorNoPeriodo: number
  recuperados: number
  valorRecuperado: number
  recuperadosComLembrete: number
  valorComLembrete: number
  perdidos: number
  valorPerdido: number
  whatsappEnviados: number
  emailEnviados: number
  clicados: number
}

export async function resumoDosCarrinhos(dias = DIAS_DO_RESUMO): Promise<ResumoDosCarrinhos> {
  const { supabase } = await exigirEquipe()
  const { data, error } = await supabase.rpc('resumo_carrinhos', { p_dias: dias })
  if (error) throw error
  const r = (data ?? {}) as Record<string, unknown>
  const n = (chave: string) => Number(r[chave] ?? 0) || 0
  return {
    abertos: n('abertos'),
    valorAberto: n('valor_aberto'),
    noCheckout: n('no_checkout'),
    valorNoCheckout: n('valor_no_checkout'),
    noPeriodo: n('no_periodo'),
    valorNoPeriodo: n('valor_no_periodo'),
    recuperados: n('recuperados'),
    valorRecuperado: n('valor_recuperado'),
    recuperadosComLembrete: n('recuperados_com_lembrete'),
    valorComLembrete: n('valor_com_lembrete'),
    perdidos: n('perdidos'),
    valorPerdido: n('valor_perdido'),
    whatsappEnviados: n('whatsapp_enviados'),
    emailEnviados: n('email_enviados'),
    clicados: n('clicados'),
  }
}

export type AbaCarrinhos = 'abertos' | 'recuperados' | 'perdidos'
export const abaValida = (valor: string | undefined): AbaCarrinhos => (valor === 'recuperados' || valor === 'perdidos' ? valor : 'abertos')

export type EnvioNaTela = {
  id: string
  canal: CanalDoCarrinho
  status: StatusEnvio
  motivo: string | null
  destino: string | null
  assunto: string | null
  mensagem: string | null
  manual: boolean
  teste: boolean
  rotinaId: string | null
  /** Nome da rotina (null = envio à mão ou rotina excluída). */
  rotina: string | null
  /** Quem enviou à mão. */
  por: string | null
  tentarEm: string | null
  enviadoEm: string | null
  criadoEm: string
  /** WhatsApp: clique no link curto. E-mail: clique contado pelo Resend ou no link curto. */
  clicou: boolean
  /** Só e-mail (Resend). */
  entregue: boolean
  abriu: boolean
  problema: 'bounce' | 'spam' | null
}

export type CarrinhoNaTela = {
  id: string
  shopifyCheckoutId: string
  pedidoShopifyId: string | null
  numero: string | null
  nomeCliente: string | null
  email: string | null
  whatsapp: string | null
  whatsappInvalido: boolean
  cidade: string | null
  uf: string | null
  clienteId: string | null
  itens: ItemDoCarrinho[]
  imagens: Record<string, string>
  quantidade: number
  total: number
  cupons: string[]
  criadoEm: string
  atividadeEm: string
  status: StatusCarrinho
  link: string | null
  recuperadoEm: string | null
  pedidoNumero: string | null
  valorRecuperado: number | null
  recuperadoCanal: CanalDoCarrinho | null
  comLembrete: boolean
  conversaAtendimentoId: string | null
  conversaEm: string | null
  ultimoCliqueEm: string | null
  /** Tudo do carrinho esgotou e o cliente já recebeu o aviso (a régua não manda mais lembrete). */
  esgotadoAvisadoEm: string | null
  envios: EnvioNaTela[]
}

/** Carrinhos de uma aba, com as mensagens de cada um. */
export async function listarCarrinhos(aba: AbaCarrinhos, pagina = 1, busca?: string): Promise<{ carrinhos: CarrinhoNaTela[]; total: number }> {
  const { supabase } = await exigirEquipe()
  let consulta = supabase.from('carrinhos').select('*', { count: 'exact' })
  // Para recuperar = em aberto e parado há 10 min (quem está no checkout agora aparece na faixa ao vivo).
  if (aba === 'abertos')
    consulta = consulta
      .eq('status', 'aberto')
      .or(`abandonado_em.not.is.null,atividade_em.lte.${new Date(Date.now() - MINUTOS_NO_CHECKOUT * 60_000).toISOString()}`)
      .order('atividade_em', { ascending: false })
  else if (aba === 'recuperados') consulta = consulta.eq('status', 'recuperado').order('recuperado_em', { ascending: false })
  else consulta = consulta.in('status', ['perdido', 'ignorado']).order('atividade_em', { ascending: false })

  const termo = busca ? termoBusca(busca) : ''
  if (termo) {
    const digitos = termo.replace(/\D/g, '')
    const filtros = [`nome_cliente.ilike.%${termo}%`, `email.ilike.%${termo}%`, `pedido_numero.ilike.%${termo}%`]
    if (digitos.length >= 4) filtros.push(`whatsapp.ilike.%${digitos}%`)
    consulta = consulta.or(filtros.join(','))
  }

  const inicio = (Math.max(1, pagina) - 1) * CARRINHOS_POR_PAGINA
  const { data: linhas, count, error } = await consulta.range(inicio, inicio + CARRINHOS_POR_PAGINA - 1)
  if (error) throw error
  const ids = (linhas ?? []).map((c) => c.id)
  if (ids.length === 0) return { carrinhos: [], total: count ?? 0 }

  const { data: envios, error: erroEnvios } = await supabase
    .from('carrinho_envios')
    .select(
      'id, carrinho_id, rotina_id, canal, status, motivo, destino, assunto, mensagem, manual, teste, tentar_em, enviado_em, clicado_em, criado_em, resend_email_id, carrinho_rotinas(nome), perfis(nome)',
    )
    .in('carrinho_id', ids)
    .order('criado_em', { ascending: true })
  if (erroEnvios) throw erroEnvios

  // O que o Resend contou de cada e-mail (entregue, aberto, clicado, bounce, spam).
  const idsResend = (envios ?? []).map((e) => e.resend_email_id).filter((id): id is string => Boolean(id))
  const eventos = new Map<string, Set<string>>()
  if (idsResend.length > 0) {
    const { data: linhasEvento } = await supabase.from('email_eventos').select('resend_email_id, tipo').in('resend_email_id', idsResend).in('tipo', ['entregue', 'aberto', 'clicado', 'bounce', 'spam'])
    for (const ev of linhasEvento ?? []) {
      if (!ev.resend_email_id) continue
      if (!eventos.has(ev.resend_email_id)) eventos.set(ev.resend_email_id, new Set())
      eventos.get(ev.resend_email_id)!.add(ev.tipo)
    }
  }

  const porCarrinho = new Map<string, EnvioNaTela[]>()
  for (const e of envios ?? []) {
    const doResend = e.resend_email_id ? eventos.get(e.resend_email_id) : undefined
    const lista = porCarrinho.get(e.carrinho_id) ?? []
    lista.push({
      id: e.id,
      canal: e.canal,
      status: e.status,
      motivo: e.motivo,
      destino: e.destino,
      assunto: e.assunto,
      mensagem: e.mensagem,
      manual: e.manual,
      teste: e.teste,
      rotinaId: e.rotina_id,
      rotina: e.carrinho_rotinas?.nome ?? null,
      por: e.perfis?.nome ?? null,
      tentarEm: e.tentar_em,
      enviadoEm: e.enviado_em,
      criadoEm: e.criado_em,
      clicou: Boolean(e.clicado_em) || Boolean(doResend?.has('clicado')),
      entregue: Boolean(doResend?.has('entregue') || doResend?.has('aberto') || doResend?.has('clicado')),
      abriu: Boolean(doResend?.has('aberto') || doResend?.has('clicado')),
      problema: doResend?.has('spam') ? 'spam' : doResend?.has('bounce') ? 'bounce' : null,
    })
    porCarrinho.set(e.carrinho_id, lista)
  }

  const carrinhos: CarrinhoNaTela[] = (linhas ?? []).map((c) => ({
    id: c.id,
    shopifyCheckoutId: c.shopify_checkout_id,
    pedidoShopifyId: c.pedido_shopify_id,
    numero: c.nome,
    nomeCliente: c.nome_cliente,
    email: c.email,
    whatsapp: c.whatsapp,
    whatsappInvalido: c.whatsapp_invalido,
    cidade: c.cidade,
    uf: c.uf,
    clienteId: c.cliente_id,
    itens: lerItens(c.itens),
    imagens: lerImagens(c.imagens),
    quantidade: c.quantidade_itens,
    total: Number(c.total),
    cupons: c.cupons ?? [],
    criadoEm: c.criado_na_shopify,
    atividadeEm: c.atividade_em,
    status: c.status,
    link: c.link_recuperacao,
    recuperadoEm: c.recuperado_em,
    pedidoNumero: c.pedido_numero,
    valorRecuperado: c.valor_recuperado === null ? null : Number(c.valor_recuperado),
    recuperadoCanal: c.recuperado_canal,
    comLembrete: Boolean(c.recuperado_envio_id),
    conversaAtendimentoId: c.conversa_atendimento_id,
    conversaEm: c.conversa_em,
    ultimoCliqueEm: c.ultimo_clique_em,
    esgotadoAvisadoEm: c.esgotado_avisado_em,
    envios: porCarrinho.get(c.id) ?? [],
  }))
  return { carrinhos, total: count ?? 0 }
}

/** As rotinas no formato enxuto da régua (para prever o próximo lembrete na tela). */
export async function rotinasDaRegua(): Promise<RotinaDaRegua[]> {
  const { supabase } = await exigirEquipe()
  const { data, error } = await supabase.from('carrinho_rotinas').select('id, nome, canal, espera_minutos, ligada, valor_minimo, publico').order('espera_minutos')
  if (error) throw error
  return (data ?? []).map((r) => ({ ...r, valor_minimo: r.valor_minimo === null ? null : Number(r.valor_minimo) }))
}

export type RotinaComNumeros = RotinaCarrinho & { enviados: number; clicados: number; recuperados: number; valorRecuperado: number; pulados: number }

/** Rotinas na ordem da régua, com o que cada uma fez nos últimos 90 dias. */
export async function listarRotinas(): Promise<RotinaComNumeros[]> {
  const { supabase } = await exigirEquipe()
  const desde = new Date(Date.now() - 90 * 24 * 3_600_000).toISOString()
  const [rotinas, envios, recuperados] = await Promise.all([
    supabase.from('carrinho_rotinas').select('*').order('espera_minutos').order('criado_em'),
    supabase.from('carrinho_envios').select('id, rotina_id, status, clicado_em').not('rotina_id', 'is', null).in('status', ['enviado', 'pulado']).gte('criado_em', desde).limit(5000),
    supabase.from('carrinhos').select('recuperado_envio_id, valor_recuperado').eq('status', 'recuperado').not('recuperado_envio_id', 'is', null).gte('recuperado_em', desde).limit(2000),
  ])
  if (rotinas.error) throw rotinas.error
  if (envios.error) throw envios.error
  if (recuperados.error) throw recuperados.error

  const rotinaDoEnvio = new Map<string, string>()
  const numeros = new Map<string, { enviados: number; clicados: number; recuperados: number; valorRecuperado: number; pulados: number }>()
  const de = (id: string) => {
    if (!numeros.has(id)) numeros.set(id, { enviados: 0, clicados: 0, recuperados: 0, valorRecuperado: 0, pulados: 0 })
    return numeros.get(id)!
  }
  for (const e of envios.data ?? []) {
    if (!e.rotina_id) continue
    rotinaDoEnvio.set(e.id, e.rotina_id)
    if (e.status === 'enviado') {
      de(e.rotina_id).enviados++
      if (e.clicado_em) de(e.rotina_id).clicados++
    } else de(e.rotina_id).pulados++
  }
  for (const c of recuperados.data ?? []) {
    const rotinaId = c.recuperado_envio_id ? rotinaDoEnvio.get(c.recuperado_envio_id) : undefined
    if (!rotinaId) continue
    de(rotinaId).recuperados++
    de(rotinaId).valorRecuperado += Number(c.valor_recuperado ?? 0)
  }
  return (rotinas.data ?? []).map((r) => ({ ...r, ...(numeros.get(r.id) ?? { enviados: 0, clicados: 0, recuperados: 0, valorRecuperado: 0, pulados: 0 }) }))
}

export async function obterRotina(id: string): Promise<RotinaCarrinho | null> {
  const { supabase } = await exigirEquipe()
  const { data, error } = await supabase.from('carrinho_rotinas').select('*').eq('id', id).maybeSingle()
  if (error) throw error
  return data
}

/** Texto que abre na janela "Chamar no WhatsApp": o da primeira rotina de WhatsApp sem cupom, ou nulo (a tela usa o padrão). */
export async function modeloDoWhatsappManual(): Promise<string | null> {
  const { supabase } = await exigirEquipe()
  const { data } = await supabase.from('carrinho_rotinas').select('mensagem').eq('canal', 'whatsapp').is('cupom', null).order('espera_minutos').limit(1).maybeSingle()
  return data?.mensagem && !data.mensagem.includes('{cupom}') ? data.mensagem : null
}

export type AmostraDeCarrinho = { nome: string; itens: ItemDoCarrinho[]; imagens: Record<string, string>; total: number }

const AMOSTRA_PADRAO: AmostraDeCarrinho = {
  nome: 'Maria',
  itens: [
    { titulo: 'Cerveja Hazy IPA 473ml', variante: null, quantidade: 2, preco: 34.9, total: 69.8, produto_id: null, variante_id: null, sku: null },
    { titulo: 'Cerveja Imperial Stout 473ml', variante: null, quantidade: 1, preco: 42, total: 42, produto_id: null, variante_id: null, sku: null },
  ],
  imagens: {},
  total: 126.8,
}

/** Um carrinho de verdade (o mais recente com itens) para a prévia das mensagens — com nome de exemplo. */
export async function amostraDeCarrinho(): Promise<AmostraDeCarrinho> {
  const { supabase } = await exigirEquipe()
  const { data } = await supabase.from('carrinhos').select('itens, imagens, total').gt('quantidade_itens', 0).order('atividade_em', { ascending: false }).limit(1).maybeSingle()
  const itens = lerItens(data?.itens)
  if (!data || itens.length === 0) return AMOSTRA_PADRAO
  return { nome: 'Maria', itens, imagens: lerImagens(data.imagens), total: Number(data.total) }
}

export type CarrinhoDoCliente = { id: string; status: StatusCarrinho; total: number; valorRecuperado: number | null; pedidoNumero: string | null; atividadeEm: string; recuperadoEm: string | null; resumo: string; enviados: number }

/** Os últimos carrinhos de um cliente (ficha do cliente). null = módulo sem a migration aplicada. */
export async function carrinhosDoCliente(clienteId: string, limite = 4): Promise<CarrinhoDoCliente[] | null> {
  const { supabase } = await exigirEquipe()
  const { data, error } = await supabase
    .from('carrinhos')
    .select('id, status, total, valor_recuperado, pedido_numero, atividade_em, recuperado_em, itens, carrinho_envios!carrinho_envios_carrinho_id_fkey(status)')
    .eq('cliente_id', clienteId)
    .not('status', 'in', '(substituido,concluido)')
    .order('atividade_em', { ascending: false })
    .limit(limite)
  if (error) {
    if (semTabela(error)) return null
    throw error
  }
  return (data ?? []).map((c) => ({
    id: c.id,
    status: c.status,
    total: Number(c.total),
    valorRecuperado: c.valor_recuperado === null ? null : Number(c.valor_recuperado),
    pedidoNumero: c.pedido_numero,
    atividadeEm: c.atividade_em,
    recuperadoEm: c.recuperado_em,
    resumo: resumoDosItens(lerItens(c.itens), 2),
    enviados: (c.carrinho_envios ?? []).filter((e) => e.status === 'enviado').length,
  }))
}

export type NoCheckoutAgora = { id: string; nome: string | null; total: number; resumo: string; atividadeEm: string; foto: string | null }

/** Quem está no checkout agora (mexeu há menos de 10 min e ainda não comprou), do mais recente. */
export async function noCheckoutAgora(limite = 8): Promise<NoCheckoutAgora[]> {
  const { supabase } = await exigirEquipe()
  const { data, error } = await supabase
    .from('carrinhos')
    .select('id, nome_cliente, total, itens, imagens, atividade_em')
    .eq('status', 'aberto')
    .is('abandonado_em', null)
    .gt('atividade_em', new Date(Date.now() - MINUTOS_NO_CHECKOUT * 60_000).toISOString())
    .order('atividade_em', { ascending: false })
    .limit(limite)
  if (error) throw error
  return (data ?? []).map((c) => {
    const itens = lerItens(c.itens)
    const imagens = lerImagens(c.imagens)
    const foto = itens.map((i) => (i.produto_id ? imagens[i.produto_id] : undefined)).find(Boolean) ?? null
    return { id: c.id, nome: c.nome_cliente, total: Number(c.total), resumo: resumoDosItens(itens, 2), atividadeEm: c.atividade_em, foto }
  })
}
