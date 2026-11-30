import { BannerModoTeste } from '@/features/email/components/banner-modo-teste'

/** Moldura das telas de e-mail: a faixa do modo de teste fica no topo de todas enquanto ele estiver ligado. */
export default function LayoutEmail({ children }: LayoutProps<'/email'>) {
  return (
    <>
      <BannerModoTeste />
      {children}
    </>
  )
}
