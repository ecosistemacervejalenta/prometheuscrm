import { createClient } from '@/lib/supabase/client'

/**
 * Imagens dos e-mails: bucket PÚBLICO `email-imagens` do Supabase Storage (o programa de e-mail
 * do cliente busca a imagem pelo link). Envio direto do navegador com a sessão da equipe (o RLS
 * do bucket só deixa a equipe enviar/listar; apagar é só do administrador). Caminho:
 * templates/<uuid>.<png|jpg|gif|webp> — o RLS só aceita `^templates/[0-9a-f-]{36}\.(png|jpe?g|gif|webp)$`
 * (crypto.randomUUID() sai em minúsculas, com 36 caracteres). A extensão sai SEMPRE em minúsculas,
 * tirada do tipo da imagem (ou, sem tipo, da extensão do nome convertida): ".PNG" seria recusado.
 */

export const BUCKET_IMAGENS_EMAIL = 'email-imagens'
const PASTA = 'templates'

export const TAMANHO_MAXIMO_IMAGEM = 5 * 1024 * 1024

const EXTENSOES: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
}

/** Tipo pela extensão do nome, para quando o navegador não informa o tipo do arquivo. */
const TIPO_POR_EXTENSAO: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
}

/**
 * Tipo da imagem em minúsculas ("image/PNG" e "image/jpg" viram o tipo aceito pelo bucket). Sem tipo
 * informado, usa a extensão do nome em minúsculas (".PNG" vale). null = não é PNG, JPG, GIF nem WEBP.
 */
function tipoDaImagem(arquivo: File): string | null {
  const informado = arquivo.type.trim().toLowerCase()
  const tipo = informado === 'image/jpg' ? 'image/jpeg' : informado
  if (tipo) return EXTENSOES[tipo] ? tipo : null
  const extensao = /\.([a-z0-9]+)$/i.exec(arquivo.name)?.[1]?.toLowerCase() ?? ''
  return TIPO_POR_EXTENSAO[extensao] ?? null
}

export type ImagemEnviada = { src: string; name: string }

export type ResultadoEnvio = { ok: true; imagem: ImagemEnviada } | { ok: false; mensagem: string }

/** Confere tipo e tamanho antes de enviar (o bucket também recusa, mas com erro genérico). */
export function validarImagem(arquivo: File): string | null {
  if (!tipoDaImagem(arquivo)) return `"${arquivo.name}" não é PNG, JPG, GIF ou WEBP.`
  if (arquivo.size > TAMANHO_MAXIMO_IMAGEM) return `"${arquivo.name}" passa de 5 MB. Diminua a imagem e tente de novo.`
  return null
}

export async function enviarImagemEmail(arquivo: File): Promise<ResultadoEnvio> {
  const invalida = validarImagem(arquivo)
  if (invalida) return { ok: false, mensagem: invalida }

  const tipo = tipoDaImagem(arquivo)
  if (!tipo) return { ok: false, mensagem: `"${arquivo.name}" não é PNG, JPG, GIF ou WEBP.` }
  const supabase = createClient()
  // Nome e extensão em minúsculas: a regra do bucket recusa ".PNG" e UUID em maiúsculas.
  const caminho = `${PASTA}/${crypto.randomUUID().toLowerCase()}.${EXTENSOES[tipo]}`
  const { error } = await supabase.storage.from(BUCKET_IMAGENS_EMAIL).upload(caminho, arquivo, {
    contentType: tipo,
    cacheControl: '31536000',
    upsert: false,
  })
  if (error) return { ok: false, mensagem: `Não foi possível enviar "${arquivo.name}". Tente de novo.` }

  const { data } = supabase.storage.from(BUCKET_IMAGENS_EMAIL).getPublicUrl(caminho)
  return { ok: true, imagem: { src: data.publicUrl, name: arquivo.name } }
}

/** Imagens já enviadas (mais recentes primeiro), para reaproveitar no gerenciador de imagens. */
export async function listarImagensEmail(limite = 120): Promise<ImagemEnviada[]> {
  const supabase = createClient()
  const { data, error } = await supabase.storage
    .from(BUCKET_IMAGENS_EMAIL)
    .list(PASTA, { limit: limite, sortBy: { column: 'created_at', order: 'desc' } })
  if (error || !data) return []
  return data
    .filter((arquivo) => arquivo.id && /\.(png|jpe?g|gif|webp)$/i.test(arquivo.name))
    .map((arquivo) => ({
      src: supabase.storage.from(BUCKET_IMAGENS_EMAIL).getPublicUrl(`${PASTA}/${arquivo.name}`).data.publicUrl,
      name: arquivo.name,
    }))
}
