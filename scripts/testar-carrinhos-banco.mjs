// =============================================================================
// Teste do CARRINHO ABANDONADO (banco), SEM Docker e sem tocar em produção:
// aplica todas as migrations + seed num Postgres embutido (PGlite), como o db:test, e confere
// a entrada dos carrinhos (webhook/leitura, fora de ordem, sem contato, repetido do mesmo
// cliente), a régua (chave geral, modo de teste, "não solta represa", silêncio, quem não pode
// receber, uma vez por carrinho, nova tentativa), a recuperação (pelo checkout, pelo cliente,
// com e sem lembrete), o envio à mão, a conversa no Atendimento, o clique e as permissões.
//   node scripts/testar-carrinhos-banco.mjs
// =============================================================================
import { PGlite } from '@electric-sql/pglite'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('../supabase/', import.meta.url))
let falhas = 0
const db = new PGlite()

// O mesmo "stub" mínimo do Supabase usado em testar-banco.mjs.
await db.exec(`
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create schema auth;
create table auth.users (id uuid primary key default gen_random_uuid(), email text, raw_user_meta_data jsonb default '{}');
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
grant usage on schema auth to anon, authenticated, service_role;
grant execute on all functions in schema auth to anon, authenticated, service_role;
create schema storage;
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
alter table storage.objects enable row level security;
create publication supabase_realtime;
create schema vault;
create table vault.secrets (id uuid primary key default gen_random_uuid(), name text unique, description text, secret text not null);
create view vault.decrypted_secrets as select id, name, description, secret, secret as decrypted_secret from vault.secrets;
create function vault.create_secret(new_secret text, new_name text default null, new_description text default '', new_key_id uuid default null)
  returns uuid language sql as $$ insert into vault.secrets (secret, name, description) values (new_secret, new_name, new_description) returning id $$;
create function vault.update_secret(secret_id uuid, new_secret text default null, new_name text default null, new_description text default null, new_key_id uuid default null)
  returns void language sql as $$ update vault.secrets set secret = coalesce(new_secret, secret) where id = secret_id $$;
create schema cron;
create function cron.schedule(job_name text, schedule text, command text) returns bigint language sql as $$ select 1::bigint $$;
`)

for (const f of readdirSync(join(ROOT, 'migrations')).filter((f) => f.endsWith('.sql')).sort()) {
  try {
    await db.exec(readFileSync(join(ROOT, 'migrations', f), 'utf8').replace(/create extension if not exists pg_cron[^;]*;/gi, ''))
  } catch (e) {
    console.error('✗ migration', f, '\n', e.message, e.position ? `pos ${e.position}` : '', e.where ?? '')
    process.exit(1)
  }
}
await db.exec(readFileSync(join(ROOT, 'seed.sql'), 'utf8'))
console.log('✓ migrations e seed aplicados')

const q = async (sql, params) => (await db.query(sql, params)).rows
const um = async (sql, params) => (await q(sql, params))[0]
const expectEq = (label, atual, esperado) => {
  const a = JSON.stringify(atual)
  const e = JSON.stringify(esperado)
  if (a === e) console.log(`✓ ${label}`)
  else {
    falhas++
    console.log(`✗ ${label}: esperado ${e}, veio ${a}`)
  }
}
const expectError = async (label, sql, params, trecho) => {
  try {
    await db.query(sql, params)
    falhas++
    console.log(`✗ ${label}: deveria ter falhado`)
  } catch (e) {
    if (trecho && !e.message.includes(trecho)) {
      falhas++
      console.log(`✗ ${label}: falhou por outro motivo — ${e.message}`)
    } else console.log(`✓ ${label}: ${e.message}`)
  }
}

const usuario = async (email, nome) => (await um(`insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id`, [email, JSON.stringify({ nome })])).id
const ana = await usuario('ana@prometheus.beer', 'Ana Ribeiro')
const beto = await usuario('beto@prometheus.beer', 'Beto Lima')
await db.exec(`update perfis set ativo = true, papel = 'admin' where id = '${ana}'; update perfis set ativo = true, papel = 'equipe' where id = '${beto}';`)
const como = (id) => db.exec(`reset role; set role authenticated; select set_config('request.jwt.claim.sub', '${id}', false);`)
const servidor = () => db.exec(`reset role; set role service_role; select set_config('request.jwt.claim.sub', '', false);`)
const dono = () => db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false);`)
const anonimo = () => db.exec(`reset role; set role anon; select set_config('request.jwt.claim.sub', '', false);`)

let proximo = 9000
/** Carrinho como o webhook manda. `ha` = há quantos minutos o cliente mexeu pela última vez. */
const carrinho = (campos = {}) => {
  const id = String(campos.id ?? ++proximo)
  const ha = campos.ha ?? 0
  const criadoHa = campos.criadoHa ?? ha
  return {
    shopify_checkout_id: id,
    token: `tok${id}`,
    cart_token: `cart${id}`,
    nome: `#${id}`,
    link: `https://loja.exemplo/checkouts/ac/cart${id}/recover?key=k${id}`,
    email: campos.email ?? null,
    telefone: campos.telefone ?? null,
    nome_cliente: campos.nome ?? 'Maria Teste',
    shopify_customer_id: campos.customer ?? null,
    aceita_marketing: campos.aceita ?? false,
    cidade: 'São Paulo',
    uf: 'sp',
    itens: campos.itens ?? [{ titulo: 'Cerveja IPA 473ml', quantidade: 2, preco: 30, total: 60, produto_id: '11', variante_id: '111' }],
    imagens: campos.imagens ?? {},
    quantidade_itens: 2,
    subtotal: 60,
    total: campos.total ?? 75,
    cupons: campos.cupons ?? [],
    criado_em: new Date(Date.now() - criadoHa * 60_000).toISOString(),
    atualizado_em: new Date(Date.now() - ha * 60_000).toISOString(),
    concluido_em: campos.concluido ?? null,
    origem: campos.origem ?? 'webhook',
  }
}
const registrar = async (c) => (await um(`select registrar_carrinho($1::jsonb) r`, [JSON.stringify(c)])).r
const linha = (checkout) => um(`select * from carrinhos where shopify_checkout_id = $1`, [String(checkout)])
const reservar = async (limite = 20) => q(`select * from reservar_envios_carrinho($1)`, [limite])
const concluir = async (envio, p) => (await um(`select concluir_envio_carrinho($1, $2::jsonb) r`, [envio, JSON.stringify(p)])).r
const pedido = async (p) => (await um(`select registrar_pedido_carrinho($1::jsonb) r`, [JSON.stringify(p)])).r
const envios = (carrinhoId) => q(`select canal, status, motivo, destino, manual, tentativas from carrinho_envios where carrinho_id = $1 order by criado_em, canal`, [carrinhoId])

// -----------------------------------------------------------------------------
// 1. Como nasce
// -----------------------------------------------------------------------------
await como(ana)
expectEq(
  'nasce com a chave geral desligada, modo de teste ligado e silêncio das 21h às 8h',
  await um(`select automacoes_ligadas a, modo_teste t, silencio_inicio::text i, silencio_fim::text f, validade_dias v from carrinho_config`),
  { a: false, t: true, i: '21:00:00', f: '08:00:00', v: 7 },
)

// -----------------------------------------------------------------------------
// 2. Entrada dos carrinhos
// -----------------------------------------------------------------------------
await servidor()
expectEq('checkout sem e-mail nem telefone não vira carrinho', (await registrar(carrinho())).situacao, 'sem_contato')
expectEq('e nada foi gravado', (await um(`select count(*)::int n from carrinhos`)).n, 0)

const c1 = carrinho({ email: ' Maria@Exemplo.com ', telefone: '(21) 97654-3210', ha: 5 })
const r1 = await registrar(c1)
expectEq('checkout com contato vira carrinho', r1.situacao, 'novo')
let l1 = await linha(c1.shopify_checkout_id)
expectEq(
  'e-mail em minúsculas, WhatsApp canônico, UF em maiúsculas e status aberto',
  { email: l1.email, whatsapp: l1.whatsapp, uf: l1.uf, status: l1.status, total: Number(l1.total) },
  { email: 'maria@exemplo.com', whatsapp: '5521976543210', uf: 'SP', status: 'aberto', total: 75 },
)

