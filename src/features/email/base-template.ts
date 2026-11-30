/**
 * Layout base do Cerveja Lenta, em MJML (o editor de layouts trabalha com MJML → HTML de e-mail).
 *
 * Marca SEMPRE no masculino: "o Cerveja Lenta", "do Cerveja Lenta".
 * Cores do e-mail = cores do Cerveja Lenta (selo verde-escuro e dourado), NÃO as do Prometheus.
 *
 * Regras para escrever MJML aqui:
 *   • nada de tag auto-fechada (`<mj-image />`): o editor lê o MJML com o parser de HTML, que
 *     engoliria os irmãos seguintes — sempre `<mj-image ...></mj-image>`;
 *   • nada de <mj-head>/<mj-attributes>: o editor desenha cada bloco separado e não aplicaria
 *     esses padrões na tela (o e-mail sairia diferente do que se vê). Atributos vão em cada bloco.
 *
 * Quem cria o layout base no banco: garantirTemplateBase() (templates/queries.ts), com
 * design = { formato, mjml: MJML_BASE } e html = '' — o HTML só existe depois que alguém abre o
 * layout no editor e salva (o servidor não compila MJML).
 *
 * Arquivo puro (servidor e navegador): os blocos do editor reaproveitam o rodapé e as cores.
 */

import { FORMATO_DESIGN, type DesignEmail } from './editor/design'
import { SITE_DA_LOJA } from './loja'

export const NOME_TEMPLATE_BASE = 'Base do Cerveja Lenta'
export const ASSUNTO_TEMPLATE_BASE = 'Novidades do Cerveja Lenta para você'

export const CORES_CERVEJA_LENTA = {
  verde: '#1F5A2A',
  dourado: '#C9A227',
  creme: '#F4EFE3',
  branco: '#FFFFFF',
  texto: '#2B2B2B',
  textoSuave: '#6B6B6B',
} as const

/** O site da loja (não a loja online da Shopify, que só redireciona e perde a página — ver loja.ts). */
export const URL_LOJA = SITE_DA_LOJA

export const LOGO_CERVEJA_LENTA =
  'https://cdn.shopify.com/s/files/1/0656/8355/4379/files/LOGO_CERVEJA_LENTA_MARKET_b8e4b0dd-e1ef-4de5-bdb9-9b7ff7f908b2.png?v=1786993905&width=240'

/** Fonte segura para e-mail (sem Google Fonts: o MJML não importa nada). */
export const FONTE_EMAIL = 'Helvetica, Arial, sans-serif'

const { verde, dourado, creme, branco, texto } = CORES_CERVEJA_LENTA

/** Atributos de um parágrafo comum (mj-text). */
export const ATRIBUTOS_TEXTO = `font-family="${FONTE_EMAIL}" font-size="16px" line-height="26px" color="${texto}"`

const SVG_IMAGEM_DE_EXEMPLO = [
  '<svg xmlns="http://www.w3.org/2000/svg" width="1100" height="550" viewBox="0 0 1100 550">',
  '<rect width="1100" height="550" fill="#EFE7D3"/>',
  '<g fill="none" stroke="#B8A57A" stroke-width="8" stroke-linejoin="round">',
  '<rect x="470" y="170" width="160" height="120" rx="12"/><circle cx="515" cy="210" r="14"/>',
  '<path d="M470 270l50-45 40 35 30-25 40 35"/></g>',
  '<text x="550" y="360" font-family="Helvetica, Arial, sans-serif" font-size="30" fill="#8A7A55" text-anchor="middle">',
  'Imagem de exemplo · clique duas vezes para trocar</text></svg>',
].join('')

/**
 * Imagem de exemplo dos blocos (no lugar do via.placeholder.com, que saiu do ar). É embutida
 * (data:), então NÃO serve para o envio: o editor avisa ao salvar se ela continuar no layout.
 */
export const IMAGEM_DE_EXEMPLO = `data:image/svg+xml,${encodeURIComponent(SVG_IMAGEM_DE_EXEMPLO)}`


