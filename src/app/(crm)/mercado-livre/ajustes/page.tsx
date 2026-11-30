import type { Metadata } from 'next'
import Link from 'next/link'
import { BellRing, PackageSearch, RefreshCw } from 'lucide-react'

import { ActionButton } from '@/components/ui/action-button'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { PageHeader } from '@/components/ui/page-header'
import { atualizarCustosAgora, salvarAvisos, salvarParametros, salvarResumoDeCasos, sincronizarAgora, testarAvisoDePrejuizo } from '@/features/conferencia-ml/actions'
import { brl, TOLERANCIA_PADRAO_DO_AVISO } from '@/features/conferencia-ml/calculo'
import { FormularioAvisos, FormularioParametros, FormularioResumoDeCasos } from '@/features/conferencia-ml/components/formularios'
import { AbasConferencia, EstadoDaConferencia } from '@/features/conferencia-ml/components/pecas'
import { SeloDaIntegracao } from '@/features/conferencia-ml/components/selo-da-integracao'
import { estadoDaConferencia, resumoDoCatalogo, ultimosAvisosDePrejuizo } from '@/features/conferencia-ml/queries'
import { Dado, Dados, Pilha, Recolhivel, SomenteAdmin } from '@/features/configuracoes/components/blocos'
import { exigirEquipe } from '@/lib/auth'
import { formatarData, formatarDataHora, formatarNumero } from '@/lib/format'
import { mascararWhatsapp } from '@/lib/whatsapp'

export const metadata: Metadata = { title: 'Avisos e ajustes · Mercado Livre' }
export const maxDuration = 120

const STATUS_DO_AVISO = {
  enviado: { rotulo: 'Enviado', tom: 'sucesso' },
  pendente: { rotulo: 'Na fila', tom: 'alerta' },
  falhou: { rotulo: 'Falhou', tom: 'perigo' },
} as const

const numeroBonito = (numero: string) => mascararWhatsapp(numero.replace(/^55(?=\d{10,11}$)/, ''))