// Aviso mais novo atualiza; o mais velho (fora de ordem) só completa imagem.
expectEq('aviso mais novo atualiza o carrinho', (await registrar({ ...c1, total: 90, atualizado_em: new Date().toISOString() })).situacao, 'atualizado')
expectEq(
  'aviso fora de ordem não volta o valor',
  (await registrar({ ...c1, total: 10, imagens: { 11: 'https://cdn.exemplo/ipa.jpg' }, atualizado_em: new Date(Date.now() - 3_600_000).toISOString() })).situacao,
  'antigo',
)
l1 = await linha(c1.shopify_checkout_id)
expectEq('valor continua o mais novo e a imagem entrou', { total: Number(l1.total), img: l1.imagens['11'] }, { total: 90, img: 'https://cdn.exemplo/ipa.jpg' })
expectEq('o aviso do webhook fica anotado', (await um(`select ultimo_webhook_em is not null ok from carrinho_config`)).ok, true)

// Telefone sem o 9 e com +55.
const c2 = carrinho({ telefone: '+55 31 8765-4321', ha: 2 })
await registrar(c2)
expectEq('telefone fixo antigo de celular ganha o 9', (await linha(c2.shopify_checkout_id)).whatsapp, '5531987654321')

// Mesmo cliente com dois carrinhos: fica o de atividade mais recente.
const c3 = { ...carrinho({ email: 'maria@exemplo.com' }), atualizado_em: new Date(Date.now() + 500).toISOString() }
await registrar(c3)
expectEq('carrinho mais novo do mesmo e-mail assume a régua', (await linha(c3.shopify_checkout_id)).status, 'aberto')
l1 = await linha(c1.shopify_checkout_id)
expectEq('e o anterior vira substituído', { s: l1.status, por: l1.substituido_por === (await linha(c3.shopify_checkout_id)).id }, { s: 'substituido', por: true })
// O cliente volta ao carrinho antigo: ele reassume.
await registrar({ ...c1, total: 90, atualizado_em: new Date(Date.now() + 2000).toISOString() })
expectEq('cliente voltou ao carrinho antigo: ele volta para a régua', (await linha(c1.shopify_checkout_id)).status, 'aberto')
expectEq('e o outro sai', (await linha(c3.shopify_checkout_id)).status, 'substituido')
// Carrinho velho lido depois (leitura fora de ordem) entra já substituído.
const c4 = carrinho({ email: 'maria@exemplo.com', ha: 600, origem: 'leitura' })
await registrar(c4)
expectEq('carrinho mais velho lido depois entra como substituído', (await linha(c4.shopify_checkout_id)).status, 'substituido')

// Cliente do CRM é ligado pelo e-mail.
await dono()
const cliente = (await um(`insert into clientes (nome, email, whatsapp) values ('João da Silva', 'joao@exemplo.com', '5511912345678') returning id`)).id
await servidor()
const c5 = carrinho({ email: 'joao@exemplo.com', ha: 3 })
await registrar(c5)
expectEq('carrinho liga no cliente do CRM pelo e-mail', (await linha(c5.shopify_checkout_id)).cliente_id, cliente)

// Histórico: quem já comprou depois de criar o carrinho entra como recuperado (sem lembrete).
await dono()
await db.exec(`insert into shopify_compras (id, numero, cliente_id, comprado_em, atualizado_em, status_financeiro, valor) values ('777', '#1001', '${cliente}', now() - interval '2 days', now(), 'paid', 150)`)
await servidor()
const c6 = carrinho({ email: 'joao@exemplo.com', ha: 60 * 24 * 5, origem: 'leitura' })
expectEq('carrinho antigo de quem comprou depois entra recuperado', (await registrar(c6)).recuperado, true)
const l6 = await linha(c6.shopify_checkout_id)
expectEq(
  'com o pedido, o valor e sem lembrete',
  { s: l6.status, p: l6.pedido_numero, v: Number(l6.valor_recuperado), envio: l6.recuperado_envio_id },
  { s: 'recuperado', p: '#1001', v: 150, envio: null },
)
expectEq('o carrinho recente dele continua aberto', (await linha(c5.shopify_checkout_id)).status, 'aberto')

// -----------------------------------------------------------------------------
// 3. Rotinas: só admin cria e liga; nascem desligadas
// -----------------------------------------------------------------------------
await como(beto)
await expectError(
  'quem não é admin não cria rotina',
  `insert into carrinho_rotinas (nome, canal, espera_minutos, mensagem) values ('x', 'whatsapp', 30, 'Oi {nome}, seu carrinho: {link}')`,
  [],
  'row-level security',
)
await como(ana)
await expectError('rotina de WhatsApp sem {link} é recusada', `insert into carrinho_rotinas (nome, canal, espera_minutos, mensagem) values ('x', 'whatsapp', 30, 'Oi, volte para a loja quando puder')`, [], 'carrinho_rotinas_whatsapp_link')
await expectError('rotina de e-mail sem assunto é recusada', `insert into carrinho_rotinas (nome, canal, espera_minutos, mensagem) values ('x', 'email', 30, 'Você deixou cervejas no carrinho.')`, [], 'carrinho_rotinas_email_assunto')
await expectError('ninguém insere rotina já ligada', `insert into carrinho_rotinas (nome, canal, espera_minutos, mensagem, ligada) values ('x', 'whatsapp', 30, 'Oi {link} aqui está', true)`, [], 'permission denied')
const rWhats = (await um(`insert into carrinho_rotinas (nome, canal, espera_minutos, mensagem) values ('WhatsApp 30 min', 'whatsapp', 30, 'Oi {nome}! Suas cervejas: {link}') returning id, ligada, criado_por`))
expectEq('rotina nasce desligada e com o autor', { l: rWhats.ligada, por: rWhats.criado_por }, { l: false, por: ana })
const rEmail = (await um(`insert into carrinho_rotinas (nome, canal, espera_minutos, mensagem, assunto, publico, cupom) values ('E-mail 60 min', 'email', 60, 'Você deixou cervejas no carrinho.', 'Suas cervejas estão esperando', 'sem_whatsapp', 'VOLTA5') returning id`)).id
await expectError('admin não liga rotina por update direto', `update carrinho_rotinas set ligada = true where id = '${rWhats.id}'`, [], 'permission denied')
await como(beto)
await expectError('quem não é admin não liga rotina', `select ligar_rotina_carrinho('${rWhats.id}', true)`, [], 'Só administradores')
await expectError('nem a chave geral', `select ligar_automacoes_carrinho(true)`, [], 'Só administradores')
await expectError('nem mexe no modo de teste', `select definir_modo_teste_carrinho(false)`, [], 'Só administradores')
await db.exec(`update carrinho_config set validade_dias = 3`)
expectEq('nem muda os ajustes (a alteração não pega)', (await um(`select validade_dias v from carrinho_config`)).v, 7)
await expectError('e ninguém liga a chave por update direto', `update carrinho_config set automacoes_ligadas = true`, [], 'permission denied')

// -----------------------------------------------------------------------------
// 4. A régua
// -----------------------------------------------------------------------------
// Sem horário de silêncio durante o teste (ele roda a qualquer hora); o silêncio tem teste próprio.
await como(ana)
await db.exec(`update carrinho_config set silencio_inicio = '00:00', silencio_fim = '00:00'`)
await servidor()
// Carrinho de teste: parado há 40 min.
const t1 = carrinho({ email: 'teste@loja.com', telefone: '11999990001', ha: 40, nome: 'Raphael Teste' })
await registrar(t1)
const idT1 = (await linha(t1.shopify_checkout_id)).id
expectEq('com tudo desligado nada é reservado', (await reservar()).length, 0)

await como(ana)
await db.exec(`select ligar_rotina_carrinho('${rWhats.id}', true); select ligar_rotina_carrinho('${rEmail}', true); select ligar_automacoes_carrinho(true);`)
await servidor()
expectEq('ligar agora não solta o que já tinha vencido (não solta represa)', (await reservar()).length, 0)

// Faz de conta que tudo foi ligado há 2 horas: o carrinho de 40 min venceu depois de ligar.
await dono()
await db.exec(`update carrinho_rotinas set ligada_em = now() - interval '2 hours'; update carrinho_config set automacoes_ligadas_em = now() - interval '2 hours';`)
await servidor()
expectEq('modo de teste: contato fora da lista não recebe', (await reservar()).length, 0)

await como(ana)
await db.exec(`update carrinho_config set emails_teste = '{" Teste@Loja.com ", "nao-e-email"}', whatsapps_teste = '{"(11) 99999-0001"}'`)
expectEq(
  'contatos de teste ficam na forma única',
  await um(`select emails_teste e, whatsapps_teste w from carrinho_config`),
  { e: ['teste@loja.com'], w: ['5511999990001'] },
)
await servidor()
let reservas = await reservar()
expectEq('contato de teste: a rotina de WhatsApp de 30 min é reservada', reservas.map((r) => `${r.por_canal}:${r.para}:${r.tentativa}`), ['whatsapp:5511999990001:1'])
expectEq('o código do link vem junto', /^[0-9a-f]{32}$/.test(reservas[0].codigo_link), true)
expectEq('em modo de teste a reserva vem marcada como teste', reservas[0].em_teste, true)
expectEq('a de e-mail (60 min) ainda não venceu', (await envios(idT1)).map((e) => `${e.canal}:${e.status}`), ['whatsapp:enviando'])
expectEq('a mesma rotina não é reservada duas vezes', (await reservar()).length, 0)
const envioWhats = reservas[0].envio_id
expectEq('envio concluído', await concluir(envioWhats, { status: 'enviado', mensagem: 'Oi Raphael! Suas cervejas: https://crm/c/abc', wa_id: 'WA1' }), 'enviado')
expectEq('concluir de novo não muda nada', await concluir(envioWhats, { status: 'falhou', motivo: 'x' }), 'enviado')

