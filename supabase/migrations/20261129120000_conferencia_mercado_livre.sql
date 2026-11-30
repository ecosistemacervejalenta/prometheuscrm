-- =============================================================================
-- Mercado Livre: conferência de vendas (quanto o ML pagou × custo na Olist)
--
-- Pedido do dono da loja (2026-11-29): um painel com cada venda do Mercado Livre mostrando
-- quanto o Mercado Livre pagou no final e o preço de custo dos produtos na Olist, para não
-- vender com prejuízo — tudo lido direto da fonte. Venda (ou produto) com prejuízo avisa por
-- WhatsApp os números cadastrados em Mercado Livre › Avisos e ajustes (os números ficam só no
-- banco, não neste repositório).
--
--   • "Venda" = o carrinho do Mercado Livre (pack) ou o pedido, quando não há carrinho: o frete
--     é um só por carrinho, então a conta só fecha por venda.
--   • Quanto o ML paga: o pagamento no Mercado Pago informa o líquido (net_received_amount) e
--     cada cobrança (tarifa de venda, custo por cobrar, taxa de recebimento, frete). Enquanto o
--     frete não foi descontado (venda nova), o frete previsto do envio já entra na conta.
--   • Custo: catálogo de custos lido da Olist (olist_custos — preço de custo; se vazio, custo
--     médio; kit sem custo = soma das cervejas). O custo fica congelado na venda.
--   • Resultado = ML paga − custo dos produtos − imposto (%, opcional) − custo extra por venda
--     (embalagem, opcional). Prejuízo = resultado negativo, na venda ou em um produto dela
--     (frete rateado pelo valor).
--   • Aviso: uma vez por venda, só para vendas feitas depois de ligar a conferência (o histórico
--     importado não avisa). Quem manda é o WhatsApp da loja (uazapi), direto pelo CRM.
--   • O CRM só LÊ o Mercado Livre e a Olist aqui. Nada é alterado em nenhum dos dois.
-- =============================================================================

-- Parâmetros, avisos e estado da sincronização (linha única) ---------------------------------

create table public.ml_conferencia (
  id                      smallint primary key default 1 check (id = 1),
  -- Parâmetros do cálculo (0 = não entra na conta).
  imposto_percentual      numeric(5,2)  not null default 0 check (imposto_percentual >= 0 and imposto_percentual <= 100),
  custo_extra_venda       numeric(10,2) not null default 0 check (custo_extra_venda >= 0),
  custo_flex              numeric(10,2) not null default 0 check (custo_flex >= 0),
  -- Avisos de prejuízo no WhatsApp.
  aviso_ativo             boolean       not null default true,
  aviso_numeros           text[]        not null default '{}',
  avisar_desde            timestamptz   not null default now(),
  -- Sincronização com o Mercado Livre.
  importar_desde          date          not null default ((now() at time zone 'America/Sao_Paulo')::date - 60),
  historico_ate           timestamptz,
  historico_concluido_em  timestamptz,
  atualizadas_ate         timestamptz,
  sincronizado_em         timestamptz,
  sincronizando_desde     timestamptz,
  erro                    text,
  -- Catálogo de custos da Olist.
  custos_lidos_em         timestamptz,
  custos_erro             text,
  atualizado_em           timestamptz   not null default now(),
  constraint ml_conferencia_numeros_check check (
    cardinality(aviso_numeros) <= 5 and array_to_string(aviso_numeros, ',') ~ '^(\d{12,15}(,\d{12,15})*)?$'
  )
);

comment on table public.ml_conferencia is 'Conferência de vendas do Mercado Livre: parâmetros do cálculo, números avisados em caso de prejuízo e estado da sincronização.';
comment on column public.ml_conferencia.imposto_percentual is 'Imposto sobre o valor dos produtos (ex.: Simples). 0 = não entra na conta.';
comment on column public.ml_conferencia.custo_extra_venda is 'Custo fixo por venda (embalagem, etiqueta). 0 = não entra na conta.';
comment on column public.ml_conferencia.custo_flex is 'Custo da entrega nas vendas Flex (entregador por conta da loja). 0 = não entra na conta.';
comment on column public.ml_conferencia.avisar_desde is 'Só vendas feitas a partir daqui avisam no WhatsApp (o histórico importado não avisa).';
comment on column public.ml_conferencia.historico_ate is 'Histórico: já importou as vendas criadas até este instante.';
comment on column public.ml_conferencia.atualizadas_ate is 'Marca-d''água das atualizações de pedidos já lidas.';

create trigger ml_conferencia_atualizado_em
  before update on public.ml_conferencia
  for each row execute function public.definir_atualizado_em();

