'use client'

import { CircleAlert, CircleCheck, Radio } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState, useTransition, type ReactNode } from 'react'

import { ActionButton } from '@/components/ui/action-button'
import { useAvisos } from '@/components/ui/toaster'
import { Interruptor } from '@/features/email/components/interruptor'
import { JanelaConfirmacao } from '@/features/email/components/janela-confirmacao'
import type { EstadoAcao } from '@/lib/acoes'

import { alternarAutomacoes, alternarModoTeste, alternarRotina, ligarTempoRealDosCarrinhos } from '../actions'

/**
 * Interruptor que pede confirmação (nos sentidos em que `confirmar` traz texto) antes de chamar a
 * ação. Para quem não é administrador fica desabilitado, com o motivo escrito embaixo.
 */
export function InterruptorComJanela({
  ligado,
  rotulo,
  ehAdmin,
  alternar,
  confirmarLigar,
  confirmarDesligar,
  tamanho = 'md',
}: {
  ligado: boolean
  rotulo: string
  ehAdmin: boolean
  alternar: (ligar: boolean) => Promise<EstadoAcao>
  confirmarLigar?: { titulo: string; texto: ReactNode; botao: string }
  confirmarDesligar?: { titulo: string; texto: ReactNode; botao: string }
  tamanho?: 'sm' | 'md'
}) {
  const router = useRouter()
  const avisar = useAvisos()
  const [janela, setJanela] = useState<'ligar' | 'desligar' | null>(null)
  const [pendente, iniciar] = useTransition()

  const executar = (ligar: boolean) =>
    iniciar(async () => {
      const r = await alternar(ligar)
      avisar(r.mensagem ?? (r.ok ? 'Feito.' : 'Não foi possível.'), r.ok ? 'sucesso' : 'erro')
      setJanela(null)
      router.refresh()
    })
  const confirmacao = janela === 'ligar' ? confirmarLigar : janela === 'desligar' ? confirmarDesligar : undefined

  return (
    <>
      <Interruptor
        ligado={ligado}
        rotulo={rotulo}
        tamanho={tamanho}
        carregando={pendente}
        desabilitado={!ehAdmin}
        motivo="Só administradores."
        aoAlternar={() => {
          const ligar = !ligado
          if (ligar ? confirmarLigar : confirmarDesligar) setJanela(ligar ? 'ligar' : 'desligar')
          else executar(ligar)
        }}
      />
      {confirmacao && (
        <JanelaConfirmacao
          aberta
          aoFechar={() => !pendente && setJanela(null)}
          titulo={confirmacao.titulo}
          rotuloConfirmar={confirmacao.botao}
          carregando={pendente}
          variante={janela === 'ligar' ? 'primario' : 'secundario'}
          aoConfirmar={() => executar(janela === 'ligar')}
        >
          {confirmacao.texto}
        </JanelaConfirmacao>
      )}
    </>
  )
}

function Linha({ titulo, descricao, children }: { titulo: string; descricao: ReactNode; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-4 lg:px-5">
      <div className="min-w-0 flex-1 basis-64">
        <p className="text-[15px] font-semibold">{titulo}</p>
        <p className="mt-0.5 text-[13px] leading-5 text-suave">{descricao}</p>
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  )
}

function Pronto({ ok, children }: { ok: boolean; children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      {ok ? <CircleCheck className="size-4 text-sucesso" aria-hidden /> : <CircleAlert className="size-4 text-alerta" aria-hidden />}
      {children}
    </span>
  )
}