// E-mail "só para quem não deixou WhatsApp": pulado com o motivo.
await dono()
await db.exec(`update carrinhos set atividade_em = now() - interval '61 minutes' where id = '${idT1}'`)
await servidor()
expectEq('rotina de e-mail só-sem-WhatsApp não sai para quem deixou WhatsApp', (await reservar()).length, 0)
expectEq(
  'e fica pulada com o motivo',
  (await envios(idT1)).filter((e) => e.canal === 'email').map((e) => `${e.status}:${e.motivo}`),
  ['pulado:Deixou WhatsApp (esta rotina é só para quem não deixou)'],
)

// O número não tem WhatsApp → o e-mail passa a valer.
const t2 = carrinho({ email: 'teste@loja.com', telefone: '11999990001', ha: 31, nome: 'Raphael Teste' })
await registrar(t2)
const idT2 = (await linha(t2.shopify_checkout_id)).id
reservas = await reservar()
expectEq('carrinho novo do mesmo cliente: o lembrete de WhatsApp não repete', reservas.length, 0)
expectEq('motivo: já recebeu em outro carrinho', (await envios(idT2)).map((e) => `${e.canal}:${e.status}:${e.motivo}`), ['whatsapp:pulado:Já recebeu este lembrete em outro carrinho'])

// Nova tentativa: falhou sem sair → aguardando → reservado de novo; na 4ª vira falha.
await dono()
await db.exec(`delete from carrinho_envios where carrinho_id in ('${idT1}', '${idT2}'); update carrinhos set atividade_em = now() - interval '31 minutes' where id = '${idT2}'`)
await servidor()
reservas = await reservar()
expectEq('reserva nova', reservas.length, 1)
expectEq('WhatsApp fora do ar: fica aguardando', await concluir(reservas[0].envio_id, { status: 'aguardando', motivo: 'WhatsApp da loja desconectado', tentar_em_minutos: 10 }), 'aguardando')
expectEq('antes da hora não tenta', (await reservar()).length, 0)
await dono()
await db.exec(`update carrinho_envios set tentar_em = now() - interval '1 minute' where status = 'aguardando'`)
await servidor()
reservas = await reservar()
expectEq('na hora, tenta de novo (2ª tentativa)', reservas.map((r) => r.tentativa), [2])
for (let i = 3; i <= 4; i++) {
  await concluir(reservas[0].envio_id, { status: 'aguardando', motivo: 'ainda fora', tentar_em_minutos: 1 })
  await dono()
  await db.exec(`update carrinho_envios set tentar_em = now() - interval '1 minute' where status = 'aguardando'`)
  await servidor()
  reservas = await reservar()
}
expectEq('4ª tentativa', reservas.map((r) => r.tentativa), [4])
expectEq('depois da 4ª, vira falha de vez', await concluir(reservas[0].envio_id, { status: 'aguardando', motivo: 'continua fora' }), 'falhou')

// Número sem WhatsApp: marca o carrinho e o e-mail só-sem-WhatsApp passa a sair.
await dono()
await db.exec(`delete from carrinho_envios where carrinho_id = '${idT2}'; update carrinhos set atividade_em = now() - interval '61 minutes' where id = '${idT2}'`)
await servidor()
reservas = await reservar()
expectEq('WhatsApp reservado, e-mail pulado por ter WhatsApp', (await envios(idT2)).map((e) => `${e.canal}:${e.status}`).sort(), ['email:pulado', 'whatsapp:enviando'])
await concluir(reservas[0].envio_id, { status: 'pulado', motivo: 'O número não tem WhatsApp', whatsapp_invalido: true })
expectEq('carrinho marcado sem WhatsApp', (await linha(t2.shopify_checkout_id)).whatsapp_invalido, true)
await dono()
await db.exec(`delete from carrinho_envios where carrinho_id = '${idT2}' and canal = 'email'`)
await servidor()
reservas = await reservar()
expectEq('agora o e-mail sai para ele', reservas.map((r) => `${r.por_canal}:${r.para}`), ['email:teste@loja.com'])
await concluir(reservas[0].envio_id, { status: 'enviado', assunto: 'Suas cervejas estão esperando', resend_email_id: 're_1' })

// Quem não pode receber.
await dono()
await db.exec(`
  insert into email_supressoes (email, motivo) values ('saiu@loja.com', 'descadastro');
  insert into whatsapp_descadastros (whatsapp, origem) values ('5511999990002', 'mensagem');
  update carrinho_config set emails_teste = emails_teste || '{saiu@loja.com,conversa@loja.com,pequeno@loja.com}', whatsapps_teste = whatsapps_teste || '{5511999990002,5511999990003}';
  update carrinho_rotinas set publico = 'todos' where canal = 'email';
`)
await servidor()
const b1 = carrinho({ email: 'saiu@loja.com', telefone: '11999990002', ha: 61 })
await registrar(b1)
const idB1 = (await linha(b1.shopify_checkout_id)).id
expectEq('descadastrado do e-mail e do WhatsApp: nada é reservado', (await reservar()).length, 0)
expectEq(
  'e os dois ficam pulados com o motivo',
  (await envios(idB1)).map((e) => `${e.canal}:${e.motivo}`).sort(),
  ['email:Descadastrou', 'whatsapp:Pediu para não receber mensagens'],
)
// Em atendimento com a equipe.
await dono()
const contato = (await um(`insert into whatsapp_contatos (chatid, whatsapp) values ('5511999990003@s.whatsapp.net', '5511999990003') returning id`)).id
await db.exec(`insert into atendimentos (contato_id) values ('${contato}')`)
await servidor()
const b2 = carrinho({ telefone: '11999990003', ha: 31 })
await registrar(b2)
expectEq('cliente já conversando com a equipe não recebe o automático', (await reservar()).length, 0)
expectEq('motivo na tela', (await envios((await linha(b2.shopify_checkout_id)).id)).map((e) => e.motivo), ['Já está conversando com a equipe'])
// Valor mínimo.
await como(ana)
await db.exec(`update carrinho_rotinas set valor_minimo = 100 where canal = 'email'`)
await servidor()
const b3 = carrinho({ email: 'pequeno@loja.com', ha: 61, total: 40 })
await registrar(b3)
expectEq('carrinho abaixo do valor mínimo da rotina não entra', (await reservar()).length, 0)
expectEq('e nem vira linha pulada', (await envios((await linha(b3.shopify_checkout_id)).id)).length, 0)

// Silêncio: janela em volta de agora.
await como(ana)
await db.exec(`update carrinho_rotinas set valor_minimo = null where canal = 'email'`)
expectEq('mudar o valor mínimo de rotina ligada rearma a rotina (não solta represa)', (await um(`select bool_and(ligada_em > now() - interval '1 minute') r from carrinho_rotinas where canal = 'email' and ligada`)).r, true)
await dono()
await db.exec(`update carrinho_rotinas set ligada_em = now() - interval '2 hours'`)
await como(ana)
await db.exec(`update carrinho_config set silencio_inicio = ((now() at time zone 'America/Sao_Paulo')::time - interval '1 hour'), silencio_fim = ((now() at time zone 'America/Sao_Paulo')::time + interval '1 hour')`)
await servidor()
expectEq('no horário de silêncio nada sai', (await reservar()).length, 0)
await como(ana)
await db.exec(`update carrinho_config set silencio_inicio = '00:00', silencio_fim = '00:00'`)
await servidor()
reservas = await reservar()
expectEq('fora do silêncio, o que esperava sai', reservas.map((r) => `${r.por_canal}:${r.para}`), ['email:pequeno@loja.com'])
await concluir(reservas[0].envio_id, { status: 'enviado', assunto: 'x', resend_email_id: 're_2' })

