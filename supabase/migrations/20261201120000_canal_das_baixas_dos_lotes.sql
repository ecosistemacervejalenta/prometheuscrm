-- =============================================================================
-- Lotes e validades: em qual canal foi vendida cada baixa do estoque
--
-- Pedido do dono da loja (2026-12-01): no histórico do produto, cada baixa do estoque da Olist
-- mostra onde a cerveja foi vendida — Mercado Livre, Shopee, Shopify ou Grupo VIP.
--
-- A leitura do estoque só enxerga "caiu de 2 para 0", e a Olist não deixa o aplicativo do CRM
-- ler o histórico de movimentações do estoque de lá (403). O canal vem então dos PEDIDOS de
-- venda da Olist (só leitura; nada é escrito lá):
--   • pedidos_erp_itens: os itens de cada pedido da Olist (o pedido já ficava em pedidos_erp,
--     com o canal). Kit vendido vira uma linha por cerveja de dentro dele, porque é o estoque
--     delas que sai.
--   • conferir_vendas_das_baixas_dos_lotes: para cada baixa ainda não conferida, junta os
--     pedidos daquela cerveja feitos entre as duas leituras, do mais antigo para o mais novo, e
--     grava o resultado no próprio evento do histórico (lote_movimentos.detalhes.vendas). Cada
--     item de pedido explica uma baixa só.
--   • Pré-venda do Grupo VIP: a baixa que o próprio CRM lançou na Olist (movimentos_estoque_olist)
--     entra como canal "grupo_vip", com o número da Caixa VIP.
--   • Pedido cancelado também conta (a Olist baixa o estoque quando o pedido nasce, e ele pode
--     ser cancelado depois): só entra se nenhum pedido válido explicar a baixa, e fica marcado.
--   • Baixa sem pedido (ajuste ou lançamento manual feito na Olist) fica marcada como tal.
-- =============================================================================

-- Itens dos pedidos da Olist -------------------------------------------------------------------

alter table public.pedidos_erp
  add column numero_ecommerce text,
  add column itens_lidos_em   timestamptz;

comment on column public.pedidos_erp.numero_ecommerce is 'Número do pedido no canal de venda (Mercado Livre, Shopee, Shopify), como a Olist informa.';
comment on column public.pedidos_erp.itens_lidos_em is 'Quando os itens deste pedido foram lidos na Olist (nulo = ainda não lidos; só são lidos os pedidos dos dias com baixa a conferir).';

create table public.pedidos_erp_itens (
  id                bigint generated always as identity primary key,
  pedido_id         bigint not null references public.pedidos_erp (id) on delete cascade,
  -- Produto cujo ESTOQUE sai: a própria cerveja ou, num kit, cada cerveja de dentro dele.
  olist_produto_id  bigint not null,
  sku               text,
  quantidade        numeric(12, 3) not null,
  -- Preenchidos quando a cerveja saiu dentro de um kit.
  kit_olist_id      bigint,
  kit_sku           text,
  kit_nome          text,
  -- Baixa do histórico dos lotes que este item explicou (cada item explica uma só).
  movimento_id      bigint references public.lote_movimentos (id) on delete set null,
  criado_em         timestamptz not null default now(),
  constraint pedidos_erp_itens_quantidade_check check (quantidade > 0)
);

comment on table public.pedidos_erp_itens is
  'Itens dos pedidos de venda da Olist (somente leitura), para dizer em qual canal saiu cada baixa do estoque no histórico de Lotes e validades. Kit vira uma linha por cerveja.';
comment on column public.pedidos_erp_itens.quantidade is 'Unidades deste produto no pedido (no kit: kits vendidos × unidades da cerveja em cada kit).';
comment on column public.pedidos_erp_itens.movimento_id is 'Evento "leitura_olist" de lote_movimentos (a baixa) que este item explicou.';

create index pedidos_erp_itens_pedido_idx on public.pedidos_erp_itens (pedido_id);
create index pedidos_erp_itens_a_conferir_idx on public.pedidos_erp_itens (olist_produto_id) where movimento_id is null;
create index pedidos_erp_itens_movimento_idx on public.pedidos_erp_itens (movimento_id) where movimento_id is not null;
create index pedidos_erp_sem_itens_idx on public.pedidos_erp (data_pedido) where itens_lidos_em is null;

alter table public.pedidos_erp_itens enable row level security;

create policy "Equipe lê os itens dos pedidos do ERP"
  on public.pedidos_erp_itens for select to authenticated
  using ((select public.eh_membro_equipe()));

-- Os itens nascem e mudam pelas funções abaixo (servidor): a equipe só lê.
revoke all on public.pedidos_erp_itens from anon, authenticated;
grant select on public.pedidos_erp_itens to authenticated;
grant select, insert, update, delete on public.pedidos_erp_itens to service_role;