insert into public.ml_conferencia (id) values (1) on conflict (id) do nothing;

-- Catálogo de custos da Olist ------------------------------------------------------------------

create table public.olist_custos (
  olist_id              bigint primary key,
  sku                   text,
  nome                  text not null,
  -- S simples · K kit · V variação · P pai de variações.
  tipo                  text,
  -- A ativo · I inativo · E excluído.
  situacao              text,
  preco_custo           numeric(12,4) not null default 0,
  custo_medio           numeric(12,4) not null default 0,
  -- Kit sem preço de custo: as cervejas que o compõem [{olist_id, sku, nome, quantidade}].
  componentes           jsonb,
  componentes_lidos_em  timestamptz,
  lido_em               timestamptz not null default now()
);

comment on table public.olist_custos is 'Custo de cada produto na Olist (somente leitura), para conferir o resultado das vendas do Mercado Livre.';

create index olist_custos_sku_idx on public.olist_custos (sku);

-- Vendas ---------------------------------------------------------------------------------------

create table public.ml_vendas (
  -- Carrinho (pack) do Mercado Livre, ou o pedido quando a venda não tem carrinho.
  id                  bigint primary key,
  pack_id             bigint,
  pedidos             bigint[] not null,
  vendida_em          timestamptz not null,
  comprador           text,
  status              text not null,
  unidades            integer not null default 0,
  -- Lado do Mercado Livre.
  valor_produtos      numeric(12,2) not null default 0,
  frete_comprador     numeric(12,2) not null default 0,
  pago_comprador      numeric(12,2) not null default 0,
  tarifas             numeric(12,2) not null default 0,
  frete_total         numeric(12,2) not null default 0,
  frete_loja          numeric(12,2) not null default 0,
  frete_descontado    boolean not null default false,
  outros_ajustes      numeric(12,2) not null default 0,
  reembolsado         numeric(12,2) not null default 0,
  liquido_ml          numeric(12,2) not null default 0,
  liquido             numeric(12,2) not null default 0,
  liberacao_em        timestamptz,
  liberado            boolean not null default false,
  valores_finais      boolean not null default false,
  logistica           text,
  envio_id            bigint,
  envio_status        text,
  cobrancas           jsonb not null default '[]',
  -- Lado da loja.
  custo_produtos      numeric(12,2),
  itens_sem_custo     integer not null default 0,
  imposto             numeric(12,2) not null default 0,
  custo_extra         numeric(12,2) not null default 0,
  resultado           numeric(12,2),
  margem              numeric(9,4),
  situacao            text not null,
  itens_com_prejuizo  integer not null default 0,
  revisar             text,
  -- Aviso de prejuízo (uma vez por venda).
  aviso_em            timestamptz,
  busca               text,
  atualizada_ml_em    timestamptz,
  sincronizada_em     timestamptz not null default now(),
  criado_em           timestamptz not null default now(),
  constraint ml_vendas_status_check check (status in ('paga', 'pendente', 'cancelada')),
  constraint ml_vendas_situacao_check check (situacao in ('lucro', 'prejuizo', 'sem_custo', 'pendente', 'cancelada'))
);

comment on table public.ml_vendas is 'Vendas do Mercado Livre conferidas: quanto o ML paga (líquido), custo na Olist e resultado. Uma linha por carrinho/pedido.';
comment on column public.ml_vendas.tarifas is 'Tarifa de venda + custo por cobrar no Mercado Pago + taxa de recebimento.';
comment on column public.ml_vendas.frete_total is 'Frete cobrado pelo Mercado Livre nesta venda (ou o previsto, enquanto não foi descontado).';
comment on column public.ml_vendas.frete_loja is 'Parte do frete que fica com a loja: frete_total − o que o comprador pagou de frete.';
comment on column public.ml_vendas.outros_ajustes is 'Diferença não explicada por tarifa e frete (impostos retidos, descontos, bônus). Positivo = desconto.';
comment on column public.ml_vendas.liquido_ml is 'Líquido que o Mercado Pago informa hoje (net_received_amount somado).';
comment on column public.ml_vendas.liquido is 'Quanto o Mercado Livre paga no final: liquido_ml menos o frete ainda não descontado.';
comment on column public.ml_vendas.valores_finais is 'Frete já descontado (ou sem frete) e dinheiro liberado: o líquido não muda mais.';
comment on column public.ml_vendas.cobrancas is 'Cobranças do Mercado Pago por pagamento [{pagamento, nome, tipo, valor, credito}].';
comment on column public.ml_vendas.revisar is 'Algo fora do comum que pede conferência manual (ex.: reembolso parcial).';