// Atrasou demais: não manda.
const b4 = carrinho({ email: 'teste@loja.com', ha: 60 * 30 })
await dono()
await db.exec(`update carrinho_rotinas set ligada_em = now() - interval '3 days'; update carrinho_config set automacoes_ligadas_em = now() - interval '3 days', validade_dias = 7;`)
await db.exec(`delete from carrinho_envios where destino = 'teste@loja.com'`)
await servidor()
await registrar(b4)
expectEq('lembrete que venceu há mais de 18 h não sai mais', (await reservar()).filter((r) => r.para === 'teste@loja.com' && r.do_carrinho === undefined).length, 0)
expectEq('(nenhum envio para o carrinho atrasado)', (await envios((await linha(b4.shopify_checkout_id)).id)).length, 0)

// Sair do modo de teste não solta a represa.
const real = carrinho({ email: 'cliente.real@gmail.com', ha: 90 })
await registrar(real)
expectEq('cliente real em modo de teste não recebe', (await reservar()).length, 0)
await como(ana)
await db.exec(`select definir_modo_teste_carrinho(false)`)
await servidor()
expectEq('sair do modo de teste não manda o que já tinha vencido', (await reservar()).length, 0)
const real2 = carrinho({ email: 'outro.real@gmail.com', ha: 59 })
await registrar(real2)
await dono()
await db.exec(`update carrinho_config set modo_teste_alterado_em = now() - interval '5 minutes'; update carrinhos set atividade_em = now() - interval '61 minutes' where shopify_checkout_id = '${real2.shopify_checkout_id}'`)
await servidor()
reservas = await reservar()
expectEq('o que vence depois de sair do teste sai para o cliente real', reservas.map((r) => `${r.por_canal}:${r.para}`), ['email:outro.real@gmail.com'])
const envioReal = reservas[0].envio_id
await concluir(envioReal, { status: 'enviado', assunto: 'Suas cervejas estão esperando', resend_email_id: 're_3' })

// Envio travado em "enviando" vira falha (não repete sozinho).
await dono()
const travado = (await um(`insert into carrinho_envios (carrinho_id, canal, status, destino, reservado_em, tentativas) values ($1, 'whatsapp', 'enviando', '5511999990001', now() - interval '20 minutes', 1) returning id`, [idT1])).id
await servidor()
await reservar()
expectEq('envio interrompido vira falha (não repete sozinho)', (await um(`select status, motivo like 'O envio foi interrompido%' m from carrinho_envios where id = $1`, [travado])), { status: 'falhou', m: true })

// -----------------------------------------------------------------------------
// 5. Recuperação
// -----------------------------------------------------------------------------
await servidor()
// Pelo checkout (cart_token), depois do lembrete por e-mail.
const idReal2 = (await linha(real2.shopify_checkout_id)).id
expectEq(
  'pedido do mesmo checkout fecha o carrinho',
  await pedido({ pedido_id: '5001', numero: '#1200', criado_em: new Date(Date.now() + 1000).toISOString(), valor: 82.5, cart_token: real2.cart_token, origem: 'webhook' }),
  idReal2,
)
let lr = await linha(real2.shopify_checkout_id)
expectEq(
  'recuperado depois do lembrete por e-mail, com pedido e valor',
  { s: lr.status, p: lr.pedido_numero, v: Number(lr.valor_recuperado), canal: lr.recuperado_canal, envio: lr.recuperado_envio_id },
  { s: 'recuperado', p: '#1200', v: 82.5, canal: 'email', envio: envioReal },
)
expectEq('o mesmo pedido de novo não muda nada', await pedido({ pedido_id: '5001', numero: '#1200', valor: 82.5, cart_token: real2.cart_token }), idReal2)
expectEq('evento carrinho.recuperado na fila das integrações', (await um(`select count(*)::int n from eventos_integracao where tipo = 'carrinho.recuperado' and entidade_id = $1`, [idReal2])).n, 1)

// Pelo cliente (outro checkout), sem lembrete.
expectEq(
  'pedido por outro checkout do mesmo e-mail também fecha',
  await pedido({ pedido_id: '5002', numero: '#1201', criado_em: new Date().toISOString(), valor: 60, checkout_token: 'outro', email: 'CLIENTE.REAL@gmail.com' }),
  (await linha(real.shopify_checkout_id)).id,
)
lr = await linha(real.shopify_checkout_id)
expectEq('sem lembrete antes: comprou sozinho', { s: lr.status, envio: lr.recuperado_envio_id, canal: lr.recuperado_canal }, { s: 'recuperado', envio: null, canal: null })
expectEq('pedido cancelado não fecha carrinho', await pedido({ pedido_id: '5003', email: 'pequeno@loja.com', cancelado: true }), null)
expectEq('pedido de quem não tem carrinho não faz nada', await pedido({ pedido_id: '5004', email: 'ninguem@loja.com' }), null)
// Carrinho criado DEPOIS da compra não é fechado por ela.
const depois = carrinho({ email: 'depois@loja.com', ha: 0 })
await registrar(depois)
expectEq('compra de antes do carrinho não fecha o carrinho', await pedido({ pedido_id: '5005', email: 'depois@loja.com', criado_em: new Date(Date.now() - 3_600_000).toISOString() }), null)
// Checkout concluído chega antes do pedido.
const conc = carrinho({ email: 'conc@loja.com', ha: 15 })
await registrar(conc)
expectEq('checkout concluído fecha o carrinho', (await registrar({ ...conc, concluido_em: new Date().toISOString() })).situacao, 'concluido')
await pedido({ pedido_id: '5006', numero: '#1202', valor: 99, checkout_token: conc.token })
lr = await linha(conc.shopify_checkout_id)
expectEq('e o pedido que chega depois completa número e valor', { s: lr.status, p: lr.pedido_numero, v: Number(lr.valor_recuperado) }, { s: 'recuperado', p: '#1202', v: 99 })
// Fila aguardando é limpa quando compra.
const fila = carrinho({ telefone: '11999990001', ha: 0 })
await registrar(fila)
const idFila = (await linha(fila.shopify_checkout_id)).id
await dono()
await db.exec(`insert into carrinho_envios (carrinho_id, canal, status, destino, tentar_em, tentativas) values ('${idFila}', 'whatsapp', 'aguardando', '5511999990001', now() + interval '5 minutes', 1)`)
await servidor()
await pedido({ pedido_id: '5007', cart_token: fila.cart_token })
expectEq('quem comprou sai da fila de novas tentativas', (await envios(idFila)).map((e) => `${e.status}:${e.motivo}`), ['pulado:O cliente já comprou'])

// Vencido vira perdido.
const velho = carrinho({ email: 'velho@loja.com', ha: 60 * 24 * 8 })
await registrar(velho)
await reservar()
expectEq('carrinho parado há mais que a validade vira perdido', (await linha(velho.shopify_checkout_id)).status, 'perdido')
await registrar({ ...velho, atualizado_em: new Date().toISOString() })
expectEq('se o cliente volta a mexer, ele reabre', (await linha(velho.shopify_checkout_id)).status, 'aberto')

// -----------------------------------------------------------------------------
// 6. Equipe: envio à mão, conversa, tirar da régua, clique
// -----------------------------------------------------------------------------
await como(beto)
const manual = await um(`select preparar_envio_manual_carrinho($1, 'email') r`, [(await linha(velho.shopify_checkout_id)).id])
expectEq('a equipe reserva um envio à mão', { destino: manual.r.destino, codigo: /^[0-9a-f]{32}$/.test(manual.r.codigo) }, { destino: 'velho@loja.com', codigo: true })
await expectError('dois cliques seguidos não mandam duas vezes', `select preparar_envio_manual_carrinho($1, 'email')`, [(await linha(velho.shopify_checkout_id)).id], 'em andamento')
await expectError('carrinho que virou pedido não recebe lembrete', `select preparar_envio_manual_carrinho($1, 'email')`, [idReal2], 'já virou pedido')
await expectError('e-mail descadastrado é recusado no envio à mão', `select preparar_envio_manual_carrinho($1, 'email')`, [idB1], 'não pode receber')
await expectError('WhatsApp de quem pediu para sair é recusado', `select preparar_envio_manual_carrinho($1, 'whatsapp')`, [idB1], 'pediu para não receber')
await expectError('sem WhatsApp não tem como chamar', `select preparar_envio_manual_carrinho($1, 'whatsapp')`, [(await linha(depois.shopify_checkout_id)).id], 'não deixou WhatsApp')
await expectError('a equipe não conclui envio (só o servidor)', `select concluir_envio_carrinho($1, '{"status":"enviado"}'::jsonb)`, [manual.r.envio_id], 'permission denied')
await servidor()
expectEq('envio à mão que falha não entra na fila de tentativas', await concluir(manual.r.envio_id, { status: 'aguardando', motivo: 'Resend fora do ar' }), 'falhou')

