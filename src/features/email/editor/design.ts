/**
 * Formato da coluna `design` (jsonb) de email_templates — o que o editor de layouts guarda.
 *
 *   {
 *     "formato": "grapesjs-mjml",
 *     "projectData": { ...editor.getProjectData() },   // estado completo do GrapesJS (opcional)
 *     "mjml": "<mjml><mj-body>…</mj-body></mjml>"      // código MJML (opcional)
 *   }
 *
 * Como o editor abre um layout:
 *   1. `projectData` (quando houver páginas): o estado exato da última vez que alguém salvou;
 *   2. senão o `mjml`: layout base recém-criado (garantirTemplateBase), layout em branco, ou
 *      reserva caso o projectData não carregue;
 *   3. senão um layout em branco (MJML_EM_BRANCO).
 *
 * Ao salvar, o editor grava os DOIS (projectData + mjml) e o HTML compilado (coluna `html`), já
 * com as variáveis na forma única de variaveis.ts. O `html` é o que vai para o envio; o `design`
 * só serve para reabrir no editor.
 *
 * Arquivo puro (servidor e navegador).
 */

export const FORMATO_DESIGN = 'grapesjs-mjml'

export type DesignEmail = {
  formato: typeof FORMATO_DESIGN
  projectData?: Record<string, unknown>
  mjml?: string
}

const COR_TEXTO = '#2B2B2B'

/** Layout em branco: uma seção branca com um texto, para não abrir o editor com a tela vazia. */
export const MJML_EM_BRANCO = [
  '<mjml>',
  '  <mj-body background-color="#F4EFE3" width="600px">',
  '    <mj-section background-color="#FFFFFF" padding="24px 0">',
  '      <mj-column>',
  `        <mj-text font-family="Helvetica, Arial, sans-serif" font-size="16px" line-height="26px" color="${COR_TEXTO}">Escreva aqui o seu e-mail. Arraste blocos da esquerda para montar o layout.</mj-text>`,
  '      </mj-column>',
  '    </mj-section>',
  '  </mj-body>',
  '</mjml>',
].join('\n')

function ehObjeto(valor: unknown): valor is Record<string, unknown> {
  return typeof valor === 'object' && valor !== null && !Array.isArray(valor)
}

/** Lê o jsonb do banco sem confiar no formato (layouts antigos, design = {}). */
export function lerDesign(valor: unknown): DesignEmail {
  const design: DesignEmail = { formato: FORMATO_DESIGN }
  if (!ehObjeto(valor)) return design
  if (ehObjeto(valor.projectData)) design.projectData = valor.projectData
  if (typeof valor.mjml === 'string' && valor.mjml.trim()) design.mjml = valor.mjml
  return design
}

/** O projectData tem conteúdo de verdade (ao menos uma página)? */
export function temProjeto(design: DesignEmail): boolean {
  const paginas = design.projectData?.pages
  return Array.isArray(paginas) && paginas.length > 0
}

/**
 * O GrapesJS lê o MJML com o parser de HTML, que não entende tags auto-fechadas: `<mj-image />`
 * engoliria os irmãos seguintes. Antes de importar, `<mj-x ... />` vira `<mj-x ...></mj-x>`.
 */
export function abrirTagsVazias(mjml: string): string {
  return mjml.replace(/<(mj-[a-z-]+)((?:\s+[^<>]*?)?)\s*\/>/gi, '<$1$2></$1>')
}
