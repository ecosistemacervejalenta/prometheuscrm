-- =============================================================================
-- Lotes e validades: pedido cancelado — o estoque só volta com a aprovação da equipe
--
-- Pedido do dono da loja (2026-12-04): a Olist deixou de devolver o estoque sozinha quando um
-- pedido é cancelado ("Estornar estoque automaticamente ao cancelar o pedido" DESLIGADO). Houve
-- pedido cancelado que já tinha sido embalado/enviado: o estoque voltou na Olist sem a cerveja
-- estar na prateleira. Agora:
--   • todo pedido da Olist que passa a "cancelado" vira um caso em lotes_cancelamentos (gatilho
--     em pedidos_erp; a rotina de 5 min lê na Olist os pedidos alterados e os itens deles);
--   • o grupo da equipe recebe o aviso (pelo n8n, fila de webhooks) com o link para aprovar;
--   • a equipe decide, em Lotes e validades › Cancelamentos:
--       – "está na empresa": o CRM estorna o estoque DO PEDIDO na Olist (o mesmo "estornar
--         estoque" da tela do pedido de lá) e devolve as unidades ao lote de onde saíram;
--       – "ainda está em trânsito": o caso fica aguardando; quando o produto chegar, aprova;
--       – "não volta ao estoque" (extravio, avaria, acerto já feito à mão), com o motivo;
--   • tudo entra no histórico de cada cerveja do controle (quem, quando, pedido e lote).
-- Nada volta ao estoque sem uma pessoa aprovar.
-- =============================================================================

-- Conexão com a Olist: desde quando vale a aprovação e até onde a rotina já conferiu ---------------

alter table public.integracao_olist
  add column cancelamentos_desde          timestamptz,
  add column cancelamentos_conferidos_ate timestamptz;

comment on column public.integracao_olist.cancelamentos_desde is
  'Desde quando pedido cancelado espera a aprovação da equipe para devolver o estoque (pedido que o CRM só conhece já cancelado vira caso se for desta data em diante).';
comment on column public.integracao_olist.cancelamentos_conferidos_ate is
  'Início da última conferência dos pedidos alterados na Olist (rotina /api/cron/olist-estoque, a cada 5 min).';

update public.integracao_olist set cancelamentos_desde = now(), cancelamentos_conferidos_ate = now() where id = 1;

-- Casos -------------------------------------------------------------------------------------------

create table public.lotes_cancelamentos (
  id                     uuid primary key default gen_random_uuid(),
  -- Pedido da Olist (sem chave estrangeira: o caso fica mesmo se o pedido sumir de pedidos_erp).
  pedido_id              bigint not null,
  numero                 integer,
  numero_ecommerce       text,
  canal                  text not null,
  ecommerce              text,
  valor                  numeric(12, 2),
  data_pedido            date,
  -- Itens lidos na Olist (nulo = ainda não lidos).
  itens                  jsonb,
  itens_lidos_em         timestamptz,
  status                 text not null default 'pendente',
  em_transito_desde      timestamptz,
  em_transito_por        uuid references public.perfis (id) on delete set null,
  -- Devolução aprovada: para qual lote volta cada cerveja do controle.
  destinos               jsonb,
  devolucao_por          uuid references public.perfis (id) on delete set null,
  devolucao_pedida_em    timestamptz,
  devolucao_iniciada_em  timestamptz,
  estoques               jsonb,
  devolvido_em           timestamptz,
  sem_devolucao_motivo   text,
  sem_devolucao_por      uuid references public.perfis (id) on delete set null,
  resolvido_em           timestamptz,
  erro                   text,
  erro_em                timestamptz,
  teste                  boolean not null default false,
  aviso_evento_id        uuid references public.eventos_integracao (id) on delete set null,
  ultimo_aviso_status    text,
  ultimo_aviso_evento_id uuid references public.eventos_integracao (id) on delete set null,
  detectado_em           timestamptz not null default now(),
  atualizado_em          timestamptz not null default now(),
  constraint lotes_cancelamentos_pedido_key unique (pedido_id),
  constraint lotes_cancelamentos_status_check check (status in (
    'pendente', 'em_transito', 'devolvendo', 'conferir', 'devolvido', 'sem_devolucao', 'reativado'
  )),
  constraint lotes_cancelamentos_motivo_check check (sem_devolucao_motivo is null or length(sem_devolucao_motivo) between 3 and 500)
);

comment on table public.lotes_cancelamentos is
  'Pedidos cancelados na Olist que esperam a decisão da equipe sobre o estoque (a Olist não devolve mais sozinha). O servidor só estorna o estoque de um pedido na Olist a partir de um caso daqui, aprovado por alguém da equipe.';
comment on column public.lotes_cancelamentos.itens is
  'Itens do pedido lidos na Olist: [{olist_id, sku, nome, quantidade, componentes: [{olist_id, sku, nome, quantidade}]}] (componentes só em kit, já multiplicados pelos kits do pedido).';
comment on column public.lotes_cancelamentos.status is
  'pendente (aguardando decisão) | em_transito (aguardando o produto voltar) | devolvendo (estorno sendo enviado à Olist) | conferir (a Olist não confirmou: ver erro) | devolvido | sem_devolucao (não volta ao estoque) | reativado (o pedido voltou a valer na Olist).';
comment on column public.lotes_cancelamentos.destinos is
  'Na aprovação: [{olist_id, cerveja_id, nome, sku, quantidade, lote_id, lote, validade}] — cada cerveja do controle e o lote para onde as unidades voltam (lote_id nulo = fica sem lote).';
comment on column public.lotes_cancelamentos.estoques is 'Saldo de cada produto lido na Olist logo antes e logo depois do estorno: [{olist_id, antes, depois}].';
comment on column public.lotes_cancelamentos.devolucao_iniciada_em is 'Quando o servidor pegou a devolução para enviar à Olist (cada aprovação é enviada uma vez só).';
comment on column public.lotes_cancelamentos.aviso_evento_id is 'Evento da fila de webhooks que levou o aviso do cancelamento ao grupo (n8n).';
comment on column public.lotes_cancelamentos.ultimo_aviso_status is 'Situação da última confirmação mandada ao grupo (em trânsito, devolvido, não volta).';

create index lotes_cancelamentos_abertos_idx on public.lotes_cancelamentos (detectado_em)
  where status in ('pendente', 'em_transito', 'devolvendo', 'conferir');
create index lotes_cancelamentos_detectado_idx on public.lotes_cancelamentos (detectado_em desc);

create trigger lotes_cancelamentos_atualizado_em
  before update on public.lotes_cancelamentos
  for each row execute function public.definir_atualizado_em();

alter table public.lotes_cancelamentos enable row level security;

create policy "Equipe vê os cancelamentos"
  on public.lotes_cancelamentos for select to authenticated
  using ((select public.eh_membro_equipe()));

-- Os casos nascem e mudam pelas funções abaixo: a equipe só lê.
revoke all on public.lotes_cancelamentos from anon, authenticated;
grant select on public.lotes_cancelamentos to authenticated;
grant select, insert, update, delete on public.lotes_cancelamentos to service_role;

-- Histórico das cervejas: dois eventos novos ---------------------------------------------------------

alter table public.lote_movimentos drop constraint lote_movimentos_tipo_check;
alter table public.lote_movimentos add constraint lote_movimentos_tipo_check check (tipo in (
  'cadastro', 'ajuste', 'edicao', 'baixa_olist', 'exclusao',
  'leitura_olist', 'falha_leitura', 'cerveja_cadastrada', 'cerveja_atualizada', 'cerveja_removida',
  'alerta_grupo', 'tratativa',
  'balanco', 'falha_balanco',
  'pedido_cancelado', 'devolucao'
));

comment on column public.lote_movimentos.origem is
  'De onde veio: rotina | aviso_olist | botao | salvar_lote | cadastro | conferencia | manual | alteracao_direta | balanco | cancelamento | devolucao.';
comment on column public.lotes_cervejas.estoque_origem is
  'Quem fez a última leitura: rotina | aviso_olist | botao | salvar_lote | cadastro | balanco | devolucao (vai para o histórico).';

-- Unidades de cada produto do pedido ------------------------------------------------------------------

/**
 * Unidades de cada produto cujo estoque saiu com o pedido: produto simples conta ele mesmo; kit
 * conta as cervejas de dentro dele (o kit não tem estoque próprio).
 */
create function public.unidades_do_cancelamento(p_itens jsonb)
returns table (olist_id bigint, sku text, nome text, quantidade integer)
language sql
immutable
set search_path = ''
as $$
  with itens as (
    select i, case when jsonb_typeof(i -> 'componentes') = 'array' then i -> 'componentes' else '[]'::jsonb end componentes
    from jsonb_array_elements(case when jsonb_typeof(p_itens) = 'array' then p_itens else '[]'::jsonb end) i
  ),
  produtos as (
    select (c ->> 'olist_id')::bigint olist_id, c ->> 'sku' sku, c ->> 'nome' nome, (c ->> 'quantidade')::numeric quantidade
    from itens, jsonb_array_elements(itens.componentes) c
    union all
    select (i ->> 'olist_id')::bigint, i ->> 'sku', i ->> 'nome', (i ->> 'quantidade')::numeric
    from itens
    where jsonb_array_length(componentes) = 0
  )
  select p.olist_id, min(p.sku), min(p.nome), round(sum(p.quantidade))::integer
  from produtos p
  where p.olist_id > 0 and p.quantidade > 0
  group by p.olist_id;
$$;

/**
 * Lote para onde as unidades de uma cerveja voltam, se a equipe não escolher outro: o lote de onde
 * a baixa deste pedido saiu (o canal das baixas liga o item do pedido à leitura que baixou o
 * estoque, e a leitura às baixas dos lotes da mesma transação); sem essa ligação, o lote com
 * unidades que vence primeiro (de onde a baixa automática tira) e, por fim, um lote já vendido.
 */
create function public.lote_sugerido_para_devolucao(p_pedido_id bigint, p_cerveja_id uuid)
returns uuid
language sql
stable
set search_path = ''
as $$
  select coalesce(
    (select b.lote_id
     from public.pedidos_erp_itens i
     join public.lote_movimentos m on m.id = i.movimento_id
     join public.lote_movimentos b on b.tipo = 'baixa_olist' and b.olist_id = m.olist_id and b.criado_em = m.criado_em
     join public.lotes l on l.id = b.lote_id and l.cerveja_id = p_cerveja_id and l.quantidade is not null
     where i.pedido_id = p_pedido_id
     order by b.quantidade, l.validade, l.lote
     limit 1),
    (select l.id
     from public.lotes l
     where l.cerveja_id = p_cerveja_id and l.quantidade is not null
     order by (l.quantidade > 0) desc, l.validade, l.criado_em, l.lote
     limit 1)
  );
$$;

/** O que o histórico de cada cerveja guarda sobre o caso. */
create function public.detalhes_do_cancelamento(p public.lotes_cancelamentos)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'cancelamento', p.id, 'pedido', p.numero, 'pedido_id', p.pedido_id, 'canal', p.canal,
    'ecommerce', p.ecommerce, 'numero_ecommerce', p.numero_ecommerce, 'teste', case when p.teste then true end
  ));
