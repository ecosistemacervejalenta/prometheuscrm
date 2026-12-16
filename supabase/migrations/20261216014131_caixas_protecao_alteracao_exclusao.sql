-- Impede contornar a restrição removendo a classificação de caixa ou excluindo o pedido.
create function public.proteger_caixa_contra_remocao()
returns trigger language plpgsql set search_path = '' as $$
begin
  if old.caixa is not null and not coalesce(public.eh_admin(), false) then
    if tg_op = 'DELETE' then
      raise exception 'Somente administradores podem excluir uma Caixa VIP.' using errcode = '42501';
    elsif new.caixa is null then
      raise exception 'Somente administradores podem remover a classificação de Caixa VIP.' using errcode = '42501';
    end if;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;
create trigger pedidos_proteger_remocao_caixa
  before update of caixa or delete on public.pedidos
  for each row execute function public.proteger_caixa_contra_remocao();