// Conversa no Atendimento.
const zap = carrinho({ telefone: '11988887777', nome: 'Carla Souza', ha: 45, total: 1234.5 })
await registrar(zap)
const idZap = (await linha(zap.shopify_checkout_id)).id
await como(beto)
await expectError('número novo sem a conversa conferida é recusado', `select abrir_conversa_carrinho($1)`, [idZap], 'Não foi possível achar')
const conversa = (await um(`select abrir_conversa_carrinho($1, '5511988887777@s.whatsapp.net') r`, [idZap])).r
const atend = await um(`select status, responsavel_id from atendimentos where id = $1`, [conversa.atendimento_id])
expectEq('abre o atendimento com quem clicou', atend, { status: 'em_atendimento', responsavel_id: beto })
const nota = await um(`select texto from atendimento_eventos where atendimento_id = $1 and tipo = 'nota'`, [conversa.atendimento_id])
expectEq('com a nota do carrinho', /^Deixou um carrinho de R\$ 1234,50 na loja em \d\d\/\d\d às \d\d:\d\d: 2× Cerveja IPA 473ml$/.test(nota.texto), true)
expectEq('clicar de novo reaproveita a conversa e não repete a nota', (await um(`select abrir_conversa_carrinho($1) r`, [idZap])).r.atendimento_id, conversa.atendimento_id)
expectEq('(uma nota só)', (await um(`select count(*)::int n from atendimento_eventos where atendimento_id = $1 and tipo = 'nota'`, [conversa.atendimento_id])).n, 1)
expectEq('o carrinho guarda quem chamou', (await linha(zap.shopify_checkout_id)).conversa_por, beto)

// Tirar da régua e devolver.
expectEq('a equipe tira o carrinho da régua', (await um(`select marcar_carrinho($1, 'ignorar') r`, [idZap])).r, 'ignorado')
expectEq('e devolve', (await um(`select marcar_carrinho($1, 'reabrir') r`, [idZap])).r, 'aberto')
await expectError('carrinho recuperado não é ignorado', `select marcar_carrinho($1, 'ignorar')`, [idReal2], 'já virou pedido')
await expectError('a equipe não escreve direto nos carrinhos', `update carrinhos set status = 'recuperado'`, [], 'permission denied')
await expectError('nem nos envios', `delete from carrinho_envios`, [], 'permission denied')

// Clique no link curto.
await servidor()
const codigo = (await um(`select codigo from carrinho_envios where id = $1`, [envioReal])).codigo
const clique = (await um(`select registrar_clique_carrinho($1) r`, [codigo])).r
expectEq('o link curto devolve o link da Shopify e o cupom da rotina', { link: clique.link === real2.link, cupom: clique.cupom, status: clique.status }, { link: true, cupom: 'VOLTA5', status: 'recuperado' })
await um(`select registrar_clique_carrinho($1, false)`, [codigo])
expectEq('robô (prévia do link) não conta clique', (await um(`select cliques, clicado_em is not null c from carrinho_envios where id = $1`, [envioReal])), { cliques: 1, c: true })
expectEq('código inexistente não devolve nada', (await um(`select registrar_clique_carrinho('00000000000000000000000000000000') r`)).r, null)
expectEq('código malformado também não', (await um(`select registrar_clique_carrinho($1) r`, ["x' or 1=1"])).r, null)

// Aviso para as integrações (n8n).
const quente = carrinho({ email: 'quente@loja.com', ha: 35 })
await registrar(quente)
expectEq('carrinho parado há 30 min avisa as integrações uma vez', (await um(`select avisar_carrinhos_abandonados(30) n`)).n >= 1, true)
expectEq('e não avisa de novo', (await um(`select avisar_carrinhos_abandonados(30) n`)).n, 0)
expectEq('evento carrinho.abandonado com o link', (await um(`select payload->>'link' l from eventos_integracao where tipo = 'carrinho.abandonado' and entidade_id = $1`, [(await linha(quente.shopify_checkout_id)).id])).l, quente.link)

// Resumo.
await como(beto)
const resumo = (await um(`select resumo_carrinhos(30) r`)).r
expectEq('resumo: recuperados e os que vieram depois de lembrete', { r: resumo.recuperados >= 4, com: resumo.recuperados_com_lembrete, valor: Number(resumo.valor_com_lembrete) }, { r: true, com: 1, valor: 82.5 })
expectEq(
  'resumo: para recuperar = abertos parados há 10 min ou mais',
  { n: resumo.abertos, v: Number(resumo.valor_aberto) },
  await um(`select count(*)::int n, coalesce(sum(total), 0)::float v from carrinhos where status = 'aberto' and not (abandonado_em is null and atividade_em > now() - interval '10 minutes')`),
)

// -----------------------------------------------------------------------------
// 8. Revisão crítica: compra direta, represa, duplicidade, novas tentativas e LGPD
// -----------------------------------------------------------------------------
await servidor()
const direto = carrinho({ email: 'direto@loja.com', ha: 2 })
await registrar(direto)
const idDireto = (await linha(direto.shopify_checkout_id)).id
expectEq('quem acabou de entrar no checkout ainda não conta como abandonado', (await linha(direto.shopify_checkout_id)).abandonado_em, null)
expectEq('e aparece como "no checkout agora" no resumo', (await um(`select (resumo_carrinhos(30)->>'no_checkout')::int n`)).n >= 1, true)
await pedido({ pedido_id: '6001', numero: '#1300', valor: 75, cart_token: direto.cart_token, criado_em: new Date().toISOString() })
expectEq('compra no mesmo embalo vira "concluido", não "recuperado"', (await linha(direto.shopify_checkout_id)).status, 'concluido')
expectEq('e não avisa as integrações de recuperação', (await um(`select count(*)::int n from eventos_integracao where tipo = 'carrinho.recuperado' and entidade_id = $1`, [idDireto])).n, 0)
expectEq('nem entra nos números do resumo', (await um(`select count(*)::int n from carrinhos where id = $1 and status in ('recuperado', 'aberto', 'perdido')`, [idDireto])).n, 0)

const antes = carrinho({ email: 'antes@loja.com', ha: 1 })
expectEq('checkout concluído que chega antes do carrinho fica registrado', (await registrar({ ...antes, concluido_em: new Date().toISOString() })).situacao, 'concluido')
expectEq('um aviso atrasado (mais velho) não abre carrinho de quem já comprou', (await registrar({ ...antes, atualizado_em: new Date(Date.now() - 5 * 60_000).toISOString() })).situacao, 'antigo')
expectEq('(continua concluído)', (await linha(antes.shopify_checkout_id)).status, 'concluido')

const gringo = carrinho({ email: 'gringo@loja.com', telefone: '+41 91 234 56 78', ha: 1 })
await registrar(gringo)
expectEq('telefone de outro país não vira celular brasileiro', (await linha(gringo.shopify_checkout_id)).whatsapp, null)
expectEq(
  'telefone com +55, 0055, só DDD+número e fixo valem; texto solto não',
  (await q(`select whatsapp_do_carrinho(t) w from unnest(array['+55 (11) 98888-0000', '0055 11 98888-0000', '11 98888-0000', '(11) 3333-4444', '+1 415 555 2671', 'abc', null]) as t`)).map((r) => r.w),
  ['5511988880000', '5511988880000', '5511988880000', '551133334444', null, null, null],
)

// Represa: editar rotina ligada, rotina mais longa que a validade.
await dono()
await db.exec(`delete from carrinho_envios; update carrinho_rotinas set ligada = false, ligada_em = null;
  update carrinho_config set automacoes_ligadas_em = now() - interval '3 days', modo_teste = false, modo_teste_alterado_em = now() - interval '3 days', silencio_inicio = '00:00', silencio_fim = '00:00'`)
await como(ana)
const rDia = (await um(`insert into carrinho_rotinas (nome, canal, espera_minutos, mensagem, assunto) values ('E-mail 24 h', 'email', 1440, 'Volte para o carrinho.', 'Ainda quer?') returning id`)).id
await db.exec(`select ligar_rotina_carrinho('${rDia}', true)`)
await dono()
await db.exec(`update carrinho_rotinas set ligada_em = now() - interval '3 hours' where id = '${rDia}'`)
await servidor()
const parado = carrinho({ email: 'parado@loja.com', ha: 120 })
await registrar(parado)
expectEq('2 h parado não vence a rotina de 24 h', (await reservar()).filter((r) => r.para === 'parado@loja.com').length, 0)
await como(ana)
await db.exec(`update carrinho_rotinas set espera_minutos = 30 where id = '${rDia}'`)
await servidor()
expectEq('baixar a espera de rotina ligada não manda para quem já estava parado', (await reservar()).filter((r) => r.para === 'parado@loja.com').length, 0)
await como(ana)
await db.exec(`select ligar_rotina_carrinho('${rDia}', false)`)
const longa = (await um(`insert into carrinho_rotinas (nome, canal, espera_minutos, mensagem, assunto) values ('Longa', 'email', 43200, 'Volte para o carrinho.', 'Oi de novo') returning id`)).id
await expectError('rotina com espera maior que a validade não liga (nunca sairia)', `select ligar_rotina_carrinho('${longa}', true)`, [], 'passa da validade')

