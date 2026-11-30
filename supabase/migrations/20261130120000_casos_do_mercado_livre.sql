-- =============================================================================
-- Mercado Livre › Devoluções e estornos: acompanhar o que o Mercado Livre deve devolver
--
-- Pedido do dono da loja (2026-11-29): quando o Mercado Livre promete um estorno — dinheiro,
-- produto voltando, mercadoria avariada, extraviada ou roubada — a equipe esquece ou perde por
-- não ter onde acompanhar. Uma tela separada, só para isso.
--
--   • Um "caso" nasce de uma reclamação do Mercado Livre (mediação, devolução, cancelamento pelo
--     comprador) ou de um envio que não foi entregue (avaria, extravio, roubo, retorno à loja) —
--     estes não viram reclamação, só aparecem no envio.
--   • Para cada caso o CRM lê onde está o DINHEIRO (retido na mediação, com a loja, devolvido ao
--     comprador) e onde está o PRODUTO (com o comprador, voltando, chegou, avariado...), e
--     calcula as PENDÊNCIAS: o que ainda falta acontecer ou conferir.
--   • O que dá para confirmar sozinho (dinheiro liberado) sai da lista sozinho. O que depende de
--     olho (o produto chegou? o crédito prometido caiu?) fica até alguém marcar como conferido.
--   • Promessa que não aparece na API (combinada no atendimento, perda no centro do Full) pode
--     ser anotada à mão: entra na mesma lista, com valor e data prometida, até alguém conferir.
--   • Resumo diário no grupo da equipe (pelo n8n, como os outros alertas) enquanto houver caso
--     para acompanhar.
--   • O CRM só LÊ o Mercado Livre. Responder reclamação continua sendo no Mercado Livre.
-- =============================================================================

create table public.ml_casos (
  id                 uuid primary key default gen_random_uuid(),
  -- "reclamacao:<id>", "envio:<id>" ou "manual:<uuid>": o mesmo caso nunca entra duas vezes.
  chave              text not null unique,
  origem             text not null,
  tipo               text not null,
  claim_id           bigint,
  envio_id           bigint,
  pedido_id          bigint,
  -- Venda na conferência (sem chave estrangeira: a venda pode ser mais antiga que o histórico).
  venda_id           bigint,
  aberto_em          timestamptz not null,
  atualizado_ml_em   timestamptz,
  encerrado_em       timestamptz,
  aberto             boolean not null default false,
  comprador          text,
  produtos           text,
  unidades           integer not null default 0,
  valor              numeric(12,2) not null default 0,
  -- O que o comprador (ou a transportadora) alegou e o que o Mercado Livre diz do caso.
  motivo             text,
  titulo_ml          text,
  texto_ml           text,
  prazo              timestamptz,
  responsavel        text,
  resolucao          text,
  cobertura          boolean not null default false,
  -- Onde está o dinheiro.
  dinheiro           text not null,
  valor_loja         numeric(12,2) not null default 0,
  valor_devolvido    numeric(12,2) not null default 0,
  liberado           boolean not null default false,
  liberacao_em       timestamptz,
  -- Onde está o produto.
  produto            text not null,
  devolucao_status   text,
  devolucao_destino  text,
  -- Acompanhamento.
  desfecho           text not null,
  pendencias         text[] not null default '{}',
  conferido_em       timestamptz,
  conferido_por      uuid references public.perfis (id) on delete set null,
  -- As pendências que existiam quando a equipe conferiu: só uma pendência NOVA reabre o caso.
  conferido_pendencias text[],
  nota               text,
  -- Só nos casos anotados à mão: quem anotou.
  criado_por         uuid references public.perfis (id) on delete set null,
  sincronizado_em    timestamptz not null default now(),
  criado_em          timestamptz not null default now(),
  constraint ml_casos_origem_check check (origem in ('reclamacao', 'envio', 'manual')),
  constraint ml_casos_tipo_check check (tipo in ('mediacao', 'devolucao', 'cancelamento', 'avaria', 'extravio', 'roubo', 'retorno', 'outro')),
  constraint ml_casos_dinheiro_check check (dinheiro in ('retido', 'com_a_loja', 'devolvido', 'parcial', 'indefinido')),
  constraint ml_casos_produto_check check (
    produto in ('com_o_comprador', 'aguardando_postagem', 'voltando', 'voltou', 'devolucao_cancelada', 'nao_enviado', 'avariado', 'extraviado', 'roubado', 'indefinido')
  ),
  constraint ml_casos_desfecho_check check (
    desfecho in ('em_andamento', 'ml_cobriu', 'venda_mantida', 'venda_desfeita', 'perda', 'reembolso_parcial')
  ),
  constraint ml_casos_nota_check check (nota is null or length(nota) <= 2000)
);

