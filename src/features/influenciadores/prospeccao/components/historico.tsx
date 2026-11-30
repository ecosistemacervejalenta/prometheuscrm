import { Trash2 } from 'lucide-react'
import Link from 'next/link'

import { ActionButton } from '@/components/ui/action-button'
import { Avatar } from '@/components/ui/avatar'
import { formatarData, formatarDataHora } from '@/lib/format'

import { excluirContato } from '../actions'
import type { ContatoFeito } from '../queries'
import { canal, ETAPAS, nomeDoPerfil } from '../rotulos'
import { SeloResposta } from './selos'

/**
 * Linha do tempo dos contatos: quem falou, quando, por onde, a resposta, a nota e o retorno combinado.
 * Na ficha mostra só os contatos do perfil; no histórico da equipe, também de qual perfil é.
 */
export function ListaDeContatos({
  contatos,
  usuarioId,
  admin,
  comPerfil = false,
}: {
  contatos: ContatoFeito[]
  usuarioId: string
  admin: boolean
  comPerfil?: boolean
}) {
  return (
    <ol className="divide-y divide-linha">
      {contatos.map((c) => {
        const podeApagar = admin || c.autor_id === usuarioId
        return (
          <li key={c.id} className="flex gap-3 px-4 py-3.5 lg:px-5">
            <Avatar nome={c.autor_nome ?? '?'} tamanho="sm" />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="font-semibold">{c.autor_nome ?? 'Ex-membro da equipe'}</span>
                {comPerfil && c.perfil && (
                  <>
                    <span className="text-suave">falou com</span>
                    <Link href={`/influenciadores/prospeccao/${c.prospecto_id}`} className="font-semibold text-volt-700 hover:text-ink">
                      {nomeDoPerfil(c.perfil)}
                    </Link>
                  </>
                )}
                <SeloResposta valor={c.resposta} />
              </div>
              <p className="tipo-dado mt-0.5 text-[12px] text-suave">
                {formatarDataHora(c.feito_em)} · {canal(c.canal) ?? c.canal}
                {!comPerfil && ` · ficou em “${ETAPAS[c.etapa].rotulo.toLowerCase()}”`}
                {c.retornar_em && ` · retorno ${formatarData(c.retornar_em)}`}
              </p>
              {c.nota && <p className="mt-1.5 text-[14px] whitespace-pre-wrap text-ink/85">{c.nota}</p>}
            </div>
            {podeApagar && (
              <div className="shrink-0">
                <ActionButton
                  acao={excluirContato.bind(null, c.prospecto_id, c.id)}
                  variante="fantasma"
                  tamanho="icone"
                  titulo="Apagar este contato"
                  confirmar="Apagar este contato do histórico? A etapa e o retorno do perfil não mudam sozinhos."
                >
                  <Trash2 aria-hidden />
                </ActionButton>
              </div>
            )}
          </li>
        )
      })}
    </ol>
  )
}
