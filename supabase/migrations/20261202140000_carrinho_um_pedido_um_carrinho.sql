-- =============================================================================
-- PROMETHEUS CRM · CARRINHO ABANDONADO — UM PEDIDO CREDITA UM CARRINHO SÓ
--
-- Na primeira leitura (o histórico de 30 dias) o mesmo pedido fechou como "recuperado" vários
-- carrinhos do mesmo cliente (ex.: quatro checkouts abandonados e uma compra depois), o que
-- inflava o "recuperado" da tela. Agora o fechamento confere: se o pedido já creditou outro
-- carrinho, este vira "substituído" apontando para aquele. E os dados já gravados são acertados
-- do mesmo jeito: fica com o pedido o carrinho mais recente antes da compra.
-- =============================================================================

create or replace function public.fechar_carrinho_recuperado(
  p_carrinho_id uuid,
  p_quando      timestamptz,
  p_pedido_id   text,
  p_pedido_num  text,
  p_valor       numeric
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_quando     timestamptz := coalesce(p_quando, now());
  v_envio      uuid;
  v_canal      public.carrinho_canal;
  v_c          public.carrinhos;
  v_abandonado boolean;
  v_credito    uuid;
begin
  select * into v_c from public.carrinhos where id = p_carrinho_id;
  if not found then
    return;
  end if;

  -- Um pedido credita no máximo UM carrinho. Se este pedido já fechou outro carrinho (outro
  -- checkout do mesmo cliente, lido antes), este sai da régua apontando para aquele.
  if p_pedido_id is not null then
    select c.id into v_credito
    from public.carrinhos c
    where c.pedido_shopify_id = p_pedido_id and c.id <> p_carrinho_id and c.status in ('recuperado', 'concluido')
    limit 1;
    if v_credito is not null then
      update public.carrinho_envios
      set status = 'pulado', motivo = 'O cliente já comprou', tentar_em = null
      where status = 'aguardando' and carrinho_id = p_carrinho_id;
      update public.carrinhos
      set status = 'substituido', status_em = now(), substituido_por = v_credito
      where id = p_carrinho_id;
      return;
    end if;
  end if;

  select e.id, e.canal into v_envio, v_canal
  from public.carrinho_envios e
  join public.carrinhos c on c.id = e.carrinho_id
  where (c.id = p_carrinho_id or c.substituido_por = p_carrinho_id)
    and e.status = 'enviado'
    and e.enviado_em <= v_quando
    and e.enviado_em > v_quando - interval '7 days'
  order by e.enviado_em desc
  limit 1;

  -- Só é recuperação se o carrinho chegou a ser abandonado (ele ou um anterior do mesmo cliente)
  -- ou recebeu lembrete. Quem compra no mesmo embalo é uma venda comum: "concluido".
  v_abandonado := v_envio is not null
    or v_c.abandonado_em is not null
    or v_quando - v_c.atividade_em >= interval '10 minutes'
    or exists (select 1 from public.carrinhos o where o.substituido_por = p_carrinho_id and o.abandonado_em is not null);

  update public.carrinhos
  set status              = case when v_abandonado then 'recuperado'::public.carrinho_status else 'concluido'::public.carrinho_status end,
      status_em           = now(),
      recuperado_em       = v_quando,
      pedido_shopify_id   = coalesce(p_pedido_id, pedido_shopify_id),
      pedido_numero       = coalesce(p_pedido_num, pedido_numero),
      valor_recuperado    = coalesce(p_valor, valor_recuperado, total),
      recuperado_envio_id = v_envio,
      recuperado_canal    = v_canal
  where id = p_carrinho_id
  returning * into v_c;

  update public.carrinho_envios
  set status = 'pulado', motivo = 'O cliente já comprou', tentar_em = null
  where status = 'aguardando'
    and carrinho_id in (select id from public.carrinhos where id = p_carrinho_id or substituido_por = p_carrinho_id);

  if v_abandonado then
    perform public.registrar_evento('carrinho.recuperado', 'carrinho', p_carrinho_id, jsonb_build_object(
      'carrinho_id', p_carrinho_id,
      'shopify_checkout_id', v_c.shopify_checkout_id,
      'pedido', v_c.pedido_numero,
      'valor', v_c.valor_recuperado,
      'depois_de_lembrete', v_envio is not null,
      'canal', v_canal,
      'nome', v_c.nome_cliente,
      'email', v_c.email,
      'whatsapp', v_c.whatsapp
    ));
  end if;
end;
$$;

-- Acerto do que já foi gravado: por pedido, fica o carrinho com a atividade mais recente; os
-- outros do mesmo pedido viram substituídos (sem pedido nem valor) e as cópias do aviso
-- carrinho.recuperado deles, ainda não entregues, saem da fila das integrações.
with repetidos as (
  select c.id, c.pedido_shopify_id,
         first_value(c.id) over (partition by c.pedido_shopify_id order by c.atividade_em desc, c.id) as fica
  from public.carrinhos c
  where c.status = 'recuperado' and c.pedido_shopify_id is not null
),
saem as (
  select id, fica from repetidos where id <> fica
),
acerto as (
  update public.carrinhos c
  set status = 'substituido', status_em = now(), substituido_por = s.fica,
      recuperado_em = null, pedido_shopify_id = null, pedido_numero = null, valor_recuperado = null,
      recuperado_envio_id = null, recuperado_canal = null
  from saem s
  where c.id = s.id
  returning c.id
)
delete from public.eventos_integracao ev
where ev.entidade = 'carrinho' and ev.tipo = 'carrinho.recuperado' and ev.status = 'pendente'
  and ev.entidade_id in (select id from acerto);

update public.carrinho_pedidos pd
set carrinho_id = c.id
from public.carrinhos c
where c.pedido_shopify_id = pd.pedido_shopify_id and c.status = 'recuperado'
  and pd.carrinho_id is distinct from c.id;
