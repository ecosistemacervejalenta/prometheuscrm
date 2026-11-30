import { z } from 'zod'

import { FORMATO_DESIGN } from '../editor/design'

/** Mesmo limite do banco (check em email_templates.html). */
export const LIMITE_HTML = 500_000

/** Tamanho máximo do design (JSON do editor) — cabe folgado no limite das Server Actions (4,4 MB). */
export const LIMITE_DESIGN = 3_000_000

const MENSAGEM_GRANDE = 'O e-mail ficou grande demais. Use imagens enviadas (não coladas) e menos blocos.'

export const esquemaSalvarTemplate = z.object({
  nome: z.string().trim().min(1, 'Dê um nome para o layout.').max(120, 'Use no máximo 120 caracteres no nome.'),
  assunto: z.string().trim().max(200, 'Use no máximo 200 caracteres no assunto sugerido.').optional().default(''),
  html: z.string().max(LIMITE_HTML, MENSAGEM_GRANDE),
  design: z.object({
    formato: z.literal(FORMATO_DESIGN),
    projectData: z.record(z.string(), z.unknown()).optional(),
    mjml: z.string().max(LIMITE_HTML, MENSAGEM_GRANDE).optional(),
  }),
})

export type DadosSalvarTemplate = z.input<typeof esquemaSalvarTemplate>

export const MENSAGEM_LAYOUT_GRANDE = MENSAGEM_GRANDE