$$;

/** Uma linha no histórico de cada cerveja do controle que está no pedido. */
create function public.registrar_historico_do_cancelamento(p public.lotes_cancelamentos, p_situacao text, p_autor uuid, p_extra jsonb default '{}')
returns void
language sql
set search_path = ''
as $$
  insert into public.lote_movimentos (cerveja_id, olist_id, sku, tipo, estoque_depois, origem, autor_id, detalhes)
  select c.id, c.olist_id, c.sku, 'pedido_cancelado', c.estoque_olist,
         case when p_autor is null then 'cancelamento' else 'manual' end, p_autor,
         public.detalhes_do_cancelamento(p) || jsonb_build_object('situacao', p_situacao, 'unidades', u.quantidade) || coalesce(p_extra, '{}')
  from public.unidades_do_cancelamento(p.itens) u
  join public.lotes_cervejas c on c.olist_id = u.olist_id;
$$;

-- 1) O pedido passou a "cancelado" na Olist ------------------------------------------------------------

/**
 * Abre o caso de um pedido cancelado (os dados vêm de pedidos_erp). Se o caso já existe, não faz
 * nada — a não ser que o pedido tinha voltado a valer e foi cancelado de novo: aí o caso reabre.
 * Devolve o id do caso aberto (nulo se já havia um).
 */
