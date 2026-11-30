import type { ConfigEmail, SegredosEmail } from './queries'

/**
 * Situação da conexão com o Resend (selo das Configurações › E-mail e da visão geral).
 * Arquivo puro: só tipos dos dados lidos pelas queries.
 */
export function situacaoConexaoEmail(
  config: Pick<ConfigEmail, 'resend_conectado_em' | 'resend_verificado_em' | 'resend_erro' | 'modo_teste'>,
  segredos: Pick<SegredosEmail, 'tem_chave'>,
): { tom: 'sucesso' | 'alerta' | 'perigo'; rotulo: string } {
  if (!segredos.tem_chave || !config.resend_conectado_em) return { tom: 'alerta', rotulo: 'Não conectado' }
  if (config.resend_erro) return { tom: 'perigo', rotulo: 'Com erro' }
  if (!config.resend_verificado_em) return { tom: 'alerta', rotulo: 'Chave não conferida' }
  return { tom: 'sucesso', rotulo: config.modo_teste ? 'Conectado · modo de teste' : 'Conectado' }
}

/** O que falta para sair do modo de teste (o banco confere o mesmo). */
export function pendenciasParaSairDoTeste(config: Pick<ConfigEmail, 'resend_verificado_em' | 'rodape_empresa'>): string[] {
  return [
    !config.resend_verificado_em && 'Conecte e confira o Resend.',
    !config.rodape_empresa?.trim() && 'Preencha o rodapé com a razão social, o CNPJ e o endereço (Regras de envio).',
  ].filter((p): p is string => Boolean(p))
}
