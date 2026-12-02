/**
 * Primeiros passos do módulo: o que falta para o carrinho abandonado recuperar sozinho.
 * Arquivo puro (servidor e navegador).
 */

export type ChavePasso = 'shopify' | 'tempo_real' | 'regua' | 'teste' | 'ligar' | 'valendo'

export type Passo = { chave: ChavePasso; titulo: string; texto: string; feito: boolean }

export type SituacaoDaConfiguracao = {
  shopifyPronta: boolean
  tempoReal: boolean
  rotinas: number
  rotinasLigadas: number
  contatosDeTeste: number
  automacoesLigadas: boolean
  modoTeste: boolean
}

export function passosDaConfiguracao(s: SituacaoDaConfiguracao): Passo[] {
  return [
    { chave: 'shopify', titulo: 'Conectar a Shopify', texto: 'É por ela que os carrinhos chegam (permissão de pedidos no app).', feito: s.shopifyPronta },
    { chave: 'tempo_real', titulo: 'Ligar o tempo real', texto: 'A Shopify avisa o CRM na hora: o carrinho aparece em segundos e quem compra sai da régua no mesmo instante.', feito: s.tempoReal },
    { chave: 'regua', titulo: 'Montar a régua', texto: 'As mensagens e quando cada uma sai. A régua sugerida já vem pronta para revisar.', feito: s.rotinas > 0 },
    { chave: 'teste', titulo: 'Cadastrar um contato de teste', texto: 'Seu e-mail e seu WhatsApp: faça um checkout de teste na loja e veja os lembretes chegando.', feito: s.contatosDeTeste > 0 },
    { chave: 'ligar', titulo: 'Ligar as rotinas', texto: 'A chave geral e as rotinas que você quer usar. Com o modo de teste, só os contatos de teste recebem.', feito: s.automacoesLigadas && s.rotinasLigadas > 0 },
    { chave: 'valendo', titulo: 'Valer para os clientes', texto: 'Quando o teste der certo, desligue o modo de teste. Nada do que já venceu é enviado.', feito: !s.modoTeste },
  ]
}

/** Primeiro passo que falta (null = tudo pronto). Os passos valem em ordem: o último só conta com os outros feitos. */
export function proximoPasso(passos: Passo[]): Passo | null {
  return passos.find((p) => !p.feito) ?? null
}
