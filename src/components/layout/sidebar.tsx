'use client'

import {
  Beer,
  BookUser,
  Building2,
  CalendarClock,
  Crown,
  HandCoins,
  Hop,
  LayoutDashboard,
  LayoutTemplate,
  ListTodo,
  LogOut,
  Mail,
  Megaphone,
  MessagesSquare,
  Repeat,
  Rocket,
  Scale,
  Settings,
  ShoppingBag,
  ShoppingCart,
  TicketPercent,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'

import { Logo } from '@/components/marca/marca'
import { Avatar } from '@/components/ui/avatar'
import { sair } from '@/features/auth/actions'
import { AvisosAoVivo } from '@/features/notificacoes/components/avisos-ao-vivo'
import { SinoAvisos, type PropsAvisos } from '@/features/notificacoes/components/sino-avisos'
import { formatarNumero } from '@/lib/format'
import { cn } from '@/lib/utils'

import { MobileNav } from './mobile-nav'

type ItemMenu = {
  href: string
  rotulo: string
  icone: LucideIcon
  contagem?: number
  destaque?: number
  /** Subitens mostrados logo abaixo, recuados (ex.: Clientes › Grupo VIP). */
  filhos?: ItemMenu[]
}

export type PropsSidebar = {
  perfil: { nome: string; cargo: string | null; papel: string; foto: string | null }
  contagens: { clientes: number; clientesVip: number; aReceber: number; preVendasAtivas: number; atendimentos: number; tarefas: number; carrinhos: number }
  meuId: string
  avisos: PropsAvisos
}

function itensMenu(contagens: PropsSidebar['contagens']): ItemMenu[] {
  return [
    { href: '/', rotulo: 'Visão geral', icone: LayoutDashboard },
    { href: '/tarefas', rotulo: 'Tarefas', icone: ListTodo, contagem: contagens.tarefas },
    { href: '/atendimento', rotulo: 'Atendimento', icone: MessagesSquare, destaque: contagens.atendimentos },
    {
      href: '/clientes',
      rotulo: 'Clientes',
      icone: Users,
      contagem: contagens.clientes,
      filhos: [
        { href: '/clientes/grupo-vip', rotulo: 'Grupo VIP', icone: Crown, contagem: contagens.clientesVip },
        { href: '/clientes/por-estilo', rotulo: 'Por estilo', icone: Hop },
      ],
    },
    { href: '/leads', rotulo: 'Banco de Leads', icone: BookUser },
    { href: '/campanhas', rotulo: 'Campanhas', icone: Megaphone },
    {
      href: '/email/campanhas',
      rotulo: 'E-mail',
      icone: Mail,
      filhos: [
        { href: '/email/campanhas', rotulo: 'Campanhas', icone: Mail },
        { href: '/email/templates', rotulo: 'Layouts', icone: LayoutTemplate },
        { href: '/email/rotinas', rotulo: 'Rotinas', icone: Repeat },
      ],
    },
    { href: '/influenciadores', rotulo: 'Influenciadores', icone: TicketPercent },
    { href: '/carrinhos', rotulo: 'Carrinhos abandonados', icone: ShoppingCart, contagem: contagens.carrinhos },
    { href: '/pedidos', rotulo: 'Pedidos', icone: ShoppingBag, contagem: contagens.aReceber },
    { href: '/mercado-livre', rotulo: 'Conferência ML', icone: Scale },
    { href: '/pre-vendas', rotulo: 'Pré-vendas', icone: Rocket, destaque: contagens.preVendasAtivas },
    { href: '/grupo-vip', rotulo: 'Painel VIP', icone: Crown },
    { href: '/produtos', rotulo: 'Produtos', icone: Beer },
    { href: '/lotes', rotulo: 'Lotes e validades', icone: CalendarClock },
    { href: '/fornecedores', rotulo: 'Fornecedores', icone: Building2 },
    { href: '/contas', rotulo: 'Contas a pagar', icone: Wallet },
    { href: '/receber', rotulo: 'Contas a receber', icone: HandCoins },
    { href: '/configuracoes', rotulo: 'Configurações', icone: Settings },
  ]
}

/** Onde cada pessoa troca nome, cargo e foto. */
export const LINK_MEU_PERFIL = '/configuracoes/perfil'

function Navegacao({ contagens }: { contagens: PropsSidebar['contagens'] }) {
  const caminho = usePathname()
  const abre = (href: string) => (href === '/' ? caminho === '/' : caminho.startsWith(href))

  return (
    <nav aria-label="Menu principal">
      <p className="tipo-rotulo mb-2 px-3 text-white/40">Menu</p>
      <ul className="space-y-0.5">
        {itensMenu(contagens).map((item) => {
          const filhoAtivo = item.filhos?.some((f) => abre(f.href)) ?? false
          return (
            <li key={item.href}>
              <LinkDoMenu item={item} ativo={abre(item.href) && !filhoAtivo} />
              {item.filhos && (
                <ul className="mt-0.5 space-y-0.5">
                  {item.filhos.map((filho) => (
                    <li key={filho.href}>
                      <LinkDoMenu item={filho} ativo={abre(filho.href)} recuado />
                    </li>
                  ))}
                </ul>
              )}
            </li>
          )
        })}
      </ul>
    </nav>
  )
}

function LinkDoMenu({ item, ativo, recuado = false }: { item: ItemMenu; ativo: boolean; recuado?: boolean }) {
  const Icon = item.icone
  return (
    <Link
      href={item.href}
      aria-current={ativo ? 'page' : undefined}
      className={cn(
        'flex items-center gap-3 rounded-xl px-3 font-medium transition-colors',
        recuado ? 'ml-5 h-9 text-[13px]' : 'h-10 text-[14px]',
        ativo ? 'bg-ink-700 text-white' : 'text-white/70 hover:bg-ink-800 hover:text-white',
      )}
    >
      {ativo ? <span className="size-1.5 rounded-full bg-volt" aria-hidden /> : <Icon className="size-4 text-white/40" aria-hidden />}
      <span className="flex-1">{item.rotulo}</span>
      {item.destaque ? (
        <span className="tipo-dado grid h-5 min-w-5 place-items-center rounded-md bg-volt px-1 text-[11px] text-ink">{item.destaque}</span>
      ) : item.contagem ? (
        <span className="tipo-dado text-[11px] text-white/40">{formatarNumero(item.contagem)}</span>
      ) : null}
    </Link>
  )
}

function Usuario({ perfil }: { perfil: PropsSidebar['perfil'] }) {
  return (
    <div className="flex items-center gap-1 border-t border-white/10 pt-4">
      <Link
        href={LINK_MEU_PERFIL}
        title="Meu perfil"
        className="-ml-1.5 flex min-w-0 flex-1 items-center gap-3 rounded-xl p-1.5 transition-colors hover:bg-ink-800"
      >
        <Avatar nome={perfil.nome} foto={perfil.foto} variante="volt" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-white">{perfil.nome}</p>
          <p className="truncate text-[12px] text-white/50">
            {perfil.cargo ?? (perfil.papel === 'admin' ? 'Administrador' : 'Equipe')}
          </p>
        </div>
      </Link>
      <form action={sair}>
        <button
          type="submit"
          className="grid size-9 place-items-center rounded-lg text-white/50 hover:bg-ink-700 hover:text-white"
          title="Sair"
          aria-label="Sair"
        >
          <LogOut className="size-4" />
        </button>
      </form>
    </div>
  )
}

export function Sidebar({ perfil, contagens, meuId, avisos }: PropsSidebar) {
  return (
    <>
      <AvisosAoVivo meuId={meuId} naoLidos={avisos.naoLidos} />

      {/* Desktop */}
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col overflow-y-auto bg-ink px-4 py-6 lg:flex print:hidden">
        <div className="mb-8 flex items-center justify-between gap-2 pr-1 pl-3">
          <Link href="/">
            <Logo variante="negativa" largura={132} prioridade />
          </Link>
          <SinoAvisos {...avisos} variante="menu" />
        </div>
        <Navegacao contagens={contagens} />
        <div className="mt-auto pt-6">
          <Usuario perfil={perfil} />
        </div>
      </aside>

      {/* Mobile: barra superior + abas inferiores (padrão de app iOS) */}
      <MobileNav perfil={perfil} contagens={contagens} avisos={avisos} />
    </>
  )
}