create function public.registrar_cancelamento_do_pedido(p_pedido_id bigint, p_teste boolean default false)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_p  public.pedidos_erp;
  v_id uuid;
begin
  select * into v_p from public.pedidos_erp where id = p_pedido_id;
  if not found then
    raise exception 'O pedido % não está nos pedidos da Olist do CRM.', p_pedido_id;
  end if;

  insert into public.lotes_cancelamentos as c (pedido_id, numero, numero_ecommerce, canal, ecommerce, valor, data_pedido, teste)
  values (v_p.id, v_p.numero, v_p.numero_ecommerce, v_p.canal, v_p.ecommerce, v_p.valor, v_p.data_pedido, coalesce(p_teste, false))
  on conflict (pedido_id) do update
  set status = 'pendente', detectado_em = now(), resolvido_em = null, erro = null, erro_em = null,
      em_transito_desde = null, em_transito_por = null, destinos = null, devolucao_por = null,
      devolucao_pedida_em = null, devolucao_iniciada_em = null,
      aviso_evento_id = null, ultimo_aviso_status = null, ultimo_aviso_evento_id = null
  where c.status = 'reativado'
  returning id into v_id;
  return v_id;
end;
$$;

/**
 * Gatilho de pedidos_erp: pedido que passou a cancelado abre o caso; pedido cancelado que voltou a
 * valer fecha o caso que ainda esperava decisão. Pedido que o CRM só conhece já cancelado (criado
 * e cancelado entre duas leituras) só abre caso se for de cancelamentos_desde em diante.
 */
