-- =============================================================================
-- PROMETHEUS CRM · CARRINHO ABANDONADO — AVISO DA SHOPIFY SEM ID
--
-- Na API 2026-10 o aviso checkouts/create e checkouts/update da Shopify NÃO traz o id do
-- checkout (só token e cart_token). Os avisos chegavam e eram descartados ("checkout sem id"):
-- o carrinho só entrava pela conferência de 5 em 5 minutos. Agora:
--   · o servidor grava o aviso com uma chave provisória "ct:<cart_token>";
--   · registrar_carrinho acha o carrinho pelo cart_token (presente no aviso e no link de
--     recuperação lido na conferência), e a chave provisória dá lugar ao id de verdade quando a
--     conferência traz o mesmo checkout — os dois caminhos caem no mesmo carrinho.
-- =============================================================================

create or replace function public.registrar_carrinho(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_checkout   text := nullif(trim(coalesce(p ->> 'shopify_checkout_id', '')), '');
  v_cart       text := nullif(trim(coalesce(p ->> 'cart_token', '')), '');
  v_email      text := nullif(lower(trim(coalesce(p ->> 'email', ''))), '');
  v_fone       text := public.whatsapp_do_carrinho(p ->> 'telefone');
  v_customer   text := nullif(trim(coalesce(p ->> 'shopify_customer_id', '')), '');
  v_criado     timestamptz := coalesce(nullif(p ->> 'criado_em', '')::timestamptz, now());
  v_atividade  timestamptz := coalesce(nullif(p ->> 'atualizado_em', '')::timestamptz, nullif(p ->> 'criado_em', '')::timestamptz, now());
  v_concluido  timestamptz := nullif(p ->> 'concluido_em', '')::timestamptz;
  v_itens      jsonb := case when jsonb_typeof(p -> 'itens') = 'array' then p -> 'itens' else '[]'::jsonb end;
  v_imagens    jsonb := case when jsonb_typeof(p -> 'imagens') = 'object' then p -> 'imagens' else '{}'::jsonb end;
  v_cupons     text[] := coalesce((select array_agg(c) from jsonb_array_elements_text(case when jsonb_typeof(p -> 'cupons') = 'array' then p -> 'cupons' else '[]'::jsonb end) as c where c <> ''), '{}');
  v_origem     text := case when p ->> 'origem' = 'leitura' then 'leitura' else 'webhook' end;
  v_atual      public.carrinhos;
  v_c          public.carrinhos;
  v_cliente    uuid;
  v_novo       boolean := false;
  v_compra     record;
  v_mais_novo  uuid;
  v_pedido_visto public.carrinho_pedidos;
begin
  if v_checkout is null then
    raise exception 'Carrinho sem identificador da Shopify.' using errcode = 'P0001';
  end if;
  if v_email is not null and v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    v_email := null;
  end if;
  -- Um aviso por vez para o mesmo checkout (create e update chegam quase juntos).
  -- A chave é o cart_token quando há: o aviso (sem id) e a conferência (com id) caem na mesma trava.
  perform pg_advisory_xact_lock(hashtext('carrinho:' || coalesce(v_cart, v_checkout)));
  -- Sempre a configuração ANTES dos carrinhos (mesma ordem do registrar_pedido_carrinho: sem deadlock),
  -- e no máximo uma gravação por minuto (os avisos não fazem fila nesta linha).
  if v_origem = 'webhook' then
    update public.carrinho_config set ultimo_webhook_em = now()
    where id = 1 and (ultimo_webhook_em is null or ultimo_webhook_em < now() - interval '1 minute');
  end if;
  select * into v_atual from public.carrinhos where shopify_checkout_id = v_checkout;
  -- O aviso em tempo real (webhook) não traz o id do checkout, só o token e o cart_token: o mesmo
  -- carrinho é achado pelo cart_token (que também está no link de recuperação lido na conferência).
  if v_atual.id is null and v_cart is not null then
    select * into v_atual from public.carrinhos where shopify_cart_token = v_cart order by atividade_em desc limit 1;
  end if;
  -- Achado com a chave provisória do aviso ("ct:…"): passa a valer o id de verdade da Shopify.
  if v_atual.id is not null and v_atual.shopify_checkout_id is distinct from v_checkout
     and v_atual.shopify_checkout_id ~ '^(ct|tk):' and v_checkout ~ '^[0-9]+$' then
    update public.carrinhos set shopify_checkout_id = v_checkout where id = v_atual.id
    returning * into v_atual;
  end if;
  -- LGPD: carrinho de titular anonimizado não volta a receber os dados dele.
  if v_atual.anonimizado_em is not null then
    return jsonb_build_object('id', v_atual.id, 'situacao', 'anonimizado');
  end if;

  -- Checkout concluído: virou pedido (os dados do pedido chegam por registrar_pedido_carrinho).
  if v_concluido is not null then
    if v_atual.id is not null and v_atual.status not in ('recuperado', 'concluido') then
      perform public.fechar_carrinho_recuperado(v_atual.id, v_concluido, null, null, null);
    elsif v_atual.id is null and (v_email is not null or v_fone is not null) then
      -- O "concluído" chegou antes do carrinho: fica registrado (um aviso atrasado, mais velho, não
      -- cria depois um carrinho em aberto de quem já comprou). Os outros carrinhos abertos do mesmo
      -- cliente saem da régua e apontam para este: se um deles tinha sido abandonado ou recebeu
      -- lembrete, a compra conta como recuperação.
      insert into public.carrinhos (shopify_checkout_id, shopify_token, shopify_cart_token, nome, email, whatsapp, shopify_customer_id,
                                    nome_cliente, itens, total, criado_na_shopify, atividade_em, origem)
      values (v_checkout, nullif(p ->> 'token', ''), nullif(p ->> 'cart_token', ''), nullif(p ->> 'nome', ''), v_email, v_fone, v_customer,
              nullif(trim(coalesce(p ->> 'nome_cliente', '')), ''), v_itens, coalesce((p ->> 'total')::numeric, 0), v_criado,
              least(v_atividade, v_concluido), v_origem)
      on conflict (shopify_checkout_id) do nothing
      returning * into v_atual;
      if v_atual.id is not null then
        update public.carrinho_envios set status = 'pulado', motivo = 'O cliente já comprou', tentar_em = null
        where status = 'aguardando' and carrinho_id in (
          select o.id from public.carrinhos o
          where o.id <> v_atual.id and o.status = 'aberto'
            and public.mesmo_contato_carrinho(o.shopify_customer_id, o.email, o.whatsapp, v_atual.shopify_customer_id, v_atual.email, v_atual.whatsapp));
        update public.carrinhos o
        set status = 'substituido', status_em = now(), substituido_por = v_atual.id
        where o.id <> v_atual.id and o.status = 'aberto'
          and public.mesmo_contato_carrinho(o.shopify_customer_id, o.email, o.whatsapp, v_atual.shopify_customer_id, v_atual.email, v_atual.whatsapp);
        perform public.fechar_carrinho_recuperado(v_atual.id, v_concluido, null, null, null);
      end if;
    end if;
    return jsonb_build_object('id', v_atual.id, 'situacao', 'concluido');
  end if;

  if v_atual.id is null and v_email is null and v_fone is null then
    return jsonb_build_object('id', null, 'situacao', 'sem_contato');
  end if;

  -- Aviso fora de ordem (mais velho que o já gravado): só completa o que faltava.
  if v_atual.id is not null and v_atividade < v_atual.atividade_em then
    update public.carrinhos
    set imagens            = imagens || v_imagens,
        shopify_token      = coalesce(shopify_token, nullif(p ->> 'token', '')),
        shopify_cart_token = coalesce(shopify_cart_token, nullif(p ->> 'cart_token', '')),
        link_recuperacao   = coalesce(link_recuperacao, nullif(p ->> 'link', ''))
    where id = v_atual.id;
    return jsonb_build_object('id', v_atual.id, 'situacao', 'antigo');
  end if;

  -- Cliente do CRM: pelo id da Shopify, pelo e-mail ou pelo número.
  select c.id into v_cliente
  from public.clientes c
  where c.anonimizado_em is null
    and ((v_customer is not null and c.shopify_customer_id = v_customer)
      or (v_email is not null and lower(c.email) = v_email)
      or (v_fone is not null and public.whatsapp_canonico(c.whatsapp) = v_fone))
  order by (c.shopify_customer_id is not distinct from v_customer) desc, c.criado_em desc
  limit 1;

  if v_atual.id is null then
    v_novo := true;
    insert into public.carrinhos (
      shopify_checkout_id, shopify_token, shopify_cart_token, nome, link_recuperacao, cliente_id, shopify_customer_id,
      nome_cliente, email, whatsapp, aceita_marketing, cidade, uf, itens, imagens, quantidade_itens, subtotal, total,
      cupons, criado_na_shopify, atividade_em, abandonado_em, origem
    )
    values (
      v_checkout, nullif(p ->> 'token', ''), nullif(p ->> 'cart_token', ''), nullif(p ->> 'nome', ''), nullif(p ->> 'link', ''),
      v_cliente, v_customer, nullif(trim(coalesce(p ->> 'nome_cliente', '')), ''), v_email, v_fone,
      (p ->> 'aceita_marketing')::boolean, nullif(p ->> 'cidade', ''), nullif(upper(p ->> 'uf'), ''), v_itens, v_imagens,
      coalesce((p ->> 'quantidade_itens')::integer, 0), coalesce((p ->> 'subtotal')::numeric, 0), coalesce((p ->> 'total')::numeric, 0),
      v_cupons, v_criado, v_atividade,
      -- Lido já parado há 10 min (a leitura traz os antigos): já conta como abandonado.
      case when v_atividade <= now() - interval '10 minutes' then v_atividade + interval '10 minutes' end,
      v_origem
    )
    returning * into v_c;
  else
    update public.carrinhos
    set shopify_token       = coalesce(nullif(p ->> 'token', ''), shopify_token),
        shopify_cart_token  = coalesce(nullif(p ->> 'cart_token', ''), shopify_cart_token),
        nome                = coalesce(nullif(p ->> 'nome', ''), nome),
        link_recuperacao    = coalesce(nullif(p ->> 'link', ''), link_recuperacao),
        cliente_id          = coalesce(v_cliente, cliente_id),
        shopify_customer_id = coalesce(v_customer, shopify_customer_id),
        nome_cliente        = coalesce(nullif(trim(coalesce(p ->> 'nome_cliente', '')), ''), nome_cliente),
        email               = coalesce(v_email, email),
        -- Número novo: a conferência do WhatsApp recomeça.
        whatsapp_invalido   = case when v_fone is not null and v_fone is distinct from whatsapp then false else whatsapp_invalido end,
        whatsapp            = coalesce(v_fone, whatsapp),
        aceita_marketing    = coalesce((p ->> 'aceita_marketing')::boolean, aceita_marketing),
        cidade              = coalesce(nullif(p ->> 'cidade', ''), cidade),
        uf                  = coalesce(nullif(upper(p ->> 'uf'), ''), uf),
        itens               = v_itens,
        imagens             = imagens || v_imagens,
        quantidade_itens    = coalesce((p ->> 'quantidade_itens')::integer, quantidade_itens),
        subtotal            = coalesce((p ->> 'subtotal')::numeric, subtotal),
        total               = coalesce((p ->> 'total')::numeric, total),
        cupons              = v_cupons,
        atividade_em        = v_atividade,
        -- Ficou 10 min parado antes deste aviso: já tinha abandonado (vale mesmo que agora volte e compre).
        abandonado_em       = coalesce(abandonado_em, case when atividade_em <= least(v_atividade, now()) - interval '10 minutes' then atividade_em + interval '10 minutes' end),
        -- O cliente voltou a mexer num carrinho vencido ou trocado por outro: ele volta para a régua.
        status              = case when status in ('perdido', 'substituido') and v_atividade > atividade_em then 'aberto'::public.carrinho_status else status end,
        status_em           = case when status in ('perdido', 'substituido') and v_atividade > atividade_em then now() else status_em end,
        substituido_por     = case when status = 'substituido' and v_atividade > atividade_em then null else substituido_por end
    where id = v_atual.id
    returning * into v_c;
  end if;

  if v_c.status = 'aberto' then
    -- O pedido deste checkout (ou de outro checkout do mesmo cliente, feito depois que este
    -- começou) já chegou: o carrinho não fica em aberto.
    select pd.* into v_pedido_visto
    from public.carrinho_pedidos pd
    where pd.criado_na_shopify >= now() - interval '7 days'
      and (
        -- O pedido deste mesmo checkout.
        (pd.criado_na_shopify >= v_c.criado_na_shopify - interval '5 minutes'
         and ((v_c.shopify_token is not null and pd.checkout_token = v_c.shopify_token)
           or (v_c.shopify_cart_token is not null and pd.cart_token = v_c.shopify_cart_token)))
        -- Ou uma compra do mesmo cliente feita DEPOIS que este checkout começou (um checkout
        -- começado depois da compra é um carrinho novo de verdade).
        or (pd.criado_na_shopify >= v_c.criado_na_shopify
            and public.mesmo_contato_carrinho(pd.shopify_customer_id, pd.email, pd.whatsapp, v_c.shopify_customer_id, v_c.email, v_c.whatsapp)))
    order by ((v_c.shopify_token is not null and pd.checkout_token = v_c.shopify_token)
           or (v_c.shopify_cart_token is not null and pd.cart_token = v_c.shopify_cart_token)) desc,
             pd.criado_na_shopify
    limit 1;
    if v_pedido_visto.pedido_shopify_id is not null then
      if v_pedido_visto.carrinho_id is null then
        perform public.registrar_pedido_carrinho(jsonb_build_object(
          'pedido_id', v_pedido_visto.pedido_shopify_id, 'numero', v_pedido_visto.numero,
          'criado_em', v_pedido_visto.criado_na_shopify, 'valor', v_pedido_visto.valor,
          'checkout_token', v_pedido_visto.checkout_token, 'cart_token', v_pedido_visto.cart_token,
          'shopify_customer_id', v_pedido_visto.shopify_customer_id, 'email', v_pedido_visto.email,
          'telefone', v_pedido_visto.whatsapp, 'origem', 'carrinho'));
      else
        -- A compra já foi creditada a outro carrinho do cliente: este só sai da régua, sem contar de novo.
        update public.carrinhos
        set status = 'concluido', status_em = now(), recuperado_em = v_pedido_visto.criado_na_shopify,
            pedido_shopify_id = coalesce(pedido_shopify_id, v_pedido_visto.pedido_shopify_id),
            pedido_numero = coalesce(pedido_numero, v_pedido_visto.numero)
        where id = v_c.id and status = 'aberto';
      end if;
      return jsonb_build_object('id', v_c.id, 'situacao', case when v_novo then 'novo' else 'atualizado' end, 'ja_comprou', true);
    end if;

    -- Carrinho novo de quem já comprou depois de criá-lo (histórico): entra como recuperado.
    if v_novo and v_c.cliente_id is not null then
      select sc.id, sc.numero, sc.valor, sc.comprado_em into v_compra
      from public.shopify_compras sc
      where sc.cliente_id = v_c.cliente_id and sc.valida and sc.comprado_em >= v_c.atividade_em
      order by sc.comprado_em
      limit 1;
      if v_compra.id is not null then
        perform public.fechar_carrinho_recuperado(v_c.id, v_compra.comprado_em, v_compra.id, v_compra.numero, v_compra.valor);
        return jsonb_build_object('id', v_c.id, 'situacao', 'novo', 'recuperado', true);
      end if;
    end if;

    -- Um carrinho por cliente na régua: fica o de atividade mais recente.
    select o.id into v_mais_novo
    from public.carrinhos o
    where o.id <> v_c.id and o.status = 'aberto'
      and public.mesmo_contato_carrinho(o.shopify_customer_id, o.email, o.whatsapp, v_c.shopify_customer_id, v_c.email, v_c.whatsapp)
      and (o.atividade_em, o.id) > (v_c.atividade_em, v_c.id)
    order by o.atividade_em desc
    limit 1;
    if v_mais_novo is not null then
      update public.carrinhos set status = 'substituido', status_em = now(), substituido_por = v_mais_novo where id = v_c.id;
      update public.carrinho_envios set status = 'pulado', motivo = 'Há um carrinho mais novo do mesmo cliente', tentar_em = null
      where carrinho_id = v_c.id and status = 'aguardando';
    else
      update public.carrinho_envios set status = 'pulado', motivo = 'Há um carrinho mais novo do mesmo cliente', tentar_em = null
      where status = 'aguardando' and carrinho_id in (
        select o.id from public.carrinhos o
        where o.id <> v_c.id and o.status = 'aberto'
          and public.mesmo_contato_carrinho(o.shopify_customer_id, o.email, o.whatsapp, v_c.shopify_customer_id, v_c.email, v_c.whatsapp));
      update public.carrinhos o
      set status = 'substituido', status_em = now(), substituido_por = v_c.id
      where o.id <> v_c.id and o.status = 'aberto'
        and public.mesmo_contato_carrinho(o.shopify_customer_id, o.email, o.whatsapp, v_c.shopify_customer_id, v_c.email, v_c.whatsapp);
    end if;
  end if;

  return jsonb_build_object('id', v_c.id, 'situacao', case when v_novo then 'novo' else 'atualizado' end);
end;
$$;