export default async function PaginaAjustesMl() {
  const { supabase } = await exigirEquipe()
  const estado = await estadoDaConferencia()
  const config = estado.config
  // Sem a coluna (migration da tolerância por aplicar) vale o padrão.
  const tolerancia = Number((config as { aviso_tolerancia?: number | null } | null)?.aviso_tolerancia ?? TOLERANCIA_PADRAO_DO_AVISO)
  const [avisos, catalogo] = config ? await Promise.all([ultimosAvisosDePrejuizo(supabase), resumoDoCatalogo(supabase)]) : [[], { produtos: 0, ativosSemCusto: 0 }]

  return (
    <>
      <PageHeader titulo="Avisos e ajustes" contexto="Mercado Livre · conferência de vendas" descricao={<SeloDaIntegracao className="mt-2" />} />
      <AbasConferencia ativa="ajustes" casos={estado.casosDaEquipe} />
      <EstadoDaConferencia conectado={estado.conectado} config={config} />

      {config && (
        <Pilha estreita>
          <Card>
            <CardHeader
              titulo="Avisos de prejuízo no WhatsApp"
              descricao="Quando uma venda (ou um produto dela) não paga o próprio custo, o WhatsApp da loja avisa estes números na hora."
              acoes={
                <ActionButton acao={testarAvisoDePrejuizo} titulo="Manda uma mensagem de exemplo, marcada como TESTE, para os números abaixo">
                  <BellRing aria-hidden /> Enviar mensagem de teste
                </ActionButton>
              }
            />
            <CardContent>
              <FormularioAvisos acao={salvarAvisos} ativo={config.aviso_ativo} numeros={config.aviso_numeros} tolerancia={tolerancia} podeEditar={estado.admin} />
              {!estado.admin && <SomenteAdmin>Só um administrador muda os números e liga ou desliga os avisos.</SomenteAdmin>}
              <p className="mt-4 text-[13px] text-suave">
                Avisam as vendas feitas a partir de {formatarDataHora(config.avisar_desde)}
                {tolerancia > 0 ? ` com prejuízo acima de ${brl(tolerancia)}` : ''}. O histórico importado não avisa, e venda sem custo na Olist também
                não (não dá para saber se perdeu). O painel mostra como prejuízo qualquer resultado negativo, mesmo os que não avisam.
              </p>
            </CardContent>
          </Card>

          {avisos.length > 0 && (
            <Recolhivel titulo="Últimos avisos enviados" descricao="Os mais recentes, com a venda e o número que recebeu.">
              <ul className="-my-2 divide-y divide-linha">
                {avisos.map((a) => {
                  const s = STATUS_DO_AVISO[a.status as keyof typeof STATUS_DO_AVISO] ?? STATUS_DO_AVISO.pendente
                  return (
                    <li key={a.id} className="flex flex-wrap items-center gap-3 py-3">
                      <div className="min-w-0 flex-1 basis-48">
                        <p className="text-[14px] leading-5 font-semibold">
                          {a.venda_id ? (
                            <Link href={`/mercado-livre/${a.venda_id}`} className="tipo-dado hover:text-volt-700">
                              Venda #{a.venda_id}
                            </Link>
                          ) : (
                            'Mensagem de teste'
                          )}
                        </p>
                        <p className="tipo-dado mt-0.5 text-[11px] text-sutil">
                          {numeroBonito(a.numero)} · {formatarDataHora(a.enviado_em ?? a.criado_em)}
                        </p>
                      </div>
                      <span title={a.erro ?? undefined}>
                        <Badge tom={s.tom} ponto>
                          {s.rotulo}
                        </Badge>
                      </span>
                    </li>
                  )
                })}
              </ul>
            </Recolhivel>
          )}

          {/* Só depois da migration 20261130120000 (antes dela a coluna não existe). */}
          {typeof config.casos_resumo_diario === 'boolean' && (
            <Card>
              <CardHeader
                titulo="Devoluções e estornos no grupo"
                descricao="O que o Mercado Livre ainda deve para a loja: dinheiro retido ou a liberar, produto voltando, crédito prometido."
              />
              <CardContent>
                <FormularioResumoDeCasos acao={salvarResumoDeCasos} ligado={config.casos_resumo_diario} podeEditar={estado.admin} />
                <p className="mt-4 text-[13px] text-suave">
                  Sai entre 9h e 19h no mesmo grupo dos alertas do Mercado Livre, com o link para{' '}
                  <Link href="/mercado-livre/casos" className="font-semibold underline">
                    Devoluções e estornos
                  </Link>
                  . Os casos são lidos a cada 30 minutos
                  {config.casos_sincronizado_em ? ` (última leitura em ${formatarDataHora(config.casos_sincronizado_em)})` : ''}.
                </p>
                {!estado.admin && <SomenteAdmin>Só um administrador liga ou desliga o resumo.</SomenteAdmin>}
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader
              titulo="O que mais entra na conta"
              descricao="Opcional. Sem nada aqui, o resultado é só o que o Mercado Livre paga menos o custo dos produtos na Olist."
            />
            <CardContent>
              <FormularioParametros
                acao={salvarParametros}
                impostoPercentual={Number(config.imposto_percentual)}
                custoExtraVenda={Number(config.custo_extra_venda)}
                custoFlex={Number(config.custo_flex)}
                podeEditar={estado.admin}
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader titulo="Leitura do Mercado Livre e da Olist" descricao="Roda sozinha a cada 10 minutos, e na hora a cada venda. O CRM só lê: nada é alterado em nenhum dos dois." />
            <CardContent className="space-y-4">
              <Dados colunas={4}>
                <Dado rotulo="Última leitura">{config.sincronizado_em ? formatarDataHora(config.sincronizado_em) : 'ainda não rodou'}</Dado>
                <Dado rotulo="Histórico">
                  {config.historico_concluido_em
                    ? `desde ${formatarData(config.importar_desde)}`
                    : config.historico_ate
                      ? `importando — em ${formatarData(config.historico_ate)}`
                      : `a importar desde ${formatarData(config.importar_desde)}`}
                </Dado>
                <Dado rotulo="Custos da Olist">{config.custos_lidos_em ? formatarDataHora(config.custos_lidos_em) : 'ainda não lidos'}</Dado>
                <Dado rotulo="Produtos na Olist">
                  {formatarNumero(catalogo.produtos)}
                  {catalogo.ativosSemCusto > 0 && <span className="text-alerta"> · {formatarNumero(catalogo.ativosSemCusto)} ativos sem custo</span>}
                </Dado>
              </Dados>
              {estado.conectado && (
                <div className="flex flex-wrap items-center gap-2">
                  <ActionButton acao={sincronizarAgora}>
                    <RefreshCw aria-hidden /> Sincronizar agora
                  </ActionButton>
                  <ActionButton acao={atualizarCustosAgora} titulo="Relê o preço de custo de todos os produtos e refaz a conta das vendas que estavam sem custo">
                    <PackageSearch aria-hidden /> Atualizar custos da Olist
                  </ActionButton>
                </div>
              )}
            </CardContent>
          </Card>

          <Recolhivel titulo="Como a conta é feita" descricao="De onde vem cada número.">
            <div className="space-y-3 text-[14px] leading-6">
              <p>
                <strong>Venda</strong> é o carrinho do Mercado Livre: se o cliente comprou três cervejas juntas, é uma venda só, porque o frete é um só.
              </p>
              <p>
                <strong>Mercado Livre paga</strong> é o que sobra da venda depois das tarifas e do frete. As tarifas (tarifa de venda, custo por cobrar,
                taxa de recebimento) vêm do pagamento no Mercado Pago. O frete da loja é o custo do envio que o Mercado Livre informa: às vezes ele sai de
                dentro do pagamento, às vezes é debitado da conta à parte (comum em carrinhos) — a conta tira nos dois casos. Quando o comprador paga
                frete, esse valor entra e é repassado, sem pesar para a loja. No Flex o Mercado Livre não cobra frete. A venda vira “valor final” quando o
                dinheiro é liberado.
              </p>
              <p>
                <strong>Custo</strong> é o <em>preço de custo</em> do produto na Olist, achado pelo SKU do anúncio (se o preço de custo estiver vazio, vale o
                custo médio; kit sem custo usa a soma das cervejas). O custo fica congelado na venda: mudar o custo na Olist vale para as próximas.
              </p>
              <p>
                <strong>Resultado</strong> = Mercado Livre paga − custo dos produtos − imposto e custo extra (se preenchidos acima). Por produto, o frete do
                carrinho é dividido pelo valor de cada um.
              </p>
              <p>
                <strong>Aviso no WhatsApp</strong>: sai uma vez por venda, quando o prejuízo da venda — ou de um produto dela — passa da tolerância
                definida acima. Prejuízo menor que isso aparece no painel, mas não avisa.
              </p>
              <p>
                <strong>Canceladas</strong> ficam fora do resultado. Se o Mercado Livre não estornar alguma tarifa ou frete, a venda mostra quanto o
                cancelamento custou.
              </p>
            </div>
          </Recolhivel>
        </Pilha>
      )}
    </>
  )
}
