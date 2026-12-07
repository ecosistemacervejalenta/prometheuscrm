-- =============================================================================
-- PROMETHEUS CRM · A EQUIPE EDITA OS ITENS DA CAIXA VIP PELO CRM
--
-- Pedido do dono da loja (2026-12-07): depois de o cliente poder mudar a caixa pelo link
-- (20261207120000), faltava o caminho para as exceções que o link recusa: caixa já paga,
-- cerveja de pré-venda que já fechou, caixa separada. Agora a equipe muda tudo no pedido.
--
--   • Muda a quantidade (0 = tirar) e acrescenta cerveja de qualquer pré-venda, aberta ou
--     já encerrada, pelo preço dela. Linha que já está na caixa mantém o preço da compra.
--   • Sem o limite por cliente (decisão da loja), mas respeitando o estoque: o que sobra na
--     pré-venda e o da Olist. Diminuir devolve a diferença à Olist (gatilhos de pedido_itens).
--   • Só Caixa VIP não entregue nem cancelada. A caixa não fica vazia: para desistir de
--     tudo, o pedido é cancelado.
--   • Pagamento: o que o cliente já pagou continua valendo.
--       – caixa paga que ficou mais cara → volta a "pendente" e o PIX cobra só a diferença
--         (o pago fora do PIX fica em pago_fora_pix, como na compra nova em caixa paga);
--       – caixa com pagamento parcial que ficou coberta → "pago";
--       – pagou a mais → a linha do tempo diz quanto devolver ao cliente.
--   • Frete pelo peso (Olist Envios) volta para "a cotar" e é calculado de novo enquanto a
--     caixa ainda vai ser cobrada; nos outros casos fica, com aviso para conferir.
--   • Aumentos vêm antes das reduções: com PIX parcial, a baixa automática
--     (conferir_quitacao_pix) só acontece quando a caixa já está no tamanho final.
--   • security definer (usa funções internas de frete e estoque), com a checagem da equipe
--     logo no começo, como devolver_estoque_olist_pre_venda.
-- =============================================================================