// Duas rotinas de WhatsApp vencidas juntas: uma por vez (60 min entre elas).
const wa1 = (await um(`insert into carrinho_rotinas (nome, canal, espera_minutos, mensagem) values ('WA 30', 'whatsapp', 30, 'Oi, aqui está: {link}') returning id`)).id
const wa2 = (await um(`insert into carrinho_rotinas (nome, canal, espera_minutos, mensagem) values ('WA 120', 'whatsapp', 120, 'Oi de novo, aqui está: {link}') returning id`)).id
await db.exec(`select ligar_rotina_carrinho('${wa1}', true); select ligar_rotina_carrinho('${wa2}', true);`)
await dono()
await db.exec(`update carrinho_rotinas set ligada_em = now() - interval '1 day' where id in ('${wa1}', '${wa2}')`)
await servidor()
const noite = carrinho({ telefone: '11977776666', ha: 180 })
await registrar(noite)
reservas = await reservar(50)
const daNoite = reservas.filter((r) => r.para === '5511977776666')
expectEq('duas rotinas de WhatsApp vencidas juntas: sai uma só nesta rodada', daNoite.length, 1)
expectEq('fora do modo de teste a reserva não vem marcada como teste', daNoite[0].em_teste, false)
expectEq('quem a equipe já chamou não recebe o automático', (await envios(idZap)).filter((e) => !e.manual).map((e) => e.motivo), ['A equipe já falou com este cliente'])

// Nova tentativa reconferida.
await concluir(daNoite[0].envio_id, { status: 'aguardando', motivo: 'fora do ar', tentar_em_minutos: 1 })
await como(ana)
await db.exec(`select ligar_rotina_carrinho('${daNoite[0].da_rotina}', false)`)
expectEq('desligar a rotina tira da fila o que esperava nova tentativa', (await um(`select status, motivo from carrinho_envios where id = $1`, [daNoite[0].envio_id])), { status: 'pulado', motivo: 'A rotina foi desligada antes do envio' })
await db.exec(`select ligar_rotina_carrinho('${daNoite[0].da_rotina}', true)`)
await dono()
await db.exec(`update carrinho_envios set status = 'aguardando', motivo = 'fora do ar', tentar_em = now() - interval '1 minute' where id = '${daNoite[0].envio_id}';
  update carrinho_config set modo_teste = true`)
await servidor()
await reservar()
expectEq('modo de teste religado: a nova tentativa para cliente real não sai', (await um(`select status, motivo from carrinho_envios where id = $1`, [daNoite[0].envio_id])), { status: 'pulado', motivo: 'O modo de teste foi ligado antes do envio' })
await dono()
await db.exec(`update carrinho_config set modo_teste = false;
  update carrinho_envios set status = 'aguardando', motivo = 'fora do ar', tentar_em = now() - interval '1 minute', criado_em = now() - interval '19 hours' where id = '${daNoite[0].envio_id}'`)
await servidor()
await reservar()
expectEq('nova tentativa com mais de 18 h não sai mais', (await um(`select status, motivo from carrinho_envios where id = $1`, [daNoite[0].envio_id])), { status: 'pulado', motivo: 'Passou da hora: o lembrete não saiu a tempo' })
await dono()
await db.exec(`update carrinhos set whatsapp = '5511977770000' where shopify_checkout_id = '${noite.shopify_checkout_id}';
  update carrinho_envios set status = 'aguardando', motivo = 'fora do ar', tentar_em = now() - interval '1 minute', criado_em = now() where id = '${daNoite[0].envio_id}'`)
await servidor()
await reservar()
expectEq('o cliente trocou o número: a nova tentativa não vai para o número antigo', (await um(`select status, motivo from carrinho_envios where id = $1`, [daNoite[0].envio_id])), { status: 'pulado', motivo: 'O contato do carrinho mudou antes do envio' })
expectEq('a confirmação que chega depois de "interrompido" vale (a mensagem saiu)', await (async () => {
  await dono()
  const id = (await um(`insert into carrinho_envios (carrinho_id, canal, status, incerto, motivo, destino, tentativas) values ($1, 'email', 'falhou', true, 'O envio foi interrompido no meio. Confira com o cliente antes de tentar de novo.', 'x@y.co', 1) returning id`, [idFila])).id
  await servidor()
  return concluir(id, { status: 'enviado' })
})(), 'enviado')

// Dois carrinhos abertos do mesmo cliente nunca: reabrir é recusado.
const xA = carrinho({ telefone: '11966665555', ha: 20 })
await registrar(xA)
await como(beto)
await um(`select marcar_carrinho($1, 'ignorar')`, [(await linha(xA.shopify_checkout_id)).id])
await servidor()
await registrar(carrinho({ telefone: '11966665555', ha: 5 }))
await como(beto)
await expectError('reabrir com outro carrinho do mesmo cliente em aberto é recusado', `select marcar_carrinho($1, 'reabrir')`, [(await linha(xA.shopify_checkout_id)).id], 'outro carrinho em aberto')

// LGPD: carrinho sem cadastro também é anonimizado (pelo e-mail/número), e não volta a ser preenchido.
await servidor()
const titular = carrinho({ email: 'titular@gmail.com', telefone: '11944443311', ha: 20 })
await registrar(titular)
await um(`select avisar_carrinhos_abandonados(10)`)
const idTitular = (await linha(titular.shopify_checkout_id)).id
expectEq('(carrinho do titular sem cliente no CRM e com aviso às integrações)', [(await linha(titular.shopify_checkout_id)).cliente_id, (await um(`select count(*)::int n from eventos_integracao where entidade_id = $1`, [idTitular])).n], [null, 1])
await dono()
const tit = (await um(`insert into clientes (nome, email, whatsapp) values ('Titular', 'titular@gmail.com', '5511944443311') returning id`)).id
await db.exec(`update clientes set anonimizado_em = now(), nome = 'Cliente anonimizado', email = null, whatsapp = null where id = '${tit}'`)
let lt = await linha(titular.shopify_checkout_id)
expectEq('anonimizar acha o carrinho pelo e-mail e número e apaga o contato', { e: lt.email, w: lt.whatsapp, n: lt.nome_cliente, l: lt.link_recuperacao, a: lt.anonimizado_em !== null, s: lt.status }, { e: null, w: null, n: 'Cliente anonimizado', l: null, a: true, s: 'ignorado' })
expectEq('e as cópias na fila das integrações', (await um(`select count(*)::int n from eventos_integracao where entidade_id = $1`, [idTitular])).n, 0)
await servidor()
expectEq('um novo aviso da Shopify não volta a preencher o carrinho anonimizado', (await registrar({ ...titular, atualizado_em: new Date(Date.now() + 5000).toISOString() })).situacao, 'anonimizado')
lt = await linha(titular.shopify_checkout_id)
expectEq('(continua sem contato)', [lt.email, lt.whatsapp], [null, null])

// -----------------------------------------------------------------------------
// 9. Segunda revisão: avisos fora de ordem, falha incerta e validade
// -----------------------------------------------------------------------------
await dono()
await db.exec(`delete from carrinho_envios; update carrinho_rotinas set ligada = false, ligada_em = null;
  update carrinho_config set modo_teste = false, modo_teste_alterado_em = now() - interval '3 days', automacoes_ligadas = true, automacoes_ligadas_em = now() - interval '3 days'`)
await como(ana)
const waSo = (await um(`insert into carrinho_rotinas (nome, canal, espera_minutos, mensagem) values ('WA único', 'whatsapp', 30, 'Oi, aqui está: {link}') returning id`)).id
await db.exec(`select ligar_rotina_carrinho('${waSo}', true)`)
await dono()
await db.exec(`update carrinho_rotinas set ligada_em = now() - interval '1 day' where id = '${waSo}'`)

