'use client'

import { Beer, ImagePlus, Link2, PackageSearch, Pencil, Plus, Trash2 } from 'lucide-react'
import Link from 'next/link'
import { useRef, useState } from 'react'

import { ActionForm, SubmitButton, type AcaoFormulario } from '@/components/form/action-form'
import { Field, FormActions, FormSection, Input, Select, Textarea } from '@/components/form/fields'
import { Button, ButtonLink } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { useAvisos } from '@/components/ui/toaster'
import { buscarProdutosNaOlist } from '@/features/olist/actions'
import { JanelaOlist } from '@/features/olist/components/janela-olist'
import { tirarCervejaDaLista, type CervejaSalva } from '@/features/produtos/actions'
import { FotoProduto } from '@/features/produtos/components/foto-produto'
import { JanelaCerveja, type ContextoDoLink } from '@/features/produtos/components/janela-cerveja'
import { detalhesDa } from '@/features/pre-vendas/publico/cartao-cerveja'
import { formatarMoeda, formatarNumero, lerDinheiro, valorParaInput } from '@/lib/format'
import { CANAIS } from '@/lib/rotulos'
import { cn } from '@/lib/utils'
import type { CanalVenda, PreVenda } from '@/types'

type Produto = CervejaSalva

type ItemInicial = {
  produto_id: string
  preco: number
  limite_por_cliente: number | null
  quantidade_disponivel: number | null
  ordem: number
}

type LinhaItem = { incluido: boolean; preco: string; limite: string; estoque: string; ordem: number }