create function public.pedido_erp_mudou_de_situacao()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_desde timestamptz;
begin
  if new.situacao = 2 then
    if tg_op = 'INSERT' then
      select cancelamentos_desde into v_desde from public.integracao_olist where id = 1;
      if v_desde is null or new.data_pedido < (v_desde at time zone 'America/Sao_Paulo')::date then
        return null;
      end if;
    end if;
    perform public.registrar_cancelamento_do_pedido(new.id, false);
  elsif tg_op = 'UPDATE' and old.situacao = 2 then
    update public.lotes_cancelamentos
    set status = 'reativado', resolvido_em = now(), erro = null, erro_em = null
    where pedido_id = new.id and status in ('pendente', 'em_transito');
  end if;
  return null;
end;
$$;

create trigger pedidos_erp_cancelado_ao_inserir
  after insert on public.pedidos_erp
  for each row when (new.situacao = 2)
  execute function public.pedido_erp_mudou_de_situacao();

create trigger pedidos_erp_cancelado_ao_mudar
  after update of situacao on public.pedidos_erp
  for each row when (old.situacao is distinct from new.situacao)
  execute function public.pedido_erp_mudou_de_situacao();

-- 2) A rotina grava os itens lidos na Olist ---------------------------------------------------------------

/**
 * Grava os itens do pedido (uma vez só) e registra no histórico de cada cerveja do controle que
 * o pedido foi cancelado e o estoque espera a decisão. Devolve false se já estavam gravados.
 */
create function public.gravar_itens_do_cancelamento(p_id uuid, p_numero_ecommerce text, p_itens jsonb)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_c public.lotes_cancelamentos;
begin
  select * into v_c from public.lotes_cancelamentos where id = p_id for update;
  if not found or v_c.itens is not null then
    return false;
  end if;
  update public.lotes_cancelamentos
  set itens = case when jsonb_typeof(p_itens) = 'array' then p_itens else '[]'::jsonb end,
      itens_lidos_em = now(),
      numero_ecommerce = coalesce(nullif(btrim(p_numero_ecommerce), ''), numero_ecommerce)
  where id = p_id
  returning * into v_c;
  if v_c.status in ('pendente', 'em_transito') then
    perform public.registrar_historico_do_cancelamento(v_c, 'aguardando', null);
  end if;
  return true;
end;
$$;

-- 3) A equipe decide ------------------------------------------------------------------------------------

