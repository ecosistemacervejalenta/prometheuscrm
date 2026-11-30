'use client'

import { FlaskConical } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'

import { classesControle } from '@/components/form/fields'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { formatarDataHora } from '@/lib/format'
import { cn } from '@/lib/utils'

import type { ResultadoAcao } from '../tipos'

const DICA_PADRAO = 'Chega como o cliente vai receber. No lugar do primeiro nome vai o do cliente dono desse e-mail (ou “amigo”, se não for cliente). Não conta nos números.'

/**
 * Manda o e-mail de teste (layout + assunto da campanha ou da rotina). Administrador digita
 * qualquer endereço; o resto da equipe escolhe entre os e-mails de teste (o servidor confere de novo).
 * `enviar` é a Server Action já ligada ao id (ex.: enviarTesteRotinaEmail.bind(null, id)).
 */
export function FormularioTeste({
  enviar,
  emailsTeste,
  ehAdmin,
  ultimo,
  dica = DICA_PADRAO,
}: {
  enviar: (para: string) => Promise<ResultadoAcao>
  emailsTeste: string[]
  ehAdmin: boolean
  ultimo?: { em: string | null; para: string | null }
  dica?: string
}) {
  const router = useRouter()
  const [para, setPara] = useState(emailsTeste[0] ?? '')
  const [resultado, setResultado] = useState<ResultadoAcao | null>(null)
  const [pendente, iniciar] = useTransition()

  return (
    <div className="space-y-3">
      <div>
        <label htmlFor="para-teste" className="mb-1.5 block text-[13px] font-semibold">
          E-mail para o teste
        </label>
        {!ehAdmin && emailsTeste.length === 0 ? (
          <p className="text-[13px] text-suave">
            Nenhum e-mail de teste cadastrado. Peça a um administrador para cadastrar em Configurações › E-mail — só administradores mandam
            teste para outros endereços.
          </p>
        ) : (
          <>
            <div className="flex flex-wrap gap-2">
              {ehAdmin ? (
                <input
                  id="para-teste"
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  value={para}
                  onChange={(e) => setPara(e.target.value)}
                  placeholder="voce@exemplo.com"
                  className={cn(classesControle, 'h-11 min-w-0 flex-1 basis-52')}
                />
              ) : (
                <select
                  id="para-teste"
                  value={para}
                  onChange={(e) => setPara(e.target.value)}
                  className={cn(classesControle, 'h-11 min-w-0 flex-1 basis-52')}
                >
                  {emailsTeste.map((e) => (
                    <option key={e} value={e}>
                      {e}
                    </option>
                  ))}
                </select>
              )}
              <Button
                carregando={pendente}
                disabled={!para.trim()}
                onClick={() => {
                  setResultado(null)
                  iniciar(async () => {
                    try {
                      const r = await enviar(para)
                      setResultado(r)
                      if (r.ok) router.refresh()
                    } catch {
                      setResultado({ ok: false, mensagem: 'A conexão falhou. Tente de novo.' })
                    }
                  })
                }}
              >
                <FlaskConical /> Enviar teste
              </Button>
            </div>
            <p className="mt-1.5 text-[13px] text-suave">
              {dica}
              {!ehAdmin && ' Só administradores mandam teste para outros endereços.'}
            </p>
          </>
        )}
      </div>
      {resultado && <Alert tom={resultado.ok ? 'sucesso' : 'erro'}>{resultado.mensagem}</Alert>}
      {ultimo?.em && (
        <p className="text-[12px] text-sutil">
          Último teste: {formatarDataHora(ultimo.em)}
          {ultimo.para ? ` para ${ultimo.para}` : ''}.
        </p>
      )}
    </div>
  )
}