create or replace function public.editar_itens_caixa(
  p_pedido_id  uuid,
  p_itens      jsonb,
  p_novos      jsonb default '[]'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pedido          public.pedidos;
  v_final           public.pedidos;
  v_nome            text;
  v_pix             numeric;
  v_pago            numeric;
  v_base            numeric;
  v_dif             numeric;
  v_item            record;
  v_produto         record;
  v_descricao       text;
  v_vendido         integer;
  v_olist           integer;
  v_na_pre_venda    boolean;
  v_pedidos_itens   integer;
  v_achados         integer;
  v_linhas          text[] := '{}';
  v_mudancas        jsonb := '[]'::jsonb;
  v_slugs           text[] := '{}';
  v_unid_antes      integer;
  v_unid_depois     integer;
  v_frete_refazer   boolean := false;
  v_frete_conferir  boolean := false;
  v_aviso_pagamento text := '';
  v_aviso_frete     text := '';
begin
  if not public.eh_membro_equipe() then
    raise exception 'Apenas a equipe muda os itens da caixa.' using errcode = '42501';
  end if;

  p_itens := coalesce(p_itens, '[]'::jsonb);
  p_novos := coalesce(p_novos, '[]'::jsonb);
  if jsonb_typeof(p_itens) <> 'array' or jsonb_typeof(p_novos) <> 'array'
     or jsonb_array_length(p_itens) + jsonb_array_length(p_novos) = 0 then
    raise exception 'Nada para alterar.' using errcode = 'P0001';
  end if;

  -- Trava a caixa: compra nova pelo link (ou o cliente mudando) espera esta edição terminar.
  select * into v_pedido from public.pedidos where id = p_pedido_id for update;
  if not found or v_pedido.caixa is null then
    raise exception 'Caixa VIP não encontrada.' using errcode = 'P0001';
  end if;
  if v_pedido.status = 'cancelado' then
    raise exception 'Pedido cancelado: os itens não mudam mais.' using errcode = 'P0001';
  end if;
  if v_pedido.status = 'entregue' then
    raise exception 'Pedido já entregue: os itens não mudam mais.' using errcode = 'P0001';
  end if;

  select count(distinct elem ->> 'item_id') into v_pedidos_itens from jsonb_array_elements(p_itens) elem;
  select count(*) into v_achados
  from public.pedido_itens i
  where i.pedido_id = p_pedido_id
    and i.id::text in (select elem ->> 'item_id' from jsonb_array_elements(p_itens) elem);
  if v_achados <> v_pedidos_itens then
    raise exception 'A caixa mudou enquanto você editava (o cliente pode ter comprado ou alterado). Abra o pedido de novo.' using errcode = 'P0001';
  end if;

  -- Estoque da Olist: trava os produtos (e componentes de kits) na mesma ordem da compra.
  perform public.travar_estoque_olist(array(
    select i.produto_id from public.pedido_itens i
    where i.pedido_id = p_pedido_id and i.produto_id is not null
      and i.id::text in (select elem ->> 'item_id' from jsonb_array_elements(p_itens) elem)
    union
    select (elem ->> 'produto_id')::uuid from jsonb_array_elements(p_novos) elem
  ));

  -- O que o cliente já pagou (caixa "paga" vale o total, mesmo com baixa fora do PIX).
  select coalesce(sum(c.valor_pago), 0) into v_pix
  from public.cobrancas_pix c where c.pedido_id = p_pedido_id and c.status = 'pago';
  v_pago := case v_pedido.status_pagamento
              when 'pago' then greatest(v_pedido.total, v_pix + v_pedido.pago_fora_pix)
              when 'estornado' then 0
              else v_pix + v_pedido.pago_fora_pix
            end;

  v_unid_antes := public.unidades_para_frete(p_pedido_id);

  for v_item in
    with mudancas as (
      select (elem ->> 'item_id')::uuid as item_id, max((elem ->> 'quantidade')::integer) as quantidade
      from jsonb_array_elements(p_itens) elem
      group by 1
    ),
    novos as (
      select (elem ->> 'pre_venda_id')::uuid as pre_venda_id, (elem ->> 'produto_id')::uuid as produto_id,
             sum((elem ->> 'quantidade')::integer)::integer as quantidade
      from jsonb_array_elements(p_novos) elem
      group by 1, 2
    ),
    tudo as (
      select i.id as item_id, i.produto_id, i.pre_venda_id, i.descricao, i.quantidade as antes, m.quantidade as depois
      from mudancas m
      join public.pedido_itens i on i.id = m.item_id and i.pedido_id = p_pedido_id
      where m.quantidade is distinct from i.quantidade
      union all
      select null, n.produto_id, n.pre_venda_id, null, 0, n.quantidade
      from novos n
    )
    select t.*, pv.titulo, pv.slug, coalesce(pv.status = 'ativa', false) as ativa
    from tudo t
    left join public.pre_vendas pv on pv.id = t.pre_venda_id
    -- Primeiro o que aumenta (e as cervejas novas), depois o que diminui.
    order by (t.depois > t.antes) desc, t.item_id is null, t.descricao
  loop
    if v_item.depois is null or v_item.depois < 0 or v_item.depois > 999
       or (v_item.item_id is null and v_item.depois = 0) then
      raise exception 'Quantidade inválida para %.', coalesce(v_item.descricao, 'a cerveja nova') using errcode = 'P0001';
    end if;

    v_descricao := v_item.descricao;

    if v_item.depois > v_item.antes then
      if v_item.produto_id is null then
        raise exception '% saiu do catálogo: dá para diminuir ou tirar, mas não aumentar.', v_item.descricao using errcode = 'P0001';
      end if;

      -- Item da pré-venda (trava a linha para não vender além do estoque em compras simultâneas).
      select pvi.preco, pvi.quantidade_disponivel, p.nome, p.volume_ml
        into v_produto
      from public.pre_venda_itens pvi
      join public.produtos p on p.id = pvi.produto_id
      where pvi.pre_venda_id = v_item.pre_venda_id
        and pvi.produto_id = v_item.produto_id
      for update of pvi;
      v_na_pre_venda := found;

      if v_item.item_id is null then
        if not v_na_pre_venda then
          raise exception 'Uma das cervejas novas não faz parte da pré-venda escolhida.' using errcode = 'P0001';
        end if;
        v_descricao := v_produto.nome || coalesce(' · ' || v_produto.volume_ml || ' ml', '');
        if exists (
          select 1 from public.pedido_itens i
          where i.pedido_id = p_pedido_id and i.pre_venda_id = v_item.pre_venda_id and i.produto_id = v_item.produto_id
        ) then
          raise exception '% (pré-venda "%") já está na caixa: mude a quantidade na linha dela.', v_descricao, v_item.titulo using errcode = 'P0001';
        end if;
      end if;

      -- Estoque da pré-venda (o limite por cliente não vale para a equipe).
      if v_na_pre_venda and v_produto.quantidade_disponivel is not null then
        select coalesce(sum(pi.quantidade), 0) into v_vendido
        from public.pedido_itens pi
        join public.pedidos pe on pe.id = pi.pedido_id
        where pi.pre_venda_id = v_item.pre_venda_id
          and pi.produto_id = v_item.produto_id
          and pe.status <> 'cancelado';

        if v_vendido + (v_item.depois - v_item.antes) > v_produto.quantidade_disponivel then
          raise exception '% esgotou na pré-venda "%": restam % unidade(s). Para vender mais, aumente a quantidade na pré-venda.',
            v_descricao, v_item.titulo, greatest(v_produto.quantidade_disponivel - v_vendido, 0) using errcode = 'P0001';
        end if;
      end if;

      -- Produto vinculado à Olist: vale o estoque de lá (menos o que o CRM vendeu e ainda não lançou).
      v_olist := public.estoque_olist_produto(v_item.produto_id);
      if v_olist is not null and v_item.depois - v_item.antes > v_olist then
        raise exception '% esgotou na Olist: restam % unidade(s).', v_descricao, greatest(v_olist, 0) using errcode = 'P0001';
      end if;

      if v_item.item_id is null then
        insert into public.pedido_itens (pedido_id, pre_venda_id, produto_id, descricao, preco_unitario, quantidade)
        values (p_pedido_id, v_item.pre_venda_id, v_item.produto_id, v_descricao, v_produto.preco, v_item.depois);
      else
        update public.pedido_itens set quantidade = v_item.depois where id = v_item.item_id;
      end if;
    elsif v_item.depois = 0 then
      delete from public.pedido_itens where id = v_item.item_id;
    else
      update public.pedido_itens set quantidade = v_item.depois where id = v_item.item_id;
    end if;

    v_linhas := v_linhas || case
      when v_item.item_id is null then format('%s: entrou %s (pré-venda "%s")', v_descricao, v_item.depois, v_item.titulo)
      else format('%s: %s → %s', v_descricao, v_item.antes, v_item.depois)
    end;
    v_mudancas := v_mudancas || jsonb_build_object(
      'item_id', v_item.item_id, 'produto_id', v_item.produto_id, 'pre_venda_id', v_item.pre_venda_id,
      'descricao', v_descricao, 'antes', v_item.antes, 'depois', v_item.depois);
    -- Páginas públicas das pré-vendas abertas mostram o estoque: o servidor atualiza.
    if v_item.ativa and v_item.slug is not null and not v_item.slug = any (v_slugs) then
      v_slugs := v_slugs || v_item.slug;
    end if;
  end loop;

  if cardinality(v_linhas) = 0 then
    return jsonb_build_object('alterado', false, 'slugs', '[]'::jsonb);
  end if;

  if not exists (select 1 from public.pedido_itens i where i.pedido_id = p_pedido_id and i.quantidade > 0) then
    raise exception 'A caixa precisa ter pelo menos 1 cerveja. Para desistir de tudo, mude o status do pedido para Cancelado.' using errcode = 'P0001';
  end if;

  -- Pagamento: o que já foi pago continua valendo.
  select * into v_final from public.pedidos where id = p_pedido_id;
  v_base := case when v_final.frete is not distinct from 'a_cotar'
                 then greatest(v_final.subtotal - v_final.desconto, 0) else v_final.total end;
  if v_pago > 0 then
    if v_final.status_pagamento = 'pago' and v_base > v_pago then
      update public.pedidos
      set pago_fora_pix = greatest(v_pago - v_pix, 0),
          status_pagamento = 'pendente'
      where id = p_pedido_id;
    elsif v_final.status_pagamento in ('pendente', 'cobrado')
          and v_final.frete is distinct from 'a_cotar'
          and v_pago >= v_final.total then
      update public.pedidos set status_pagamento = 'pago' where id = p_pedido_id;
    end if;
  end if;

  -- Frete: o calculado pelo peso é refeito enquanto a caixa ainda vai ser cobrada; senão, aviso.
  v_unid_depois := public.unidades_para_frete(p_pedido_id);
  select * into v_final from public.pedidos where id = p_pedido_id;
  if v_unid_depois <> v_unid_antes and v_final.frete = 'cotado' then
    if v_final.frete_cotacao ->> 'origem' = 'shopify'
       and v_final.status in ('novo', 'confirmado')
       and v_final.status_pagamento in ('pendente', 'cobrado') then
      update public.pedidos
      set frete = 'a_cotar',
          taxa_entrega = 0,
          frete_cotacao = frete_cotacao || jsonb_build_object('situacao', 'desatualizada')
      where id = p_pedido_id;
      v_frete_refazer := true;
      v_aviso_frete := ' — o frete pelo peso é calculado de novo';
    else
      v_frete_conferir := true;
      v_aviso_frete := ' — frete cotado antes da mudança: confira';
    end if;
  end if;

  if v_pago > 0 then
    select * into v_final from public.pedidos where id = p_pedido_id;
    v_base := case when v_final.frete is not distinct from 'a_cotar'
                   then greatest(v_final.subtotal - v_final.desconto, 0) else v_final.total end;
    v_dif := round(v_base - v_pago, 2);
    if v_dif > 0 then
      v_aviso_pagamento := format(' — já pago R$ %s: falta cobrar R$ %s%s',
        replace(to_char(v_pago, 'FM999999990.00'), '.', ','),
        replace(to_char(v_dif, 'FM999999990.00'), '.', ','),
        case when v_final.frete is not distinct from 'a_cotar' then ' + frete' else '' end);
    elsif v_dif < 0 then
      v_aviso_pagamento := format(' — já pago R$ %s: devolver R$ %s ao cliente%s',
        replace(to_char(v_pago, 'FM999999990.00'), '.', ','),
        replace(to_char(-v_dif, 'FM999999990.00'), '.', ','),
        case when v_final.frete is not distinct from 'a_cotar' then ' (antes do frete)' else '' end);
    end if;
  end if;

  select pf.nome into v_nome from public.perfis pf where pf.id = auth.uid();

  insert into public.atividades (cliente_id, pedido_id, tipo, descricao, dados)
  values (
    v_pedido.cliente_id, p_pedido_id, 'caixa_itens_alterados',
    format('Caixa VIP #%s: %s mudou os itens pelo CRM — %s%s%s', v_pedido.numero,
      coalesce(nullif(trim(v_nome), ''), 'a equipe'), array_to_string(v_linhas, '; '), v_aviso_pagamento, v_aviso_frete),
    jsonb_build_object('mudancas', v_mudancas, 'pela_equipe', true, 'pago', v_pago)
  );

  return jsonb_build_object(
    'alterado', true,
    'frete_refazer', v_frete_refazer,
    'frete_conferir', v_frete_conferir,
    'pago', v_pago,
    'slugs', to_jsonb(v_slugs)
  );
end;
$$;

comment on function public.editar_itens_caixa(uuid, jsonb, jsonb) is
  'Equipe muda os itens de uma Caixa VIP: p_itens [{item_id, quantidade final}] e p_novos [{pre_venda_id, produto_id, quantidade}].';

revoke all on function public.editar_itens_caixa(uuid, jsonb, jsonb) from public, anon;
grant execute on function public.editar_itens_caixa(uuid, jsonb, jsonb) to authenticated;