create index ml_vendas_vendida_idx on public.ml_vendas (vendida_em desc);
create index ml_vendas_situacao_idx on public.ml_vendas (situacao, vendida_em desc);
create index ml_vendas_reconferir_idx on public.ml_vendas (sincronizada_em) where not valores_finais and status <> 'cancelada';

create table public.ml_venda_itens (
  id              uuid primary key default gen_random_uuid(),
  venda_id        bigint not null references public.ml_vendas (id) on delete cascade,
  pedido_id       bigint not null,
  linha           integer not null default 0,
  item_id         text,
  titulo          text not null,
  sku             text,
  tipo_anuncio    text,
  quantidade      integer not null,
  preco_unitario  numeric(12,2) not null default 0,
  valor           numeric(12,2) not null default 0,
  tarifa          numeric(12,2) not null default 0,
  frete           numeric(12,2) not null default 0,
  outros          numeric(12,2) not null default 0,
  imposto         numeric(12,2) not null default 0,
  custo_extra     numeric(12,2) not null default 0,
  -- Custo na Olist, congelado quando a venda foi conferida.
  olist_id        bigint,
  custo_unitario  numeric(12,4),
  custo_origem    text,
  custo           numeric(12,2),
  resultado       numeric(12,2),
  cancelado       boolean not null default false,
  constraint ml_venda_itens_linha_key unique (venda_id, pedido_id, linha),
  constraint ml_venda_itens_origem_check check (custo_origem is null or custo_origem in ('preco_custo', 'custo_medio', 'kit'))
);

comment on table public.ml_venda_itens is 'Produtos de cada venda do Mercado Livre, com tarifa, frete rateado pelo valor, custo da Olist e resultado.';

create index ml_venda_itens_venda_idx on public.ml_venda_itens (venda_id);
create index ml_venda_itens_sku_idx on public.ml_venda_itens (sku);

-- Avisos de prejuízo -----------------------------------------------------------------------------

create table public.ml_avisos_prejuizo (
  id          uuid primary key default gen_random_uuid(),
  venda_id    bigint references public.ml_vendas (id) on delete cascade,
  numero      text not null,
  mensagem    text not null,
  status      text not null default 'pendente',
  tentativas  integer not null default 0,
  erro        text,
  enviado_em  timestamptz,
  teste       boolean not null default false,
  criado_por  uuid references public.perfis (id) on delete set null,
  criado_em   timestamptz not null default now(),
  constraint ml_avisos_prejuizo_status_check check (status in ('pendente', 'enviado', 'falhou'))
);

comment on table public.ml_avisos_prejuizo is 'Avisos de venda com prejuízo mandados por WhatsApp (um por venda e número) e os testes da tela.';

create unique index ml_avisos_prejuizo_venda_numero_key on public.ml_avisos_prejuizo (venda_id, numero) where venda_id is not null;
create index ml_avisos_prejuizo_criado_idx on public.ml_avisos_prejuizo (criado_em desc);
create index ml_avisos_prejuizo_fila_idx on public.ml_avisos_prejuizo (criado_em) where status = 'pendente';

-- Gravar uma venda conferida (venda + itens, numa transação) ------------------------------------

/**
 * Grava a venda e troca os itens dela. Não mexe em aviso_em nem em criado_em de quem já existe.
 * Só o servidor chama (service role).
 */