comment on table public.ml_casos is 'Devoluções e estornos do Mercado Livre: reclamações, envios não entregues e promessas anotadas à mão, com a situação do dinheiro, do produto e o que falta conferir.';
comment on column public.ml_casos.valor_loja is 'Quanto ficou (ou vai ficar) com a loja nesta venda.';
comment on column public.ml_casos.valor_devolvido is 'Quanto foi devolvido ao comprador saindo da venda da loja.';
comment on column public.ml_casos.pendencias is 'O que falta acontecer ou conferir: responder, dinheiro_retido, dinheiro_a_liberar, produto_voltando, conferir_produto, conferir_credito, analise_ml, sem_cobertura.';
comment on column public.ml_casos.conferido_em is 'Quando alguém da equipe marcou o caso como conferido (sai da lista "para acompanhar").';

create index ml_casos_aberto_idx on public.ml_casos (aberto_em desc);
create index ml_casos_acompanhar_idx on public.ml_casos (aberto_em desc) where conferido_em is null and cardinality(pendencias) > 0;
create index ml_casos_venda_idx on public.ml_casos (venda_id);

-- Estado da leitura dos casos e o resumo diário ---------------------------------------------------

alter table public.ml_conferencia
  add column casos_lidos_ate         timestamptz,
  add column casos_sincronizado_em   timestamptz,
  add column casos_erro              text,
  add column casos_resumo_diario     boolean not null default true;

comment on column public.ml_conferencia.casos_lidos_ate is 'Devoluções e estornos: reclamações mexidas até este instante já foram lidas (nulo = histórico por importar).';
comment on column public.ml_conferencia.casos_resumo_diario is 'Mandar no grupo da equipe, uma vez por dia, o resumo dos casos para acompanhar.';

grant update (casos_resumo_diario) on public.ml_conferencia to authenticated;

-- O resumo diário usa a mesma fila de alertas do Mercado Livre (n8n → grupo da equipe).
alter table public.ml_alertas drop constraint ml_alertas_tipo_check;
alter table public.ml_alertas add constraint ml_alertas_tipo_check
  check (tipo in ('pergunta', 'mensagem', 'reclamacao', 'teste', 'resumo_casos'));

-- Gravar um caso lido do Mercado Livre -------------------------------------------------------------

/**
 * Grava (ou atualiza) o caso. A conferência da equipe é preservada, a menos que tenha surgido
 * uma pendência nova depois dela — aí o caso volta para a lista. `p_historico`: na primeira
 * importação, caso encerrado há mais de 30 dias já entra como conferido — menos quando ainda há
 * dinheiro a esclarecer (crédito prometido, análise do Mercado Livre, perda sem cobertura): esses
 * são justamente os que se perdem. Só o servidor chama.
 */
create or replace function public.gravar_caso_ml(p_caso jsonb, p_historico boolean default false)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.ml_casos;
  v_antigo boolean;