create function public.situacao_do_cancelamento_texto(p_status text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case p_status
    when 'pendente' then 'aguardando decisão'
    when 'em_transito' then 'aguardando o produto voltar'
    when 'devolvendo' then 'sendo devolvido à Olist agora'
    when 'conferir' then 'a conferir'
    when 'devolvido' then 'estoque já devolvido'
    when 'sem_devolucao' then 'marcado como "não volta ao estoque"'
    when 'reativado' then 'o pedido voltou a valer na Olist'
    else p_status
  end;
$$;

/** "Ainda está em trânsito": o caso fica aguardando o produto voltar. */
create function public.marcar_cancelamento_em_transito(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_c public.lotes_cancelamentos;
begin
  if not public.eh_membro_equipe() then
    raise exception 'Você não tem permissão para esta ação.' using errcode = '42501';
  end if;
  select * into v_c from public.lotes_cancelamentos where id = p_id for update;
  if not found then
    raise exception 'Cancelamento não encontrado.';
  end if;
  if v_c.status <> 'pendente' then
    raise exception 'Este cancelamento não está mais esperando decisão (%). Recarregue a página.', public.situacao_do_cancelamento_texto(v_c.status);
  end if;
  update public.lotes_cancelamentos
  set status = 'em_transito', em_transito_desde = now(), em_transito_por = auth.uid(), erro = null, erro_em = null
  where id = p_id
  returning * into v_c;
  perform public.registrar_historico_do_cancelamento(v_c, 'em_transito', auth.uid());
end;
$$;

/** "Não volta ao estoque" (extravio, avaria, acerto já feito à mão...): fecha o caso com o motivo. */
create function public.marcar_cancelamento_sem_devolucao(p_id uuid, p_motivo text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_c      public.lotes_cancelamentos;
  v_motivo text := btrim(coalesce(p_motivo, ''));
begin
  if not public.eh_membro_equipe() then
    raise exception 'Você não tem permissão para esta ação.' using errcode = '42501';
  end if;
  if length(v_motivo) not between 3 and 500 then
    raise exception 'Conte por que o produto não volta ao estoque (de 3 a 500 caracteres).';
  end if;
  select * into v_c from public.lotes_cancelamentos where id = p_id for update;
  if not found then
    raise exception 'Cancelamento não encontrado.';
  end if;
  if v_c.status not in ('pendente', 'em_transito', 'conferir') then
    raise exception 'Este cancelamento não pode mais ser alterado (%). Recarregue a página.', public.situacao_do_cancelamento_texto(v_c.status);
  end if;
  update public.lotes_cancelamentos
  set status = 'sem_devolucao', sem_devolucao_motivo = v_motivo, sem_devolucao_por = auth.uid(), resolvido_em = now()
  where id = p_id
  returning * into v_c;
  perform public.registrar_historico_do_cancelamento(v_c, 'sem_devolucao', auth.uid(), jsonb_build_object('motivo', v_motivo));
end;
$$;

/**
 * "Está na empresa" (ou "chegou"): registra a aprovação e o lote de cada cerveja (ainda sem tocar
 * na Olist nem nos lotes) e deixa o caso "devolvendo" para o servidor estornar o estoque do pedido
 * na Olist. p_destinos: { "<olist_id da cerveja>": "<id do lote>" } — cerveja sem escolha vai para
 * o lote sugerido (lote_sugerido_para_devolucao). Devolve { id, pedido_id }.
 */
create function public.iniciar_devolucao_do_cancelamento(p_id uuid, p_destinos jsonb default '{}')
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_c         public.lotes_cancelamentos;
  v_u         record;
  v_escolhido text;
  v_lote      public.lotes;
  v_destinos  jsonb := '[]'::jsonb;
begin
  if not public.eh_membro_equipe() then
    raise exception 'Você não tem permissão para esta ação.' using errcode = '42501';
  end if;
  select * into v_c from public.lotes_cancelamentos where id = p_id for update;
  if not found then
    raise exception 'Cancelamento não encontrado.';
  end if;
  if v_c.status = 'devolvendo' and v_c.devolucao_pedida_em > now() - interval '3 minutes' then
    raise exception 'O estoque deste pedido já está sendo devolvido à Olist. Espere um instante e recarregue a página.';
  end if;
  if v_c.status = 'devolvendo' then
    -- O servidor parou no meio de um envio anterior: fica "a conferir" antes de tentar de novo.
    perform public.falhar_devolucao_do_cancelamento(
      p_id, 'conferir', 'O envio anterior foi interrompido sem resposta da Olist. Confira o estoque do pedido na Olist antes de tentar de novo.');
    select * into v_c from public.lotes_cancelamentos where id = p_id;
  end if;
  if v_c.status not in ('pendente', 'em_transito', 'conferir') then
    raise exception 'Este cancelamento não pode mais ser alterado (%). Recarregue a página.', public.situacao_do_cancelamento_texto(v_c.status);
  end if;
  if v_c.itens is null then
    raise exception 'Os itens deste pedido ainda estão sendo lidos na Olist. Tente de novo em alguns minutos.';
  end if;

  for v_u in
    select u.olist_id, u.quantidade, c.id cerveja_id, c.nome, c.sku
    from public.unidades_do_cancelamento(v_c.itens) u
    join public.lotes_cervejas c on c.olist_id = u.olist_id
    order by c.nome
  loop
    v_escolhido := nullif(btrim(coalesce(p_destinos ->> v_u.olist_id::text, '')), '');
    v_lote := null;
    if v_escolhido is not null then
      if v_escolhido !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
        raise exception 'Lote inválido para %. Recarregue a página.', v_u.nome;
      end if;
      select * into v_lote from public.lotes where id = v_escolhido::uuid and cerveja_id = v_u.cerveja_id and quantidade is not null;
      if not found then
        raise exception 'O lote escolhido para % não existe mais. Recarregue a página e escolha de novo.', v_u.nome;
      end if;
    else
      select * into v_lote from public.lotes where id = public.lote_sugerido_para_devolucao(v_c.pedido_id, v_u.cerveja_id);
    end if;
    v_destinos := v_destinos || jsonb_build_object(
      'olist_id', v_u.olist_id, 'cerveja_id', v_u.cerveja_id, 'nome', v_u.nome, 'sku', v_u.sku, 'quantidade', v_u.quantidade,
      'lote_id', v_lote.id, 'lote', v_lote.lote, 'validade', v_lote.validade);
  end loop;

  update public.lotes_cancelamentos
  set status = 'devolvendo', destinos = v_destinos, devolucao_por = auth.uid(), devolucao_pedida_em = now(),
      devolucao_iniciada_em = null, erro = null, erro_em = null
  where id = p_id;
  return jsonb_build_object('id', p_id, 'pedido_id', v_c.pedido_id);
end;
$$;

-- 4) O servidor conclui, depois que a Olist confirmou o estorno ----------------------------------------

/**
 * A Olist estornou o estoque do pedido: as unidades voltam ao lote escolhido de cada cerveja, o
 * estoque do CRM soma a devolução (a rotina relê a Olist logo em seguida e registra qualquer outra
 * diferença, como uma venda no mesmo instante) e tudo entra no histórico, com quem aprovou.
 * p_estoques: [{ "olist_id": 1, "antes": 0, "depois": 12 }] — lido na Olist antes e depois.
 */
create function public.concluir_devolucao_do_cancelamento(p_id uuid, p_estoques jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_c        public.lotes_cancelamentos;
  v_d        jsonb;
  v_cerveja  public.lotes_cervejas;
  v_q        integer;
  v_antes    numeric;
  v_depois   numeric;
  v_novo     numeric;
  v_lote     public.lotes;
  v_cervejas uuid[] := '{}';
  v_id       uuid;
begin
  select * into v_c from public.lotes_cancelamentos where id = p_id for update;
  if not found or v_c.status <> 'devolvendo' then
    raise exception 'O cancelamento % não está aguardando a devolução.', p_id;
  end if;

  perform set_config('lotes.balanco', 'on', true);
  perform set_config('lotes.origem', 'devolucao', true);
  perform set_config('lotes.autor', coalesce(v_c.devolucao_por::text, ''), true);

  for v_d in select * from jsonb_array_elements(coalesce(v_c.destinos, '[]'::jsonb)) loop
    select * into v_cerveja from public.lotes_cervejas where id = (v_d ->> 'cerveja_id')::uuid for update;
    continue when not found;  -- saiu do controle de lotes no meio do caminho
    v_q := (v_d ->> 'quantidade')::integer;
    v_antes := null;
    v_depois := null;
    select (e ->> 'antes')::numeric, (e ->> 'depois')::numeric into v_antes, v_depois
    from jsonb_array_elements(coalesce(p_estoques, '[]'::jsonb)) e
    where (e ->> 'olist_id')::bigint = v_cerveja.olist_id
    limit 1;

    -- Uma leitura da rotina feita depois do estorno já trouxe as unidades: não soma de novo.
    if v_cerveja.estoque_olist is null
       or (v_c.devolucao_iniciada_em is not null and v_cerveja.estoque_lido_em >= v_c.devolucao_iniciada_em
           and v_antes is not null and v_cerveja.estoque_olist >= v_antes + v_q) then
      v_novo := v_cerveja.estoque_olist;
    else
      v_novo := v_cerveja.estoque_olist + v_q;
    end if;

    -- Lote escolhido na aprovação (se foi excluído no meio do caminho, as unidades ficam sem lote).
    v_lote := null;
    if v_d ->> 'lote_id' is not null then
      select * into v_lote from public.lotes
      where id = (v_d ->> 'lote_id')::uuid and cerveja_id = v_cerveja.id and quantidade is not null
      for update;
    end if;

    -- O evento da devolução vem primeiro; o ajuste do lote (gatilho) vem logo abaixo dele.
    insert into public.lote_movimentos
      (cerveja_id, olist_id, sku, lote_id, lote, tipo, quantidade, estoque_antes, estoque_depois, origem, autor_id, detalhes)
    values
      (v_cerveja.id, v_cerveja.olist_id, v_cerveja.sku, v_lote.id, v_lote.lote, 'devolucao', v_q,
       v_cerveja.estoque_olist, v_novo, 'devolucao', v_c.devolucao_por,
       public.detalhes_do_cancelamento(v_c) || jsonb_strip_nulls(jsonb_build_object(
         'onde', case when v_c.em_transito_desde is not null then 'retornou' else 'na_empresa' end,
         'validade', v_lote.validade, 'olist_antes', v_antes, 'olist_depois', v_depois)));

    if v_novo is distinct from v_cerveja.estoque_olist then
      update public.lotes_cervejas
      set estoque_olist = v_novo, estoque_lido_em = now(), estoque_origem = 'devolucao', releitura_pedida_em = now()
      where id = v_cerveja.id;
    else
      update public.lotes_cervejas set releitura_pedida_em = now() where id = v_cerveja.id;
    end if;

    if v_lote.id is not null then
      update public.lotes set quantidade = quantidade + v_q where id = v_lote.id;
    end if;
    v_cervejas := v_cervejas || v_cerveja.id;
  end loop;

  perform set_config('lotes.balanco', '', true);
  perform set_config('lotes.origem', '', true);
  perform set_config('lotes.autor', '', true);

  -- Se alguém mexeu num lote no meio do envio, acerta pela regra de sempre (normalmente não faz nada).
  foreach v_id in array v_cervejas loop
    perform public.conciliar_lotes_da_cerveja(v_id, null, 'devolucao');
  end loop;

  update public.lotes_cancelamentos
  set status = 'devolvido', estoques = p_estoques, devolvido_em = now(), resolvido_em = now(), erro = null, erro_em = null
  where id = p_id;
end;
$$;

/**
 * A devolução não foi concluída: 'recusado' (a Olist não aceitou; nada mudou lá — o caso volta a
 * esperar a decisão, ou o produto, como estava) ou 'conferir' (sem confirmação da Olist). Os lotes
 * do CRM não mudam, e a falha entra no histórico das cervejas.
 */
create function public.falhar_devolucao_do_cancelamento(p_id uuid, p_status text, p_erro text, p_estoques jsonb default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_c public.lotes_cancelamentos;
begin
  if p_status not in ('recusado', 'conferir') then
    raise exception 'Situação inválida para a devolução: %.', p_status;
  end if;
  select * into v_c from public.lotes_cancelamentos where id = p_id for update;
  if not found or v_c.status <> 'devolvendo' then
    raise exception 'O cancelamento % não está aguardando a devolução.', p_id;
  end if;
  update public.lotes_cancelamentos
  set status = case when p_status = 'conferir' then 'conferir' when em_transito_desde is not null then 'em_transito' else 'pendente' end,
      erro = left(p_erro, 500), erro_em = now(), estoques = coalesce(p_estoques, estoques), devolucao_iniciada_em = null
  where id = p_id
  returning * into v_c;
  perform public.registrar_historico_do_cancelamento(
    v_c, case when p_status = 'conferir' then 'devolucao_a_conferir' else 'devolucao_recusada' end, null,
    jsonb_build_object('erro', left(p_erro, 500), 'aprovado_por', v_c.devolucao_por));
end;
$$;

-- 5) Avisos no grupo (pela fila de webhooks, como os avisos de validade) --------------------------------

/**
 * Põe na fila o aviso do cancelamento (lote.pedido_cancelado, uma vez por caso) ou a confirmação
 * de uma decisão (lote.cancelamento_tratado, uma vez por situação: payload.status = situação de
 * agora). Devolve o id do evento, ou nulo se este aviso já foi mandado.
 */
create function public.enfileirar_aviso_cancelamento(p_id uuid, p_tipo text, p_payload jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_c      public.lotes_cancelamentos;
  v_status text := p_payload ->> 'status';
  v_evento uuid;
begin
  -- Equipe (tela) ou a rotina (service role, sem usuário).
  if auth.uid() is not null and not public.eh_membro_equipe() then
    raise exception 'Você não tem permissão para esta ação.' using errcode = '42501';
  end if;
  if p_tipo not in ('lote.pedido_cancelado', 'lote.cancelamento_tratado') then
    raise exception 'Tipo de aviso inválido.' using errcode = 'P0001';
  end if;
  select * into v_c from public.lotes_cancelamentos where id = p_id for update;
  if not found then
    raise exception 'Cancelamento não encontrado.' using errcode = 'P0001';
  end if;

  if p_tipo = 'lote.pedido_cancelado' then
    if v_c.aviso_evento_id is not null then
      return null;
    end if;
    v_evento := public.registrar_evento(p_tipo, 'lote_cancelamento', p_id, p_payload);
    update public.lotes_cancelamentos set aviso_evento_id = v_evento where id = p_id;
  else
    if v_status is distinct from v_c.status or v_c.ultimo_aviso_status is not distinct from v_status then
      return null;
    end if;
    v_evento := public.registrar_evento(p_tipo, 'lote_cancelamento', p_id, p_payload);
    update public.lotes_cancelamentos set ultimo_aviso_status = v_status, ultimo_aviso_evento_id = v_evento where id = p_id;
  end if;
  return v_evento;
end;
$$;

-- O webhook do n8n que leva os avisos dos lotes ao grupo passa a receber também os cancelamentos.
update public.webhooks
set eventos = eventos || array['lote.pedido_cancelado', 'lote.cancelamento_tratado']
where 'lote.alerta_validade' = any (eventos)
  and not ('lote.pedido_cancelado' = any (eventos));

-- 6) Para a tela: cada cerveja do controle no pedido, os lotes dela e o sugerido ---------------------------

create function public.lotes_para_devolucao(p_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_c public.lotes_cancelamentos;
begin
  if not public.eh_membro_equipe() then
    raise exception 'Você não tem permissão para esta ação.' using errcode = '42501';
  end if;
  select * into v_c from public.lotes_cancelamentos where id = p_id;
  if not found then
    return '[]'::jsonb;
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'olist_id', u.olist_id, 'cerveja_id', c.id, 'nome', c.nome, 'sku', c.sku, 'foto_url', c.foto_url,
      'quantidade', u.quantidade, 'estoque_olist', c.estoque_olist,
      'sugerido', public.lote_sugerido_para_devolucao(v_c.pedido_id, c.id),
      'lotes', coalesce((
        select jsonb_agg(jsonb_build_object('id', l.id, 'lote', l.lote, 'validade', l.validade, 'quantidade', l.quantidade)
                         order by (l.quantidade > 0) desc, l.validade, l.lote)
        from public.lotes l
        where l.cerveja_id = c.id and l.quantidade is not null
      ), '[]'::jsonb)
    ) order by c.nome)
    from public.unidades_do_cancelamento(v_c.itens) u
    join public.lotes_cervejas c on c.olist_id = u.olist_id
  ), '[]'::jsonb);
