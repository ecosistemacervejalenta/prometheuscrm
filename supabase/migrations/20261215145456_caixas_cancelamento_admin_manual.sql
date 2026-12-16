-- As Caixas VIP permanecem abertas até uma decisão manual da administração.
update public.configuracoes set caixa_prazo_pagamento_dias = 0 where id = 1;
alter table public.configuracoes alter column caixa_prazo_pagamento_dias set default 0;

-- Mantém a assinatura usada pela rotina de estoque sem cancelar caixas automaticamente.
create or replace function public.vencer_caixas_vip()
returns integer language plpgsql security definer set search_path = '' as $$
begin
  return 0;
end;
$$;

-- Mesmo chamadas diretas ao banco precisam ser feitas por um administrador.
create function public.exigir_admin_para_cancelar_caixa()
returns trigger language plpgsql set search_path = '' as $$
begin
  if old.caixa is not null and old.status is distinct from 'cancelado'
     and new.status = 'cancelado' and not coalesce(public.eh_admin(), false) then
    raise exception 'Somente administradores podem cancelar uma Caixa VIP.' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger pedidos_cancelamento_caixa_admin
  before update of status on public.pedidos
  for each row execute function public.exigir_admin_para_cancelar_caixa();

-- Uma caixa aberta tem prioridade sobre caixas fechadas ainda em andamento.
create or replace function public.caixa_em_andamento(p_cliente_id uuid)
returns public.pedidos language sql stable set search_path = '' as $$
  select pe.* from public.pedidos pe
  where pe.cliente_id = p_cliente_id
    and pe.caixa is not null
    and pe.status in ('novo', 'confirmado')
    and pe.status_pagamento <> 'estornado'
  order by (pe.caixa = 'aberta') desc, pe.criado_em desc
  limit 1;
$$;
