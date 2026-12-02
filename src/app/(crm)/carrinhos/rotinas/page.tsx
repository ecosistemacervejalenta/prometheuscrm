import type { Metadata } from 'next'
import { Plus, Repeat } from 'lucide-react'

import { ActionButton } from '@/components/ui/action-button'
import { Alert } from '@/components/ui/alert'
import { ButtonLink } from '@/components/ui/button'
import { Card, CardHeader } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { PageHeader } from '@/components/ui/page-header'
import { criarReguaSugerida } from '@/features/carrinhos/actions'
import { PainelDeAutomacao } from '@/features/carrinhos/components/automacao'
import { FormularioAjustes } from '@/features/carrinhos/components/formulario-ajustes'
import { AbasCarrinhos, AvisoEmDesenvolvimento } from '@/features/carrinhos/components/pecas'
import { PrimeirosPassos } from '@/features/carrinhos/components/primeiros-passos'
import { ReguaDoCarrinho } from '@/features/carrinhos/components/regua'
import { passosDaConfiguracao } from '@/features/carrinhos/configuracao'
import { estadoDosCarrinhos, listarRotinas } from '@/features/carrinhos/queries'
import { Recolhivel } from '@/features/configuracoes/components/blocos'
import { formatarDataHora, formatarHaQuanto } from '@/lib/format'
import { param } from '@/lib/utils'

export const metadata: Metadata = { title: 'Rotinas · Carrinhos abandonados' }
export const maxDuration = 60

const MENSAGENS = { criada: 'Rotina criada, desligada. Confira a prévia, envie um teste e ligue quando quiser.', editada: 'Rotina salva.', excluida: 'Rotina excluída.' } as const

