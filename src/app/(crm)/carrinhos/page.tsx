import type { Metadata } from 'next'
import { PartyPopper, RefreshCw, ShoppingCart } from 'lucide-react'

import { ActionButton } from '@/components/ui/action-button'
import { Alert } from '@/components/ui/alert'
import { Card } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { FilterBar, SearchField } from '@/components/ui/filter-bar'
import { PageHeader } from '@/components/ui/page-header'
import { Pagination } from '@/components/ui/pagination'
import { sincronizarCarrinhos } from '@/features/carrinhos/actions'
import { CarrinhosAoVivo } from '@/features/carrinhos/components/ao-vivo'
import { ListaDeCarrinhos } from '@/features/carrinhos/components/lista-de-carrinhos'
import { AbasCarrinhos, AvisoEmDesenvolvimento, ResumoCarrinhos } from '@/features/carrinhos/components/pecas'
import { ProgressoDaConfiguracao } from '@/features/carrinhos/components/primeiros-passos'
import { passosDaConfiguracao } from '@/features/carrinhos/configuracao'
import { AoVivoNoCheckout } from '@/features/carrinhos/components/ao-vivo-no-checkout'
import { abaValida, CARRINHOS_POR_PAGINA, DIAS_DO_RESUMO, estadoDosCarrinhos, listarCarrinhos, modeloDoWhatsappManual, noCheckoutAgora, resumoDosCarrinhos, rotinasDaRegua } from '@/features/carrinhos/queries'
import { MODELOS } from '@/features/carrinhos/regras'
import { Segmentos } from '@/features/conferencia-ml/components/pecas'
import { formatarHaQuanto } from '@/lib/format'
import { param } from '@/lib/utils'

export const metadata: Metadata = { title: 'Carrinhos abandonados' }
export const maxDuration = 120

const CAMINHO = '/carrinhos'

