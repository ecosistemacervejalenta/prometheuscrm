-- =============================================================================
-- PROMETHEUS CRM · CARTÃO DE CRÉDITO PELO MERCADO PAGO (link do Grupo VIP)
--   • No fim do link e em /pagar/{pedido} o cliente escolhe PIX ou cartão de crédito.
--     O formulário é o Card Payment Brick do Mercado Pago: os dados do cartão NUNCA
--     passam pelo CRM — o navegador troca por um token de uso único (Public Key) e o
--     servidor cria a order com esse token (mesma API de Orders do PIX).
--   • integracao_mercado_pago ganha a Public Key (não é segredo), o liga/desliga do
--     cartão, o máximo de parcelas e o acréscimo (%) de quem paga no cartão.
--   • cobrancas_pix passa a guardar também as tentativas no cartão (meio = 'cartao'):
--       valor         = quanto abate do pedido;
--       valor_cobrado = quanto passou no cartão (valor + acréscimo).
--     Os juros do parcelamento são entre o cliente e o Mercado Pago (parcelado comprador).
--   • A baixa segue a regra do PIX: registrar_status_pix() → quitar_pedido_pix().
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Configuração do cartão
-- -----------------------------------------------------------------------------

alter table public.integracao_mercado_pago
  add column public_key           text,
  add column cartao_ativo         boolean not null default false,
  add column cartao_parcelas_max  smallint not null default 12 check (cartao_parcelas_max between 1 and 18),
  add column cartao_acrescimo     numeric(5, 2) not null default 0 check (cartao_acrescimo between 0 and 20);

comment on column public.integracao_mercado_pago.public_key is 'Public Key da aplicação (vai para o navegador montar o formulário do cartão; não é segredo).';
comment on column public.integracao_mercado_pago.cartao_ativo is 'O link oferece cartão de crédito além do PIX.';
comment on column public.integracao_mercado_pago.cartao_parcelas_max is 'Máximo de parcelas oferecido no cartão.';
comment on column public.integracao_mercado_pago.cartao_acrescimo is 'Acréscimo (%) sobre o valor do pedido para quem paga no cartão (0 = mesmo preço do PIX).';