export function FormularioPreVenda({
  acao,
  produtos,
  preVenda,
  copiaDe,
  itensIniciais = [],
  encerraEmLocal,
  nomeLoja = 'Prometheus',
  freteVip = 15,
  freteAutomatico = false,
  olistConectado = false,
}: {
  acao: AcaoFormulario
  produtos: Produto[]
  preVenda?: PreVenda | null
  /** Reaproveitar: nova pré-venda que começa com o título, a descrição e o canal de uma encerrada. */
  copiaDe?: Pick<PreVenda, 'titulo' | 'descricao' | 'canal'> | null
  itensIniciais?: ItemInicial[]
  encerraEmLocal?: string
  nomeLoja?: string
  freteVip?: number
  /** Shopify conectada: a prévia do link diz que o frete fora dos CEPs VIP é calculado sozinho. */
  freteAutomatico?: boolean
  /** Olist conectado: mostra "Buscar na Olist" (produto com foto e estoque de lá). */
  olistConectado?: boolean
}) {
  // Estado inicial calculado uma única vez: linhas por produto + ordem de exibição
  // (incluídos primeiro, na ordem salva). A ordem não muda enquanto o usuário marca itens.
  const [inicial] = useState(() => {
    const linhasIniciais: Record<string, LinhaItem> = Object.fromEntries(
      produtos.map((p) => {
        const item = itensIniciais.find((i) => i.produto_id === p.id)
        return [
          p.id,
          {
            incluido: Boolean(item),
            preco: valorParaInput(item?.preco ?? p.preco),
            limite: item?.limite_por_cliente ? String(item.limite_por_cliente) : '',
            estoque: item?.quantidade_disponivel ? String(item.quantidade_disponivel) : '',
            ordem: item?.ordem ?? 999,
          },
        ]
      }),
    )
    const ordem = [...produtos].sort((a, b) => {
      const la = linhasIniciais[a.id]
      const lb = linhasIniciais[b.id]
      return Number(lb.incluido) - Number(la.incluido) || la.ordem - lb.ordem || a.nome.localeCompare(b.nome)
    })
    return { linhasIniciais, ordem }
  })
  const [catalogo, setCatalogo] = useState(produtos)
  const [linhas, setLinhas] = useState(inicial.linhasIniciais)
  const [ordem, setOrdem] = useState(() => inicial.ordem.map((p) => p.id))
  const [janela, setJanela] = useState<{ cerveja?: Produto; contexto: ContextoDoLink } | null>(null)
  const [buscaOlist, setBuscaOlist] = useState(false)
  /** Cerveja cadastrada à mão sendo vinculada à Olist (aviso = aberta sozinha, o nome existe lá). */
  const [vinculando, setVinculando] = useState<{ cerveja: Produto; aviso?: boolean } | null>(null)
  const [tirando, setTirando] = useState<string | null>(null)
  const avisar = useAvisos()
  const raiz = useRef<HTMLDivElement>(null)
  const porId = new Map(catalogo.map((p) => [p.id, p]))
  const ordenados = ordem.flatMap((id) => porId.get(id) ?? [])

  const selecionados = ordenados.filter((p) => linhas[p.id].incluido)
  const itensJson = JSON.stringify(
    selecionados.map((p) => ({
      produto_id: p.id,
      preco: lerDinheiro(linhas[p.id].preco || '0'),
      limite_por_cliente: linhas[p.id].limite || null,
      // Vinculada à Olist: vale o estoque de lá (sem quantidade fixa na pré-venda).
      quantidade_disponivel: p.olist_id ? null : linhas[p.id].estoque || null,
    })),
  )

  const alterar = (id: string, campo: keyof LinhaItem, valor: string | boolean) =>
    setLinhas((atual) => ({ ...atual, [id]: { ...atual[id], [campo]: valor } }))

  /** Abre o cadastro com o que já está preenchido na pré-venda, para o mockup do iPhone mostrar o link completo. */
  function abrirJanela(cerveja?: Produto) {
    const valor = (nome: string) =>
      raiz.current?.querySelector<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(`[name="${nome}"]`)?.value.trim() ?? ''
    const encerra = valor('encerra_em') ? new Date(valor('encerra_em')) : null
    setJanela({
      cerveja,
      contexto: {
        preVenda: {
          titulo: valor('titulo') || 'Título da pré-venda',
          descricao: valor('descricao') || null,
          grupoVip: (valor('canal') || 'grupo_vip') === 'grupo_vip',
          encerra_em: encerra && !Number.isNaN(encerra.getTime()) ? encerra.toISOString() : null,
          previsao_entrega: valor('previsao_entrega') || null,
        },
        nomeLoja,
        freteVip,
        freteAutomatico,
        cervejas: selecionados.map((p) => ({ ...p, preco: lerDinheiro(linhas[p.id].preco || '0') })),
      },
    })
  }

  /**
   * Cerveja cadastrada na janela ou trazida da Olist: entra no catálogo já marcada (depois das
   * já incluídas). Se já estava no catálogo, atualiza os dados (e, vinda da Olist, marca).
   */
  function aoSalvarCerveja(cerveja: Produto, marcar = false) {
    const anterior = porId.get(cerveja.id)
    if (anterior) {
      const atualizada = { ...cerveja, estoque_olist: cerveja.estoque_olist ?? anterior.estoque_olist }
      setCatalogo((atual) => atual.map((p) => (p.id === cerveja.id ? atualizada : p)))
      if (marcar && !linhas[cerveja.id]?.incluido) {
        setLinhas((atual) => ({ ...atual, [cerveja.id]: { ...atual[cerveja.id], incluido: true } }))
        setOrdem((atual) => [...atual.filter((id) => linhas[id]?.incluido), cerveja.id, ...atual.filter((id) => id !== cerveja.id && !linhas[id]?.incluido)])
      }
      return
    }
    setCatalogo((atual) => [...atual, cerveja])
    setLinhas((atual) => ({
      ...atual,
      [cerveja.id]: { incluido: true, preco: valorParaInput(cerveja.preco), limite: '', estoque: '', ordem: 999 },
    }))
    setOrdem((atual) => [...atual.filter((id) => linhas[id]?.incluido), cerveja.id, ...atual.filter((id) => !linhas[id]?.incluido)])
    if (olistConectado && !cerveja.olist_id) void conferirNaOlist(cerveja)
  }

  /**
   * Cerveja nova cadastrada à mão: sem vínculo ela não baixa o estoque da Olist. Se o nome
   * existe lá, abre a janela para vincular (a equipe confirma qual é, ou fecha).
   */
  async function conferirNaOlist(cerveja: Produto) {
    const r = await buscarProdutosNaOlist(cerveja.nome).catch(() => null)
    if (r?.ok && r.total > 0) setVinculando({ cerveja, aviso: true })
  }

  /** Tira a cerveja da lista (só no CRM; na Olist nada muda). Com vendas, fica desativada. */
  async function tirarDaLista(cerveja: Produto) {
    const daOlist = cerveja.olist_id
      ? ' Só sai do CRM: na Olist o cadastro e o estoque continuam iguais, e dá para trazer de novo pelo "Buscar na Olist".'
      : ' Dá para reativar depois em Produtos.'
    if (!window.confirm(`Tirar “${cerveja.nome}” da lista de cervejas?${daOlist} Se ela já teve vendas, fica desativada e o histórico continua.`)) return
    setTirando(cerveja.id)
    const resultado = await tirarCervejaDaLista(cerveja.id, preVenda?.id ?? null)
    setTirando(null)
    if (resultado.mensagem) avisar(resultado.mensagem, resultado.ok === false ? 'erro' : 'sucesso')
    if (resultado.ok === false) return
    setCatalogo((atual) => atual.filter((p) => p.id !== cerveja.id))
    setOrdem((atual) => atual.filter((id) => id !== cerveja.id))
  }

  const botaoOlist = olistConectado && (
    <Button variante="escuro" className="max-sm:w-full" onClick={() => setBuscaOlist(true)}>
      <PackageSearch /> Buscar na Olist
    </Button>
  )

  return (
    <Card className="px-5 pt-6 sm:px-6">
      <div ref={raiz}>
        <ActionForm action={acao}>
          <input type="hidden" name="itens" value={itensJson} />

          <FormSection titulo="Campanha" descricao="Aparece no topo da página que o cliente abre.">
            <Field label="Título" name="titulo" obrigatorio className="sm:col-span-6">
              <Input name="titulo" defaultValue={preVenda?.titulo ?? copiaDe?.titulo} placeholder="Ex.: Drop de Outubro" autoFocus={!preVenda} />
            </Field>
            <Field label="Descrição" name="descricao" className="sm:col-span-6">
              <Textarea name="descricao" defaultValue={preVenda?.descricao ?? copiaDe?.descricao ?? ''} placeholder="Conte o que tem de especial, prazo de entrega, regras..." />
            </Field>
            <Field label="Canal" name="canal" className="sm:col-span-2" dica="Grupo VIP marca o comprador como VIP.">
              <Select name="canal" defaultValue={preVenda?.canal ?? copiaDe?.canal ?? 'grupo_vip'}>
                {(Object.keys(CANAIS) as CanalVenda[]).map((c) => (
                  <option key={c} value={c}>
                    {CANAIS[c].rotulo}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Situação" name="status" className="sm:col-span-2">
              <Select name="status" defaultValue={preVenda?.status ?? 'ativa'}>
                <option value="ativa">Ativa (aceitando pedidos)</option>
                <option value="rascunho">Rascunho</option>
                <option value="encerrada">Encerrada</option>
              </Select>
            </Field>
            <Field label="Link personalizado" name="slug" className="sm:col-span-2" dica="Opcional. Ex.: drop-outubro">
              <Input name="slug" defaultValue={preVenda?.slug ?? ''} placeholder="gerado pelo título" />
            </Field>
          </FormSection>

          <FormSection titulo="Prazos e entrega">
            <Field label="Encerra em" name="encerra_em" className="sm:col-span-2" dica="Depois disso o link para de aceitar pedidos.">
              <Input name="encerra_em" type="datetime-local" defaultValue={encerraEmLocal ?? ''} />
            </Field>
            <Field label="Previsão de entrega" name="previsao_entrega" className="sm:col-span-2">
              <Input name="previsao_entrega" type="date" defaultValue={preVenda?.previsao_entrega ?? ''} />
            </Field>
            <div className="rounded-xl bg-papel p-3 text-[13px] text-suave sm:col-span-2">
              <p className="font-semibold text-ink">Frete do link</p>
              Valor fixo para os CEPs da lista VIP; os demais ficam “a cotar”.{' '}
              <Link href="/configuracoes/frete" className="font-semibold text-volt-700 hover:text-ink">
                Configurar
              </Link>
            </div>
          </FormSection>

          <FormSection
            titulo="Cervejas"
            descricao={`${selecionados.length} selecionada(s). ${olistConectado ? 'Traga da Olist (foto e estoque de lá) ou cadastre aqui mesmo.' : 'Cadastre aqui mesmo, com foto e descrição.'} Preço da pré-venda, limite por cliente e quantidade total são opcionais.`}
          >
            <Field label="Cervejas da pré-venda" name="itens" className="sm:col-span-6">
              {catalogo.length === 0 ? (
                <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-linha-forte px-6 py-10 text-center">
                  <span className="grid size-12 place-items-center rounded-2xl bg-volt-50 text-volt-700">
                    <Beer className="size-6" aria-hidden />
                  </span>
                  <p className="font-semibold">Nenhuma cerveja cadastrada ainda</p>
                  <p className="max-w-sm text-sm text-suave">
                    {olistConectado
                      ? 'Traga da Olist com foto e estoque, ou cadastre com foto e descrição. Ela já entra nesta pré-venda e fica salva no catálogo.'
                      : 'Cadastre com foto e descrição — ela já entra nesta pré-venda e fica salva no catálogo.'}
                  </p>
                  <div className="flex flex-wrap justify-center gap-2">
                    {botaoOlist}
                    <Button variante={olistConectado ? 'secundario' : 'escuro'} onClick={() => abrirJanela()}>
                      <Plus /> Cadastrar a primeira cerveja
                    </Button>
                  </div>
                </div>
              ) : (
                <>
                  <ul className="divide-y divide-linha rounded-xl border border-linha">
                    {ordenados.map((p) => {
                      const linha = linhas[p.id]
                      const incompleta = !p.imagem_url || !p.descricao
                      const estoqueOlist = p.olist_id ? (p.estoque_olist ?? null) : undefined
                      const semVinculo = olistConectado && !p.olist_id && linha.incluido
                      return (
                        <li key={p.id} className={cn('grid gap-3 p-3 sm:grid-cols-[1fr_auto] sm:items-center', linha.incluido && 'bg-volt-50')}>
                          <div className="flex min-w-0 items-center gap-3">
                            <div className="min-w-0 flex-1">
                              <label className="flex min-w-0 cursor-pointer items-center gap-3">
                                <input
                                  type="checkbox"
                                  checked={linha.incluido}
                                  onChange={(e) => alterar(p.id, 'incluido', e.target.checked)}
                                  className="size-[18px] shrink-0 accent-[#0a0e14]"
                                />
                                <FotoProduto url={p.imagem_url} nome={p.nome} className="size-12" />
                                <span className="min-w-0">
                                  <span className="block truncate font-semibold">{p.nome}</span>
                                  <span className="block truncate text-[12px] text-suave">
                                    {detalhesDa(p).join(' · ') || 'Sem detalhes'} · catálogo{' '}
                                    {formatarMoeda(p.preco)}
                                  </span>
                                  {estoqueOlist !== undefined && (
                                    <span className={cn('tipo-dado block text-[12px]', estoqueOlist !== null && estoqueOlist <= 0 ? 'text-alerta' : 'text-volt-700')}>
                                      Olist ·{' '}
                                      {estoqueOlist === null ? 'estoque ainda não lido' : estoqueOlist <= 0 ? 'sem estoque' : `${formatarNumero(estoqueOlist)} em estoque`}
                                    </span>
                                  )}
                                </span>
                              </label>
                              {semVinculo && (
                                <p className="mt-1 flex flex-wrap items-center gap-x-2 pl-[78px] text-[12px]">
                                  <span className="tipo-dado text-alerta">Não baixa na Olist</span>
                                  <button
                                    type="button"
                                    onClick={() => setVinculando({ cerveja: p })}
                                    className="inline-flex items-center gap-1 font-semibold text-volt-700 hover:text-ink"
                                  >
                                    <Link2 className="size-3.5" aria-hidden /> Vincular à Olist
                                  </button>
                                </p>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={() => abrirJanela(p)}
                              className={cn(
                                'inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1.5 text-[13px] font-semibold hover:bg-ink/5',
                                incompleta && linha.incluido ? 'text-alerta' : 'text-volt-700',
                              )}
                            >
                              {incompleta ? <ImagePlus className="size-3.5" aria-hidden /> : <Pencil className="size-3.5" aria-hidden />}
                              {incompleta ? (p.imagem_url ? 'Pôr descrição' : 'Pôr foto') : 'Editar'}
                            </button>
                            {!linha.incluido && (
                              <button
                                type="button"
                                onClick={() => tirarDaLista(p)}
                                disabled={tirando === p.id}
                                title="Tirar da lista"
                                aria-label={`Tirar ${p.nome} da lista`}
                                className="inline-flex shrink-0 items-center rounded-lg p-1.5 text-suave hover:bg-perigo-50 hover:text-perigo disabled:opacity-40"
                              >
                                <Trash2 className="size-4" aria-hidden />
                              </button>
                            )}
                          </div>
                          {linha.incluido && (
                            <div className="grid grid-cols-3 gap-2 sm:w-[360px]">
                              <label className="text-[11px] font-semibold text-suave">
                                Preço
                                <input
                                  value={linha.preco}
                                  onChange={(e) => alterar(p.id, 'preco', e.target.value)}
                                  inputMode="decimal"
                                  className="tipo-dado mt-1 h-9 w-full rounded-lg border border-linha bg-superficie px-2 text-ink"
                                />
                              </label>
                              <label className="text-[11px] font-semibold text-suave">
                                Limite/cliente
                                <input
                                  value={linha.limite}
                                  onChange={(e) => alterar(p.id, 'limite', e.target.value.replace(/\D/g, ''))}
                                  inputMode="numeric"
                                  placeholder="∞"
                                  className="tipo-dado mt-1 h-9 w-full rounded-lg border border-linha bg-superficie px-2 text-ink"
                                />
                              </label>
                              {estoqueOlist !== undefined ? (
                                <div className="text-[11px] font-semibold text-suave">
                                  Estoque
                                  <p
                                    className="tipo-dado mt-1 flex h-9 items-center rounded-lg bg-papel px-2 text-ink"
                                    title="Vale o estoque da Olist: cada venda baixa lá e o link para de vender quando acabar."
                                  >
                                    da Olist
                                  </p>
                                </div>
                              ) : (
                                <label className="text-[11px] font-semibold text-suave">
                                  Qtd. total
                                  <input
                                    value={linha.estoque}
                                    onChange={(e) => alterar(p.id, 'estoque', e.target.value.replace(/\D/g, ''))}
                                    inputMode="numeric"
                                    placeholder="∞"
                                    className="tipo-dado mt-1 h-9 w-full rounded-lg border border-linha bg-superficie px-2 text-ink"
                                  />
                                </label>
                              )}
                            </div>
                          )}
                        </li>
                      )
                    })}
                  </ul>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {botaoOlist}
                    <Button className="max-sm:w-full" onClick={() => abrirJanela()}>
                      <Plus /> Cadastrar nova cerveja
                    </Button>
                  </div>
                </>
              )}
            </Field>
          </FormSection>

          <FormActions>
            <ButtonLink href={preVenda ? `/pre-vendas/${preVenda.id}` : '/pre-vendas'} variante="fantasma">
              Cancelar
            </ButtonLink>
            <SubmitButton>{preVenda ? 'Salvar pré-venda' : 'Criar pré-venda e gerar link'}</SubmitButton>
          </FormActions>
        </ActionForm>
      </div>
      {janela && (
        <JanelaCerveja
          cerveja={janela.cerveja}
          contexto={janela.contexto}
          precoNaPreVenda={janela.cerveja ? lerDinheiro(linhas[janela.cerveja.id]?.preco || '0') || janela.cerveja.preco : undefined}
          aoSalvar={aoSalvarCerveja}
          aoFechar={() => setJanela(null)}
        />
      )}
      {buscaOlist && (
        <JanelaOlist
          jaAdicionados={selecionados.flatMap((p) => (p.olist_id ? [p.olist_id] : []))}
          aoImportar={(cerveja) => aoSalvarCerveja(cerveja, true)}
          aoFechar={() => setBuscaOlist(false)}
        />
      )}
      {vinculando && (
        <JanelaOlist
          jaAdicionados={[]}
          vincular={vinculando}
          aoImportar={(cerveja, mensagem) => {
            aoSalvarCerveja(cerveja)
            if (mensagem) avisar(mensagem, 'sucesso')
          }}
          aoFechar={() => setVinculando(null)}
        />
      )}
    </Card>
  )
}
