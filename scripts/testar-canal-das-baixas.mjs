// =============================================================================
// Teste do CANAL DAS BAIXAS dos lotes (banco), SEM Docker e sem tocar em produção:
// aplica todas as migrations + seed num Postgres embutido (PGlite), como o db:test, e
// confere o cruzamento baixa × pedido da Olist: pedido simples, kit, ordem dos pedidos,
// pré-venda do Grupo VIP, baixa sem pedido, pedido cancelado, espera pelos itens e permissões.
//   node scripts/testar-canal-das-baixas.mjs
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

const ana = (await um(`insert into auth.users (email, raw_user_meta_data) values ('ana@prometheus.beer', '{"nome":"Ana Ribeiro"}') returning id`)).id
await db.exec(`update perfis set ativo = true where id = '${ana}';`)
const como = (id) => db.exec(`reset role; set role authenticated; select set_config('request.jwt.claim.sub', '${id}', false);`)
const servidor = () => db.exec(`reset role; set role service_role; select set_config('request.jwt.claim.sub', '', false);`)
const dono = () => db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false);`)
const anonimo = () => db.exec(`reset role; set role anon; select set_config('request.jwt.claim.sub', '', false);`)

const HOJE = `(now() at time zone 'America/Sao_Paulo')::date`
let proximoPedido = 5000
/** Pedido da Olist (como a listagem grava), ainda sem itens lidos. O número do pedido é id − 3000. */
const pedido = async ({ canal = 'mercado_livre', ecommerce = 'Mercado Livre', situacao = 1 } = {}) => {
  const id = ++proximoPedido
  await q(`insert into pedidos_erp (id, numero, canal, ecommerce, situacao, data_pedido, valor) values ($1, $2, $3, $4, $5, ${HOJE}, 50)`, [id, id - 3000, canal, ecommerce, situacao])
  return id
}
const itens = (pedidoId, lista, numeroNoCanal = null) =>
  um(`select gravar_itens_do_pedido_erp($1, $2, $3::jsonb) r`, [pedidoId, numeroNoCanal, JSON.stringify(lista)]).then((l) => l.r)
/** Cerveja no controle, lida há 1 h com este estoque. */
const cerveja = async (sku, olistId, estoque) =>
  (
    await um(
      `insert into lotes_cervejas (sku, olist_id, nome, estoque_olist, estoque_lido_em, estoque_origem) values ($1, $2, $3, $4, now() - interval '1 hour', 'cadastro') returning id`,
      [sku, olistId, `Cerveja ${sku}`, estoque],
    )
  ).id
/** Leitura nova da Olist (rotina): o gatilho registra a baixa no histórico. */
const ler = (id, estoque) => q(`update lotes_cervejas set estoque_olist = $2, estoque_lido_em = now(), estoque_origem = 'rotina' where id = $1`, [id, estoque])
// + 1 s: o relógio do Postgres embutido tem resolução de milissegundo e a baixa acabou de ser registrada.
const conferir = async (ate = `now() + interval '1 second'`) => (await um(`select conferir_vendas_das_baixas_dos_lotes(${ate}) n`)).n
const pendentes = async () => (await um(`select quantas from baixas_dos_lotes_a_conferir()`)).quantas
const baixa = (olistId) =>
  um(
    `select quantidade q, detalhes->'vendas' vendas, (detalhes->>'vendas_sem_pedido')::numeric::int sem, detalhes ? 'vendas_conferidas_em' conferida
     from lote_movimentos where olist_id = $1 and tipo = 'leitura_olist' and quantidade < 0 order by id desc limit 1`,
    [olistId],
  )
const resumo = (b) =>
  (b.vendas ?? []).map((v) => `${v.canal}:${v.numero ?? v.caixa}:${Number(v.quantidade)}${v.kit_sku ? `:kit ${v.kit_sku}` : ''}${v.cancelado ? ':cancelado' : ''}`)

// -----------------------------------------------------------------------------
// 1. Venda simples: a baixa acha o pedido e o canal
// -----------------------------------------------------------------------------
await servidor()
const chouffe = await cerveja('722', 8201, 2)
expectEq('sem baixa no histórico, a rotina não tem o que conferir', await pendentes(), 0)
await ler(chouffe, 0)
expectEq('a baixa nova fica esperando a conferência', await pendentes(), 1)
expectEq(
  'e pede os pedidos desde o dia da leitura anterior, com o relógio do banco',
  await um(`select desde = ${HOJE} or desde = ${HOJE} - 1 dia, agora between now() - interval '5 seconds' and now() + interval '5 seconds' relogio from baixas_dos_lotes_a_conferir()`),
  { dia: true, relogio: true },
)

const p1 = await pedido()
expectEq('com pedido do dia ainda sem itens lidos, a conferência espera', await conferir(), 0)
expectEq('itens do pedido gravados', await itens(p1, [{ olist_produto_id: 8201, sku: '722', quantidade: 2 }], '2000000000000001'), true)
expectEq('gravar de novo não duplica (pedido já lido)', await itens(p1, [{ olist_produto_id: 8201, sku: '722', quantidade: 2 }]), false)
expectEq('uma linha de item só', (await um(`select count(*)::int n from pedidos_erp_itens where pedido_id = $1`, [p1])).n, 1)
expectEq('baixa registrada depois do instante informado fica para a próxima rodada', await conferir(`now() - interval '1 minute'`), 0)
expectEq('conferência feita', await conferir(), 1)
let b = await baixa(8201)
expectEq('a baixa de 2 un. foi vendida no Mercado Livre, pedido 2001', { vendas: resumo(b), sem: b.sem, conferida: b.conferida }, { vendas: ['mercado_livre:2001:2'], sem: 0, conferida: true })
expectEq(
  'guarda o número do pedido no canal e o nome do e-commerce',
  { n: b.vendas[0].numero_ecommerce, e: b.vendas[0].ecommerce, id: b.vendas[0].pedido_id },
  { n: '2000000000000001', e: 'Mercado Livre', id: p1 },
)
expectEq('o item fica ligado à baixa (não explica outra)', (await um(`select count(*)::int n from pedidos_erp_itens where pedido_id = $1 and movimento_id is not null`, [p1])).n, 1)
expectEq('nada mais a conferir', { pendentes: await pendentes(), conferidas: await conferir() }, { pendentes: 0, conferidas: 0 })

// -----------------------------------------------------------------------------
// 2. Kit: a baixa de cada cerveja de dentro acha o pedido do kit
// -----------------------------------------------------------------------------
const apa = await cerveja('841', 8301, 4)
const hazy = await cerveja('842', 8302, 2)
const p2 = await pedido()
await itens(p2, [
  { olist_produto_id: 8399, sku: '846', quantidade: 2 },
  { olist_produto_id: 8301, sku: '841', quantidade: 2, kit_olist_id: 8399, kit_sku: '846', kit_nome: 'Kit 2 Cervejas' },
  { olist_produto_id: 8302, sku: '842', quantidade: 2, kit_olist_id: 8399, kit_sku: '846', kit_nome: 'Kit 2 Cervejas' },
])
await ler(apa, 2)
await ler(hazy, 0)
expectEq('duas baixas conferidas', await conferir(), 2)
expectEq('cerveja 841 saiu dentro do kit 846', resumo(await baixa(8301)), ['mercado_livre:2002:2:kit 846'])
expectEq('cerveja 842 também', resumo(await baixa(8302)), ['mercado_livre:2002:2:kit 846'])
expectEq('a linha do próprio kit segue livre (o kit não está no controle)', (await um(`select count(*)::int n from pedidos_erp_itens where pedido_id = $1 and movimento_id is null`, [p2])).n, 1)

// -----------------------------------------------------------------------------
// 3. Dois pedidos, duas baixas: cada pedido explica uma baixa, na ordem
// -----------------------------------------------------------------------------
const stout = await cerveja('95', 8401, 18)
const p3 = await pedido({ canal: 'shopify', ecommerce: 'Shopify' })
await itens(p3, [{ olist_produto_id: 8401, sku: '95', quantidade: 3 }])
await ler(stout, 15)
expectEq('primeira baixa conferida', await conferir(), 1)
expectEq('3 un. na Shopify', resumo(await baixa(8401)), ['shopify:2003:3'])
const p4 = await pedido({ canal: 'shopee', ecommerce: 'Shopee' })
const p5 = await pedido()
await itens(p4, [{ olist_produto_id: 8401, sku: '95', quantidade: 1 }])
await itens(p5, [{ olist_produto_id: 8401, sku: '95', quantidade: 2 }])
await ler(stout, 12)
await conferir()
b = await baixa(8401)
expectEq('segunda baixa (3 un.) soma os dois pedidos novos, sem repetir o da Shopify', { vendas: resumo(b), sem: b.sem }, { vendas: ['shopee:2004:1', 'mercado_livre:2005:2'], sem: 0 })

// -----------------------------------------------------------------------------
// 4. Baixa sem pedido, pedido maior que a baixa e pedido cancelado depois
// -----------------------------------------------------------------------------
const lager = await cerveja('765', 8501, 10)
await ler(lager, 9)
await conferir()
b = await baixa(8501)
expectEq('baixa sem pedido fica marcada (ajuste ou lançamento manual na Olist)', { vendas: resumo(b), sem: b.sem, conferida: b.conferida }, { vendas: [], sem: 1, conferida: true })

const p6 = await pedido()
await itens(p6, [{ olist_produto_id: 8501, sku: '765', quantidade: 5 }])
await ler(lager, 7)
await conferir()
b = await baixa(8501)
expectEq('pedido maior que a baixa não explica a baixa', { vendas: resumo(b), sem: b.sem }, { vendas: [], sem: 2 })
await ler(lager, 2)
await conferir()
b = await baixa(8501)
expectEq('o pedido de 5 un. explica a baixa de 5 un. seguinte', { vendas: resumo(b), sem: b.sem }, { vendas: ['mercado_livre:2006:5'], sem: 0 })

const p8 = await pedido()
await itens(p8, [{ olist_produto_id: 8501, sku: '765', quantidade: 1 }])
await ler(lager, 0)
await conferir()
b = await baixa(8501)
expectEq('baixa maior que os pedidos: mostra o pedido e o que ficou sem pedido', { vendas: resumo(b), sem: b.sem }, { vendas: ['mercado_livre:2007:1'], sem: 1 })

// Pedido cancelado: a Olist baixou o estoque quando ele nasceu. Explica a baixa se nenhum pedido
// válido explicar, e sai marcado.
const porter = await cerveja('440', 8551, 6)
const p7 = await pedido({ situacao: 2 })
await itens(p7, [{ olist_produto_id: 8551, sku: '440', quantidade: 1 }])
await ler(porter, 5)
await conferir()
b = await baixa(8551)
expectEq('baixa de pedido que foi cancelado depois aparece marcada', { vendas: resumo(b), sem: b.sem }, { vendas: ['mercado_livre:2008:1:cancelado'], sem: 0 })
const p10 = await pedido({ situacao: 2 })
const p11 = await pedido({ canal: 'shopee', ecommerce: 'Shopee' })
await itens(p10, [{ olist_produto_id: 8551, sku: '440', quantidade: 1 }])
await itens(p11, [{ olist_produto_id: 8551, sku: '440', quantidade: 1 }])
await ler(porter, 4)
await conferir()
b = await baixa(8551)
expectEq('entre um pedido válido e um cancelado, a baixa é do válido', { vendas: resumo(b), sem: b.sem }, { vendas: ['shopee:2010:1'], sem: 0 })

// -----------------------------------------------------------------------------
// 5. Pré-venda do Grupo VIP: a baixa que o próprio CRM lançou na Olist
// -----------------------------------------------------------------------------
const ipa = await cerveja('IPA-VIP', 8601, 12)
await dono()
await q(
  `insert into movimentos_estoque_olist (olist_produto_id, pedido_numero, tipo, quantidade, motivo, status, enviado_em) values
     (8601, 10013, 'S', 2, 'venda', 'enviado', now() - interval '30 minutes'),
     (8601, 10013, 'S', 1, 'venda', 'enviado', now() - interval '20 minutes'),
     (8601, 10020, 'S', 4, 'venda', 'enviado', now() - interval '5 hours'),
     (8601, 10021, 'S', 6, 'venda', 'cancelado', null)`,
)
await servidor()
const p12 = await pedido()
await itens(p12, [{ olist_produto_id: 8601, sku: 'IPA-VIP', quantidade: 1 }])
await ler(ipa, 8)
await conferir()
b = await baixa(8601)
expectEq(
  '3 un. na Caixa VIP #10013 (lançadas entre as duas leituras) + 1 un. no Mercado Livre',
  { vendas: resumo(b), sem: b.sem },
  { vendas: ['grupo_vip:10013:3', 'mercado_livre:2011:1'], sem: 0 },
)

// -----------------------------------------------------------------------------
// 6. O que não é baixa de venda fica de fora
// -----------------------------------------------------------------------------
const entrada = await cerveja('ENT', 8701, 5)
await ler(entrada, 29)
expectEq('entrada de mercadoria não entra na conferência', await pendentes(), 0)
await dono()
await q(`update lotes_cervejas set estoque_olist = 20 where id = $1`, [entrada])
await servidor()
expectEq('mudança feita direto no banco (fora do CRM) também não', { pendentes: await pendentes(), conferidas: await conferir() }, { pendentes: 0, conferidas: 0 })

const antiga = await cerveja('ANT', 8801, 6)
await ler(antiga, 5)
await dono()
await q(`update lote_movimentos set criado_em = now() - interval '40 days' where olist_id = 8801 and tipo = 'leitura_olist'`)
await servidor()
expectEq('baixa com mais de 30 dias não é mais conferida', { pendentes: await pendentes(), conferidas: await conferir() }, { pendentes: 0, conferidas: 0 })

// -----------------------------------------------------------------------------
// 7. Permissões: a equipe só lê; só o servidor grava e confere
// -----------------------------------------------------------------------------
await como(ana)
expectEq('a equipe lê os itens dos pedidos', (await um(`select count(*)::int n from pedidos_erp_itens`)).n > 0, true)
await expectError('a equipe não grava itens de pedido', `select gravar_itens_do_pedido_erp(5001, null, '[]'::jsonb)`, [], 'permission denied')
await expectError('a equipe não roda a conferência', `select conferir_vendas_das_baixas_dos_lotes(now())`, [], 'permission denied')
await expectError('nem escreve na tabela de itens', `update pedidos_erp_itens set movimento_id = null`, [], 'permission denied')
await anonimo()
await expectError('visitante não lê os itens', `select count(*) from pedidos_erp_itens`, [], 'permission denied')
await expectError('visitante não consulta as pendências', `select * from baixas_dos_lotes_a_conferir()`, [], 'permission denied')
await dono()

console.log(falhas ? `\n${falhas} verificação(ões) falharam` : '\nTudo certo')
process.exit(falhas ? 1 : 0)
