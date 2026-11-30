'use client'

import { Zap } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useId, useState, useTransition } from 'react'

import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'

import type { EntradaImediata, ResultadoAcao } from '../tipos'
import { ResumoEntrada } from './entrada-imediata'
import { MotivoDesabilitado } from './interruptor'
import { JanelaConfirmacao } from './janela-confirmacao'

/**
 * "Executar agora" (só administrador): conta quem recebe (sem bloqueio e que ainda não recebeu),
 * pede confirmação, põe na fila e envia na hora. O resultado fica na janela. Desabilitado, o motivo
 * aparece em texto embaixo do botão (o `title` não aparece no celular).
 */
export function ExecutarAgora({
  ehAdmin,
  contar,
  executar,
  ligada,
  semLayout = false,
}: {
  ehAdmin: boolean
  contar: () => Promise<EntradaImediata>
  executar: () => Promise<ResultadoAcao>
  /** Rotina ligada envia a cópia do layout de quando foi ligada (o "Executar agora" não troca). */
  ligada: boolean
  /** Layout vazio ou sem link de descadastro: o banco recusa o disparo, então nem deixa abrir. */
  semLayout?: boolean
}) {
  const idMotivo = useId()
  const router = useRouter()
  const [aberta, setAberta] = useState(false)
  const [entrada, setEntrada] = useState<EntradaImediata | null>(null)
  const [contando, setContando] = useState(false)
  const [resultado, setResultado] = useState<ResultadoAcao | null>(null)
  const [pendente, iniciar] = useTransition()

  async function abrir() {
    setResultado(null)
    setEntrada(null)
    setAberta(true)
    setContando(true)
    try {
      setEntrada(await contar())
    } catch {
      setEntrada({ ok: false, mensagem: 'Não foi possível contar agora.', clientes: 0, naFila: 0, modoTeste: true, deTeste: 0, emailsTeste: [] })
    } finally {
      setContando(false)
    }
  }

  const recebem = entrada ? (entrada.modoTeste ? entrada.deTeste : entrada.clientes) : 0
  const motivo = !ehAdmin
    ? 'Só administradores disparam rotinas.'
    : semLayout
      ? 'O layout precisa estar salvo e ter o link de descadastro.'
      : null

  return (
    <>
      {motivo ? (
        <span className="flex flex-col gap-1 sm:items-end">
          <Button disabled aria-describedby={idMotivo}>
            <Zap /> Executar agora
          </Button>
          <MotivoDesabilitado id={idMotivo}>{motivo}</MotivoDesabilitado>
        </span>
      ) : (
        <Button onClick={abrir}>
          <Zap /> Executar agora
        </Button>
      )}
      <JanelaConfirmacao
        aberta={aberta}
        aoFechar={() => setAberta(false)}
        titulo={resultado ? 'Resultado' : 'Executar a rotina agora?'}
        descricao={
          resultado
            ? undefined
            : ligada
              ? 'Sai na hora, mesmo com a chave geral desligada e fora da janela de envio. A rotina está ligada: sai com a cópia do layout de quando ela foi ligada (edições no layout depois disso não entram).'
              : 'Sai na hora, mesmo com a chave geral desligada e fora da janela de envio. Usa o layout como está agora (a cópia da rotina passa a ser esta).'
        }
        rotuloConfirmar={
          <>
            <Zap /> Executar
          </>
        }
        rotuloCancelar={resultado ? 'Fechar' : 'Cancelar'}
        aoConfirmar={
          resultado
            ? undefined
            : () =>
                iniciar(async () => {
                  try {
                    const r = await executar()
                    setResultado(r)
                    router.refresh()
                  } catch {
                    setResultado({ ok: false, mensagem: 'A conexão falhou. Confira a fila antes de tentar de novo.' })
                  }
                })
        }
        carregando={pendente}
        desabilitarConfirmar={contando || !entrada?.ok || recebem === 0}
      >
        {resultado ? (
          <Alert tom={resultado.ok ? 'sucesso' : 'erro'}>{resultado.mensagem}</Alert>
        ) : (
          <ResumoEntrada entrada={entrada} contando={contando} acao="executar" />
        )}
      </JanelaConfirmacao>
    </>
  )
}