-- Liga/desliga e regras do cartão (só administradores).
create or replace function public.salvar_cartao_mercado_pago(
  p_public_key text,
  p_ativo boolean,
  p_parcelas_max integer,
  p_acrescimo numeric
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_chave text := nullif(trim(p_public_key), '');
begin
  if not public.eh_admin() then
    raise exception 'Apenas administradores configuram o cartão.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.integracao_mercado_pago where id = 1 and conta_id is not null) then
    raise exception 'Conecte o Mercado Pago antes de configurar o cartão.';
  end if;
  if coalesce(p_ativo, false) and v_chave is null then
    raise exception 'Cole a Public Key de produção para ligar o cartão.';
  end if;
  if p_parcelas_max is null or p_parcelas_max not between 1 and 18 then
    raise exception 'O máximo de parcelas vai de 1 a 18.';
  end if;
  if p_acrescimo is null or p_acrescimo < 0 or p_acrescimo > 20 then
    raise exception 'O acréscimo do cartão vai de 0%% a 20%%.';
  end if;

  update public.integracao_mercado_pago
  set public_key = v_chave,
      cartao_ativo = coalesce(p_ativo, false),
      cartao_parcelas_max = p_parcelas_max,
      cartao_acrescimo = round(p_acrescimo, 2)
  where id = 1;
end;
$$;

-- Desconectar também desliga o cartão (a Public Key fica guardada para religar).
create or replace function public.desconectar_mercado_pago()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.eh_admin() then
    raise exception 'Apenas administradores desconectam o Mercado Pago.' using errcode = '42501';
  end if;
  update public.integracao_mercado_pago
  set conta_id = null, conta_nome = null, conta_email = null, conectado_em = null, conectado_por = null,
      verificado_em = null, ultimo_erro = null, cartao_ativo = false
  where id = 1;
end;
$$;

-- -----------------------------------------------------------------------------
-- Cobranças: PIX e cartão na mesma tabela
-- -----------------------------------------------------------------------------

alter table public.cobrancas_pix
  add column meio           text not null default 'pix' check (meio in ('pix', 'cartao')),
  add column valor_cobrado  numeric(12, 2) check (valor_cobrado > 0),
  add column parcelas       smallint check (parcelas between 1 and 36),
  add column bandeira       text,
  add column final_cartao   text;

comment on table public.cobrancas_pix is 'Cobranças do Mercado Pago para os pedidos (PIX e cartão de crédito). id = external_reference e chave de idempotência no Mercado Pago.';
comment on column public.cobrancas_pix.meio is 'pix = QR Code/copia e cola; cartao = cartão de crédito (uma linha por tentativa).';
comment on column public.cobrancas_pix.valor is 'Quanto esta cobrança abate do pedido (sem acréscimo do cartão).';
comment on column public.cobrancas_pix.valor_cobrado is 'Cartão: quanto foi passado no cartão (valor + acréscimo). Os juros do parcelamento ficam entre o cliente e o Mercado Pago.';
comment on column public.cobrancas_pix.final_cartao is 'Últimos 4 dígitos do cartão (para a equipe identificar a compra).';

-- Status para a interface (nunca devolve o token nem a assinatura).
create or replace function public.status_mercado_pago()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when public.eh_membro_equipe() then (
    select jsonb_build_object(
      'conectado', m.conta_id is not null
                   and exists (select 1 from vault.secrets s where s.name = 'mercado_pago_access_token'),
      'conta_id', m.conta_id,
      'conta_nome', m.conta_nome,
      'conta_email', m.conta_email,
      'conectado_em', m.conectado_em,
      'verificado_em', m.verificado_em,
      'notificacao_recebida_em', m.notificacao_recebida_em,
      'ultimo_erro', m.ultimo_erro,
      'assinatura_webhook', exists (select 1 from vault.secrets s where s.name = 'mercado_pago_webhook_secret'),
      'pix_recebidos', (select count(*) from public.cobrancas_pix c where c.status = 'pago' and c.meio = 'pix'),
      'public_key', m.public_key,
      'cartao_ativo', m.cartao_ativo,
      'cartao_parcelas_max', m.cartao_parcelas_max,
      'cartao_acrescimo', m.cartao_acrescimo,
      'cartoes_recebidos', (select count(*) from public.cobrancas_pix c where c.status = 'pago' and c.meio = 'cartao')
    )
    from public.integracao_mercado_pago m
    where m.id = 1
  ) end;
$$;

-- Dá baixa no pedido quando o que foi pago cobre o total (e o frete já foi definido).
create or replace function public.quitar_pedido_pix(p_pedido_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pedido public.pedidos;
  v_pago   numeric;
  v_quando timestamptz;
  v_forma  text;
begin
  select * into v_pedido from public.pedidos where id = p_pedido_id;
  if not found
     or v_pedido.status = 'cancelado'
     or v_pedido.status_pagamento not in ('pendente', 'cobrado')
     or v_pedido.frete is not distinct from 'a_cotar' then
    return false;
  end if;

  select s.pago into v_pago from public.saldo_pix_pedido(v_pedido) s;
  if v_pago <= 0 or v_pago < v_pedido.total then
    return false;
  end if;

  select max(c.pago_em),
         case
           when bool_and(c.meio = 'cartao') then 'Cartão de crédito · Mercado Pago'
           when bool_or(c.meio = 'cartao') then 'PIX + cartão · Mercado Pago'
           else 'PIX · Mercado Pago'
         end
  into v_quando, v_forma
  from public.cobrancas_pix c
  where c.pedido_id = p_pedido_id and c.status = 'pago';

  update public.pedidos
  set status_pagamento = 'pago',
      forma_pagamento = coalesce(v_forma, 'PIX · Mercado Pago'),
      pago_em = coalesce(v_quando, now())
  where id = p_pedido_id;
  return true;
end;
$$;

-- Prepara um PIX para o que falta pagar do pedido (service role).
-- Igual ao anterior, mas só reaproveita cobranças PIX (as do cartão não têm copia e cola).
create or replace function public.preparar_cobranca_pix(p_pedido_id uuid, p_validade_minutos integer default 1440)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pedido   public.pedidos;
  v_cliente  public.clientes;
  v_titulo   text;
  v_pago     numeric;
  v_devido   numeric;
  v_cob      public.cobrancas_pix;
  v_resumo   jsonb;
begin
  -- Trava o pedido: duas abas abertas não geram dois PIX.
  select * into v_pedido from public.pedidos where id = p_pedido_id for update;
  if not found then
    raise exception 'Pedido não encontrado.' using errcode = 'P0001';
  end if;

  select * into v_cliente from public.clientes where id = v_pedido.cliente_id;
  select pv.titulo into v_titulo from public.pre_vendas pv where pv.id = v_pedido.pre_venda_id;
  select s.pago, s.devido into v_pago, v_devido from public.saldo_pix_pedido(v_pedido) s;

  v_resumo := jsonb_build_object(
    'pedido_id', v_pedido.id,
    'numero', v_pedido.numero,
    'total', v_pedido.total,
    'pago', v_pago,
    'devido', v_devido,
    'frete', v_pedido.frete,
    'cliente_nome', v_cliente.nome,
    'cliente_email', v_cliente.email,
    'pre_venda_titulo', v_titulo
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

  -- PIX do mesmo valor ainda válido por pelo menos 15 min (ou sendo criado agora).
  select * into v_cob
  from public.cobrancas_pix c
  where c.pedido_id = p_pedido_id
    and c.meio = 'pix'
    and c.valor = v_devido
    and ((c.status = 'pendente' and c.expira_em > now() + interval '15 minutes')
         or (c.status = 'criando' and c.criado_em > now() - interval '2 minutes'))
  order by c.criado_em desc
  limit 1;

  if not found then
    insert into public.cobrancas_pix (pedido_id, valor, expira_em)
    values (p_pedido_id, v_devido, now() + make_interval(mins => greatest(p_validade_minutos, 30)))
    returning * into v_cob;
  end if;

  return v_resumo || jsonb_build_object(
    'situacao', case when v_cob.status = 'pendente' then 'pendente' else 'criar' end,
    'cobranca', jsonb_build_object(
      'id', v_cob.id,
      'valor', v_cob.valor,
      'status', v_cob.status,
      'expira_em', v_cob.expira_em,
      'copia_e_cola', v_cob.copia_e_cola,
      'qr_code_base64', v_cob.qr_code_base64,
      'link_mp', v_cob.link_mp
    )
  );
end;
$$;

-- Cartão: quanto falta pagar e, na hora de cobrar, a linha da tentativa (service role).
--   p_valor_esperado nulo → só consulta (a tela monta o formulário com o valor);
--   p_valor_esperado = valor que a tela mostrou → cria a tentativa, se o valor ainda for esse.
--   situacao: 'pago' | 'cancelado' | 'aguardando_frete' → nada a cobrar agora;
--             'em_andamento' → já há um cartão sendo processado (duplo clique, análise);
--             'muitas_tentativas' → 5 recusas em 1 hora neste pedido: só PIX por enquanto;
--             'disponivel'   → pode pagar valor_cobrado no cartão;
--             'valor_mudou'  → a caixa mudou depois que a tela abriu: recarregar;
--             'criar'        → o servidor cria a order no Mercado Pago com esta cobrança.
create or replace function public.preparar_cobranca_cartao(p_pedido_id uuid, p_valor_esperado numeric default null)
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

-- Resultado da criação da order do cartão no Mercado Pago (service role).
-- Só guarda os dados da tentativa; a situação (pago, recusado...) entra por registrar_status_pix().
create or replace function public.concluir_cobranca_cartao(p_cobranca_id uuid, p_dados jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if nullif(p_dados ->> 'erro', '') is not null then
    update public.cobrancas_pix
    set status = 'erro', detalhe = left(p_dados ->> 'erro', 500)
    where id = p_cobranca_id and meio = 'cartao' and status = 'criando';
    return;
  end if;

  update public.cobrancas_pix
  set mp_pagamento_id = coalesce(mp_pagamento_id, nullif(p_dados ->> 'mp_pagamento_id', '')),
      parcelas = coalesce(nullif(p_dados ->> 'parcelas', '')::smallint, parcelas),
      bandeira = coalesce(nullif(p_dados ->> 'bandeira', ''), bandeira),
      final_cartao = coalesce(nullif(right(regexp_replace(coalesce(p_dados ->> 'final_cartao', ''), '\D', '', 'g'), 4), ''), final_cartao),
      consultado_em = now()
  where id = p_cobranca_id and meio = 'cartao';
end;
$$;

-- Situação de um pagamento conferida na API do Mercado Pago (service role).
-- Localiza pela id da order ou pela external_reference (= id da cobrança). Vale para PIX e cartão.
create or replace function public.registrar_status_pix(
  p_cobranca_id uuid,
  p_mp_pagamento_id text,
  p_status_mp text,
  p_valor_pago numeric default null,
  p_pago_em timestamptz default null,
  p_detalhe text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cob     public.cobrancas_pix;
  v_pedido  public.pedidos;
  v_novo    text;
  v_quitou  boolean := false;
  v_valor   text;
  v_cartao  boolean;
  v_vezes   text;
begin
  select * into v_cob from public.cobrancas_pix where mp_pagamento_id = p_mp_pagamento_id for update;
  if not found and p_cobranca_id is not null then
    select * into v_cob from public.cobrancas_pix
    where id = p_cobranca_id and (mp_pagamento_id is null or mp_pagamento_id = p_mp_pagamento_id)
    for update;
  end if;
  if not found then
    return null; -- pagamento de outra origem (maquininha, link avulso...)
  end if;

  v_cartao := v_cob.meio = 'cartao';

  v_novo := case p_status_mp
    when 'approved' then 'pago'
    when 'pending' then 'pendente'
    when 'in_process' then 'pendente'
    when 'in_mediation' then 'pendente'
    when 'authorized' then 'pendente'
    when 'rejected' then 'recusado'
    when 'cancelled' then case when v_cob.expira_em <= now() + interval '1 minute' then 'expirado' else 'cancelado' end
    when 'refunded' then 'estornado'
    when 'charged_back' then 'estornado'
    else v_cob.status
  end;

  -- Avisos fora de ordem não desfazem um pagamento: de "pago" só se vai para "estornado".
  if v_cob.status = 'pago' and v_novo <> 'estornado' then
    v_novo := 'pago';
  end if;
  if v_cob.status = 'estornado' then
    v_novo := 'estornado';
  end if;
  if v_novo = 'criando' then
    v_novo := 'pendente';
  end if;

  update public.cobrancas_pix
  set mp_pagamento_id = coalesce(mp_pagamento_id, p_mp_pagamento_id),
      status = v_novo,
      -- Cartão: abate do pedido o valor da cobrança (o que passou a mais é acréscimo/juros).
      valor_pago = case
        when v_novo not in ('pago', 'estornado') then valor_pago
        when v_cartao then valor
        else coalesce(p_valor_pago, valor_pago, valor)
      end,
      pago_em = case when v_novo = 'pago' then coalesce(pago_em, p_pago_em, now()) else pago_em end,
      detalhe = coalesce(nullif(p_detalhe, ''), detalhe),
      consultado_em = now()
  where id = v_cob.id
  returning * into v_cob;

  select * into v_pedido from public.pedidos where id = v_cob.pedido_id;
  v_valor := replace(to_char(coalesce(case when v_cartao then v_cob.valor_cobrado end, v_cob.valor_pago, v_cob.valor), 'FM999999990.00'), '.', ',');
  v_vezes := case when v_cartao and coalesce(v_cob.parcelas, 1) > 1 then format(' em %sx', v_cob.parcelas) else '' end;

  if v_novo = 'pago' and v_cob.pago_em is not null and v_cob.status = 'pago'
     and not exists (
       select 1 from public.atividades a
       where a.tipo in ('pix_recebido', 'cartao_aprovado') and a.dados ->> 'cobranca_id' = v_cob.id::text
     ) then
    insert into public.atividades (cliente_id, pedido_id, tipo, descricao, dados, autor_id)
    values (
      v_pedido.cliente_id, v_pedido.id,
      case when v_cartao then 'cartao_aprovado' else 'pix_recebido' end,
      case when v_cartao
        then format('Cartão de crédito de R$ %s%s aprovado pelo Mercado Pago (pedido #%s)', v_valor, v_vezes, v_pedido.numero)
        else format('PIX de R$ %s recebido pelo Mercado Pago (pedido #%s)', v_valor, v_pedido.numero)
      end,
      jsonb_build_object('cobranca_id', v_cob.id, 'mp_pagamento_id', v_cob.mp_pagamento_id, 'valor', v_cob.valor_pago, 'meio', v_cob.meio)
        || case when v_cartao
             then jsonb_build_object('valor_cobrado', v_cob.valor_cobrado, 'parcelas', v_cob.parcelas, 'bandeira', v_cob.bandeira, 'final_cartao', v_cob.final_cartao)
             else '{}'::jsonb
           end,
      null
    );

    -- Mesmo tipo de aviso do PIX: o sino abre direto o pedido.
    insert into public.notificacoes (perfil_id, tipo, pedido_id, titulo, texto)
    select p.id, 'pix_recebido', v_pedido.id,
           format('%s · #PRM-%s', case when v_cartao then 'Cartão aprovado' else 'PIX recebido' end, v_pedido.numero),
           format('R$ %s%s de %s%s', v_valor, v_vezes,
                  coalesce((select c.nome from public.clientes c where c.id = v_pedido.cliente_id), 'cliente'),
                  case when v_pedido.frete = 'a_cotar' then ' · falta cotar o frete' else '' end)
    from public.perfis p
    where p.ativo and p.papel = 'admin';

    v_quitou := public.quitar_pedido_pix(v_pedido.id);
  end if;

  if v_novo = 'estornado'
     and not exists (
       select 1 from public.atividades a
       where a.tipo in ('pix_estornado', 'cartao_estornado') and a.dados ->> 'cobranca_id' = v_cob.id::text
     ) then
    insert into public.atividades (cliente_id, pedido_id, tipo, descricao, dados, autor_id)
    values (
      v_pedido.cliente_id, v_pedido.id,
      case when v_cartao then 'cartao_estornado' else 'pix_estornado' end,
      case when v_cartao
        then format('Cartão de crédito de R$ %s estornado ao cliente pelo Mercado Pago (pedido #%s)', v_valor, v_pedido.numero)
        else format('PIX de R$ %s devolvido ao cliente pelo Mercado Pago (pedido #%s)', v_valor, v_pedido.numero)
      end,
      jsonb_build_object('cobranca_id', v_cob.id, 'mp_pagamento_id', v_cob.mp_pagamento_id, 'meio', v_cob.meio),
      null
    );
    update public.pedidos
    set status_pagamento = 'estornado'
    where id = v_pedido.id and status_pagamento = 'pago' and forma_pagamento like '%Mercado Pago';
  end if;

  return jsonb_build_object(
    'pedido_id', v_pedido.id,
    'numero', v_pedido.numero,
    'status', v_novo,
    'quitou', v_quitou
  );
end;
$$;

-- -----------------------------------------------------------------------------
-- Permissões (as funções trocadas acima mantêm as permissões que já tinham)
-- -----------------------------------------------------------------------------

revoke execute on function
  public.salvar_cartao_mercado_pago(text, boolean, integer, numeric),
  public.preparar_cobranca_cartao(uuid, numeric),
  public.concluir_cobranca_cartao(uuid, jsonb)
from public, anon, authenticated;

grant execute on function public.salvar_cartao_mercado_pago(text, boolean, integer, numeric) to authenticated;

grant execute on function
  public.preparar_cobranca_cartao(uuid, numeric),
  public.concluir_cobranca_cartao(uuid, jsonb)
to service_role;