export default async function PaginaRotinasDoCarrinho({ searchParams }: PageProps<'/carrinhos/rotinas'>) {
  const busca = await searchParams
  const salva = param(busca.salva) as keyof typeof MENSAGENS | undefined
  const estado = await estadoDosCarrinhos()
  const config = estado.config

  if (!config) {
    return (
      <>
        <PageHeader titulo="Rotinas e ajustes" contexto="Carrinhos abandonados" />
        <AvisoEmDesenvolvimento />
        <Alert tom="erro" titulo="Falta atualizar o banco de dados">
          Esta tela precisa da atualização do banco (migration 20261202120000).
        </Alert>
      </>
    )
  }

  const rotinas = await listarRotinas()
  const semSilencio = config.silencio_inicio === config.silencio_fim
  const contatosDeTeste = config.emails_teste.length + config.whatsapps_teste.length
  const passos = passosDaConfiguracao({
    shopifyPronta: estado.shopifyConectada && estado.shopifyComPermissao,
    tempoReal: estado.tempoReal,
    rotinas: rotinas.length,
    rotinasLigadas: rotinas.filter((r) => r.ligada).length,
    contatosDeTeste,
    automacoesLigadas: config.automacoes_ligadas,
    modoTeste: config.modo_teste,
  })

  return (
    <>
      <PageHeader
        titulo="Rotinas e ajustes"
        contexto="Carrinhos abandonados"
        descricao="A régua de recuperação: quanto tempo esperar e o que mandar, por WhatsApp ou por e-mail."
        acoes={
          estado.admin &&
          rotinas.length > 0 && (
            <ButtonLink href="/carrinhos/rotinas/nova" variante="primario">
              <Plus aria-hidden /> Nova rotina
            </ButtonLink>
          )
        }
      />
      <AvisoEmDesenvolvimento />
      <AbasCarrinhos ativa="rotinas" />

      {salva && MENSAGENS[salva] && (
        <Alert tom="sucesso" className="mb-5 lg:mb-6">
          {MENSAGENS[salva]}
        </Alert>
      )}
      {config.shopify_webhook_erro && !estado.tempoReal && (
        <Alert tom="alerta" titulo="Não deu para ligar o tempo real" className="mb-5 lg:mb-6">
          {config.shopify_webhook_erro}
        </Alert>
      )}

      <div className="space-y-5 lg:space-y-6">
        <PrimeirosPassos passos={passos} ehAdmin={estado.admin} regua={rotinas.length} />

        <div id="automacao" className="scroll-mt-6">
        <Card>
          <CardHeader titulo="Automação" descricao="Nada sai sozinho sem a chave geral e a rotina ligadas." className="border-b border-linha" />
          <PainelDeAutomacao
            ehAdmin={estado.admin}
            ligadas={config.automacoes_ligadas}
            ligadasDesde={config.automacoes_ligadas && config.automacoes_ligadas_em ? formatarDataHora(config.automacoes_ligadas_em) : null}
            modoTeste={config.modo_teste}
            contatosDeTeste={contatosDeTeste}
            rotinasLigadas={rotinas.filter((r) => r.ligada).length}
            tempoReal={estado.tempoReal}
            ultimoAviso={config.ultimo_webhook_em ? formatarHaQuanto(config.ultimo_webhook_em) : null}
            shopifyPronta={estado.shopifyConectada && estado.shopifyComPermissao}
            whatsappPronto={estado.whatsappPronto}
            emailPronto={estado.emailPronto}
            silencio={semSilencio ? null : `${config.silencio_inicio.slice(0, 5)} às ${config.silencio_fim.slice(0, 5)}`}
          />
        </Card>
        </div>

        <Card>
          <CardHeader
            titulo="Régua de recuperação"
            descricao="Cada mensagem sai uma vez por carrinho; quem compra sai da régua na hora."
            className="border-b border-linha"
          />
          {rotinas.length === 0 ? (
            <EmptyState
              icone={Repeat}
              titulo="Nenhuma rotina ainda"
              descricao="Comece pela régua sugerida: WhatsApp em 30 minutos, e-mail em 1 hora para quem não deixou WhatsApp e um último e-mail no dia seguinte. As três nascem desligadas, para você revisar os textos."
              acao={
                estado.admin && (
                  <ActionButton acao={criarReguaSugerida} variante="primario" tamanho="md">
                    <Plus aria-hidden /> Criar a régua sugerida
                  </ActionButton>
                )
              }
            />
          ) : (
            <ReguaDoCarrinho rotinas={rotinas} ehAdmin={estado.admin} validadeDias={config.validade_dias} />
          )}
        </Card>

        <div id="ajustes" className="scroll-mt-6">
          <Recolhivel titulo="Ajustes" descricao="Contatos de teste, horário de silêncio e quando o carrinho é dado como perdido." aberto={contatosDeTeste === 0 && rotinas.length > 0}>
            <FormularioAjustes config={config} ehAdmin={estado.admin} />
          </Recolhivel>
        </div>

        <Recolhivel titulo="Como funciona" descricao="O que entra sozinho, quando sai mensagem e quando não sai.">
          <dl className="space-y-3 text-[14px] leading-6">
            <div>
              <dt className="font-semibold">O que entra</dt>
              <dd className="text-ink/80">
                Todo checkout da loja em que o cliente deixou e-mail ou telefone e não terminou a compra. Com o tempo real ligado chega na hora; a conferência a cada 5 minutos cobre o que
                faltar. Dois carrinhos do mesmo cliente contam como um: fica o mais recente.
              </dd>
            </div>
            <div>
              <dt className="font-semibold">Quando sai mensagem</dt>
              <dd className="text-ink/80">
                Quando o carrinho completa o tempo de uma rotina ligada, com a chave geral ligada e fora do horário de silêncio. Cada rotina vai uma vez por carrinho. Se o cliente volta a
                mexer no checkout, o tempo recomeça.
              </dd>
            </div>
            <div>
              <dt className="font-semibold">Quando não sai</dt>
              <dd className="text-ink/80">
                Quem comprou sai da régua na hora. Também não recebe: quem descadastrou do e-mail (ou deu erro/spam), quem pediu para não receber WhatsApp, quem já está conversando com a
                equipe no Atendimento e quem já recebeu o mesmo lembrete por outro carrinho. O motivo aparece em “Ver detalhes” do carrinho.
              </dd>
            </div>
            <div>
              <dt className="font-semibold">WhatsApp e e-mail</dt>
              <dd className="text-ink/80">
                O WhatsApp sai pelo número da loja (o mesmo do Atendimento): se o cliente responde, a conversa entra na fila como qualquer outra, com a mensagem enviada no histórico. O e-mail
                sai pelo Resend, com o mesmo remetente, rodapé e link de descadastro das campanhas.
              </dd>
            </div>
            <div>
              <dt className="font-semibold">O link</dt>
              <dd className="text-ink/80">
                Cada mensagem leva um link curto do CRM que abre o checkout da Shopify do jeito que o cliente deixou (com o cupom da rotina já aplicado) e conta o clique.
              </dd>
            </div>
            <div>
              <dt className="font-semibold">“Recuperado depois do lembrete”</dt>
              <dd className="text-ink/80">O cliente comprou depois de receber uma mensagem. Quem comprou antes de qualquer mensagem entra como “sem lembrete”.</dd>
            </div>
          </dl>
        </Recolhivel>
      </div>
    </>
  )
}
