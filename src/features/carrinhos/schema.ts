import { z } from 'zod'

import { dinheiroOpcional, listaPorVirgula, texto, textoOpcional } from '@/lib/validacao'
import { normalizarWhatsapp, whatsappCanonico, whatsappValido } from '@/lib/whatsapp'

import { faltaCupom, variaveisDesconhecidas } from './regras'

/** Unidade em que a equipe escreve a espera ("30 minutos", "1 dia"). */
export const UNIDADES_DE_ESPERA = { minutos: 1, horas: 60, dias: 1440 } as const
export type UnidadeDeEspera = keyof typeof UNIDADES_DE_ESPERA

/** Limites da coluna espera_minutos (10 min a 30 dias). */
export const ESPERA_MINIMA = 10
export const ESPERA_MAXIMA = 43_200

/** 90 → { valor: 90, unidade: 'minutos' }; 120 → { 2, 'horas' }; 2880 → { 2, 'dias' }. */
export function esperaParaFormulario(minutos: number): { valor: number; unidade: UnidadeDeEspera } {
  if (minutos % 1440 === 0) return { valor: minutos / 1440, unidade: 'dias' }
  if (minutos % 60 === 0) return { valor: minutos / 60, unidade: 'horas' }
  return { valor: minutos, unidade: 'minutos' }
}

export const esquemaRotina = z
  .object({
    nome: texto('Dê um nome para a rotina.').max(80, 'O nome pode ter até 80 caracteres.'),
    canal: z.enum(['whatsapp', 'email'], { error: 'Escolha por onde a mensagem sai.' }),
    espera_valor: z.coerce.number({ error: 'Informe o tempo de espera.' }).int('Use um número inteiro.').min(1, 'Informe o tempo de espera.').max(999, 'Tempo alto demais.'),
    espera_unidade: z.enum(['minutos', 'horas', 'dias'], { error: 'Escolha a unidade.' }),
    mensagem: z.string({ error: 'Escreva a mensagem.' }).trim().min(10, 'Escreva a mensagem (pelo menos 10 caracteres).').max(2000, 'Mensagem longa demais (máximo de 2.000 caracteres).'),
    assunto: textoOpcional,
    titulo: textoOpcional,
    texto_botao: textoOpcional,
    cupom: textoOpcional,
    valor_minimo: dinheiroOpcional,
    publico: z.enum(['todos', 'sem_whatsapp']).default('todos'),
  })
  .superRefine((r, ctx) => {
    const erro = (campo: string, message: string) => ctx.addIssue({ code: 'custom', path: [campo], message })
    const minutos = r.espera_valor * UNIDADES_DE_ESPERA[r.espera_unidade]
    if (minutos < ESPERA_MINIMA) erro('espera_valor', 'A espera mínima é de 10 minutos.')
    if (minutos > ESPERA_MAXIMA) erro('espera_valor', 'A espera máxima é de 30 dias.')
    if (r.cupom && !/^[A-Za-z0-9_-]{2,40}$/.test(r.cupom)) erro('cupom', 'O cupom deve ter de 2 a 40 letras e números, sem espaços nem acentos (igual ao código na Shopify).')
    if (faltaCupom(r.mensagem, r.cupom)) erro('cupom', 'A mensagem usa {cupom}: preencha o cupom ou tire {cupom} do texto.')
    const erradas = variaveisDesconhecidas(r.mensagem, r.assunto, r.titulo)
    if (erradas.length) erro('mensagem', `Não conheço ${erradas.join(', ')}. Use só {nome}, {itens}, {total}, {link} e {cupom}.`)
    if (r.canal === 'whatsapp' && !r.mensagem.includes('{link}')) erro('mensagem', 'A mensagem precisa ter {link}: é o link que abre o carrinho do cliente.')
    if (r.canal === 'email') {
      if (!r.assunto || r.assunto.length < 3) erro('assunto', 'Escreva o assunto do e-mail.')
      if (r.assunto && r.assunto.length > 150) erro('assunto', 'O assunto pode ter até 150 caracteres.')
      if (r.titulo && r.titulo.length > 120) erro('titulo', 'O título pode ter até 120 caracteres.')
      if (r.texto_botao && r.texto_botao.length > 40) erro('texto_botao', 'O texto do botão pode ter até 40 caracteres.')
    }
  })
  .transform((r) => ({
    nome: r.nome,
    canal: r.canal,
    espera_minutos: r.espera_valor * UNIDADES_DE_ESPERA[r.espera_unidade],
    mensagem: r.mensagem,
    assunto: r.canal === 'email' ? r.assunto : null,
    titulo: r.canal === 'email' ? r.titulo : null,
    texto_botao: r.canal === 'email' ? r.texto_botao : null,
    cupom: r.cupom,
    valor_minimo: r.valor_minimo > 0 ? r.valor_minimo : null,
    publico: r.canal === 'email' ? r.publico : 'todos',
  }))

export type DadosRotina = z.output<typeof esquemaRotina>

const hora = z.string({ error: 'Informe o horário.' }).regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use o formato 21:00.')

export const esquemaAjustes = z.object({
  emails_teste: listaPorVirgula.pipe(
    z
      .array(z.string().trim().toLowerCase().pipe(z.email('Há um e-mail de teste inválido.')))
      .max(10, 'No máximo 10 e-mails de teste.'),
  ),
  whatsapps_teste: listaPorVirgula.pipe(
    z
      .array(
        z
          .string()
          .refine((v) => whatsappValido(v), 'Há um WhatsApp de teste inválido. Use DDD + número.')
          .transform((v) => whatsappCanonico(normalizarWhatsapp(v)) as string),
      )
      .max(10, 'No máximo 10 números de teste.'),
  ),
  silencio_inicio: hora,
  silencio_fim: hora,
  validade_dias: z.coerce.number({ error: 'Informe os dias.' }).int('Use um número inteiro.').min(1, 'Mínimo de 1 dia.').max(60, 'Máximo de 60 dias.'),
})

export const esquemaMensagemManual = z.string({ error: 'Escreva a mensagem.' }).trim().min(5, 'Escreva a mensagem.').max(3500, 'Mensagem longa demais.')