/** Rodapé obrigatório: empresa, contato, descadastro e os avisos de bebida alcoólica. */
export const MJML_RODAPE = `<mj-section background-color="${verde}" padding="28px 24px 32px">
  <mj-column>
    <mj-image src="${LOGO_CERVEJA_LENTA}" alt="Cerveja Lenta" width="64px" align="center" href="${URL_LOJA}" padding="0 0 14px"></mj-image>
    <mj-text align="center" font-family="${FONTE_EMAIL}" font-size="12px" line-height="18px" color="${creme}" padding="0 0 10px">{{rodape_empresa}}</mj-text>
    <mj-text align="center" font-family="${FONTE_EMAIL}" font-size="12px" line-height="18px" color="${creme}" padding="0 0 10px">Dúvidas? Fale com a gente pela <a href="${URL_LOJA}" style="color:${dourado};text-decoration:underline">nossa loja</a> ou responda este e-mail.</mj-text>
    <mj-text align="center" font-family="${FONTE_EMAIL}" font-size="12px" line-height="18px" color="${creme}" padding="0 0 16px"><a href="{{link_descadastro}}" style="color:${dourado};text-decoration:underline">Não quero mais receber e-mails</a></mj-text>
    <mj-divider border-color="${dourado}" border-width="1px" width="48px" padding="0 0 16px"></mj-divider>
    <mj-text align="center" font-family="${FONTE_EMAIL}" font-size="12px" line-height="18px" font-weight="700" color="${dourado}" padding="0">Beba com moderação.</mj-text>
    <mj-text align="center" font-family="${FONTE_EMAIL}" font-size="12px" line-height="18px" color="${creme}" padding="4px 0 0">Venda proibida para menores de 18 anos.</mj-text>
  </mj-column>
</mj-section>`

export const MJML_BASE = `<mjml>
  <mj-body background-color="${creme}" width="600px">
    <mj-section background-color="${verde}" border-bottom="4px solid ${dourado}" padding="24px 0 20px">
      <mj-column>
        <mj-image src="${LOGO_CERVEJA_LENTA}" alt="Cerveja Lenta" width="112px" align="center" href="${URL_LOJA}" padding="0"></mj-image>
      </mj-column>
    </mj-section>
    <mj-section background-color="${branco}" padding="32px 0 8px">
      <mj-column>
        <mj-text font-family="${FONTE_EMAIL}" font-size="24px" line-height="32px" font-weight="700" color="${verde}">Olá, {{primeiro_nome}}!</mj-text>
        <mj-text ${ATRIBUTOS_TEXTO}>Chegaram novidades no Cerveja Lenta e separamos as melhores para você. Troque este texto pela sua mensagem: um lançamento, uma oferta ou um convite especial.</mj-text>
      </mj-column>
    </mj-section>
    <mj-section background-color="${branco}" padding="0">
      <mj-column>
        <mj-image src="${IMAGEM_DE_EXEMPLO}" alt="Descreva a imagem (ex.: a garrafa da cerveja)" border-radius="8px" padding="8px 25px"></mj-image>
      </mj-column>
    </mj-section>
    <mj-section background-color="${branco}" padding="8px 0 36px">
      <mj-column>
        <mj-text ${ATRIBUTOS_TEXTO}>Conte os detalhes: estilo, cervejaria, preço e até quando vale a oferta.</mj-text>
        <mj-button href="${URL_LOJA}" background-color="${verde}" color="${branco}" font-family="${FONTE_EMAIL}" font-size="15px" font-weight="700" border-radius="6px" inner-padding="14px 32px" padding="16px 25px 0">Ver na loja</mj-button>
      </mj-column>
    </mj-section>
    ${MJML_RODAPE.replace(/\n/g, '\n    ')}
  </mj-body>
</mjml>`

/** `design` com que o layout base nasce (o editor carrega o MJML na 1ª vez que abrir). */
export function designDoTemplateBase(): DesignEmail {
  return { formato: FORMATO_DESIGN, mjml: MJML_BASE }
}
