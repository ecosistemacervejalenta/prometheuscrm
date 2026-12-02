'use client'

import { useRouter } from 'next/navigation'
import { useEffect } from 'react'

import { useAvisos } from '@/components/ui/toaster'
import { createClient } from '@/lib/supabase/client'

type LinhaCarrinho = { status?: string; status_em?: string; valor_recuperado?: number | string | null; total?: number | string | null; nome_cliente?: string | null }

const brl = (v: unknown) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(v) || 0)

/**
 * Tela dos carrinhos em tempo real: quando a Shopify avisa de um checkout ou de um pedido, ou
 * quando uma mensagem sai, a lista se atualiza sozinha. Carrinho que vira pedido ganha um aviso.
 * Também atualiza a cada minuto (os "há 5 min" da tela) enquanto a aba está visível.
 */
export function CarrinhosAoVivo() {
  const router = useRouter()
  const avisar = useAvisos()

  useEffect(() => {
    const supabase = createClient()
    let espera: ReturnType<typeof setTimeout> | undefined
    const atualizar = () => {
      clearTimeout(espera)
      espera = setTimeout(() => router.refresh(), 600)
    }
    const canal = supabase
      .channel('carrinhos-ao-vivo')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'carrinhos' }, (mudanca) => {
        atualizar()
        const novo = mudanca.new as LinhaCarrinho
        // Recém-recuperado (não o histórico que entra de uma vez na primeira leitura).
        if (mudanca.eventType === 'UPDATE' && novo?.status === 'recuperado' && novo.status_em && Date.now() - Date.parse(novo.status_em) < 30_000) {
          avisar(`Carrinho recuperado: ${brl(novo.valor_recuperado ?? novo.total)}${novo.nome_cliente ? ` · ${novo.nome_cliente.split(' ')[0]}` : ''}`)
        }
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'carrinho_envios' }, atualizar)
      .subscribe()
    const relogio = setInterval(() => {
      if (document.visibilityState === 'visible') router.refresh()
    }, 60_000)
    return () => {
      clearTimeout(espera)
      clearInterval(relogio)
      void supabase.removeChannel(canal)
    }
  }, [router, avisar])

  return null
}
