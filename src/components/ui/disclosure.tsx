'use client'

import { createContext, useContext, useId, useState, type ButtonHTMLAttributes, type ReactNode } from 'react'

type Estado = { aberto: boolean; alternar: () => void; id: string }

const Contexto = createContext<Estado | null>(null)

function useDisclosure(): Estado {
  const estado = useContext(Contexto)
  if (!estado) throw new Error('DisclosureTrigger e DisclosurePanel precisam ficar dentro de <Disclosure>.')
  return estado
}

/**
 * Conteúdo recolhido que abre no clique (ex.: detalhes de uma linha de lista). O gatilho e o
 * painel podem ficar em qualquer ponto dentro de <Disclosure>, e pode haver mais de um gatilho.
 */
export function Disclosure({ children, aberto: inicial = false }: { children: ReactNode; aberto?: boolean }) {
  const [aberto, setAberto] = useState(inicial)
  const id = useId()
  return <Contexto.Provider value={{ aberto, alternar: () => setAberto((a) => !a), id }}>{children}</Contexto.Provider>
}

/** Botão que abre e fecha o painel. Use `aria-expanded:` (ou `group-aria-expanded:`) para o estado aberto. */
export function DisclosureTrigger({ children, ...props }: Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onClick' | 'type'>) {
  const { aberto, alternar, id } = useDisclosure()
  return (
    <button type="button" aria-expanded={aberto} aria-controls={id} onClick={alternar} {...props}>
      {children}
    </button>
  )
}

/** Painel recolhido: o conteúdo só entra na página quando aberto. */
export function DisclosurePanel({ children, className }: { children: ReactNode; className?: string }) {
  const { aberto, id } = useDisclosure()
  return (
    <div id={id} hidden={!aberto} className={aberto ? className : undefined}>
      {aberto && children}
    </div>
  )
}