comment on column public.lote_movimentos.detalhes is
  'O que mudou, campo a campo (antes e depois), e outras informações do evento. Numa baixa (leitura_olist com quantidade negativa): "vendas" (onde foi vendida: canal, pedido da Olist ou Caixa VIP, unidades), "vendas_sem_pedido" (unidades sem pedido encontrado) e "vendas_conferidas_em".';

-- 1) Há baixa esperando a conferência? ------------------------------------------------------------

/**
 * Quantas baixas do histórico ainda não tiveram o canal conferido e desde que dia a rotina
 * precisa dos pedidos da Olist (o dia da leitura anterior à baixa mais antiga, com 3 h de
 * folga para a virada do dia). Sem baixa pendente, a rotina não consulta a Olist.
 * "agora" é o relógio do banco: a rotina lista os pedidos DEPOIS desta chamada e confere só as
 * baixas registradas até aqui (as que vierem depois ficam para a próxima rodada).
 */
create function public.baixas_dos_lotes_a_conferir()
returns table (quantas integer, desde date, agora timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::integer,
         min(((coalesce((m.detalhes ->> 'leitura_anterior_em')::timestamptz, m.criado_em - interval '2 hours') - interval '3 hours')
              at time zone 'America/Sao_Paulo')::date),
         now()
  from public.lote_movimentos m
  where m.tipo = 'leitura_olist'
    and m.quantidade < 0
    and m.origem is distinct from 'alteracao_direta'
    and not (m.detalhes ? 'vendas_conferidas_em')
    and m.criado_em > now() - interval '30 days';
$$;

-- 2) O servidor grava os itens de um pedido lido na Olist ------------------------------------------

/**
 * Grava os itens de um pedido (uma vez só) e marca o pedido como lido. p_itens:
 *   [{ "olist_produto_id": 123, "sku": "IPA-473", "quantidade": 2,
 *      "kit_olist_id": 456, "kit_sku": "KIT-2", "kit_nome": "Kit ..." }, ...]   -- kit_* só em kit
 * Lista vazia = pedido sem produto que interesse (fica só marcado como lido).
 * Devolve false se o pedido não existe mais ou já tinha sido lido.
 */
create function public.gravar_itens_do_pedido_erp(p_pedido_id bigint, p_numero_ecommerce text, p_itens jsonb)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Trava o pedido: duas rodadas ao mesmo tempo não gravam os itens em dobro.
  perform 1 from public.pedidos_erp where id = p_pedido_id and itens_lidos_em is null for update;
  if not found then
    return false;
  end if;

  insert into public.pedidos_erp_itens (pedido_id, olist_produto_id, sku, quantidade, kit_olist_id, kit_sku, kit_nome)
  select p_pedido_id, (i ->> 'olist_produto_id')::bigint, nullif(btrim(i ->> 'sku'), ''), (i ->> 'quantidade')::numeric,
         (i ->> 'kit_olist_id')::bigint, nullif(btrim(i ->> 'kit_sku'), ''), nullif(btrim(i ->> 'kit_nome'), '')
  from jsonb_array_elements(coalesce(p_itens, '[]'::jsonb)) i
  where (i ->> 'olist_produto_id')::bigint > 0
    and (i ->> 'quantidade')::numeric > 0;

  update public.pedidos_erp
  set itens_lidos_em = now(), numero_ecommerce = nullif(btrim(p_numero_ecommerce), '')
  where id = p_pedido_id;
  return true;
end;
$$;

-- 3) De qual venda veio cada baixa -----------------------------------------------------------------

/**
 * Confere as baixas do histórico registradas até p_ate (o "agora" de baixas_dos_lotes_a_conferir,
 * de antes de a rotina listar os pedidos da Olist) e grava, em cada uma, onde a cerveja foi
 * vendida. Da mais antiga para a mais nova:
 *   1. pré-venda do Grupo VIP: saídas que o CRM lançou na Olist entre as duas leituras;
 *   2. pedidos da Olist com a cerveja (sozinha ou dentro de um kit), feitos do dia da leitura
 *      anterior ao dia desta leitura, do mais antigo para o mais novo, ainda sem baixa. Pedido
 *      com mais unidades do que falta explicar não é desta baixa. Pedido cancelado fica por
 *      último (o estoque dele saiu quando o pedido nasceu) e sai marcado como "cancelado".
 * O que sobrar fica em "vendas_sem_pedido" (ajuste ou lançamento manual feito na Olist).
 * Se ainda falta ler os itens de algum pedido daqueles dias, para ali e continua na próxima
 * rodada (a ordem importa: cada item de pedido explica uma baixa só).
 * Devolve quantas baixas foram conferidas.
 */
