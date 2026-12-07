-- =============================================================================
-- PROMETHEUS CRM · O CLIENTE ALTERA AS QUANTIDADES DA CAIXA VIP PELO LINK
--
-- Pedido do dono da loja (2026-12-07): quem já tem cervejas na Caixa VIP quer mudar a
-- quantidade (ou tirar uma cerveja) pelo link. Antes, o "Alterar" só voltava para as
-- cervejas da pré-venda aberta naquele momento; o que já estava na caixa ficava parado.
--
--   • Só caixa sem nenhum pagamento (nem PIX pago, nem baixa da equipe) e ainda não
--     separada (status novo/confirmado). Com pagamento, a mudança passa pela loja (pode
--     ser preciso devolver dinheiro).
--   • Só cervejas de pré-venda ainda ativa: depois que ela fecha, a loja já encomendou.
--   • Aumentar segue as regras da compra (limite por cliente, estoque da pré-venda e da
--     Olist): usa a mesma adicionar_itens_pre_venda. Diminuir ou tirar mexe direto no item;
--     os gatilhos de pedido_itens recalculam o subtotal e devolvem à Olist a diferença.
--   • A caixa não fica vazia: para desistir de tudo, o cliente fala com a loja.
--   • Frete calculado pelo peso (Olist Envios) volta para "a cotar" e é calculado de novo;
--     frete cotado à mão pela equipe fica, com aviso na linha do tempo para conferir.
--   • caixa_publica passa a mandar o id de cada item, se ele pode mudar e até quanto sobe,
--     e se a caixa aceita mudanças (pode_alterar).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Caixa vista pelo cliente: o que dá para mudar
-- -----------------------------------------------------------------------------