create or replace function public.gravar_venda_ml(p_venda jsonb, p_itens jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.ml_vendas;
begin
  v := jsonb_populate_record(null::public.ml_vendas, p_venda);
  if v.id is null then
    raise exception 'Venda sem id.' using errcode = 'P0001';
  end if;

  insert into public.ml_vendas as m (
    id, pack_id, pedidos, vendida_em, comprador, status, unidades,
    valor_produtos, frete_comprador, pago_comprador, tarifas, frete_total, frete_loja, frete_descontado,
    outros_ajustes, reembolsado, liquido_ml, liquido, liberacao_em, liberado, valores_finais,
    logistica, envio_id, envio_status, cobrancas,
    custo_produtos, itens_sem_custo, imposto, custo_extra, resultado, margem, situacao, itens_com_prejuizo,
    revisar, busca, atualizada_ml_em, sincronizada_em
  ) values (
    v.id, v.pack_id, coalesce(v.pedidos, '{}'), v.vendida_em, v.comprador, v.status, coalesce(v.unidades, 0),
    coalesce(v.valor_produtos, 0), coalesce(v.frete_comprador, 0), coalesce(v.pago_comprador, 0), coalesce(v.tarifas, 0),
    coalesce(v.frete_total, 0), coalesce(v.frete_loja, 0), coalesce(v.frete_descontado, false),
    coalesce(v.outros_ajustes, 0), coalesce(v.reembolsado, 0), coalesce(v.liquido_ml, 0), coalesce(v.liquido, 0),
    v.liberacao_em, coalesce(v.liberado, false), coalesce(v.valores_finais, false),
    v.logistica, v.envio_id, v.envio_status, coalesce(v.cobrancas, '[]'::jsonb),
    v.custo_produtos, coalesce(v.itens_sem_custo, 0), coalesce(v.imposto, 0), coalesce(v.custo_extra, 0), v.resultado, v.margem,
    v.situacao, coalesce(v.itens_com_prejuizo, 0),
    v.revisar, v.busca, v.atualizada_ml_em, now()
  )
  on conflict (id) do update set
    pack_id = excluded.pack_id, pedidos = excluded.pedidos, vendida_em = excluded.vendida_em, comprador = excluded.comprador,
    status = excluded.status, unidades = excluded.unidades,
    valor_produtos = excluded.valor_produtos, frete_comprador = excluded.frete_comprador, pago_comprador = excluded.pago_comprador,
    tarifas = excluded.tarifas, frete_total = excluded.frete_total, frete_loja = excluded.frete_loja,
    frete_descontado = excluded.frete_descontado, outros_ajustes = excluded.outros_ajustes, reembolsado = excluded.reembolsado,
    liquido_ml = excluded.liquido_ml, liquido = excluded.liquido, liberacao_em = excluded.liberacao_em, liberado = excluded.liberado,
    valores_finais = excluded.valores_finais, logistica = excluded.logistica, envio_id = excluded.envio_id,
    envio_status = excluded.envio_status, cobrancas = excluded.cobrancas,
    custo_produtos = excluded.custo_produtos, itens_sem_custo = excluded.itens_sem_custo, imposto = excluded.imposto,
    custo_extra = excluded.custo_extra, resultado = excluded.resultado, margem = excluded.margem, situacao = excluded.situacao,
    itens_com_prejuizo = excluded.itens_com_prejuizo, revisar = excluded.revisar, busca = excluded.busca,
    atualizada_ml_em = excluded.atualizada_ml_em, sincronizada_em = now();

  delete from public.ml_venda_itens where venda_id = v.id;

  insert into public.ml_venda_itens (
    venda_id, pedido_id, linha, item_id, titulo, sku, tipo_anuncio, quantidade, preco_unitario, valor, tarifa, frete, outros,
    imposto, custo_extra, olist_id, custo_unitario, custo_origem, custo, resultado, cancelado
  )
  select
    v.id, i.pedido_id, coalesce(i.linha, 0), i.item_id, coalesce(nullif(btrim(i.titulo), ''), 'Produto'), nullif(btrim(i.sku), ''),
    i.tipo_anuncio, coalesce(i.quantidade, 1), coalesce(i.preco_unitario, 0), coalesce(i.valor, 0), coalesce(i.tarifa, 0),
    coalesce(i.frete, 0), coalesce(i.outros, 0), coalesce(i.imposto, 0), coalesce(i.custo_extra, 0),
    i.olist_id, i.custo_unitario, i.custo_origem, i.custo, i.resultado, coalesce(i.cancelado, false)
  from jsonb_to_recordset(coalesce(p_itens, '[]'::jsonb)) as i(
    pedido_id bigint, linha integer, item_id text, titulo text, sku text, tipo_anuncio text, quantidade integer,
    preco_unitario numeric, valor numeric, tarifa numeric, frete numeric, outros numeric, imposto numeric, custo_extra numeric,
    olist_id bigint, custo_unitario numeric, custo_origem text, custo numeric, resultado numeric, cancelado boolean
  );
end;
$$;

-- Avisos de prejuízo: nascem uma vez por venda ---------------------------------------------------

/**
 * Se a venda ainda não avisou, é de depois de `avisar_desde` e os avisos estão ligados, marca a
 * venda como avisada e cria um aviso pendente para cada número. Devolve os avisos criados (o
 * servidor manda pelo WhatsApp). Duas rodadas ao mesmo tempo: só uma cria.
 */
create or replace function public.registrar_avisos_prejuizo(p_venda_id bigint, p_mensagem text)
returns setof public.ml_avisos_prejuizo
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_config public.ml_conferencia;
begin
  select * into v_config from public.ml_conferencia where id = 1;
  if not found or not v_config.aviso_ativo or cardinality(v_config.aviso_numeros) = 0 then
    return;
  end if;

  update public.ml_vendas
  set aviso_em = now()
  where id = p_venda_id and aviso_em is null and vendida_em >= v_config.avisar_desde and status = 'paga';
  if not found then
    return;
  end if;

  return query
    insert into public.ml_avisos_prejuizo (venda_id, numero, mensagem)
    select p_venda_id, n, p_mensagem from unnest(v_config.aviso_numeros) as n
    on conflict (venda_id, numero) where venda_id is not null do nothing
    returning *;
end;
$$;

-- Resultado por produto no período (aba Produtos) ------------------------------------------------

create or replace function public.ml_resultado_por_produto(p_inicio timestamptz, p_fim timestamptz)
returns table (
  sku text, titulo text, olist_id bigint, vendas bigint, unidades bigint, vendido numeric, tarifas numeric, frete numeric,
  custo numeric, resultado numeric, vendas_com_prejuizo bigint, sem_custo boolean, custo_unitario numeric, ultima_venda timestamptz
)
language sql
stable
set search_path = ''
as $$
  select
    coalesce(i.sku, i.item_id, i.titulo) as sku,
    (array_agg(i.titulo order by v.vendida_em desc))[1] as titulo,
    (array_agg(i.olist_id order by v.vendida_em desc) filter (where i.olist_id is not null))[1] as olist_id,
    count(distinct v.id) as vendas,
    sum(i.quantidade)::bigint as unidades,
    sum(i.valor) as vendido,
    sum(i.tarifa) as tarifas,
    sum(i.frete) as frete,
    sum(i.custo) as custo,
    sum(i.resultado) as resultado,
    count(distinct v.id) filter (where i.resultado < 0) as vendas_com_prejuizo,
    bool_or(i.custo is null) as sem_custo,
    (array_agg(i.custo_unitario order by v.vendida_em desc) filter (where i.custo_unitario is not null))[1] as custo_unitario,
    max(v.vendida_em) as ultima_venda
  from public.ml_venda_itens i
  join public.ml_vendas v on v.id = i.venda_id
  where v.status = 'paga' and not i.cancelado
    and v.vendida_em >= p_inicio and v.vendida_em < p_fim
  group by coalesce(i.sku, i.item_id, i.titulo);
$$;

-- Segurança ----------------------------------------------------------------------------------

alter table public.ml_conferencia enable row level security;
alter table public.olist_custos enable row level security;
alter table public.ml_vendas enable row level security;
alter table public.ml_venda_itens enable row level security;
alter table public.ml_avisos_prejuizo enable row level security;

create policy "Equipe vê a conferência do Mercado Livre"
  on public.ml_conferencia for select to authenticated
  using ((select public.eh_membro_equipe()));

create policy "Admin ajusta a conferência do Mercado Livre"
  on public.ml_conferencia for update to authenticated
  using ((select public.eh_admin()))
  with check ((select public.eh_admin()));

create policy "Equipe vê os custos da Olist"
  on public.olist_custos for select to authenticated
  using ((select public.eh_membro_equipe()));

create policy "Equipe vê as vendas do Mercado Livre"
  on public.ml_vendas for select to authenticated
  using ((select public.eh_membro_equipe()));

create policy "Equipe vê os itens das vendas do Mercado Livre"
  on public.ml_venda_itens for select to authenticated
  using ((select public.eh_membro_equipe()));

create policy "Equipe vê os avisos de prejuízo"
  on public.ml_avisos_prejuizo for select to authenticated
  using ((select public.eh_membro_equipe()));

revoke all on public.ml_conferencia, public.olist_custos, public.ml_vendas, public.ml_venda_itens, public.ml_avisos_prejuizo
  from anon, authenticated;
grant select on public.ml_conferencia, public.olist_custos, public.ml_vendas, public.ml_venda_itens, public.ml_avisos_prejuizo
  to authenticated;
-- A tela (admin) só muda os parâmetros e os avisos; a sincronização é do servidor.
grant update (imposto_percentual, custo_extra_venda, custo_flex, aviso_ativo, aviso_numeros) on public.ml_conferencia to authenticated;
grant select, insert, update, delete on public.ml_conferencia, public.olist_custos, public.ml_vendas, public.ml_venda_itens,
  public.ml_avisos_prejuizo to service_role;

revoke all on function public.gravar_venda_ml(jsonb, jsonb), public.registrar_avisos_prejuizo(bigint, text),
  public.ml_resultado_por_produto(timestamptz, timestamptz)
  from public, anon, authenticated;
grant execute on function public.gravar_venda_ml(jsonb, jsonb), public.registrar_avisos_prejuizo(bigint, text) to service_role;
grant execute on function public.ml_resultado_por_produto(timestamptz, timestamptz) to authenticated, service_role;