/** As travas do módulo: chave geral, modo de teste, tempo real da Shopify e a situação dos canais. */
export function PainelDeAutomacao({
  ehAdmin,
  ligadas,
  ligadasDesde,
  modoTeste,
  contatosDeTeste,
  rotinasLigadas,
  tempoReal,
  ultimoAviso,
  shopifyPronta,
  whatsappPronto,
  emailPronto,
  silencio,
}: {
  ehAdmin: boolean
  ligadas: boolean
  ligadasDesde: string | null
  modoTeste: boolean
  contatosDeTeste: number
  rotinasLigadas: number
  tempoReal: boolean
  /** "há 5 min" do último aviso recebido da Shopify (já formatado). */
  ultimoAviso: string | null
  shopifyPronta: boolean
  whatsappPronto: boolean
  emailPronto: boolean
  /** "21:00 às 08:00" ou nulo (sem silêncio). */
  silencio: string | null
}) {
  return (
    <div className="divide-y divide-linha">
      <Linha
        titulo="Rotinas automáticas"
        descricao={
          ligadas
            ? `Ligadas${ligadasDesde ? ` desde ${ligadasDesde}` : ''}. ${rotinasLigadas === 0 ? 'Nenhuma rotina está ligada, então nada sai ainda.' : `Carrinho parado recebe ${rotinasLigadas === 1 ? 'a rotina ligada' : `as ${rotinasLigadas} rotinas ligadas`}${silencio ? `, fora do silêncio (${silencio})` : ''}.`}`
            : 'Desligadas: nenhum lembrete sai sozinho. A equipe pode chamar cada cliente à mão.'
        }
      >
        <InterruptorComJanela
          ligado={ligadas}
          rotulo={ligadas ? 'Desligar as rotinas automáticas' : 'Ligar as rotinas automáticas'}
          ehAdmin={ehAdmin}
          alternar={alternarAutomacoes}
          confirmarLigar={{
            titulo: 'Ligar as rotinas automáticas?',
            botao: 'Ligar',
            texto: (
              <>
                <p>A partir de agora, o carrinho que ficar parado pelo tempo de uma rotina ligada recebe a mensagem dela. Carrinho que já estava parado antes não recebe nada retroativo.</p>
                {modoTeste ? (
                  <p className="rounded-lg bg-alerta-50 px-3 py-2 text-alerta">
                    Modo de teste ligado: só {contatosDeTeste === 0 ? 'os contatos de teste recebem — e ainda não há nenhum cadastrado, então nada sai' : `os ${contatosDeTeste} contato(s) de teste recebem`}.
                  </p>
                ) : (
                  <p className="rounded-lg bg-perigo-50 px-3 py-2 font-medium text-perigo">O modo de teste está desligado: as mensagens vão para os clientes de verdade.</p>
                )}
              </>
            ),
          }}
        />
      </Linha>

      <Linha
        titulo="Modo de teste"
        descricao={
          modoTeste
            ? contatosDeTeste === 0
              ? 'Ligado: só os contatos de teste recebem. Nenhum cadastrado ainda (em Ajustes, logo abaixo).'
              : `Ligado: os lembretes automáticos só saem para ${contatosDeTeste === 1 ? 'o contato de teste' : `os ${contatosDeTeste} contatos de teste`}.`
            : 'Desligado: as rotinas valem para os clientes de verdade.'
        }
      >
        <InterruptorComJanela
          ligado={modoTeste}
          rotulo={modoTeste ? 'Desligar o modo de teste' : 'Ligar o modo de teste'}
          ehAdmin={ehAdmin}
          alternar={alternarModoTeste}
          confirmarDesligar={{
            titulo: 'Sair do modo de teste?',
            botao: 'Sair do modo de teste',
            texto: (
              <>
                <p>Com o modo de teste desligado, as rotinas ligadas passam a valer para os clientes de verdade.</p>
                <p>Só entram os carrinhos que completarem o tempo de espera daqui para a frente: nada do que já venceu é enviado.</p>
              </>
            ),
          }}
        />
      </Linha>

      <Linha
        titulo="Tempo real da Shopify"
        descricao={
          !shopifyPronta ? (
            <>
              A Shopify não está conectada (ou falta a permissão de pedidos).{' '}
              <Link href="/configuracoes/shopify" className="font-semibold underline underline-offset-2">
                Ver a conexão
              </Link>
            </>
          ) : tempoReal ? (
            `Ligado: a Shopify avisa o CRM na hora a cada checkout e a cada pedido.${ultimoAviso ? ` Último aviso ${ultimoAviso}.` : ' Nenhum aviso chegou ainda.'}`
          ) : (
            'Desligado: os carrinhos chegam pela conferência, a cada 5 minutos. Ligue para chegarem na hora (e para quem comprar sair da régua no mesmo instante).'
          )
        }
      >
        {tempoReal ? (
          <span className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-sucesso">
            <Radio className="size-4" aria-hidden /> Ao vivo
          </span>
        ) : (
          shopifyPronta &&
          ehAdmin && (
            <ActionButton acao={ligarTempoRealDosCarrinhos} variante="escuro">
              <Radio aria-hidden /> Ligar tempo real
            </ActionButton>
          )
        )}
      </Linha>

      <div className="flex flex-wrap gap-x-6 gap-y-2 px-4 py-3.5 text-[13px] text-suave lg:px-5">
        <Pronto ok={whatsappPronto}>
          WhatsApp da loja {whatsappPronto ? 'pronto' : 'não configurado'}
          {!whatsappPronto && (
            <Link href="/configuracoes/whatsapp" className="font-semibold text-ink underline underline-offset-2">
              configurar
            </Link>
          )}
        </Pronto>
        <Pronto ok={emailPronto}>
          E-mail (Resend) {emailPronto ? 'pronto' : 'não conectado'}
          {!emailPronto && (
            <Link href="/configuracoes/email" className="font-semibold text-ink underline underline-offset-2">
              conectar
            </Link>
          )}
        </Pronto>
      </div>
    </div>
  )
}

/** Liga/desliga de uma rotina da régua. */
export function InterruptorDaRotina({ id, nome, ligada, espera, ehAdmin }: { id: string; nome: string; ligada: boolean; espera: string; ehAdmin: boolean }) {
  return (
    <InterruptorComJanela
      ligado={ligada}
      rotulo={ligada ? `Desligar a rotina ${nome}` : `Ligar a rotina ${nome}`}
      ehAdmin={ehAdmin}
      tamanho="sm"
      alternar={alternarRotina.bind(null, id)}
      confirmarLigar={{
        titulo: `Ligar “${nome}”?`,
        botao: 'Ligar a rotina',
        texto: (
          <>
            <p>Vale para os carrinhos que completarem {espera} parados a partir de agora — nada retroativo.</p>
            <p className="text-suave">Só sai de fato com a chave “Rotinas automáticas” ligada e respeitando o modo de teste.</p>
          </>
        ),
      }}
    />
  )
}
