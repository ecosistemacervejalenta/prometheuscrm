-- =============================================================================
-- PROMETHEUS CRM · NOTA FISCAL DO GRUPO VIP NA OLIST (para usar o Olist Envios)
--   Pelo pedido do CRM, a equipe cria na Olist o pedido de venda e gera a nota fiscal — só para
--   poder usar o Olist Envios. Decisões do dono da loja (2026-12-16):
--   • cada cerveja do CRM ganha UM produto à parte na Olist, "#VIP <nome>" (SKU "VIP-…"), SEM
--     controle de estoque, reaproveitado nas notas seguintes. Os produtos originais (olist_id)
--     nunca entram nesse pedido: a baixa das cervejas continua sendo a do CRM (estoque_olist) e
--     o pedido da Olist não mexe em estoque nenhum;
--   • o cliente da Olist é achado pelo CPF (ou criado). O CPF fica no cadastro do CRM: o link
--     da pré-venda não pede, a equipe preenche quando precisa da nota;
--   • a nota é gerada e fica pendente: a equipe emite e compra a etiqueta na Olist.
--
--   • produtos.olist_vip_id: o produto #VIP de cada cerveja;
--   • cpf_valido(): confere os dígitos verificadores;
--   • notas_vip_olist: uma linha por pedido do CRM (situação, ids da Olist, erro);
--   • pedir_nota_vip_olist(): a equipe pede (confere CPF, endereço, caixa e frete); o servidor
--     (rotina /api/cron/olist-estoque) faz o resto na Olist;
--   • pedido_erp_mudou_de_situacao(): pedido VIP cancelado na Olist não abre caso nos Lotes
--     (não tem estoque para voltar).
-- =============================================================================

alter table public.produtos
  add column olist_vip_id bigint unique;

comment on column public.produtos.olist_vip_id is
  'Produto "#VIP …" que o CRM criou na Olist só para a nota fiscal do Grupo VIP (sem controle de estoque). Não é o produto original (olist_id).';

-- CPF válido: 11 dígitos, não repetidos, com os dois dígitos verificadores certos. Aceita pontuação.
create function public.cpf_valido(p_cpf text)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_cpf  text := public.somente_digitos(p_cpf);
  v_soma integer;
  v_dv   integer;
begin
  if v_cpf is null or length(v_cpf) <> 11 or v_cpf ~ '^(\d)\1{10}$' then
    return false;
  end if;
  for v_pos in 10..11 loop
    v_soma := 0;
    for i in 1..(v_pos - 1) loop
      v_soma := v_soma + substr(v_cpf, i, 1)::integer * (v_pos + 1 - i);
    end loop;
    v_dv := (v_soma * 10) % 11;
    if v_dv = 10 then
      v_dv := 0;
    end if;
    if v_dv <> substr(v_cpf, v_pos, 1)::integer then
      return false;
    end if;
  end loop;
  return true;
end;
$$;

comment on function public.cpf_valido(text) is 'CPF com 11 dígitos e dígitos verificadores certos (aceita pontuação).';

-- Notas do Grupo VIP na Olist ---------------------------------------------------------------------

