-- =============================================================================
-- Cartão: parcelas "sem juros" que a conta do Mercado Pago oferece (parcelado vendedor)
--
-- O "sem juros" é configurado na conta do Mercado Pago e vale para todo o Checkout (loja
-- virtual e CRM juntos). Nessas parcelas quem paga a taxa do parcelamento é a loja. No link do
-- Grupo VIP a regra é outra (decisão do dono da loja, 2026-12-10): o cliente paga os juros e a
-- loja recebe o valor integral. Então, numa parcela "sem juros", o CRM cobra um total que já
-- cobre a taxa da loja:  total = devido / (1 - taxa), arredondado para cima no centavo.
--
-- p_taxa_loja: taxa (em %) que o Mercado Pago desconta da loja nessa parcela (taxa por venda +
-- taxa do parcelado vendedor). Nula = parcela comum (1x ou juros pagos pelo cliente): vale o
-- acréscimo do cartão, como antes. O servidor calcula a taxa; o banco só faz a conta e confere
-- que é o mesmo valor que a tela mostrou (p_valor_esperado).
-- =============================================================================

drop function if exists public.preparar_cobranca_cartao(uuid, numeric);

create or replace function public.preparar_cobranca_cartao(
  p_pedido_id uuid,
  p_valor_esperado numeric default null,
  p_taxa_loja numeric default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pedido   public.pedidos;
  v_cliente  public.clientes;
  v_cfg      public.integracao_mercado_pago;
  v_pago     numeric;
  v_devido   numeric;
  v_cobrado  numeric;
  v_cob      public.cobrancas_pix;
  v_resumo   jsonb;
begin
  if p_taxa_loja is not null and (p_taxa_loja <= 0 or p_taxa_loja >= 50) then
    raise exception 'Taxa do parcelamento inválida.' using errcode = 'P0001';
  end if;

  -- Trava o pedido: dois toques no botão não passam o cartão duas vezes.
  select * into v_pedido from public.pedidos where id = p_pedido_id for update;
  if not found then
    raise exception 'Pedido não encontrado.' using errcode = 'P0001';
  end if;

  select * into v_cliente from public.clientes where id = v_pedido.cliente_id;
  select * into v_cfg from public.integracao_mercado_pago where id = 1;
  select s.pago, s.devido into v_pago, v_devido from public.saldo_pix_pedido(v_pedido) s;
  v_cobrado := round(v_devido * (1 + coalesce(v_cfg.cartao_acrescimo, 0) / 100), 2);

  v_resumo := jsonb_build_object(
    'pedido_id', v_pedido.id,
    'numero', v_pedido.numero,
    'total', v_pedido.total,
    'pago', v_pago,
    'devido', v_devido,
    'valor_cobrado', v_cobrado,
    'acrescimo', coalesce(v_cfg.cartao_acrescimo, 0),
    'parcelas_max', coalesce(v_cfg.cartao_parcelas_max, 12),
    'frete', v_pedido.frete,
    'cliente_nome', v_cliente.nome,
    'cliente_email', v_cliente.email
  );

  if v_pedido.status = 'cancelado' then
    return v_resumo || jsonb_build_object('situacao', 'cancelado');
  end if;
  if v_pedido.status_pagamento = 'pago' then
    return v_resumo || jsonb_build_object('situacao', 'pago');
  end if;
  if v_devido <= 0 then
    return v_resumo || jsonb_build_object('situacao', case when v_pedido.frete = 'a_cotar' then 'aguardando_frete' else 'pago' end);
  end if;

  if exists (
    select 1 from public.cobrancas_pix c
    where c.pedido_id = p_pedido_id and c.meio = 'cartao'
      and (c.status = 'pendente' or (c.status = 'criando' and c.criado_em > now() - interval '2 minutes'))
  ) then
    return v_resumo || jsonb_build_object('situacao', 'em_andamento');
  end if;

  -- Trava contra teste de cartão roubado: poucas tentativas recusadas por pedido.
  if (
    select count(*) from public.cobrancas_pix c
    where c.pedido_id = p_pedido_id and c.meio = 'cartao' and c.status in ('recusado', 'erro')
      and c.criado_em > now() - interval '1 hour'
  ) >= 5 then
    return v_resumo || jsonb_build_object('situacao', 'muitas_tentativas');
  end if;

  if p_valor_esperado is null then
    return v_resumo || jsonb_build_object('situacao', 'disponivel');
  end if;

  -- Parcela "sem juros" da conta: o total cobre a taxa da loja (e nunca sai abaixo do 1x).
  if p_taxa_loja is not null then
    v_cobrado := greatest(v_cobrado, ceil(v_devido * 10000 / (100 - p_taxa_loja)) / 100);
  end if;

  if round(p_valor_esperado, 2) <> v_cobrado then
    return v_resumo || jsonb_build_object('situacao', 'valor_mudou');
  end if;

  insert into public.cobrancas_pix (pedido_id, valor, meio, valor_cobrado)
  values (p_pedido_id, v_devido, 'cartao', v_cobrado)
  returning * into v_cob;

  return v_resumo || jsonb_build_object(
    'situacao', 'criar',
    'cobranca', jsonb_build_object('id', v_cob.id, 'valor', v_cob.valor, 'valor_cobrado', v_cob.valor_cobrado)
  );
end;
$$;

revoke execute on function public.preparar_cobranca_cartao(uuid, numeric, numeric) from public, anon, authenticated;
grant execute on function public.preparar_cobranca_cartao(uuid, numeric, numeric) to service_role;