// a) Abandonou A, recebeu lembrete; comprou por um checkout B cujo primeiro aviso já chega concluído.
await servidor()
const cA = carrinho({ telefone: '11933332222', ha: 45 })
await registrar(cA)
reservas = (await reservar()).filter((r) => r.para === '5511933332222')
expectEq('(A recebeu o lembrete de WhatsApp)', reservas.length, 1)
await concluir(reservas[0].envio_id, { status: 'enviado', mensagem: 'Oi', wa_id: 'WA-A' })
const cB = carrinho({ telefone: '11933332222', ha: 2 })
expectEq('o checkout B chega já concluído', (await registrar({ ...cB, concluido_em: new Date().toISOString() })).situacao, 'concluido')
let lB = await linha(cB.shopify_checkout_id)
expectEq('a compra por B conta como recuperação com lembrete (o lembrete foi de A)', { s: lB.status, canal: lB.recuperado_canal, lembrete: lB.recuperado_envio_id !== null }, { s: 'recuperado', canal: 'whatsapp', lembrete: true })
expectEq('e A sai da régua apontando para B', [(await linha(cA.shopify_checkout_id)).status, (await linha(cA.shopify_checkout_id)).substituido_por === lB.id], ['substituido', true])
await pedido({ pedido_id: '7001', numero: '#1400', valor: 99, cart_token: cB.cart_token, criado_em: new Date().toISOString() })
lB = await linha(cB.shopify_checkout_id)
expectEq('o pedido que chega depois completa B, sem contar duas vezes', { s: lB.status, p: lB.pedido_numero, eventos: (await um(`select count(*)::int n from eventos_integracao where tipo = 'carrinho.recuperado' and entidade_id = $1`, [lB.id])).n }, { s: 'recuperado', p: '#1400', eventos: 1 })

// b) O pedido chega ANTES do carrinho: o carrinho nasce fechado e não recebe lembrete.
const cC = carrinho({ email: 'pagou@loja.com', telefone: '11922221111', ha: 40 })
expectEq('pedido sem carrinho conhecido fica guardado', await pedido({ pedido_id: '7002', numero: '#1401', valor: 120, cart_token: cC.cart_token, email: 'pagou@loja.com', criado_em: new Date(Date.now() - 60_000).toISOString() }), null)
expectEq('(guardado para quando o carrinho chegar)', (await um(`select count(*)::int n from carrinho_pedidos where pedido_shopify_id = '7002' and carrinho_id is null`)).n, 1)
const rC = await registrar(cC)
expectEq('o carrinho que chega depois do pedido não fica em aberto', [rC.ja_comprou, (await linha(cC.shopify_checkout_id)).status], [true, 'recuperado'])
expectEq('o pedido guardado fica creditado a ele', (await um(`select carrinho_id = $1 ok from carrinho_pedidos where pedido_shopify_id = '7002'`, [(await linha(cC.shopify_checkout_id)).id])).ok, true)
expectEq('e nenhum lembrete sai para quem já pagou', (await reservar()).filter((r) => r.para === '5511922221111' || r.para === 'pagou@loja.com').length, 0)
const cD = carrinho({ email: 'pagou@loja.com', ha: 30 })
cD.criado_em = new Date(Date.now() - 50 * 60_000).toISOString()
await registrar(cD)
expectEq('outro checkout antigo do mesmo cliente, com a compra já creditada, sai quieto (sem contar de novo)', (await linha(cD.shopify_checkout_id)).status, 'concluido')
const cE = carrinho({ email: 'pagou@loja.com', ha: 0 })
await registrar(cE)
expectEq('um checkout NOVO dele, começado depois da compra, é um carrinho novo de verdade', (await linha(cE.shopify_checkout_id)).status, 'aberto')

// c) Falha incerta (pode ter chegado) conta nas travas.
await dono()
await db.exec(`delete from carrinho_envios`)
await servidor()
const cF = carrinho({ telefone: '11911110000', ha: 50 })
await registrar(cF)
reservas = (await reservar()).filter((r) => r.para === '5511911110000')
await concluir(reservas[0].envio_id, { status: 'falhou', incerto: true, motivo: 'O WhatsApp não confirmou o envio.' })
expectEq('falha incerta fica marcada', (await um(`select status, incerto from carrinho_envios where id = $1`, [reservas[0].envio_id])), { status: 'falhou', incerto: true })
const cG = carrinho({ telefone: '11911110000', ha: 40 })
await registrar(cG)
await reservar()
expectEq('o mesmo lembrete não sai de novo por outro carrinho depois de uma falha incerta', (await envios((await linha(cG.shopify_checkout_id)).id)).map((e) => e.motivo), ['Já recebeu este lembrete em outro carrinho'])
expectEq('a confirmação que chega depois da falha incerta vale', await concluir(reservas[0].envio_id, { status: 'enviado' }), 'enviado')

// e) Um pedido credita um carrinho só (histórico: vários checkouts do mesmo cliente antes da compra).
await dono()
const freguesa = (await um(`insert into clientes (nome, email) values ('Freguesa', 'freguesa@loja.com') returning id`)).id
await db.exec(`insert into shopify_compras (id, numero, cliente_id, comprado_em, atualizado_em, status_financeiro, valor) values ('8801', '#1500', '${freguesa}', now() - interval '1 day', now(), 'paid', 210)`)
await servidor()
const h1 = carrinho({ email: 'freguesa@loja.com', ha: 60 * 24 * 4, origem: 'leitura' })
const h2 = carrinho({ email: 'freguesa@loja.com', ha: 60 * 24 * 3, origem: 'leitura' })
const h3 = carrinho({ email: 'freguesa@loja.com', ha: 60 * 24 * 2, origem: 'leitura' })
for (const h of [h1, h2, h3]) await registrar(h)
const historico = await q(`select status, pedido_numero from carrinhos where shopify_checkout_id = any($1) order by atividade_em`, [[h1, h2, h3].map((h) => h.shopify_checkout_id)])
expectEq('três checkouts antes da mesma compra: só um fica com o pedido', historico.filter((h) => h.status === 'recuperado').length, 1)
expectEq('(os outros saem como substituídos, sem pedido)', historico.filter((h) => h.status === 'substituido' && h.pedido_numero === null).length, 2)
expectEq('o pedido conta uma vez no resumo', (await um(`select count(*)::int n from carrinhos where pedido_numero = '#1500' and status = 'recuperado'`)).n, 1)

// f) O aviso em tempo real da API atual não traz o id: entra pelo cart_token e vira o mesmo
//    carrinho que a conferência traz com o id de verdade (sem duplicar).
await servidor()
const pelaConferencia = carrinho({ email: 'aovivo@loja.com', ha: 3 })
const aviso = { ...pelaConferencia, shopify_checkout_id: `ct:${pelaConferencia.cart_token}`, link: null, origem: 'webhook' }
expectEq('aviso sem id cria o carrinho com a chave provisória', (await registrar(aviso)).situacao, 'novo')
expectEq('(gravado pela chave do cart_token)', (await um(`select count(*)::int n from carrinhos where shopify_checkout_id = $1`, [aviso.shopify_checkout_id])).n, 1)
expectEq('a conferência traz o mesmo checkout com o id: atualiza o mesmo carrinho', (await registrar({ ...pelaConferencia, origem: 'leitura', atualizado_em: new Date(Date.now() + 1000).toISOString() })).situacao, 'atualizado')
const umSo = await q(`select shopify_checkout_id, link_recuperacao is not null tem_link from carrinhos where shopify_cart_token = $1`, [pelaConferencia.cart_token])
expectEq('um carrinho só, com o id de verdade e o link da conferência', umSo, [{ shopify_checkout_id: pelaConferencia.shopify_checkout_id, tem_link: true }])
expectEq('um aviso novo sem id acha o carrinho pelo cart_token', (await registrar({ ...aviso, total: 99, atualizado_em: new Date(Date.now() + 2000).toISOString() })).situacao, 'atualizado')
expectEq('(continua um só, com o valor novo)', await q(`select shopify_checkout_id, total::float t from carrinhos where shopify_cart_token = $1`, [pelaConferencia.cart_token]), [{ shopify_checkout_id: pelaConferencia.shopify_checkout_id, t: 99 }])
expectEq('o pedido acha o carrinho do aviso pelo token do checkout', await pedido({ pedido_id: '8901', numero: '#1600', valor: 99, checkout_token: aviso.token, criado_em: new Date(Date.now() + 3000).toISOString() }), (await linha(pelaConferencia.shopify_checkout_id)).id)

// d) Validade × espera: reduzir a validade com rotina ligada mais longa é recusado.
await como(ana)
const r6d = (await um(`insert into carrinho_rotinas (nome, canal, espera_minutos, mensagem, assunto) values ('E-mail 6 dias', 'email', 8640, 'Volte para o carrinho.', 'Ainda quer?') returning id`)).id
await db.exec(`select ligar_rotina_carrinho('${r6d}', true)`)
await expectError('reduzir a validade abaixo da espera de uma rotina ligada é recusado', `update carrinho_config set validade_dias = 5`, [], 'diminua a espera')
await db.exec(`select ligar_rotina_carrinho('${r6d}', false)`)
await db.exec(`update carrinho_config set validade_dias = 5`)
expectEq('com a rotina desligada, a validade muda', (await um(`select validade_dias v from carrinho_config`)).v, 5)
await expectError('e ela não liga mais (passaria da validade)', `select ligar_rotina_carrinho('${r6d}', true)`, [], 'passa da validade')
await dono()
await db.exec(`update carrinho_config set validade_dias = 7`)