end;
$$;

-- Segurança ----------------------------------------------------------------------------------------------

revoke all on function
  public.unidades_do_cancelamento(jsonb),
  public.lote_sugerido_para_devolucao(bigint, uuid),
  public.detalhes_do_cancelamento(public.lotes_cancelamentos),
  public.registrar_historico_do_cancelamento(public.lotes_cancelamentos, text, uuid, jsonb),
  public.registrar_cancelamento_do_pedido(bigint, boolean),
  public.pedido_erp_mudou_de_situacao(),
  public.gravar_itens_do_cancelamento(uuid, text, jsonb),
  public.situacao_do_cancelamento_texto(text),
  public.marcar_cancelamento_em_transito(uuid),
  public.marcar_cancelamento_sem_devolucao(uuid, text),
  public.iniciar_devolucao_do_cancelamento(uuid, jsonb),
  public.concluir_devolucao_do_cancelamento(uuid, jsonb),
  public.falhar_devolucao_do_cancelamento(uuid, text, text, jsonb),
  public.enfileirar_aviso_cancelamento(uuid, text, jsonb),
  public.lotes_para_devolucao(uuid)
  from public, anon, authenticated;

-- A equipe decide e consulta os lotes; abrir caso, gravar itens, concluir e falhar são do servidor.
grant execute on function
  public.marcar_cancelamento_em_transito(uuid),
  public.marcar_cancelamento_sem_devolucao(uuid, text),
  public.iniciar_devolucao_do_cancelamento(uuid, jsonb),
  public.enfileirar_aviso_cancelamento(uuid, text, jsonb),
  public.lotes_para_devolucao(uuid)
  to authenticated;
grant execute on function
  public.unidades_do_cancelamento(jsonb),
  public.registrar_cancelamento_do_pedido(bigint, boolean),
  public.gravar_itens_do_cancelamento(uuid, text, jsonb),
  public.concluir_devolucao_do_cancelamento(uuid, jsonb),
  public.falhar_devolucao_do_cancelamento(uuid, text, text, jsonb),
  public.enfileirar_aviso_cancelamento(uuid, text, jsonb)
  to service_role;
