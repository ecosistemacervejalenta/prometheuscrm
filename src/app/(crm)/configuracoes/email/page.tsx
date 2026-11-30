import type { Metadata } from 'next'
import { BellRing, RefreshCw, ShieldCheck, Unplug, Webhook } from 'lucide-react'

import { ActionButton } from '@/components/ui/action-button'
import { Alert } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { Dado, Dados, Pilha, SomenteAdmin, UrlCopiavel, ZonaDeRisco } from '@/features/configuracoes/components/blocos'
import { CabecalhoSecao } from '@/features/configuracoes/components/cabecalho'
import {
  conferirResend,
  desconectarResend,
  lerConsentimentoShopify,
  ligarAvisoShopifyEmail,
  ligarAvisosResend,
} from '@/features/email/actions'
import { BannerModoTeste } from '@/features/email/components/banner-modo-teste'
import { CotaResend } from '@/features/email/components/cota-resend'
import { FormularioChaveResend, FormularioEnvioEmail, ModoTesteEmail } from '@/features/email/components/formularios-config'
import { configEmail, remetenteEmail, resumoAoSairDoTeste, segredosEmail } from '@/features/email/queries'
import { pendenciasParaSairDoTeste, situacaoConexaoEmail } from '@/features/email/situacao'
import type { ResumoSairDoTeste } from '@/features/email/tipos'
import { exigirEquipe } from '@/lib/auth'
import { formatarDataHora, formatarHaQuanto } from '@/lib/format'
import { urlDaRequisicao } from '@/lib/url'

export const metadata: Metadata = { title: 'E-mail (Resend)' }

// Conferir a chave, ligar os avisos e ler o consentimento falam com o Resend e a Shopify.
export const maxDuration = 120