// -----------------------------------------------------------------------------
// 10. Visão de 90 dias: histórico lido depois e carrinho vencido que recebeu lembrete
// -----------------------------------------------------------------------------
const DIA = 60 * 24
const haDias = (d, min = 0) => new Date(Date.now() - (d * DIA + min) * 60_000).toISOString()
const lembrar = (carrinhoId, destino, canal = 'email') =>
  db.query(`insert into carrinho_envios (carrinho_id, canal, status, destino, enviado_em, reservado_em, manual) values ($1, $2, 'enviado', $3, now() - interval '1 hour', now() - interval '1 hour', true)`, [carrinhoId, canal, destino])
const recuperadosNaFila = async (id) => (await um(`select count(*)::int n from eventos_integracao where tipo = 'carrinho.recuperado' and entidade_id = $1`, [id])).n

// a) Carrinho de 9 dias (vencido) que recebeu lembrete hoje; o cliente compra por outro caminho.
await servidor()
const v1 = carrinho({ email: 'lembrado@exemplo.com', ha: 9 * DIA, origem: 'leitura' })
await registrar(v1)
await db.exec(`select atualizar_situacao_carrinhos()`)
expectEq('(o carrinho de 9 dias venceu)', (await linha(v1.shopify_checkout_id)).status, 'perdido')
await dono()
await lembrar((await linha(v1.shopify_checkout_id)).id, 'lembrado@exemplo.com')
await servidor()
const idV1 = (await linha(v1.shopify_checkout_id)).id
expectEq('compra do cliente lembrado credita o carrinho vencido', await pedido({ pedido_id: '9101', numero: '#1501', valor: 80, email: 'lembrado@exemplo.com', criado_em: new Date().toISOString() }), idV1)
const lv1 = await linha(v1.shopify_checkout_id)
expectEq('e conta como recuperação depois do lembrete', { s: lv1.status, canal: lv1.recuperado_canal, lembrete: lv1.recuperado_envio_id !== null }, { s: 'recuperado', canal: 'email', lembrete: true })

// b) Mesmo caso, mas a compra sai por um checkout novo (que também virou carrinho).
const v2 = carrinho({ email: 'lembrado2@exemplo.com', ha: 10 * DIA, origem: 'leitura' })
await registrar(v2)
await db.exec(`select atualizar_situacao_carrinhos()`)
await dono()
await lembrar((await linha(v2.shopify_checkout_id)).id, 'lembrado2@exemplo.com')
await servidor()
const n2 = carrinho({ email: 'lembrado2@exemplo.com', ha: 1 })
await registrar(n2)
await pedido({ pedido_id: '9102', numero: '#1502', valor: 95, cart_token: n2.cart_token, email: 'lembrado2@exemplo.com', criado_em: new Date().toISOString() })
const ln2 = await linha(n2.shopify_checkout_id)
expectEq('compra por um checkout novo conta como resposta ao lembrete do carrinho vencido', { s: ln2.status, lembrete: ln2.recuperado_envio_id !== null }, { s: 'recuperado', lembrete: true })
expectEq('e o carrinho lembrado aponta para o que virou pedido', [(await linha(v2.shopify_checkout_id)).status, (await linha(v2.shopify_checkout_id)).substituido_por === ln2.id], ['substituido', true])

// c) Sem lembrete, o carrinho vencido continua de fora (a compra de hoje não "recupera" um carrinho de semanas).
const v3 = carrinho({ email: 'esquecido@exemplo.com', ha: 12 * DIA, origem: 'leitura' })
await registrar(v3)
await db.exec(`select atualizar_situacao_carrinhos()`)
expectEq('vencido sem lembrete não é creditado', await pedido({ pedido_id: '9103', numero: '#1503', valor: 60, email: 'esquecido@exemplo.com', criado_em: new Date().toISOString() }), null)
expectEq('(continua perdido)', (await linha(v3.shopify_checkout_id)).status, 'perdido')

// d) Histórico: pedido de 60 dias atrás, lido antes do carrinho dele (a leitura começa pelos pedidos).
const hist1 = carrinho({ email: 'historico@exemplo.com', ha: 60 * DIA + 40, origem: 'leitura' })
expectEq('pedido antigo sem carrinho fica guardado', await pedido({ pedido_id: '9104', numero: '#1504', valor: 150, cart_token: hist1.cart_token, email: 'historico@exemplo.com', criado_em: haDias(60) }), null)
await registrar(hist1)
const lHist1 = await linha(hist1.shopify_checkout_id)
expectEq('o carrinho antigo lido depois nasce recuperado, com o pedido', { s: lHist1.status, p: lHist1.pedido_numero }, { s: 'recuperado', p: '#1504' })
expectEq('sem avisar as integrações de uma compra de 2 meses atrás', await recuperadosNaFila(lHist1.id), 0)

// e) Pedidos guardados: ficam 100 dias.
await pedido({ pedido_id: '9105', numero: '#1505', valor: 10, email: 'velho@exemplo.com', criado_em: haDias(80) })
await pedido({ pedido_id: '9106', numero: '#1506', valor: 10, email: 'velho@exemplo.com', criado_em: haDias(120) })
await db.exec(`select atualizar_situacao_carrinhos()`)
expectEq('pedido de 80 dias continua guardado; o de 120 sai', (await q(`select pedido_shopify_id from carrinho_pedidos where pedido_shopify_id in ('9105', '9106') order by 1`)).map((r) => r.pedido_shopify_id), ['9105'])

// f) O resumo de 90 dias enxerga o histórico; o de 30, não.
await dono()
const r90 = await um(`select resumo_carrinhos(90) r`)
const r30 = await um(`select resumo_carrinhos(30) r`)
expectEq('resumo de 90 dias conta o carrinho de 60 dias que voltou', Number(r90.r.recuperados) - Number(r30.r.recuperados) >= 1, true)

// -----------------------------------------------------------------------------
// 7. LGPD e permissões
// -----------------------------------------------------------------------------
await dono()
// O e-mail guardado como saiu (aba E-mails) tem o nome e o link de descadastro do cliente.
const idC5 = (await linha(c5.shopify_checkout_id)).id
await db.query(`insert into carrinho_envios (carrinho_id, canal, status, destino, enviado_em, reservado_em, manual, html) values ($1, 'email', 'enviado', 'joao@exemplo.com', now(), now(), true, '<p>Oi, João!</p>')`, [idC5])
await db.exec(`update clientes set anonimizado_em = now(), nome = 'Cliente anonimizado', email = null, whatsapp = null where id = '${cliente}'`)
expectEq('cliente anonimizado: o e-mail guardado do carrinho é apagado (vazio: a rodada não busca de novo no Resend)', (await um(`select html from carrinho_envios where carrinho_id = $1 and canal = 'email'`, [idC5])).html, '')
const anon5 = await linha(c5.shopify_checkout_id)
expectEq(
  'cliente anonimizado: o carrinho perde nome, e-mail, número e link e sai da régua',
  { n: anon5.nome_cliente, e: anon5.email, w: anon5.whatsapp, l: anon5.link_recuperacao, s: anon5.status },
  { n: 'Cliente anonimizado', e: null, w: null, l: null, s: 'ignorado' },
)

await anonimo()
await expectError('visitante não lê carrinhos', `select count(*) from carrinhos`, [], 'permission denied')
await expectError('nem envios', `select count(*) from carrinho_envios`, [], 'permission denied')
await expectError('nem registra carrinho', `select registrar_carrinho('{"shopify_checkout_id":"1","email":"a@b.co"}'::jsonb)`, [], 'permission denied')
await expectError('nem conta clique direto no banco', `select registrar_clique_carrinho('00000000000000000000000000000000')`, [], 'permission denied')
await expectError('nem vê o resumo', `select resumo_carrinhos(30)`, [], 'permission denied')
await como(beto)
await expectError('a equipe não registra carrinho (só o servidor)', `select registrar_carrinho('{"shopify_checkout_id":"1","email":"a@b.co"}'::jsonb)`, [], 'permission denied')
await expectError('nem reserva envios', `select * from reservar_envios_carrinho(5)`, [], 'permission denied')
expectEq('mas lê os carrinhos', (await um(`select count(*)::int n from carrinhos`)).n > 5, true)
await dono()

console.log(falhas ? `\n${falhas} verificação(ões) falharam` : '\nTudo certo')
process.exit(falhas ? 1 : 0)