create or replace function public.caixa_publica(p_pedido_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  with caixa as (
    select pe.*, s.pago, s.devido,
           (pe.caixa is not null
            and pe.status in ('novo', 'confirmado')
            and pe.status_pagamento in ('pendente', 'cobrado')
            and s.pago = 0) as pode_alterar
    from public.pedidos pe
    cross join lateral public.saldo_pix_pedido(pe) s
    where pe.id = p_pedido_id
  )
  select jsonb_build_object(
    'pedido_id', pe.id,
    'numero', pe.numero,
    'caixa', pe.caixa,
    'status', pe.status,
    'status_pagamento', pe.status_pagamento,
    'frete', pe.frete,
    'frete_calculado', coalesce(pe.frete = 'cotado' and pe.frete_cotacao ->> 'origem' = 'shopify', false),
    'subtotal', pe.subtotal,
    'taxa_entrega', pe.taxa_entrega,
    'desconto', pe.desconto,
    'total', pe.total,
    'pago', pe.pago,
    'devido', pe.devido,
    'pode_alterar', pe.pode_alterar,
    'cliente', jsonb_build_object(
      'primeiro_nome', split_part(trim(c.nome), ' ', 1),
      'tem_email', coalesce(c.email, '') ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$',
      'cidade', pe.endereco_entrega ->> 'cidade',
      'uf', pe.endereco_entrega ->> 'uf',
      'bairro', pe.endereco_entrega ->> 'bairro'
    ),
    'unidades', coalesce((select sum(i.quantidade) from public.pedido_itens i where i.pedido_id = pe.id), 0),
    'previsao_envio', (
      select max(pv.previsao_entrega)
      from public.pedido_itens i
      join public.pre_vendas pv on pv.id = i.pre_venda_id
      where i.pedido_id = pe.id
    ),
    'itens', coalesce((
      select jsonb_agg(jsonb_build_object(
        'item_id', i.id,
        'descricao', i.descricao,
        'quantidade', i.quantidade,
        'total', i.total,
        'pre_venda_id', i.pre_venda_id,
        'pre_venda_titulo', pv.titulo,
        'previsao_entrega', pv.previsao_entrega,
        'imagem_url', pr.imagem_url,
        'editavel', m.editavel,
        'maximo', case when m.editavel then m.maximo else i.quantidade end
      ) order by pv.criado_em nulls last, i.descricao)
      from public.pedido_itens i
      left join public.pre_vendas pv on pv.id = i.pre_venda_id
      left join public.produtos pr on pr.id = i.produto_id
      cross join lateral (
        select
          pe.pode_alterar
            and i.produto_id is not null
            and pv.status = 'ativa'
            and (pv.encerra_em is null or pv.encerra_em > now()) as editavel
      ) e
      left join lateral (
        -- Até quanto o cliente pode subir: o que tem hoje + o que sobra na pré-venda (e na Olist),
        -- sem passar do limite por cliente (contando as outras compras dele nessa pré-venda).
        select e.editavel,
               least(
                 i.quantidade + coalesce(r.restante, 999),
                 coalesce(r.limite_por_cliente - (
                   select coalesce(sum(o.quantidade), 0)
                   from public.pedido_itens o
                   join public.pedidos op on op.id = o.pedido_id
                   where o.pre_venda_id = i.pre_venda_id
                     and o.produto_id = i.produto_id
                     and op.cliente_id = pe.cliente_id
                     and op.status <> 'cancelado'
                     and o.id <> i.id
                 ), 999),
                 999
               )::integer as maximo
        from (select 1) um
        left join public.vw_pre_venda_itens r
          on e.editavel and r.pre_venda_id = i.pre_venda_id and r.produto_id = i.produto_id
      ) m on true
      where i.pedido_id = pe.id
    ), '[]'::jsonb)
  )
  from caixa pe
  join public.clientes c on c.id = pe.cliente_id;
$$;

-- -----------------------------------------------------------------------------
-- O cliente muda as quantidades (service role: o servidor confere antes que o aparelho
-- confirmou o WhatsApp do dono da caixa)
--   p_itens: [{item_id, quantidade}] — a quantidade FINAL de cada item (0 = tirar da caixa).
-- -----------------------------------------------------------------------------

create or replace function public.alterar_itens_caixa(p_pedido_id uuid, p_itens jsonb)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_pedido         public.pedidos;
  v_pago           numeric;
  v_itens_pedidos  integer;
  v_achados        integer;
  v_item           record;
  v_linhas         text[] := '{}';
  v_mudancas       jsonb := '[]'::jsonb;
  v_slugs          text[] := '{}';
  v_unid_antes     integer;
  v_unid_depois    integer;
  v_frete_refazer  boolean := false;
  v_aviso_frete    text := '';
begin
  if p_itens is null or jsonb_typeof(p_itens) <> 'array' or jsonb_array_length(p_itens) = 0 then
    raise exception 'Nada para alterar.' using errcode = 'P0001';
  end if;

  -- Trava a caixa: uma compra nova (ou outra aba) espera esta mudança terminar.
  select * into v_pedido from public.pedidos where id = p_pedido_id for update;
  if not found or v_pedido.caixa is null then
    raise exception 'Caixa VIP não encontrada.' using errcode = 'P0001';
  end if;
  if v_pedido.status not in ('novo', 'confirmado') then
    raise exception 'Sua caixa já está sendo preparada. Para mudar alguma cerveja, fale com a loja.' using errcode = 'P0001';
  end if;
  select s.pago into v_pago from public.saldo_pix_pedido(v_pedido) s;
  if v_pedido.status_pagamento not in ('pendente', 'cobrado') or v_pago > 0 then
    raise exception 'Sua caixa já tem pagamento. Para mudar as quantidades, fale com a loja.' using errcode = 'P0001';
  end if;

  select count(distinct elem ->> 'item_id') into v_itens_pedidos from jsonb_array_elements(p_itens) elem;
  select count(*) into v_achados
  from public.pedido_itens i
  where i.pedido_id = p_pedido_id
    and i.id::text in (select elem ->> 'item_id' from jsonb_array_elements(p_itens) elem);
  if v_achados <> v_itens_pedidos then
    raise exception 'Sua caixa mudou enquanto você alterava. Confira de novo.' using errcode = 'P0001';
  end if;

  v_unid_antes := public.unidades_para_frete(p_pedido_id);

  -- Primeiro o que diminui (libera limite e estoque), depois o que aumenta.
  for v_item in
    select i.id, i.produto_id, i.pre_venda_id, i.descricao, i.quantidade as antes,
           m.quantidade as depois, pv.titulo, pv.slug,
           coalesce(pv.status = 'ativa' and (pv.encerra_em is null or pv.encerra_em > now()), false) as ativa
    from (
      select (elem ->> 'item_id')::uuid as item_id, max((elem ->> 'quantidade')::integer) as quantidade
      from jsonb_array_elements(p_itens) elem
      group by 1
    ) m
    join public.pedido_itens i on i.id = m.item_id and i.pedido_id = p_pedido_id
    left join public.pre_vendas pv on pv.id = i.pre_venda_id
    where m.quantidade is distinct from i.quantidade
    order by (m.quantidade > i.quantidade), i.descricao
  loop
    if v_item.depois is null or v_item.depois < 0 or v_item.depois > 999 then
      raise exception 'Quantidade inválida para %.', v_item.descricao using errcode = 'P0001';
    end if;
    if not v_item.ativa or v_item.produto_id is null then
      raise exception '% é da pré-venda "%", que já fechou. Para mudar, fale com a loja.',
        v_item.descricao, coalesce(v_item.titulo, 'anterior') using errcode = 'P0001';
    end if;

    if v_item.depois = 0 then
      delete from public.pedido_itens where id = v_item.id;
    elsif v_item.depois < v_item.antes then
      update public.pedido_itens set quantidade = v_item.depois where id = v_item.id;
    else
      -- Mais unidades: mesmas regras da compra no link (limite, estoque da pré-venda e da Olist).
      perform public.adicionar_itens_pre_venda(
        p_pedido_id, v_item.pre_venda_id,
        jsonb_build_array(jsonb_build_object('produto_id', v_item.produto_id, 'quantidade', v_item.depois - v_item.antes))
      );
    end if;

    v_linhas := v_linhas || format('%s: %s → %s', v_item.descricao, v_item.antes, v_item.depois);
    v_mudancas := v_mudancas || jsonb_build_object(
      'item_id', v_item.id, 'produto_id', v_item.produto_id, 'pre_venda_id', v_item.pre_venda_id,
      'descricao', v_item.descricao, 'antes', v_item.antes, 'depois', v_item.depois);
    if v_item.slug is not null and not v_item.slug = any(v_slugs) then
      v_slugs := v_slugs || v_item.slug;
    end if;
  end loop;

  if cardinality(v_linhas) = 0 then
    return jsonb_build_object('alterado', false, 'slugs', '[]'::jsonb);
  end if;

  if not exists (select 1 from public.pedido_itens i where i.pedido_id = p_pedido_id and i.quantidade > 0) then
    raise exception 'Sua caixa precisa ter pelo menos 1 cerveja. Para desistir da caixa, fale com a loja.' using errcode = 'P0001';
  end if;

  -- Frete: o calculado pelo peso é refeito para a caixa nova; o cotado à mão fica (a equipe confere).
  v_unid_depois := public.unidades_para_frete(p_pedido_id);
  if v_unid_depois <> v_unid_antes and v_pedido.frete = 'cotado' then
    if v_pedido.frete_cotacao ->> 'origem' = 'shopify' then
      update public.pedidos
      set frete = 'a_cotar',
          taxa_entrega = 0,
          frete_cotacao = frete_cotacao || jsonb_build_object('situacao', 'desatualizada')
      where id = p_pedido_id;
      v_frete_refazer := true;
      v_aviso_frete := ' — o frete é calculado de novo para a caixa inteira';
    else
      v_aviso_frete := ' — frete cotado antes da mudança: confira';
    end if;
  end if;

  insert into public.atividades (cliente_id, pedido_id, tipo, descricao, dados)
  values (
    v_pedido.cliente_id, p_pedido_id, 'caixa_itens_alterados',
    format('Caixa VIP #%s: o cliente mudou pelo link — %s%s', v_pedido.numero, array_to_string(v_linhas, '; '), v_aviso_frete),
    jsonb_build_object('mudancas', v_mudancas)
  );

  return jsonb_build_object(
    'alterado', true,
    'frete_refazer', v_frete_refazer,
    'slugs', to_jsonb(v_slugs)
  );
end;
$$;

-- -----------------------------------------------------------------------------
-- Permissões: só o servidor (link público com a chave secreta)
-- -----------------------------------------------------------------------------

revoke execute on function public.alterar_itens_caixa(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.alterar_itens_caixa(uuid, jsonb) to service_role;

revoke execute on function public.caixa_publica(uuid) from public, anon, authenticated;
grant execute on function public.caixa_publica(uuid) to service_role;