begin
  c := jsonb_populate_record(null::public.ml_casos, p_caso);
  if c.chave is null then
    raise exception 'Caso sem chave.' using errcode = 'P0001';
  end if;
  v_antigo := coalesce(p_historico, false) and not coalesce(c.aberto, false)
              and coalesce(c.encerrado_em, c.aberto_em) < now() - interval '30 days'
              and not (coalesce(c.pendencias, '{}') && array['conferir_credito', 'analise_ml', 'sem_cobertura']);

  insert into public.ml_casos as m (
    chave, origem, tipo, claim_id, envio_id, pedido_id, venda_id, aberto_em, atualizado_ml_em, encerrado_em, aberto,
    comprador, produtos, unidades, valor, motivo, titulo_ml, texto_ml, prazo, responsavel, resolucao, cobertura,
    dinheiro, valor_loja, valor_devolvido, liberado, liberacao_em, produto, devolucao_status, devolucao_destino,
    desfecho, pendencias, conferido_em, conferido_pendencias, nota
  ) values (
    c.chave, c.origem, c.tipo, c.claim_id, c.envio_id, c.pedido_id, c.venda_id, c.aberto_em, c.atualizado_ml_em, c.encerrado_em,
    coalesce(c.aberto, false), c.comprador, c.produtos, coalesce(c.unidades, 0), coalesce(c.valor, 0), c.motivo, c.titulo_ml, c.texto_ml,
    c.prazo, c.responsavel, c.resolucao, coalesce(c.cobertura, false),
    c.dinheiro, coalesce(c.valor_loja, 0), coalesce(c.valor_devolvido, 0), coalesce(c.liberado, false), c.liberacao_em,
    c.produto, c.devolucao_status, c.devolucao_destino, c.desfecho, coalesce(c.pendencias, '{}'),
    case when v_antigo then now() end,
    case when v_antigo then coalesce(c.pendencias, '{}') end,
    case when v_antigo then 'Caso antigo: entrou do histórico já como conferido.' end
  )
  on conflict (chave) do update set
    tipo = excluded.tipo, claim_id = excluded.claim_id, envio_id = excluded.envio_id, pedido_id = excluded.pedido_id,
    venda_id = excluded.venda_id, aberto_em = excluded.aberto_em, atualizado_ml_em = excluded.atualizado_ml_em,
    encerrado_em = excluded.encerrado_em, aberto = excluded.aberto, comprador = excluded.comprador, produtos = excluded.produtos,
    unidades = excluded.unidades, valor = excluded.valor, motivo = excluded.motivo, titulo_ml = excluded.titulo_ml,
    texto_ml = excluded.texto_ml, prazo = excluded.prazo, responsavel = excluded.responsavel, resolucao = excluded.resolucao,
    cobertura = excluded.cobertura, dinheiro = excluded.dinheiro, valor_loja = excluded.valor_loja,
    valor_devolvido = excluded.valor_devolvido, liberado = excluded.liberado, liberacao_em = excluded.liberacao_em,
    produto = excluded.produto, devolucao_status = excluded.devolucao_status, devolucao_destino = excluded.devolucao_destino,
    desfecho = excluded.desfecho, pendencias = excluded.pendencias,
    -- Pendência que não existia quando a equipe conferiu: o caso volta para a lista. (Compara com
    -- o que foi conferido, não com a última leitura: uma leitura incompleta não reabre o caso.)
    conferido_em = case when m.conferido_em is not null and not (excluded.pendencias <@ coalesce(m.conferido_pendencias, m.pendencias)) then null else m.conferido_em end,
    conferido_por = case when m.conferido_em is not null and not (excluded.pendencias <@ coalesce(m.conferido_pendencias, m.pendencias)) then null else m.conferido_por end,
    conferido_pendencias = case when m.conferido_em is not null and not (excluded.pendencias <@ coalesce(m.conferido_pendencias, m.pendencias)) then null else m.conferido_pendencias end,
    sincronizado_em = now();
end;
$$;

-- A equipe marca como conferido (com uma nota) ou reabre ----------------------------------------------

create or replace function public.conferir_caso_ml(p_id uuid, p_nota text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.eh_membro_equipe() then
    raise exception 'Você não tem permissão para esta ação.' using errcode = '42501';
  end if;
  update public.ml_casos
  set conferido_em = now(), conferido_por = auth.uid(), conferido_pendencias = pendencias,
      nota = nullif(btrim(left(coalesce(p_nota, ''), 2000)), '')
  where id = p_id;
  if not found then
    raise exception 'Caso não encontrado.' using errcode = 'P0001';
  end if;
end;
$$;

create or replace function public.reabrir_caso_ml(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.eh_membro_equipe() then
    raise exception 'Você não tem permissão para esta ação.' using errcode = '42501';
  end if;
  update public.ml_casos set conferido_em = null, conferido_por = null, conferido_pendencias = null where id = p_id;
  if not found then
    raise exception 'Caso não encontrado.' using errcode = 'P0001';
  end if;
end;
$$;

-- Segurança ----------------------------------------------------------------------------------

alter table public.ml_casos enable row level security;

create policy "Equipe vê as devoluções e estornos do Mercado Livre"
  on public.ml_casos for select to authenticated
  using ((select public.eh_membro_equipe()));

revoke all on public.ml_casos from anon, authenticated;
grant select on public.ml_casos to authenticated;
grant select, insert, update, delete on public.ml_casos to service_role;

revoke all on function public.gravar_caso_ml(jsonb, boolean), public.conferir_caso_ml(uuid, text), public.reabrir_caso_ml(uuid)
  from public, anon, authenticated;
grant execute on function public.gravar_caso_ml(jsonb, boolean) to service_role;
grant execute on function public.conferir_caso_ml(uuid, text), public.reabrir_caso_ml(uuid) to authenticated, service_role;
