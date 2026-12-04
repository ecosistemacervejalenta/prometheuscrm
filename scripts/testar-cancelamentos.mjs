// =============================================================================
// Teste dos CANCELAMENTOS dos lotes (banco), SEM Docker e sem tocar em produção: aplica
// todas as migrations + seed num Postgres embutido (PGlite), como o db:test, e confere: o caso
// nasce quando o pedido da Olist passa a cancelado; nada volta ao estoque sem aprovação; "em
// trânsito", "não volta" e "devolver" (lote de onde saiu, histórico com autor); falhas da Olist;
// pedido que volta a valer; avisos no grupo uma vez só; permissões.
//   node scripts/testar-cancelamentos.mjs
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
const joao = (await um(`insert into auth.users (email, raw_user_meta_data) values ('joao@prometheus.beer', '{"nome":"João"}') returning id`)).id
const fora = (await um(`insert into auth.users (email) values ('fora@prometheus.beer') returning id`)).id
await db.exec(`update perfis set ativo = true where id in ('${ana}', '${joao}'); update perfis set ativo = false where id = '${fora}';`)
const como = (id) => db.exec(`reset role; set role authenticated; select set_config('request.jwt.claim.sub', '${id}', false);`)
const servidor = () => db.exec(`reset role; set role service_role; select set_config('request.jwt.claim.sub', '', false);`)
const dono = () => db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false);`)
const caso = (pedido) => um(`select * from lotes_cancelamentos where pedido_id = $1`, [pedido])
const lotesDa = (cerveja) => q(`select lote, quantidade from lotes where cerveja_id = $1 order by lote`, [cerveja])
const historico = (cerveja, desde = 0) =>
  q(`select tipo, lote, quantidade, origem, autor_id, estoque_antes::int antes, estoque_depois::int depois, detalhes->>'situacao' situacao
     from lote_movimentos where cerveja_id = $1 and id > $2 order by id`, [cerveja, desde])
const ultimoId = async () => (await um(`select coalesce(max(id), 0)::int n from lote_movimentos`)).n
const pedido = (id, situacao = 0, dias = 0) =>
  q(`insert into pedidos_erp (id, numero, canal, ecommerce, situacao, data_pedido, valor) values ($1, $2, 'shopee', 'Shopee', $3, current_date + $4::int, 159.9)`, [id, id - 5000, situacao, dias])
const itens = (lista) => JSON.stringify(lista)

await dono()
await q(`insert into integracao_olist (id, cancelamentos_desde, cancelamentos_conferidos_ate) values (1, now(), now())
         on conflict (id) do update set cancelamentos_desde = now(), cancelamentos_conferidos_ate = now()`)

// Cerveja do controle com dois lotes: A vence antes (10 un.), B depois (20 un.); estoque 30.
await como(ana)
const stout = (await um(`insert into lotes_cervejas (sku, olist_id, nome, estoque_olist, estoque_lido_em) values ('STOUT-1', 7001, 'Stout do Teste', 30, now() - interval '1 hour') returning id`)).id
await q(`insert into lotes (cerveja_id, lote, quantidade, validade) values ($1, 'A', 10, current_date + 10), ($1, 'B', 20, current_date + 90)`, [stout])
const [loteA, loteB] = await q(`select id from lotes where cerveja_id = $1 order by lote`, [stout])

// -----------------------------------------------------------------------------
// 1. Pedido nasce (estoque sai), é cancelado: o caso nasce e NADA volta sozinho
// -----------------------------------------------------------------------------
await dono()
await pedido(9001, 3)
expectEq('pedido aberto não abre caso', await caso(9001), undefined)
// A venda: a leitura baixa 12 un. (FEFO: 10 do A e 2 do B) e o canal das baixas liga o item ao pedido.
await servidor()
await q(`update lotes_cervejas set estoque_olist = 18, estoque_lido_em = now(), estoque_origem = 'rotina' where id = $1`, [stout])
await dono()
const leitura = (await um(`select id from lote_movimentos where cerveja_id = $1 and tipo = 'leitura_olist' order by id desc limit 1`, [stout])).id
await q(`insert into pedidos_erp_itens (pedido_id, olist_produto_id, sku, quantidade, kit_olist_id, movimento_id) values (9001, 7001, 'STOUT-1', 12, 7100, $1)`, [leitura])
expectEq('a venda baixou dos lotes que vencem primeiro', await lotesDa(stout), [{ lote: 'A', quantidade: 0 }, { lote: 'B', quantidade: 18 }])

await q(`update pedidos_erp set situacao = 2 where id = 9001`)
const c1 = await caso(9001)
expectEq('cancelou: o caso nasce pendente, com os dados do pedido', { status: c1.status, canal: c1.canal, numero: c1.numero, itens: c1.itens, valor: Number(c1.valor) },
  { status: 'pendente', canal: 'shopee', numero: 4001, itens: null, valor: 159.9 })
expectEq('o estoque e os lotes não mudam com o cancelamento', { lotes: await lotesDa(stout), e: (await um(`select estoque_olist::int e from lotes_cervejas where id = $1`, [stout])).e },
  { lotes: [{ lote: 'A', quantidade: 0 }, { lote: 'B', quantidade: 18 }], e: 18 })
await q(`update pedidos_erp set situacao = 2, valor = 1 where id = 9001`)
expectEq('reler o pedido cancelado não abre outro caso', (await um(`select count(*)::int n from lotes_cancelamentos where pedido_id = 9001`)).n, 1)

await pedido(9002, 2)
expectEq('pedido que o CRM só conhece já cancelado (de hoje) abre caso', (await caso(9002))?.status, 'pendente')
await pedido(9003, 2, -3)
expectEq('pedido antigo que chega já cancelado não abre caso', await caso(9003), undefined)

// -----------------------------------------------------------------------------
// 2. Itens lidos na Olist: kit vira as cervejas de dentro; histórico "aguardando"
// -----------------------------------------------------------------------------
await como(ana)
await expectError('a equipe não grava os itens', `select gravar_itens_do_cancelamento($1, null, '[]')`, [c1.id], 'permission denied')
await servidor()
let marco = await ultimoId()
const itens1 = [
  { olist_id: 7100, sku: 'KIT-12', nome: 'Kit 12 Stout', quantidade: 1, componentes: [{ olist_id: 7001, sku: 'STOUT-1', nome: 'Stout do Teste', quantidade: 12 }] },
  { olist_id: 7200, sku: 'COPO', nome: 'Copo', quantidade: 2 },
]
expectEq('grava os itens', (await um(`select gravar_itens_do_cancelamento($1, '2412ABC', $2::jsonb) r`, [c1.id, itens(itens1)])).r, true)
expectEq('só uma vez', (await um(`select gravar_itens_do_cancelamento($1, null, '[]'::jsonb) r`, [c1.id])).r, false)
expectEq('unidades por produto (kit → cervejas)', await q(`select olist_id::int, quantidade from unidades_do_cancelamento($1::jsonb) order by olist_id`, [itens(itens1)]),
  [{ olist_id: 7001, quantidade: 12 }, { olist_id: 7200, quantidade: 2 }])
await dono()
expectEq('número no canal guardado', (await caso(9001)).numero_ecommerce, '2412ABC')
expectEq('histórico da cerveja do controle: pedido cancelado aguardando decisão', await historico(stout, marco), [
  { tipo: 'pedido_cancelado', lote: null, quantidade: null, origem: 'cancelamento', autor_id: null, antes: null, depois: 18, situacao: 'aguardando' },
])

// -----------------------------------------------------------------------------
// 3. Avisos no grupo: o do cancelamento sai uma vez; cada decisão confirma uma vez
// -----------------------------------------------------------------------------
await servidor()
const ev1 = (await um(`select enfileirar_aviso_cancelamento($1, 'lote.pedido_cancelado', '{"mensagem":"x"}') r`, [c1.id])).r
expectEq('aviso do cancelamento vai para a fila', typeof ev1, 'string')
expectEq('não vai duas vezes', (await um(`select enfileirar_aviso_cancelamento($1, 'lote.pedido_cancelado', '{"mensagem":"x"}') r`, [c1.id])).r, null)
expectEq('confirmação de uma situação que não é a de agora não vai', (await um(`select enfileirar_aviso_cancelamento($1, 'lote.cancelamento_tratado', '{"status":"devolvido"}') r`, [c1.id])).r, null)
await dono()
expectEq('o evento fica na fila de webhooks', await um(`select tipo, entidade, entidade_id = $1 mesmo from eventos_integracao where id = $2`, [c1.id, ev1]),
  { tipo: 'lote.pedido_cancelado', entidade: 'lote_cancelamento', mesmo: true })
await como(fora)
await expectError('quem não é da equipe não põe aviso na fila', `select enfileirar_aviso_cancelamento($1, 'lote.pedido_cancelado', '{}')`, [c1.id], 'permissão')

// -----------------------------------------------------------------------------
// 4. Em trânsito → chegou → devolver ao lote de onde saiu
// -----------------------------------------------------------------------------
await como(fora)
await expectError('quem não é da equipe não decide', `select marcar_cancelamento_em_transito($1)`, [c1.id], 'permissão')
await como(joao)
await expectError('a equipe não altera a tabela direto (só pelas funções)', `update lotes_cancelamentos set status = 'devolvido' where id = $1`, [c1.id], 'permission denied')
marco = await ultimoId()
await q(`select marcar_cancelamento_em_transito($1)`, [c1.id])
expectEq('em trânsito, com quem marcou', await um(`select status, em_transito_por from lotes_cancelamentos where id = $1`, [c1.id]), { status: 'em_transito', em_transito_por: joao })
await expectError('não marca em trânsito duas vezes', `select marcar_cancelamento_em_transito($1)`, [c1.id], 'não está mais esperando decisão')
expectEq('confirmação "em trânsito" vai uma vez', [
  typeof (await um(`select enfileirar_aviso_cancelamento($1, 'lote.cancelamento_tratado', '{"status":"em_transito"}') r`, [c1.id])).r,
  (await um(`select enfileirar_aviso_cancelamento($1, 'lote.cancelamento_tratado', '{"status":"em_transito"}') r`, [c1.id])).r,
], ['string', null])
expectEq('lotes oferecidos na tela: o sugerido é o lote de onde a venda saiu (A)', await um(`select (r->0->>'sugerido') = $2 sugerido_a, jsonb_array_length(r->0->'lotes') n, (r->0->>'quantidade')::int q from lotes_para_devolucao($1) r`, [c1.id, loteA.id]),
  { sugerido_a: true, n: 2, q: 12 })

await expectError('lote de outra cerveja não serve', `select iniciar_devolucao_do_cancelamento($1, $2::jsonb)`, [c1.id, JSON.stringify({ 7001: '00000000-0000-0000-0000-000000000000' })], 'não existe mais')
const ini = (await um(`select iniciar_devolucao_do_cancelamento($1) r`, [c1.id])).r
expectEq('aprovar deixa o caso "devolvendo", com o lote sugerido', await um(`select status, devolucao_por, destinos->0->>'lote' lote, (destinos->0->>'quantidade')::int q from lotes_cancelamentos where id = $1`, [c1.id]),
  { status: 'devolvendo', devolucao_por: joao, lote: 'A', q: 12 })
expectEq('devolve o pedido para o servidor estornar', ini.pedido_id, 9001)
await expectError('aprovar de novo enquanto envia', `select iniciar_devolucao_do_cancelamento($1)`, [c1.id], 'já está sendo devolvido')
await expectError('a equipe não conclui (só o servidor, depois da Olist)', `select concluir_devolucao_do_cancelamento($1, '[]')`, [c1.id], 'permission denied')
expectEq('nada mudou ainda nos lotes', await lotesDa(stout), [{ lote: 'A', quantidade: 0 }, { lote: 'B', quantidade: 18 }])

await servidor()
await q(`update lotes_cancelamentos set devolucao_iniciada_em = now() where id = $1`, [c1.id])
marco = await ultimoId()
await q(`select concluir_devolucao_do_cancelamento($1, $2::jsonb)`, [c1.id, JSON.stringify([{ olist_id: 7001, antes: 18, depois: 30 }, { olist_id: 7200, antes: 5, depois: 7 }])])
await dono()
expectEq('as 12 un. voltam ao lote A', await lotesDa(stout), [{ lote: 'A', quantidade: 12 }, { lote: 'B', quantidade: 18 }])
expectEq('estoque do CRM soma a devolução e pede releitura', await um(`select estoque_olist::int e, estoque_origem o, releitura_pedida_em is not null reler from lotes_cervejas where id = $1`, [stout]),
  { e: 30, o: 'devolucao', reler: true })
expectEq('histórico: a devolução e o ajuste do lote, em nome de quem aprovou; nenhuma "leitura" nem baixa', await historico(stout, marco), [
  { tipo: 'devolucao', lote: 'A', quantidade: 12, origem: 'devolucao', autor_id: joao, antes: 18, depois: 30, situacao: null },
  { tipo: 'ajuste', lote: 'A', quantidade: 12, origem: 'devolucao', autor_id: joao, antes: null, depois: 30, situacao: null },
])
expectEq('caso devolvido, com os saldos da Olist', await um(`select status, devolvido_em is not null d, jsonb_array_length(estoques) n from lotes_cancelamentos where id = $1`, [c1.id]),
  { status: 'devolvido', d: true, n: 2 })
expectEq('evento da devolução diz que o produto retornou (estava em trânsito)', (await um(`select detalhes->>'onde' o from lote_movimentos where cerveja_id = $1 and tipo = 'devolucao'`, [stout])).o, 'retornou')
expectEq('"entrou mercadoria sem lote" não dispara', (await um(`select count(*)::int n from notificacoes where tipo = 'lote_sem_registro'`)).n, 0)
await servidor()
await expectError('não conclui duas vezes', `select concluir_devolucao_do_cancelamento($1, '[]')`, [c1.id], 'não está aguardando')
await como(ana)
await expectError('caso devolvido não muda mais', `select marcar_cancelamento_sem_devolucao($1, 'teste')`, [c1.id], 'não pode mais ser alterado')

// A rotina relê a Olist (30): nada muda; uma venda no mesmo instante baixa como sempre.
await servidor()
await q(`update lotes_cervejas set estoque_olist = 29, estoque_lido_em = now() + interval '1 second', estoque_origem = 'aviso_olist', releitura_pedida_em = null where id = $1`, [stout])
await dono()
expectEq('venda depois da devolução baixa do lote que vence primeiro', await lotesDa(stout), [{ lote: 'A', quantidade: 11 }, { lote: 'B', quantidade: 18 }])

// -----------------------------------------------------------------------------
// 5. Leitura da rotina que já trouxe as unidades não soma de novo
// -----------------------------------------------------------------------------
await dono()
await pedido(9004, 3)
await q(`update pedidos_erp set situacao = 2 where id = 9004`)
const c4 = await caso(9004)
await servidor()
await q(`select gravar_itens_do_cancelamento($1, null, $2::jsonb)`, [c4.id, itens([{ olist_id: 7001, sku: 'STOUT-1', nome: 'Stout do Teste', quantidade: 3 }])])
await como(ana)
await q(`select iniciar_devolucao_do_cancelamento($1, $2::jsonb)`, [c4.id, JSON.stringify({ 7001: loteB.id })])
await servidor()
await q(`update lotes_cancelamentos set devolucao_iniciada_em = now() where id = $1`, [c4.id])
// A rotina leu a Olist logo depois do estorno (29 → 32): 3 un. "sem lote" por um instante.
await q(`update lotes_cervejas set estoque_olist = 32, estoque_lido_em = now() + interval '2 seconds', estoque_origem = 'rotina' where id = $1`, [stout])
await q(`select concluir_devolucao_do_cancelamento($1, $2::jsonb)`, [c4.id, JSON.stringify([{ olist_id: 7001, antes: 29, depois: 32 }])])
await dono()
expectEq('o estoque fica no que a Olist tem (não soma duas vezes)', (await um(`select estoque_olist::int e from lotes_cervejas where id = $1`, [stout])).e, 32)
expectEq('as 3 un. vão para o lote escolhido (B)', await lotesDa(stout), [{ lote: 'A', quantidade: 11 }, { lote: 'B', quantidade: 21 }])

// -----------------------------------------------------------------------------
// 6. Falhas da Olist, "não volta ao estoque", pedido que volta a valer
// -----------------------------------------------------------------------------
await como(ana)
await expectError('aprovar antes de ler os itens', `select iniciar_devolucao_do_cancelamento($1)`, [(await caso(9002)).id], 'ainda estão sendo lidos')
const c2 = await caso(9002)
await servidor()
await q(`select gravar_itens_do_cancelamento($1, null, $2::jsonb)`, [c2.id, itens([{ olist_id: 7001, sku: 'STOUT-1', nome: 'Stout do Teste', quantidade: 2 }])])
await como(ana)
await q(`select iniciar_devolucao_do_cancelamento($1)`, [c2.id])
await servidor()
marco = await ultimoId()
await q(`select falhar_devolucao_do_cancelamento($1, 'recusado', 'A Olist respondeu 400: estoque já estornado.')`, [c2.id])
expectEq('recusado: volta a esperar a decisão, com o motivo', await um(`select status, erro from lotes_cancelamentos where id = $1`, [c2.id]),
  { status: 'pendente', erro: 'A Olist respondeu 400: estoque já estornado.' })
await dono()
expectEq('a recusa entra no histórico', (await historico(stout, marco)).map((m) => m.situacao), ['devolucao_recusada'])
await como(ana)
await q(`select iniciar_devolucao_do_cancelamento($1)`, [c2.id])
// O servidor parou no meio (mais de 3 min sem resposta): nova aprovação vira "a conferir" e segue.
await dono()
await q(`update lotes_cancelamentos set devolucao_pedida_em = now() - interval '10 minutes' where id = $1`, [c2.id])
await como(ana)
await q(`select iniciar_devolucao_do_cancelamento($1)`, [c2.id])
expectEq('envio interrompido: registra "a conferir" e aceita a nova aprovação', await um(`select status, erro is null sem_erro from lotes_cancelamentos where id = $1`, [c2.id]),
  { status: 'devolvendo', sem_erro: true })
await servidor()
await q(`select falhar_devolucao_do_cancelamento($1, 'conferir', 'Sem resposta da Olist.')`, [c2.id])
await como(ana)
await expectError('motivo é obrigatório', `select marcar_cancelamento_sem_devolucao($1, ' ')`, [c2.id], 'Conte por que')
await q(`select marcar_cancelamento_sem_devolucao($1, 'Já acertado à mão na Olist.')`, [c2.id])
expectEq('"não volta ao estoque" fecha o caso com o motivo e quem decidiu', await um(`select status, sem_devolucao_motivo m, sem_devolucao_por p, resolvido_em is not null r from lotes_cancelamentos where id = $1`, [c2.id]),
  { status: 'sem_devolucao', m: 'Já acertado à mão na Olist.', p: ana, r: true })

await dono()
await pedido(9005, 0)
await q(`update pedidos_erp set situacao = 2 where id = 9005`)
await q(`update pedidos_erp set situacao = 3 where id = 9005`)
expectEq('pedido que volta a valer fecha o caso que esperava', (await caso(9005)).status, 'reativado')
await q(`update pedidos_erp set situacao = 2 where id = 9005`)
expectEq('cancelado de novo: o caso reabre', await um(`select status, aviso_evento_id from lotes_cancelamentos where pedido_id = 9005`), { status: 'pendente', aviso_evento_id: null })
expectEq('pedido devolvido que muda de situação não reabre nada', [await (async () => { await q(`update pedidos_erp set situacao = 3 where id = 9001`); await q(`update pedidos_erp set situacao = 2 where id = 9001`); return (await caso(9001)).status })()], ['devolvido'])

// -----------------------------------------------------------------------------
// 7. Pedido sem cerveja do controle e cerveja sem lote
// -----------------------------------------------------------------------------
await dono()
await pedido(9006, 0)
await q(`update pedidos_erp set situacao = 2 where id = 9006`)
const c6 = await caso(9006)
await servidor()
await q(`select gravar_itens_do_cancelamento($1, null, $2::jsonb)`, [c6.id, itens([{ olist_id: 7200, sku: 'COPO', nome: 'Copo', quantidade: 1 }])])
await como(joao)
await q(`select iniciar_devolucao_do_cancelamento($1)`, [c6.id])
expectEq('sem cerveja do controle: aprova com destinos vazios', (await um(`select destinos from lotes_cancelamentos where id = $1`, [c6.id])).destinos, [])
await servidor()
await q(`update lotes_cancelamentos set devolucao_iniciada_em = now() where id = $1`, [c6.id])
await q(`select concluir_devolucao_do_cancelamento($1, '[]')`, [c6.id])
expectEq('e conclui', (await caso(9006)).status, 'devolvido')

await como(ana)
const ale = (await um(`insert into lotes_cervejas (sku, olist_id, nome, estoque_olist, estoque_lido_em) values ('ALE-1', 7002, 'Ale sem lote', 4, now()) returning id`)).id
await dono()
await pedido(9007, 0)
await q(`update pedidos_erp set situacao = 2 where id = 9007`)
const c7 = await caso(9007)
await servidor()
await q(`select gravar_itens_do_cancelamento($1, null, $2::jsonb)`, [c7.id, itens([{ olist_id: 7002, sku: 'ALE-1', nome: 'Ale sem lote', quantidade: 2 }])])
await como(joao)
await q(`select iniciar_devolucao_do_cancelamento($1)`, [c7.id])
await servidor()
await q(`update lotes_cancelamentos set devolucao_iniciada_em = now() where id = $1`, [c7.id])
await q(`select concluir_devolucao_do_cancelamento($1, '[{"olist_id":7002,"antes":4,"depois":6}]')`, [c7.id])
await dono()
expectEq('cerveja sem lote: o estoque soma e as unidades ficam sem lote', await um(`select estoque_olist::int e from lotes_cervejas where id = $1`, [ale]), { e: 6 })
expectEq('e o histórico mostra a devolução sem lote', (await historico(ale)).filter((m) => m.tipo === 'devolucao').map((m) => [m.lote, m.quantidade]), [[null, 2]])

// -----------------------------------------------------------------------------
// 8. O webhook dos avisos dos lotes recebe os eventos novos
// -----------------------------------------------------------------------------
expectEq('o webhook dos lotes já existente na migration recebe os cancelamentos', (await um(`select count(*)::int n from webhooks where 'lote.pedido_cancelado' = any (eventos)`)).n >= 1, true)

console.log(falhas ? `\n✗ ${falhas} verificação(ões) falharam` : '\n✓ cancelamentos: todas as verificações passaram')
process.exit(falhas ? 1 : 0)