create function public.conferir_vendas_das_baixas_dos_lotes(p_ate timestamptz)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_m       record;
  v_i       record;
  v_antes   timestamptz;
  v_lido    timestamptz;
  v_inicio  date;
  v_fim     date;
  v_falta   numeric;
  v_pega    numeric;
  v_vendas  jsonb;
  v_feitas  integer := 0;
begin
  for v_m in
    select m.id, m.olist_id, m.quantidade, m.criado_em, m.detalhes
    from public.lote_movimentos m
    where m.tipo = 'leitura_olist'
      and m.quantidade < 0
      and m.origem is distinct from 'alteracao_direta'
      and not (m.detalhes ? 'vendas_conferidas_em')
      and m.criado_em > now() - interval '30 days'
      and m.criado_em <= p_ate
    order by m.criado_em, m.id
    for update
  loop
    v_lido   := coalesce((v_m.detalhes ->> 'lido_em')::timestamptz, v_m.criado_em);
    v_antes  := coalesce((v_m.detalhes ->> 'leitura_anterior_em')::timestamptz, v_lido - interval '2 hours');
    v_inicio := ((v_antes - interval '3 hours') at time zone 'America/Sao_Paulo')::date;
    v_fim    := (v_lido at time zone 'America/Sao_Paulo')::date;

    exit when exists (
      select 1 from public.pedidos_erp p
      where p.data_pedido between v_inicio and v_fim and p.itens_lidos_em is null
    );

    v_falta  := -v_m.quantidade;
    v_vendas := '[]'::jsonb;

    -- 1) Pré-venda do Grupo VIP: o que o próprio CRM baixou na Olist entre as duas leituras.
    for v_i in
      select e.pedido_numero, sum(e.quantidade) as quantidade
      from public.movimentos_estoque_olist e
      where e.olist_produto_id = v_m.olist_id
        and e.tipo = 'S'
        and e.status = 'enviado'
        and e.enviado_em > v_antes
        and e.enviado_em <= v_lido
      group by e.pedido_numero
      order by min(e.enviado_em), e.pedido_numero
    loop
      exit when v_falta <= 0;
      v_pega   := least(v_i.quantidade, v_falta);
      v_vendas := v_vendas || jsonb_strip_nulls(jsonb_build_object('canal', 'grupo_vip', 'caixa', v_i.pedido_numero, 'quantidade', v_pega));
      v_falta  := v_falta - v_pega;
    end loop;

    -- 2) Pedidos da Olist (Mercado Livre, Shopee, Shopify...), do mais antigo para o mais novo.
    if v_falta > 0 then
      for v_i in
        select i.id, i.quantidade, i.kit_sku, i.kit_nome, p.id as pedido_id, p.numero, p.canal, p.ecommerce, p.numero_ecommerce, p.data_pedido,
               p.situacao = 2 as cancelado
        from public.pedidos_erp_itens i
        join public.pedidos_erp p on p.id = i.pedido_id
        where i.olist_produto_id = v_m.olist_id
          and i.movimento_id is null
          and p.data_pedido between v_inicio and v_fim
        order by (p.situacao = 2), p.data_pedido, p.numero nulls last, p.id, i.id
        for update of i
      loop
        exit when v_falta <= 0;
        continue when v_i.quantidade > v_falta;
        update public.pedidos_erp_itens set movimento_id = v_m.id where id = v_i.id;
        v_vendas := v_vendas || jsonb_strip_nulls(jsonb_build_object(
          'canal', v_i.canal, 'ecommerce', v_i.ecommerce, 'pedido_id', v_i.pedido_id, 'numero', v_i.numero,
          'numero_ecommerce', v_i.numero_ecommerce, 'data', v_i.data_pedido, 'quantidade', v_i.quantidade,
          'kit_sku', v_i.kit_sku, 'kit_nome', v_i.kit_nome, 'cancelado', case when v_i.cancelado then true end));
        v_falta := v_falta - v_i.quantidade;
      end loop;
    end if;

    update public.lote_movimentos
    set detalhes = detalhes || jsonb_build_object('vendas', v_vendas, 'vendas_sem_pedido', v_falta, 'vendas_conferidas_em', now())
    where id = v_m.id;
    v_feitas := v_feitas + 1;
  end loop;
  return v_feitas;
end;
$$;

-- Segurança ----------------------------------------------------------------------------------

revoke all on function
  public.baixas_dos_lotes_a_conferir(),
  public.gravar_itens_do_pedido_erp(bigint, text, jsonb),
  public.conferir_vendas_das_baixas_dos_lotes(timestamptz)
  from public, anon, authenticated;

-- Só o servidor (rotina /api/cron/olist-estoque) lê os pedidos na Olist e confere as baixas.
grant execute on function
  public.baixas_dos_lotes_a_conferir(),
  public.gravar_itens_do_pedido_erp(bigint, text, jsonb),
  public.conferir_vendas_das_baixas_dos_lotes(timestamptz)
  to service_role;