export default async function PaginaCarrinhos({ searchParams }: PageProps<'/carrinhos'>) {
  const busca = await searchParams
  const aba = abaValida(param(busca.ver))
  const termo = param(busca.q)?.trim() || undefined
  const pagina = Math.max(1, Number(param(busca.pagina) ?? 1) || 1)

  const estado = await estadoDosCarrinhos()
  const config = estado.config

  if (!config) {
    return (
      <>
        <PageHeader titulo="Carrinhos abandonados" contexto="Shopify" />
        <AvisoEmDesenvolvimento />
        <Alert tom="erro" titulo="Falta atualizar o banco de dados">
          Esta tela precisa da atualização do banco (migration 20261202120000). Depois dela, os carrinhos da loja aparecem aqui sozinhos.
        </Alert>
      </>
    )
  }

  const [resumo, dados, rotinas, modelo, agora] = await Promise.all([resumoDosCarrinhos(), listarCarrinhos(aba, pagina, termo), rotinasDaRegua(), modeloDoWhatsappManual(), noCheckoutAgora()])
  const ultimaNoticia = [config.ultimo_webhook_em, config.conferido_em].filter((d): d is string => Boolean(d)).sort().at(-1) ?? null

  const passos = passosDaConfiguracao({
    shopifyPronta: estado.shopifyConectada && estado.shopifyComPermissao,
    tempoReal: estado.tempoReal,
    rotinas: rotinas.length,
    rotinasLigadas: rotinas.filter((r) => r.ligada).length,
    contatosDeTeste: config.emails_teste.length + config.whatsapps_teste.length,
    automacoesLigadas: config.automacoes_ligadas,
    modoTeste: config.modo_teste,
  })
  const semShopify = !estado.shopifyConectada || !estado.shopifyComPermissao

  return (
    <>
      <CarrinhosAoVivo />
      <PageHeader
        titulo="Carrinhos abandonados"
        contexto={`Shopify${ultimaNoticia ? ` · atualizado ${formatarHaQuanto(ultimaNoticia)}` : ''}${estado.tempoReal ? ' · ao vivo' : ''}`}
        descricao="Quem chegou ao checkout da loja, deixou contato e não terminou a compra — e o que já foi feito para trazer cada um de volta."
        acoes={
          estado.shopifyConectada &&
          estado.shopifyComPermissao && (
            <ActionButton acao={sincronizarCarrinhos} titulo="Lê agora na Shopify os carrinhos e os pedidos desde a última leitura">
              <RefreshCw aria-hidden /> Atualizar agora
            </ActionButton>
          )
        }
      />
      <AvisoEmDesenvolvimento />
      <AbasCarrinhos ativa="carrinhos" abertos={resumo.abertos} />

      {config.conferencia_erro && !semShopify && (
        <Alert tom="alerta" titulo="A última leitura na Shopify teve um problema" className="mb-5 lg:mb-6">
          {config.conferencia_erro} <span className="text-suave">(o CRM tenta de novo sozinho)</span>
        </Alert>
      )}
      {!semShopify && !config.conferido_em && (
        <Alert tom="info" titulo="A primeira leitura ainda não rodou" className="mb-5 lg:mb-6">
          Ela roda sozinha em até 5 minutos e traz os carrinhos dos últimos {DIAS_DO_RESUMO} dias. Para começar agora, clique em “Atualizar agora”.
        </Alert>
      )}
      <ProgressoDaConfiguracao passos={passos} />

      <AoVivoNoCheckout pessoas={agora} total={resumo.valorNoCheckout} />
      <ResumoCarrinhos resumo={resumo} />

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <Segmentos
          rotulo="Quais carrinhos ver"
          opcoes={[
            { href: CAMINHO, rotulo: 'Para recuperar', ativo: aba === 'abertos', contagem: resumo.abertos },
            { href: `${CAMINHO}?ver=recuperados`, rotulo: 'Recuperados', ativo: aba === 'recuperados' },
            { href: `${CAMINHO}?ver=perdidos`, rotulo: 'Perdidos', ativo: aba === 'perdidos' },
          ]}
        />
        <FilterBar caminho={CAMINHO} className="w-full lg:w-80">
          {aba !== 'abertos' && <input type="hidden" name="ver" value={aba} />}
          <SearchField valor={termo} placeholder="Nome, e-mail ou WhatsApp" />
        </FilterBar>
      </div>

      <Card>
        {dados.carrinhos.length === 0 ? (
          <EmptyState
            icone={aba === 'recuperados' ? PartyPopper : ShoppingCart}
            titulo={termo ? 'Nenhum carrinho nesta busca' : aba === 'abertos' ? 'Nenhum carrinho para recuperar' : aba === 'recuperados' ? 'Nenhum carrinho recuperado ainda' : 'Nenhum carrinho perdido'}
            descricao={
              termo
                ? 'Tente outro nome, e-mail ou número.'
                : aba === 'abertos'
                  ? 'Quando alguém deixar o contato no checkout da loja e não terminar a compra, o carrinho aparece aqui.'
                  : aba === 'recuperados'
                    ? 'Aqui entram os carrinhos que viraram pedido, com ou sem lembrete.'
                    : `Carrinho parado há mais de ${config.validade_dias} dias sem compra vem para cá, assim como os que a equipe tirou da régua.`
            }
          />
        ) : (
          <>
            <ListaDeCarrinhos
              carrinhos={dados.carrinhos}
              rotinas={rotinas}
              automacao={config}
              loja={estado.loja}
              modeloWhatsapp={modelo ?? MODELOS.whatsapp}
              whatsappPronto={estado.whatsappPronto}
              emailPronto={estado.emailPronto}
            />
            <Pagination pagina={pagina} porPagina={CARRINHOS_POR_PAGINA} total={dados.total} caminho={CAMINHO} parametros={{ ver: aba === 'abertos' ? undefined : aba, q: termo }} />
          </>
        )}
      </Card>

      {aba === 'recuperados' && (
        <p className="mt-3 text-[13px] text-suave">
          “Depois do lembrete” = o cliente comprou depois de receber uma mensagem do CRM. Os números do topo somam os últimos {DIAS_DO_RESUMO} dias.
        </p>
      )}
    </>
  )
}