export default async function PaginaConfigEmail() {
  const { perfil } = await exigirEquipe()
  const ehAdmin = perfil.papel === 'admin'
  const [config, segredos, base] = await Promise.all([configEmail(), segredosEmail(), urlDaRequisicao()])
  const situacao = situacaoConexaoEmail(config, segredos)
  const conectado = segredos.tem_chave && Boolean(config.resend_conectado_em)
  const webhookLigado = Boolean(config.webhook_id) && segredos.tem_webhook
  const shopifyLigado = Boolean(config.shopify_webhook_id) && segredos.tem_shopify_webhook
  const remetente = remetenteEmail()
  const urlWebhook = `${base}/api/webhooks/resend`

  // Números da confirmação de "Sair do modo de teste" (só o admin abre; sem eles a janela avisa).
  let resumoTeste: ResumoSairDoTeste | null = null
  if (ehAdmin && config.modo_teste) {
    try {
      resumoTeste = await resumoAoSairDoTeste()
    } catch (erro) {
      console.error('[email] resumo para sair do modo de teste', erro)
    }
  }

  return (
    <>
      <CabecalhoSecao
        secao="email"
        selo={
          <Badge tom={situacao.tom} ponto>
            {situacao.rotulo}
          </Badge>
        }
        somenteLeitura={!ehAdmin}
      />
      <BannerModoTeste comLink={false} />

      <Pilha estreita>
        {/* Conexão */}
        <Card>
          <CardHeader
            titulo="Conexão com o Resend"
            descricao="O Resend entrega os e-mails do Cerveja Lenta. A chave fica no cofre do banco; só o servidor lê."
            acoes={
              conectado &&
              ehAdmin && (
                <ActionButton acao={conferirResend} tamanho="sm">
                  <RefreshCw /> Conferir agora
                </ActionButton>
              )
            }
          />
          <CardContent className="space-y-4">
            <Dados colunas={2}>
              <Dado rotulo="Situação">{situacao.rotulo}</Dado>
              <Dado rotulo="Domínio">
                {config.dominio ?? '—'}
                {config.dominio_status && <span className="block text-[13px] text-suave">{config.dominio_status}</span>}
              </Dado>
              <Dado rotulo="Conectado em">{formatarDataHora(config.resend_conectado_em)}</Dado>
              <Dado rotulo="Conferido">{config.resend_verificado_em ? formatarHaQuanto(config.resend_verificado_em) : '—'}</Dado>
              <Dado rotulo="Remetente" largo>
                <span className="break-all">{remetente ?? 'Variável EMAIL_REMETENTE não definida no servidor'}</span>
              </Dado>
            </Dados>
            {config.resend_erro && (
              <Alert tom="erro" titulo="O Resend recusou a última conferência">
                {config.resend_erro}
              </Alert>
            )}
            {ehAdmin ? (
              <FormularioChaveResend conectado={conectado} />
            ) : (
              <SomenteAdmin>Um administrador cola a chave da API do Resend e confere a conexão aqui.</SomenteAdmin>
            )}
          </CardContent>
        </Card>

        {/* Webhook */}
        <Card>
          <CardHeader
            titulo="Avisos do Resend (webhook)"
            descricao="Entregas, aberturas, cliques, bounces, spam e descadastros chegam por aqui e entram nas métricas e na ficha do cliente."
            acoes={
              <Badge tom={webhookLigado ? 'sucesso' : 'neutro'} ponto>
                {webhookLigado ? 'Ligado' : 'Desligado'}
              </Badge>
            }
          />
          <CardContent className="space-y-4">
            <UrlCopiavel rotulo="Endereço que o Resend chama" valor={config.webhook_url ?? urlWebhook} />
            <Dados colunas={2}>
              <Dado rotulo="Criado em">{formatarDataHora(config.webhook_criado_em)}</Dado>
              <Dado rotulo="Último aviso recebido">{config.ultimo_webhook_em ? formatarHaQuanto(config.ultimo_webhook_em) : 'Nenhum ainda'}</Dado>
            </Dados>
            {config.webhook_url && config.webhook_url !== urlWebhook && (
              <Alert tom="alerta">
                O aviso aponta para outro endereço ({config.webhook_url}). Se o CRM mudou de domínio, ligue os avisos de novo.
              </Alert>
            )}
            {ehAdmin ? (
              conectado ? (
                <ActionButton acao={ligarAvisosResend} tamanho="md" confirmar={webhookLigado ? 'Recriar o webhook no Resend? O antigo é trocado pelo novo.' : undefined}>
                  <Webhook /> {webhookLigado ? 'Recriar avisos' : 'Ligar avisos do Resend'}
                </ActionButton>
              ) : (
                <SomenteAdmin>Conecte o Resend primeiro.</SomenteAdmin>
              )
            ) : (
              <SomenteAdmin>Um administrador liga os avisos.</SomenteAdmin>
            )}
          </CardContent>
        </Card>

        {/* Consentimento da Shopify */}
        <Card>
          <CardHeader
            titulo="Consentimento da Shopify"
            descricao="Quem aceitou ou recusou e-mail de marketing na loja. Recusa na Shopify nunca recebe."
            acoes={
              <Badge tom={shopifyLigado ? 'sucesso' : 'neutro'} ponto>
                {shopifyLigado ? 'Aviso ligado' : 'Aviso desligado'}
              </Badge>
            }
          />
          <CardContent className="space-y-4">
            <Dados colunas={2}>
              <Dado rotulo="Última leitura">{config.shopify_consentimento_em ? formatarHaQuanto(config.shopify_consentimento_em) : '—'}</Dado>
              <Dado rotulo="Lido até">{formatarDataHora(config.shopify_consentimento_ate)}</Dado>
            </Dados>
            {config.shopify_consentimento_erro && (
              <Alert tom="erro" titulo="A última leitura falhou">
                {config.shopify_consentimento_erro}
              </Alert>
            )}
            {ehAdmin ? (
              <div className="flex flex-wrap gap-2">
                <ActionButton acao={ligarAvisoShopifyEmail} tamanho="md">
                  <BellRing /> {shopifyLigado ? 'Religar aviso da Shopify' : 'Ligar aviso da Shopify'}
                </ActionButton>
                <ActionButton acao={lerConsentimentoShopify.bind(null, false)} tamanho="md">
                  <RefreshCw /> Ler agora
                </ActionButton>
                <ActionButton
                  acao={lerConsentimentoShopify.bind(null, true)}
                  tamanho="md"
                  confirmar="Ler o consentimento de TODOS os clientes da Shopify? Pode levar alguns minutos."
                >
                  <ShieldCheck /> Ler todos os clientes
                </ActionButton>
              </div>
            ) : (
              <SomenteAdmin>Um administrador liga o aviso e faz a leitura.</SomenteAdmin>
            )}
          </CardContent>
        </Card>

        {/* Envio */}
        <Card>
          <CardHeader titulo="Regras de envio" descricao="Valem para campanhas e rotinas." />
          <CardContent>
            <FormularioEnvioEmail
              ehAdmin={ehAdmin}
              valores={{
                emails_teste: config.emails_teste,
                quem_recebe: config.quem_recebe,
                limite_frequencia_dias: config.limite_frequencia_dias,
                reserva_testes: config.reserva_testes,
                responder_para: config.responder_para,
                rodape_empresa: config.rodape_empresa,
              }}
            />
          </CardContent>
        </Card>

        {/* Modo de teste */}
        <Card>
          <CardHeader
            titulo="Modo de teste"
            descricao="Ligado, campanhas e rotinas só saem para os e-mails de teste. Nasce ligado."
            acoes={
              <ModoTesteEmail ligado={config.modo_teste} ehAdmin={ehAdmin} pendencias={pendenciasParaSairDoTeste(config)} resumo={resumoTeste} />
            }
          />
          <CardContent>
            <p className="text-[14px]">
              {config.modo_teste
                ? config.emails_teste.length
                  ? `Saem só para: ${config.emails_teste.join(', ')}.`
                  : 'Nenhum e-mail de teste cadastrado: nada sai.'
                : 'Desligado: campanhas e rotinas vão para clientes reais.'}
            </p>
            {config.modo_teste_alterado_em && (
              <p className="mt-1 text-[13px] text-suave">Alterado {formatarDataHora(config.modo_teste_alterado_em)}.</p>
            )}
          </CardContent>
        </Card>

        {/* Cota */}
        <CotaResend config={config} ehAdmin={ehAdmin} />

        {conectado && (
          <ZonaDeRisco
            titulo="Desconectar o Resend"
            descricao="Apaga a chave e o segredo dos avisos e desliga a chave geral das rotinas. Campanhas, rotinas e histórico continuam aqui."
          >
            {ehAdmin ? (
              <ActionButton
                acao={desconectarResend}
                variante="perigo"
                tamanho="md"
                confirmar="Desconectar o Resend? Nenhum e-mail sai até conectar de novo."
              >
                <Unplug /> Desconectar
              </ActionButton>
            ) : (
              <div className="flex flex-col items-end gap-1">
                <Button variante="perigo" tamanho="md" disabled aria-describedby="motivo-desconectar">
                  <Unplug /> Desconectar
                </Button>
                <p id="motivo-desconectar" className="text-[12px] text-suave">
                  Só administradores desconectam o Resend.
                </p>
              </div>
            )}
          </ZonaDeRisco>
        )}
      </Pilha>
    </>
  )
}
