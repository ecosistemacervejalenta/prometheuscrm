-- =============================================================================
-- PROMETHEUS CRM · VINCULAR À OLIST UMA CERVEJA CADASTRADA À MÃO
--
-- Pedido do dono da loja (2026-12-07): toda cerveja da pré-venda que existe na Olist tem de
-- baixar lá as unidades reservadas pelo Grupo VIP. A baixa já existia (20261113180000), mas
-- só para cervejas trazidas pelo "Buscar na Olist". As cadastradas à mão ficavam sem vínculo
-- e nunca baixavam — foi o caso da pré-venda da Trilha (4 cervejas que existem na Olist).
--
--   • vincular_produto_olist liga a cerveja do CRM ao produto da Olist (kit = componentes),
--     mantendo nome, foto, descrição e preço do CRM. Daí em diante cada venda baixa lá.
--   • Decisão da loja: as unidades que já estavam reservadas em Caixas VIP (pedido não
--     cancelado e não entregue) baixam na hora, como se a cerveja estivesse vinculada desde
--     o começo (motivo 'vinculo_olist'). Pedido entregue não baixa: a mercadoria já saiu e o
--     estoque da Olist pode ter sido acertado por balanço.
--   • Só a equipe. Cerveja já vinculada não troca de produto por aqui; um produto da Olist
--     vincula a uma cerveja só (produtos.olist_id é único).
--   • security definer (ajustar_estoque_olist_item é interna), com a checagem da equipe logo
--     no começo, como editar_itens_caixa.
-- =============================================================================

create or replace function public.vincular_produto_olist(
  p_produto_id  uuid,
  p_olist_id    bigint,
  p_olist_kit   jsonb default '[]'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_produto   public.produtos;
  v_outra     text;
  v_kit       jsonb := coalesce(p_olist_kit, '[]'::jsonb);
  v_item      record;
  v_caixas    integer := 0;
  v_unidades  integer := 0;
begin
  if not public.eh_membro_equipe() then
    raise exception 'Apenas a equipe vincula cervejas à Olist.' using errcode = '42501';
  end if;
  if p_olist_id is null or p_olist_id <= 0 then
    raise exception 'Produto da Olist inválido.' using errcode = 'P0001';
  end if;
  if jsonb_typeof(v_kit) <> 'array' then
    raise exception 'Kit da Olist inválido.' using errcode = 'P0001';
  end if;

  select * into v_produto from public.produtos where id = p_produto_id for update;
  if not found then
    raise exception 'Cerveja não encontrada.' using errcode = 'P0001';
  end if;
  if v_produto.olist_id is not null then
    raise exception 'Esta cerveja já está vinculada à Olist.' using errcode = 'P0001';
  end if;

  select p.nome into v_outra from public.produtos p where p.olist_id = p_olist_id and p.id <> p_produto_id;
  if found then
    raise exception 'Este produto da Olist já está vinculado à cerveja "%" do CRM.', v_outra using errcode = 'P0001';
  end if;

  update public.produtos
     set olist_id = p_olist_id,
         olist_kit = v_kit,
         ativo = true
   where id = p_produto_id;

  -- Reservas que já estavam nas Caixas VIP: baixam agora (a diferença é calculada pelo que
  -- já foi lançado do item, então nunca baixa duas vezes nem devolve o que não baixou).
  for v_item in
    select i.id, i.pedido_id, i.quantidade, coalesce(i.estoque_olist_devolvido, 0) as devolvido
    from public.pedido_itens i
    join public.pedidos pe on pe.id = i.pedido_id
    where i.produto_id = p_produto_id
      and i.pre_venda_id is not null
      and pe.status not in ('cancelado', 'entregue')
    order by pe.numero, i.id
  loop
    perform public.ajustar_estoque_olist_item(v_item.id, p_produto_id, v_item.quantidade, v_item.pedido_id, 'vinculo_olist');
    if v_item.quantidade > v_item.devolvido then
      v_unidades := v_unidades + (v_item.quantidade - v_item.devolvido);
    end if;
  end loop;

  select count(distinct i.pedido_id)::integer into v_caixas
  from public.pedido_itens i
  join public.pedidos pe on pe.id = i.pedido_id
  where i.produto_id = p_produto_id
    and i.pre_venda_id is not null
    and pe.status not in ('cancelado', 'entregue')
    and i.quantidade > coalesce(i.estoque_olist_devolvido, 0);

  return jsonb_build_object('caixas', v_caixas, 'unidades', v_unidades);
end;
$$;

comment on function public.vincular_produto_olist(uuid, bigint, jsonb) is
  'Equipe vincula uma cerveja do CRM a um produto da Olist (kit: [{id, sku, nome, quantidade}]); as reservas em Caixas VIP não canceladas e não entregues baixam na hora. Devolve {caixas, unidades}.';

revoke all on function public.vincular_produto_olist(uuid, bigint, jsonb) from public, anon;
grant execute on function public.vincular_produto_olist(uuid, bigint, jsonb) to authenticated;
