import { ExternalLink, FileText, RotateCcw } from 'lucide-react'

import { ActionButton } from '@/components/ui/action-button'
import { ButtonExternal } from '@/components/ui/button'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { formatarCpf, formatarDataHora, formatarMoeda } from '@/lib/format'

import { gerarNotaNaOlist } from '../actions'
import { cpfValido, PREFIXO_ORDEM_DE_COMPRA } from '../olist-corpo'
import type { NotaVipDoPedido } from '../queries'
import { CampoCpf } from './campo-cpf'

/** Pedido de venda na tela da Olist (o mesmo endereço de quando se abre o pedido lá). */
const linkDoPedidoNaOlist = (id: number) => `https://erp.olist.com/vendas#edit/${id}`

/** Depois disso, um envio que não terminou é dado como parado (a equipe pode tentar de novo). */
const ENVIO_PARADO_MS = 5 * 60_000

function envioParado(nota: NotaVipDoPedido): boolean {
  return Date.parse(nota.iniciada_em ?? nota.pedida_em) < Date.now() - ENVIO_PARADO_MS
}

/**
 * Nota fiscal do pedido do Grupo VIP na Olist, para usar o Olist Envios. O CRM cria o pedido e
 * gera a nota (produtos "#VIP", sem mexer no estoque). Nesta conta a Olist AUTORIZA a NF-e na SEFAZ
 * na hora (teste de 2026-12-17); a etiqueta do Olist Envios fica na Olist.
 */
export function CartaoNotaFiscal({
  pedidoId,
  numeroCrm,
  clienteId,
  cpf,
  nota,
  pendencias,
  totalAtual,
  principal,
}: {
  pedidoId: string
  numeroCrm: number
  clienteId: string | null
  cpf: string | null
  nota: NotaVipDoPedido | null
  /** O que falta no pedido para a nota (fora o CPF, que se preenche aqui). */
  pendencias: string[]
  totalAtual: number
  /** Ação principal da tela (botão volt) quando não há cobrança em aberto. */
  principal: boolean
}) {
  const temCpf = cpfValido(cpf)
  const emAndamento = nota && (nota.situacao === 'pedida' || nota.situacao === 'enviando')
  const parado = Boolean(emAndamento && envioParado(nota))
  const comNota = nota?.situacao === 'nota_gerada' && !nota.canceladoNaOlist
  const pedidoNaOlist = nota?.olist_pedido_id && !nota.canceladoNaOlist ? nota.olist_pedido_id : null
  // A Olist pode ter criado o pedido sem responder: tentar de novo pede a conferência lá.
  const conferirAntes = Boolean(nota && !pedidoNaOlist && (nota.erro_incerto || (parado && nota.situacao === 'enviando')))
  const ordem = `${PREFIXO_ORDEM_DE_COMPRA}${numeroCrm}`
  const totalMudou = comNota && nota.total_enviado !== null && Math.abs(Number(nota.total_enviado) - totalAtual) > 0.009

  const descricao = comNota
    ? `Nota${nota.olist_nota_numero ? ` nº ${nota.olist_nota_numero}` : ''}${nota.olist_nota_serie ? ` (série ${nota.olist_nota_serie})` : ''} emitida na Olist${nota.olist_pedido_numero ? ` · pedido nº ${nota.olist_pedido_numero}` : ''}${nota.concluida_em ? ` · ${formatarDataHora(nota.concluida_em)}` : ''}.`
    : 'Para enviar pelo Olist Envios. As cervejas vão como produtos “#VIP”, sem mexer no estoque da Olist.'

  const botao = (rotulo: string, icone = <FileText />) => (
    <ActionButton
      acao={gerarNotaNaOlist.bind(null, pedidoId, conferirAntes)}
      variante={principal ? 'primario' : 'secundario'}
      tamanho="md"
      confirmar={
        conferirAntes
          ? `O envio anterior ficou sem resposta da Olist. Você conferiu na Olist que NÃO existe um pedido com a ordem de compra ${ordem}? Se existir, cancele-o lá antes.`
          : `Criar na Olist o pedido ${ordem} e emitir a nota fiscal${temCpf ? ` no CPF ${formatarCpf(cpf)}` : ''}? A Olist autoriza a nota na SEFAZ na hora, com o nome e o endereço do cadastro do cliente: confira antes. Para desfazer, só cancelando a nota na Olist.`
      }
    >
      {icone} {rotulo}
    </ActionButton>
  )

  return (
    <Card className="print:hidden">
      <CardHeader titulo="Nota fiscal (Olist)" descricao={descricao} />
      <CardContent className="space-y-3 text-sm">
        {temCpf && !comNota && <p className="tipo-dado text-[13px] text-suave">CPF {formatarCpf(cpf)}</p>}

        {comNota ? (
          <>
            <p className="text-[13px] text-suave">Liberado para envio: a Olist autoriza a nota na hora. Falta gerar a etiqueta do Olist Envios na Olist.</p>
            {totalMudou && (
              <p role="alert" className="rounded-xl bg-alerta-50 px-3.5 py-2.5 text-[13px] font-medium text-alerta">
                O total do pedido mudou depois da nota (era {formatarMoeda(nota.total_enviado)}). Para refazer, cancele a nota e o pedido nº {nota.olist_pedido_numero}
                na Olist (em “cancelar NFe”, marque “Cancelar venda”): quando o pedido aparecer como cancelado aqui, gere de novo.
              </p>
            )}
          </>
        ) : emAndamento && !parado ? (
          <p className="text-[13px] font-medium">Gerando na Olist… recarregue a página em instantes.</p>
        ) : (
          <>
            {nota?.canceladoNaOlist && <p className="text-[13px]">O pedido nº {nota.olist_pedido_numero} foi cancelado na Olist. Gere de novo se precisar.</p>}
            {nota?.erro && !nota.canceladoNaOlist && (
              <p role="alert" className="rounded-xl bg-perigo-50 px-3.5 py-2.5 text-[13px] font-medium text-perigo">
                {nota.erro}
              </p>
            )}
            {parado && !nota?.erro && (
              <p role="alert" className="rounded-xl bg-alerta-50 px-3.5 py-2.5 text-[13px] font-medium text-alerta">
                O envio à Olist parou sem resposta. Confira na Olist se ficou um pedido {ordem} antes de tentar de novo.
              </p>
            )}
            {!temCpf && clienteId && (
              <div className="space-y-1.5">
                <p className="text-[13px] text-suave">Falta o CPF do cliente: ele fica no cadastro para as próximas notas.</p>
                <CampoCpf pedidoId={pedidoId} clienteId={clienteId} className="max-w-sm" />
              </div>
            )}
            {pendencias.length > 0 && (
              <ul className="space-y-1 text-[13px] text-suave">
                {pendencias.map((p) => (
                  <li key={p}>• {p}</li>
                ))}
              </ul>
            )}
            {temCpf &&
              pendencias.length === 0 &&
              botao(
                pedidoNaOlist ? 'Gerar a nota' : nota?.canceladoNaOlist || nota?.situacao === 'falhou' || parado ? 'Tentar de novo' : 'Gerar nota na Olist',
                nota && !nota.canceladoNaOlist ? <RotateCcw /> : <FileText />,
              )}
          </>
        )}

        {pedidoNaOlist && (
          <ButtonExternal href={linkDoPedidoNaOlist(pedidoNaOlist)} variante="secundario" tamanho="sm">
            <ExternalLink /> Abrir o pedido na Olist
          </ButtonExternal>
        )}
      </CardContent>
    </Card>
  )
}
