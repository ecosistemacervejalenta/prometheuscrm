'use client'

import { Power } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useId, useState, useTransition, type ReactNode } from 'react'

import { useAvisos } from '@/components/ui/toaster'
import { cn } from '@/lib/utils'

import type { EntradaImediata, ResultadoAcao } from '../tipos'
import { ResumoEntrada } from './entrada-imediata'
import { Interruptor, MotivoDesabilitado } from './interruptor'
import { JanelaConfirmacao } from './janela-confirmacao'

/**
 * Liga/desliga com confirmação nos dois sentidos: ao LIGAR mostra quantos clientes entram de
 * imediato; ao DESLIGAR avisa que o que espera na fila e ainda não saiu fica como “pulado” (o banco
 * derruba esses envios). Para quem não é administrador, o interruptor fica desabilitado com a
 * explicação em texto visível logo abaixo (`motivoAdmin`).
 * `contar` e `alternar` chegam já ligados ao id (ex.: ligarRotinaEmail.bind(null, id)).
 */
export function InterruptorComConfirmacao({
  ligado,
  rotulo,
  ehAdmin,
  motivoAdmin,
  contar,
  alternar,
  tituloConfirmacao,
  descricaoConfirmacao,
  avisoAoLigar,
  tituloDesligar,
  avisoAoDesligar,
  comTexto = false,
  tamanho = 'md',
}: {
  ligado: boolean
  rotulo: string
  ehAdmin: boolean
  motivoAdmin: string
  contar: () => Promise<EntradaImediata>
  alternar: (ligar: boolean) => Promise<ResultadoAcao>
  tituloConfirmacao: string
  descricaoConfirmacao?: ReactNode
  /** Observação extra na confirmação (ex.: "a chave geral está desligada"). */
  avisoAoLigar?: ReactNode
  /** Título da confirmação ao desligar (padrão: o rótulo com "?", ex.: "Desligar a rotina?"). */
  tituloDesligar?: string
  /** O que acontece ao desligar (padrão: o aviso de que a fila que espera fica como “pulado”). */
  avisoAoDesligar?: ReactNode
  /** Mostra "Ligada"/"Desligada" ao lado. */
  comTexto?: boolean
  tamanho?: 'sm' | 'md'
}) {
  const router = useRouter()
  const avisar = useAvisos()
  // Qual confirmação está aberta (ligar conta quem entra; desligar avisa o que deixa de sair).
  const [janela, setJanela] = useState<'ligar' | 'desligar' | null>(null)
  const aberta = janela !== null
  const [entrada, setEntrada] = useState<EntradaImediata | null>(null)
  const [contando, setContando] = useState(false)
  const [pendente, iniciar] = useTransition()
  const idMotivo = useId()

  function executar(ligar: boolean) {
    iniciar(async () => {
      try {
        const r = await alternar(ligar)
        avisar(r.mensagem, r.ok ? 'sucesso' : 'erro')
        if (r.ok) {
          setJanela(null)
          router.refresh()
        }
      } catch {
        avisar('A conexão falhou. Tente de novo.', 'erro')
      }
    })
  }

  async function pedirConfirmacao() {
    setEntrada(null)
    setJanela('ligar')
    setContando(true)
    try {
      setEntrada(await contar())
    } catch {
      setEntrada({ ok: false, mensagem: 'Não foi possível contar agora.', clientes: 0, naFila: 0, modoTeste: true, deTeste: 0, emailsTeste: [] })
    } finally {
      setContando(false)
    }
  }

  return (
    <>
      <span className="inline-flex flex-col items-start gap-1">
        <span className="inline-flex items-center gap-2.5">
          <Interruptor
            ligado={ligado}
            rotulo={rotulo}
            desabilitado={!ehAdmin}
            motivo={motivoAdmin}
            motivoAbaixo={false}
            idMotivo={idMotivo}
            carregando={pendente && !aberta}
            tamanho={tamanho}
            aoAlternar={() => (ligado ? setJanela('desligar') : pedirConfirmacao())}
          />
          {comTexto && <span className={cn('text-[13px] font-semibold', ligado ? 'text-sucesso' : 'text-suave')}>{ligado ? 'Ligada' : 'Desligada'}</span>}
        </span>
        {!ehAdmin && <MotivoDesabilitado id={idMotivo}>{motivoAdmin}</MotivoDesabilitado>}
      </span>
      <JanelaConfirmacao
        aberta={janela === 'desligar'}
        aoFechar={() => setJanela(null)}
        titulo={tituloDesligar ?? `${rotulo}?`}
        rotuloConfirmar={
          <>
            <Power /> Desligar
          </>
        }
        variante="perigo"
        aoConfirmar={() => executar(false)}
        carregando={pendente}
      >
        {avisoAoDesligar ?? (
          <p>
            Nada novo entra na fila. O que espera na fila e ainda não saiu fica como “pulado” e não sai mais — ligar de novo não traz de
            volta.
          </p>
        )}
      </JanelaConfirmacao>
      <JanelaConfirmacao
        aberta={janela === 'ligar'}
        aoFechar={() => setJanela(null)}
        titulo={tituloConfirmacao}
        descricao={descricaoConfirmacao}
        rotuloConfirmar={
          <>
            <Power /> Ligar
          </>
        }
        aoConfirmar={() => executar(true)}
        carregando={pendente}
        desabilitarConfirmar={contando || !entrada?.ok}
      >
        <ResumoEntrada entrada={entrada} contando={contando} acao="ligar" />
        {avisoAoLigar}
      </JanelaConfirmacao>
    </>
  )
}