create table public.notas_vip_olist (
  pedido_id           uuid primary key references public.pedidos (id) on delete cascade,
  -- pedida: a equipe pediu e o servidor ainda não pegou · enviando: o servidor está falando com a
  -- Olist · pedido_criado: o pedido existe na Olist, a nota não foi gerada · nota_gerada: pronto ·
  -- falhou: o pedido NÃO foi criado na Olist (cliente e produtos #VIP já criados são reaproveitados).
  situacao            text not null check (situacao in ('pedida', 'enviando', 'pedido_criado', 'nota_gerada', 'falhou')),
  pedida_em           timestamptz not null default now(),
  pedida_por          uuid references public.perfis (id) on delete set null,
  iniciada_em         timestamptz,
  olist_contato_id    bigint,
  olist_pedido_id     bigint unique,
  olist_pedido_numero bigint,
  olist_nota_id       bigint,
  olist_nota_numero   text,
  olist_nota_serie    text,
  -- Total do pedido do CRM quando o pedido foi criado na Olist (a tela avisa se mudar depois).
  total_enviado       numeric(12, 2),
  -- Pedidos da Olist deste pedido que foram cancelados lá antes de gerar de novo.
  pedidos_cancelados  bigint[] not null default '{}',
  erro                text,
  -- A Olist não respondeu ao criar o pedido: pode ter criado. Tentar de novo pede confirmação.
  erro_incerto        boolean not null default false,
  concluida_em        timestamptz,
  criado_em           timestamptz not null default now(),
  atualizado_em       timestamptz not null default now()
);

comment on table public.notas_vip_olist is
  'Pedido de venda e nota fiscal que o CRM gerou na Olist para um pedido do Grupo VIP (Olist Envios). Produtos "#VIP" sem estoque.';

create trigger notas_vip_olist_atualizado_em
  before update on public.notas_vip_olist
  for each row execute function public.definir_atualizado_em();

alter table public.notas_vip_olist enable row level security;

create policy "Equipe vê as notas do Grupo VIP"
  on public.notas_vip_olist for select to authenticated
  using ((select public.eh_membro_equipe()));

-- As linhas nascem e mudam por pedir_nota_vip_olist (equipe) e pelo servidor: a equipe só lê.
revoke all on public.notas_vip_olist from anon, authenticated;
grant select on public.notas_vip_olist to authenticated;
grant select, insert, update, delete on public.notas_vip_olist to service_role;

/**
 * A equipe pede a nota de um pedido do Grupo VIP. Confere o que a nota precisa (CPF, endereço
 * completo, caixa fechada, frete definido, itens com cerveja) e deixa a linha "pedida" para o
 * servidor. p_confirmado: a equipe conferiu na Olist que o envio anterior (sem resposta) não
 * criou o pedido.
 */
create function public.pedir_nota_vip_olist(p_pedido uuid, p_confirmado boolean default false)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_p     public.pedidos;
  v_cpf   text;
  v_e     jsonb;
  v_falta text[] := '{}';
  v_sem   text;
  v_n     public.notas_vip_olist;
begin
  if not public.eh_membro_equipe() then
    raise exception 'Você não tem permissão para esta ação.' using errcode = '42501';
  end if;
  select * into v_p from public.pedidos where id = p_pedido for update;
  if not found then
    raise exception 'Pedido não encontrado.';
  end if;
  if v_p.canal <> 'grupo_vip' then
    raise exception 'A nota pela Olist é só para pedidos do Grupo VIP.';
  end if;
  if v_p.status = 'cancelado' then
    raise exception 'Pedido cancelado não gera nota.';
  end if;
  if v_p.caixa = 'aberta' then
    raise exception 'Feche a Caixa VIP antes de gerar a nota: o cliente ainda pode pôr cervejas nela.';
  end if;
  if v_p.frete = 'a_cotar' then
    raise exception 'Informe o frete antes de gerar a nota.';
  end if;

  select cpf into v_cpf from public.clientes where id = v_p.cliente_id;
  if not public.cpf_valido(v_cpf) then
    raise exception 'Falta o CPF do cliente (ou ele está errado): a nota fiscal precisa dele.';
  end if;

  v_e := coalesce(v_p.endereco_entrega, '{}'::jsonb);
  if coalesce(length(public.somente_digitos(v_e ->> 'cep')), 0) <> 8 then v_falta := v_falta || 'CEP'::text; end if;
  if nullif(trim(v_e ->> 'logradouro'), '') is null then v_falta := v_falta || 'rua'::text; end if;
  if nullif(trim(v_e ->> 'numero'), '') is null then v_falta := v_falta || 'número'::text; end if;
  if nullif(trim(v_e ->> 'bairro'), '') is null then v_falta := v_falta || 'bairro'::text; end if;
  if nullif(trim(v_e ->> 'cidade'), '') is null then v_falta := v_falta || 'cidade'::text; end if;
  if coalesce(v_e ->> 'uf', '') !~ '^[A-Z]{2}$' then v_falta := v_falta || 'UF'::text; end if;
  if cardinality(v_falta) > 0 then
    raise exception 'Endereço de entrega incompleto: falta %.', array_to_string(v_falta, ', ');
  end if;

  if not exists (select 1 from public.pedido_itens where pedido_id = p_pedido and quantidade > 0) then
    raise exception 'O pedido não tem itens.';
  end if;
  select string_agg(descricao, ', ') into v_sem
  from public.pedido_itens where pedido_id = p_pedido and quantidade > 0 and produto_id is null;
  if v_sem is not null then
    raise exception 'Item sem cerveja cadastrada no CRM (%): a nota precisa de um produto para cada item.', v_sem;
  end if;

  select * into v_n from public.notas_vip_olist where pedido_id = p_pedido for update;
  if not found then
    insert into public.notas_vip_olist (pedido_id, situacao, pedida_por) values (p_pedido, 'pedida', auth.uid());
    return;
  end if;

  if v_n.situacao in ('pedida', 'enviando') and coalesce(v_n.iniciada_em, v_n.pedida_em) > now() - interval '5 minutes' then
    raise exception 'A nota deste pedido já está sendo gerada na Olist. Espere um instante e recarregue a página.';
  end if;

  -- O pedido da Olist foi cancelado lá: começa de novo (o cliente da Olist é reaproveitado).
  if v_n.olist_pedido_id is not null
     and exists (select 1 from public.pedidos_erp where id = v_n.olist_pedido_id and situacao = 2) then
    update public.notas_vip_olist
    set situacao = 'pedida', pedida_em = now(), pedida_por = auth.uid(), iniciada_em = null,
        pedidos_cancelados = pedidos_cancelados || olist_pedido_id,
        olist_pedido_id = null, olist_pedido_numero = null, olist_nota_id = null, olist_nota_numero = null,
        olist_nota_serie = null, total_enviado = null, erro = null, erro_incerto = false, concluida_em = null
    where pedido_id = p_pedido;
    return;
  end if;

  if v_n.situacao = 'nota_gerada' then
    raise exception 'Este pedido já tem nota na Olist (nº %). Para gerar de novo, cancele o pedido nº % na Olist e espere ele aparecer como cancelado aqui.',
      v_n.olist_nota_numero, v_n.olist_pedido_numero;
  end if;

  -- Servidor que parou no meio sem ter criado o pedido (ou a Olist que não respondeu): pode ter
  -- ficado um pedido lá. Só tenta de novo com a conferência da equipe.
  if (v_n.erro_incerto or (v_n.situacao = 'enviando' and v_n.olist_pedido_id is null)) and not p_confirmado then
    raise exception 'O envio anterior ficou sem resposta da Olist. Confira na Olist se não ficou um pedido com a ordem de compra PRM-% antes de tentar de novo.', v_p.numero;
  end if;

  update public.notas_vip_olist
  set situacao = 'pedida', pedida_em = now(), pedida_por = auth.uid(), iniciada_em = null, erro = null, erro_incerto = false
  where pedido_id = p_pedido;
end;
$$;

-- Pedido VIP cancelado na Olist não é caso dos Lotes ---------------------------------------------

/**
 * Gatilho de pedidos_erp: pedido que passou a cancelado abre o caso; pedido cancelado que voltou a
 * valer fecha o caso que ainda esperava decisão. Pedido que o CRM só conhece já cancelado (criado
 * e cancelado entre duas leituras) só abre caso se for de cancelamentos_desde em diante.
 * Pedido criado pelo CRM só para a nota do Grupo VIP (produtos #VIP, sem estoque) fica de fora.
 */
create or replace function public.pedido_erp_mudou_de_situacao()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_desde timestamptz;
begin
  if exists (
    select 1 from public.notas_vip_olist n
    where n.olist_pedido_id = new.id or new.id = any (n.pedidos_cancelados)
  ) then
    return null;
  end if;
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

-- Segurança ----------------------------------------------------------------------------------------

revoke all on function public.cpf_valido(text), public.pedir_nota_vip_olist(uuid, boolean) from public, anon;
grant execute on function public.cpf_valido(text), public.pedir_nota_vip_olist(uuid, boolean) to authenticated;
grant execute on function public.cpf_valido(text) to service_role;
