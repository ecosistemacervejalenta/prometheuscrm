-- =============================================================================
-- PROMETHEUS CRM · CARRINHO ABANDONADO (Shopify)
--
-- O cliente chega ao checkout da loja, deixa e-mail e/ou telefone e não termina a compra.
-- A Shopify avisa o CRM na hora (webhooks checkouts/create, checkouts/update e orders/create) e
-- uma leitura de conferência (abandonedCheckouts) cobre o aviso que se perder.
--
-- Como funciona:
--   · carrinhos          — um por checkout da Shopify, com o contato, os itens e o link que
--                          devolve o cliente ao checkout (link de recuperação da própria Shopify).
--                          A Shopify avisa de TODO checkout, inclusive de quem compra em 2 minutos:
--                          só conta como abandonado o que ficou 10 minutos parado (abandonado_em);
--                          quem compra antes disso vira "concluido" e não entra em nenhum número;
--   · carrinho_rotinas   — a régua: "depois de N minutos parado, mande esta mensagem por
--                          WhatsApp (o da loja) ou por e-mail (Resend)";
--   · carrinho_envios    — cada mensagem que saiu (ou foi pulada, e por quê), com o código do
--                          link curto /c/<código>, que conta o clique;
--   · carrinho_config    — chave geral, modo de teste, horário de silêncio e a conexão.
--
-- Travas (valem para tudo, inclusive para quem chama a API direto):
--   · nada automático sai sem a chave geral E a rotina ligadas — as duas nascem DESLIGADAS e só
--     administrador liga (ligar_automacoes_carrinho / ligar_rotina_carrinho);
--   · modo de teste nasce LIGADO: só recebem os e-mails e WhatsApps de teste cadastrados;
--   · ligar a chave (ou sair do teste) não solta represa: só sai o que VENCER depois de ligar;
--   · cada rotina sai uma vez por carrinho; carrinho repetido do mesmo cliente não repete a régua;
--   · quem comprou sai da régua na hora; quem descadastrou do e-mail, deu bounce/spam, pediu para
--     não receber WhatsApp, já está conversando com a equipe ou foi chamado por ela não recebe;
--   · o mesmo lembrete não chega duas vezes à mesma pessoa, e dois lembretes do mesmo canal
--     ficam a pelo menos 60 minutos um do outro;
--   · uma nova tentativa (o envio anterior falhou sem sair) é reconferida como se fosse a primeira
--     e só vale por 18 horas;
--   · nada sai no horário de silêncio (21h às 8h, horário de Brasília, por padrão).
-- =============================================================================

-- Tipos ---------------------------------------------------------------------------------------

create type public.carrinho_status as enum ('aberto', 'recuperado', 'perdido', 'substituido', 'ignorado', 'concluido');
create type public.carrinho_canal as enum ('whatsapp', 'email');
create type public.carrinho_envio_status as enum ('enviando', 'enviado', 'aguardando', 'pulado', 'falhou');

-- Configuração geral (linha única) --------------------------------------------------------------

create table public.carrinho_config (
  id                      smallint primary key default 1 check (id = 1),
  -- Chave geral das rotinas: desligada, nada automático sai.
  automacoes_ligadas      boolean not null default false,
  automacoes_ligadas_em   timestamptz,
  automacoes_alterado_por uuid references public.perfis (id) on delete set null,
  -- Modo de teste: as rotinas só saem para os contatos de teste.
  modo_teste              boolean not null default true,
  modo_teste_alterado_em  timestamptz,
  modo_teste_alterado_por uuid references public.perfis (id) on delete set null,
  emails_teste            text[] not null default '{}',
  whatsapps_teste         text[] not null default '{}',
  -- Horário de silêncio (Brasília): nada automático sai entre o início e o fim.
  silencio_inicio         time not null default '21:00',
  silencio_fim            time not null default '08:00',
  -- Carrinho parado há mais dias que isto vira "perdido".
  validade_dias           integer not null default 7 check (validade_dias between 1 and 60),
  -- Avisos em tempo real da Shopify (webhooks criados pelo app): tópico → id.
  shopify_webhooks        jsonb not null default '{}',
  shopify_webhook_url     text,
  shopify_webhooks_em     timestamptz,
  shopify_webhook_erro    text,
  ultimo_webhook_em       timestamptz,
  -- Leitura de conferência (o que o webhook pode ter perdido).
  carrinhos_lidos_ate     timestamptz,
  -- Leitura dos carrinhos que não coube numa rodada: { filtro, after, ultimo } para continuar dela.
  carrinhos_cursor        jsonb,
  pedidos_lidos_ate       timestamptz,
  conferido_em            timestamptz,
  conferencia_erro        text,
  -- Fim da última rodada e até quando vale a trava da rodada em curso.
  rodada_em               timestamptz,
  rodada_trava_ate        timestamptz,
  atualizado_em           timestamptz not null default now(),
  atualizado_por          uuid references public.perfis (id) on delete set null
);

comment on table public.carrinho_config is 'Carrinho abandonado: chave geral das rotinas (nasce desligada), modo de teste (nasce ligado), horário de silêncio e conexão com a Shopify.';

insert into public.carrinho_config (id) values (1) on conflict (id) do nothing;

-- Contatos de teste sempre na forma única (e-mail minúsculo, WhatsApp canônico) e quem mexeu.
create or replace function public.normalizar_config_carrinho()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.emails_teste := coalesce(
    (select array_agg(distinct lower(trim(e))) from unnest(new.emails_teste) as e where trim(e) ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
    '{}');
  new.whatsapps_teste := coalesce(
    (select array_agg(distinct n)
     from (select public.whatsapp_canonico(public.normalizar_whatsapp(w)) as n from unnest(new.whatsapps_teste) as w) as numeros
     where n is not null and length(n) between 12 and 15),
    '{}');
  new.atualizado_em := now();
  if auth.uid() is not null then
    new.atualizado_por := auth.uid();
  end if;
  return new;
end;
$$;

create trigger carrinho_config_normalizar
  before insert or update on public.carrinho_config
  for each row execute function public.normalizar_config_carrinho();

-- Carrinhos -------------------------------------------------------------------------------------

create table public.carrinhos (
  id                      uuid primary key default gen_random_uuid(),
  -- Checkout na Shopify: o id é o mesmo no webhook e na leitura (AbandonedCheckout).
  shopify_checkout_id     text not null unique,
  shopify_token           text,
  shopify_cart_token      text,
  nome                    text,
  link_recuperacao        text,
  -- Contato
  cliente_id              uuid references public.clientes (id) on delete set null,
  shopify_customer_id     text,
  nome_cliente            text,
  email                   text check (email is null or email = lower(email)),
  whatsapp                text,
  -- A uazapi respondeu que o número não tem WhatsApp.
  whatsapp_invalido       boolean not null default false,
  aceita_marketing        boolean,
  cidade                  text,
  uf                      text,
  -- Conteúdo: itens = [{ titulo, variante, quantidade, preco, total, produto_id, variante_id, sku }];
  -- imagens = { produto_id: url } (o webhook não traz imagem; a leitura completa depois).
  itens                   jsonb not null default '[]',
  imagens                 jsonb not null default '{}',
  quantidade_itens        integer not null default 0,
  subtotal                numeric(12, 2) not null default 0,
  total                   numeric(12, 2) not null default 0,
  cupons                  text[] not null default '{}',
  criado_na_shopify       timestamptz not null,
  -- Última vez que o cliente mexeu no checkout: a régua conta a partir daqui.
  atividade_em            timestamptz not null,
  -- Passou a contar como abandonado (10 minutos sem mexer no checkout). Nulo = ainda no checkout.
  abandonado_em           timestamptz,
  status                  public.carrinho_status not null default 'aberto',
  status_em               timestamptz not null default now(),
  -- Carrinho mais novo do mesmo cliente (este saiu da régua).
  substituido_por         uuid references public.carrinhos (id) on delete set null,
  -- Recuperação
  recuperado_em           timestamptz,
  pedido_shopify_id       text,
  pedido_numero           text,
  valor_recuperado        numeric(12, 2),
  -- Último lembrete enviado antes da compra (nulo = comprou sem lembrete).
  recuperado_envio_id     uuid,
  recuperado_canal        public.carrinho_canal,
  -- Equipe
  ignorado_por            uuid references public.perfis (id) on delete set null,
  conversa_atendimento_id uuid references public.atendimentos (id) on delete set null,
  conversa_por            uuid references public.perfis (id) on delete set null,
  conversa_em             timestamptz,
  ultimo_clique_em        timestamptz,
  -- Evento carrinho.abandonado já emitido (uma vez por carrinho).
  abandono_avisado_em     timestamptz,
  -- LGPD: o titular pediu a exclusão; a Shopify não volta a preencher este carrinho.
  anonimizado_em          timestamptz,
  origem                  text not null default 'webhook' check (origem in ('webhook', 'leitura')),
  criado_em               timestamptz not null default now(),
  atualizado_em           timestamptz not null default now()
);

comment on table public.carrinhos is 'Checkouts da Shopify que o cliente começou (com e-mail ou telefone). status: aberto (na régua; abandonado depois de 10 min parado), recuperado (virou pedido depois de abandonado), concluido (comprou direto, sem abandonar), perdido (venceu), substituido (há outro mais novo do mesmo cliente), ignorado (a equipe tirou da régua).';
comment on column public.carrinhos.whatsapp is 'Número canônico (whatsapp_canonico) do telefone deixado no checkout.';
comment on column public.carrinhos.atividade_em is 'updated_at do checkout na Shopify: última vez que o cliente mexeu. As rotinas contam o tempo a partir daqui.';

create index carrinhos_status_idx on public.carrinhos (status, atividade_em desc);
create index carrinhos_abandonados_idx on public.carrinhos (abandonado_em) where status = 'aberto';
create index carrinhos_email_idx on public.carrinhos (email) where email is not null;
create index carrinhos_whatsapp_idx on public.carrinhos (whatsapp) where whatsapp is not null;
create index carrinhos_customer_idx on public.carrinhos (shopify_customer_id) where shopify_customer_id is not null;
create index carrinhos_token_idx on public.carrinhos (shopify_token) where shopify_token is not null;
create index carrinhos_cart_token_idx on public.carrinhos (shopify_cart_token) where shopify_cart_token is not null;
create index carrinhos_cliente_idx on public.carrinhos (cliente_id) where cliente_id is not null;
create index carrinhos_recuperado_idx on public.carrinhos (recuperado_em desc) where status = 'recuperado';
create index carrinhos_pedido_idx on public.carrinhos (pedido_shopify_id) where pedido_shopify_id is not null;

create trigger carrinhos_atualizado_em
  before update on public.carrinhos
  for each row execute function public.definir_atualizado_em();

-- Rotinas (a régua) -----------------------------------------------------------------------------

create table public.carrinho_rotinas (
  id              uuid primary key default gen_random_uuid(),
  nome            text not null check (char_length(trim(nome)) between 1 and 80),
  canal           public.carrinho_canal not null,
  -- Quanto tempo o carrinho fica parado antes desta mensagem (10 min a 30 dias).
  espera_minutos  integer not null check (espera_minutos between 10 and 43200),
  ligada          boolean not null default false,
  ligada_em       timestamptz,
  -- WhatsApp: o texto inteiro. E-mail: o parágrafo acima dos itens. Variáveis: {nome} {itens} {total} {link} {cupom}.
  mensagem        text not null check (char_length(trim(mensagem)) between 10 and 2000),
  -- Só e-mail
  assunto         text check (assunto is null or char_length(trim(assunto)) between 3 and 150),
  titulo          text check (titulo is null or char_length(trim(titulo)) between 3 and 120),
  texto_botao     text check (texto_botao is null or char_length(trim(texto_botao)) between 2 and 40),
  -- Cupom da Shopify que a mensagem oferece (o link já abre o checkout com ele aplicado).
  cupom           text check (cupom is null or cupom ~ '^[A-Za-z0-9_-]{2,40}$'),
  -- Só carrinhos a partir deste valor.
  valor_minimo    numeric(12, 2) check (valor_minimo is null or valor_minimo >= 0),
  -- E-mail: todos os que deixaram e-mail, ou só quem não deixou WhatsApp.
  publico         text not null default 'todos' check (publico in ('todos', 'sem_whatsapp')),
  criado_por      uuid references public.perfis (id) on delete set null,
  criado_em       timestamptz not null default now(),
  atualizado_em   timestamptz not null default now(),
  constraint carrinho_rotinas_email_assunto check (canal <> 'email' or assunto is not null),
  constraint carrinho_rotinas_whatsapp_link check (canal <> 'whatsapp' or mensagem like '%{link}%'),
  constraint carrinho_rotinas_ligada_em check (not ligada or ligada_em is not null)
);

comment on table public.carrinho_rotinas is 'Régua do carrinho abandonado: cada rotina manda uma mensagem (WhatsApp da loja ou e-mail) depois de N minutos de carrinho parado. Nasce desligada.';

create index carrinho_rotinas_ligadas_idx on public.carrinho_rotinas (espera_minutos) where ligada;

create trigger carrinho_rotinas_atualizado_em
  before update on public.carrinho_rotinas
  for each row execute function public.definir_atualizado_em();

-- Mudar a espera ou o valor mínimo de uma rotina LIGADA não solta represa: ela conta de novo a
-- partir da mudança (só sai o que vencer, pela regra nova, depois deste instante).
create or replace function public.rearmar_rotina_carrinho()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.ligada and new.ligada
     and (new.espera_minutos is distinct from old.espera_minutos or new.valor_minimo is distinct from old.valor_minimo) then
    new.ligada_em := now();
  end if;
  return new;
end;
$$;

create trigger carrinho_rotinas_rearmar
  before update on public.carrinho_rotinas
  for each row execute function public.rearmar_rotina_carrinho();

-- Rotina ligada que espera mais que a validade nunca sairia (o carrinho vira "perdido" antes).
create or replace function public.conferir_espera_rotina_carrinho()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_validade integer := coalesce((select cf.validade_dias from public.carrinho_config cf where cf.id = 1), 7);
begin
  if new.ligada and new.espera_minutos >= v_validade * 1440 then
    raise exception 'A espera desta rotina passa da validade do carrinho (% dias): ele vira “perdido” antes e a mensagem nunca sairia. Diminua a espera ou aumente a validade em Ajustes.', v_validade
      using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create trigger carrinho_rotinas_conferir_espera
  before insert or update of espera_minutos, ligada on public.carrinho_rotinas
  for each row execute function public.conferir_espera_rotina_carrinho();

create or replace function public.conferir_validade_carrinho()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_nome text;
begin
  select rt.nome into v_nome from public.carrinho_rotinas rt
  where rt.ligada and rt.espera_minutos >= new.validade_dias * 1440
  order by rt.espera_minutos desc
  limit 1;
  if v_nome is not null then
    raise exception 'A rotina “%” espera mais que % dias: diminua a espera dela (ou desligue) antes de reduzir a validade.', v_nome, new.validade_dias
      using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create trigger carrinho_config_conferir_validade
  before update of validade_dias on public.carrinho_config
  for each row execute function public.conferir_validade_carrinho();

create or replace function public.autoria_rotina_carrinho()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.criado_por := coalesce(auth.uid(), new.criado_por);
  -- Rotina nasce sempre desligada (ligar é pela função, que confere quem pede).
  new.ligada := false;
  new.ligada_em := null;
  return new;
end;
$$;

create trigger carrinho_rotinas_autoria
  before insert on public.carrinho_rotinas
  for each row execute function public.autoria_rotina_carrinho();

-- Envios ----------------------------------------------------------------------------------------

create table public.carrinho_envios (
  id              uuid primary key default gen_random_uuid(),
  carrinho_id     uuid not null references public.carrinhos (id) on delete cascade,
  -- Nulo = envio à mão pela equipe, ou a rotina foi excluída depois.
  rotina_id       uuid references public.carrinho_rotinas (id) on delete set null,
  canal           public.carrinho_canal not null,
  status          public.carrinho_envio_status not null,
  -- Por que foi pulado ou falhou.
  motivo          text,
  -- Para onde foi (e-mail ou número).
  destino         text,
  assunto         text,
  mensagem        text,
  -- Código do link curto /c/<código> desta mensagem.
  codigo          text not null unique default replace(gen_random_uuid()::text, '-', ''),
  manual          boolean not null default false,
  teste           boolean not null default false,
  enviado_por     uuid references public.perfis (id) on delete set null,
  tentativas      integer not null default 0,
  -- Falhou sem certeza de que não saiu (tempo esgotado, envio interrompido): conta como enviado nas travas.
  incerto         boolean not null default false,
  tentar_em       timestamptz,
  reservado_em    timestamptz,
  enviado_em      timestamptz,
  clicado_em      timestamptz,
  cliques         integer not null default 0,
  resend_email_id text,
  wa_id           text,
  criado_em       timestamptz not null default now()
);

comment on table public.carrinho_envios is 'Mensagens do carrinho abandonado: enviadas, puladas (com o motivo), aguardando nova tentativa ou que falharam. codigo = link curto que conta o clique.';

-- Cada rotina sai uma vez por carrinho.
create unique index carrinho_envios_uma_vez_idx on public.carrinho_envios (carrinho_id, rotina_id) where rotina_id is not null and not manual;
create index carrinho_envios_carrinho_idx on public.carrinho_envios (carrinho_id, criado_em desc);
create index carrinho_envios_fila_idx on public.carrinho_envios (tentar_em) where status = 'aguardando';
create index carrinho_envios_enviando_idx on public.carrinho_envios (reservado_em) where status = 'enviando';
create index carrinho_envios_destino_idx on public.carrinho_envios (destino, rotina_id, enviado_em desc) where status = 'enviado';
create index carrinho_envios_resend_idx on public.carrinho_envios (resend_email_id) where resend_email_id is not null;

-- Pedidos da loja vistos pelo módulo (últimos 30 dias). Servem para o carrinho que chega DEPOIS
-- do pedido (avisos da Shopify fora de ordem): ele nasce já fechado, e nunca recebe "esqueceu o
-- carrinho" de quem já pagou.
create table public.carrinho_pedidos (
  pedido_shopify_id   text primary key,
  numero              text,
  criado_na_shopify   timestamptz not null,
  valor               numeric(12, 2),
  checkout_token      text,
  cart_token          text,
  shopify_customer_id text,
  email               text,
  whatsapp            text,
  -- O carrinho a que este pedido foi creditado (nulo = nenhum ainda).
  carrinho_id         uuid references public.carrinhos (id) on delete set null,
  criado_em           timestamptz not null default now()
);

comment on table public.carrinho_pedidos is 'Pedidos da Shopify vistos pelo carrinho abandonado (30 dias): o carrinho que chega depois do pedido nasce fechado.';

create index carrinho_pedidos_checkout_idx on public.carrinho_pedidos (checkout_token) where checkout_token is not null;
create index carrinho_pedidos_cart_idx on public.carrinho_pedidos (cart_token) where cart_token is not null;
create index carrinho_pedidos_email_idx on public.carrinho_pedidos (email) where email is not null;
create index carrinho_pedidos_whatsapp_idx on public.carrinho_pedidos (whatsapp) where whatsapp is not null;
create index carrinho_pedidos_customer_idx on public.carrinho_pedidos (shopify_customer_id) where shopify_customer_id is not null;
create index carrinho_pedidos_data_idx on public.carrinho_pedidos (criado_na_shopify);

alter table public.carrinhos
  add constraint carrinhos_recuperado_envio_id_fkey foreign key (recuperado_envio_id) references public.carrinho_envios (id) on delete set null;

-- =============================================================================
-- Segurança
-- A equipe lê tudo. Rotinas e ajustes: só administrador. Carrinhos e envios quem grava é o
-- servidor (funções); ligar a chave, o modo de teste e cada rotina só pelas funções.
-- =============================================================================

alter table public.carrinho_config enable row level security;
alter table public.carrinhos enable row level security;
alter table public.carrinho_rotinas enable row level security;
alter table public.carrinho_envios enable row level security;
alter table public.carrinho_pedidos enable row level security;

revoke all on public.carrinho_config, public.carrinhos, public.carrinho_rotinas, public.carrinho_envios, public.carrinho_pedidos from anon, authenticated;

create policy "Equipe vê a configuração do carrinho" on public.carrinho_config for select to authenticated
  using ((select public.eh_membro_equipe()));
create policy "Admin ajusta a configuração do carrinho" on public.carrinho_config for update to authenticated
  using ((select public.eh_admin())) with check ((select public.eh_admin()));
grant select on public.carrinho_config to authenticated;
-- As travas (automacoes_ligadas, modo_teste) e os dados da conexão NÃO estão aqui: só pelas funções.
grant update (emails_teste, whatsapps_teste, silencio_inicio, silencio_fim, validade_dias) on public.carrinho_config to authenticated;

create policy "Equipe vê os carrinhos" on public.carrinhos for select to authenticated
  using ((select public.eh_membro_equipe()));
grant select on public.carrinhos to authenticated;

create policy "Equipe vê as rotinas do carrinho" on public.carrinho_rotinas for select to authenticated
  using ((select public.eh_membro_equipe()));
create policy "Admin cria rotinas do carrinho" on public.carrinho_rotinas for insert to authenticated
  with check ((select public.eh_admin()));
create policy "Admin edita rotinas do carrinho" on public.carrinho_rotinas for update to authenticated
  using ((select public.eh_admin())) with check ((select public.eh_admin()));
create policy "Admin exclui rotinas do carrinho" on public.carrinho_rotinas for delete to authenticated
  using ((select public.eh_admin()));
grant select, delete on public.carrinho_rotinas to authenticated;
grant insert (nome, canal, espera_minutos, mensagem, assunto, titulo, texto_botao, cupom, valor_minimo, publico) on public.carrinho_rotinas to authenticated;
grant update (nome, canal, espera_minutos, mensagem, assunto, titulo, texto_botao, cupom, valor_minimo, publico) on public.carrinho_rotinas to authenticated;

create policy "Equipe vê os envios do carrinho" on public.carrinho_envios for select to authenticated
  using ((select public.eh_membro_equipe()));
grant select on public.carrinho_envios to authenticated;

-- carrinho_pedidos: só o servidor (a equipe vê o pedido no próprio carrinho).
grant all on public.carrinho_config, public.carrinhos, public.carrinho_rotinas, public.carrinho_envios, public.carrinho_pedidos to service_role;

-- =============================================================================
-- Travas (administrador)
-- =============================================================================

create or replace function public.ligar_automacoes_carrinho(p_ligar boolean)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.eh_admin() then
    raise exception 'Só administradores ligam ou desligam as rotinas do carrinho.' using errcode = 'P0001';
  end if;
  update public.carrinho_config
  set automacoes_ligadas      = p_ligar,
      -- Só o que vencer depois deste instante sai (ligar não solta represa).
      automacoes_ligadas_em   = case when p_ligar and not automacoes_ligadas then now() else automacoes_ligadas_em end,
      automacoes_alterado_por = auth.uid()
  where id = 1;
  if not p_ligar then
    update public.carrinho_envios
    set status = 'pulado', motivo = 'As rotinas automáticas foram desligadas antes do envio', tentar_em = null
    where status = 'aguardando' and not manual;
  end if;
  return p_ligar;
end;
$$;

create or replace function public.definir_modo_teste_carrinho(p_ligado boolean)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.eh_admin() then
    raise exception 'Só administradores mudam o modo de teste do carrinho.' using errcode = 'P0001';
  end if;
  update public.carrinho_config
  set modo_teste              = p_ligado,
      modo_teste_alterado_em  = case when modo_teste is distinct from p_ligado then now() else modo_teste_alterado_em end,
      modo_teste_alterado_por = auth.uid()
  where id = 1;
  return p_ligado;
end;
$$;

create or replace function public.ligar_rotina_carrinho(p_rotina_id uuid, p_ligar boolean)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_espera   integer;
  v_validade integer;
begin
  if not public.eh_admin() then
    raise exception 'Só administradores ligam ou desligam rotinas do carrinho.' using errcode = 'P0001';
  end if;
  select espera_minutos into v_espera from public.carrinho_rotinas where id = p_rotina_id;
  if not found then
    raise exception 'Rotina não encontrada.' using errcode = 'P0001';
  end if;
  select validade_dias into v_validade from public.carrinho_config where id = 1;
  if p_ligar and v_espera >= v_validade * 1440 then
    raise exception 'A espera desta rotina passa da validade do carrinho (% dias): ele vira “perdido” antes e a mensagem nunca sairia. Diminua a espera ou aumente a validade em Ajustes.', v_validade
      using errcode = 'P0001';
  end if;
  update public.carrinho_rotinas
  set ligada    = p_ligar,
      ligada_em = case when p_ligar and not ligada then now() when p_ligar then ligada_em else null end
  where id = p_rotina_id;
  if not p_ligar then
    update public.carrinho_envios
    set status = 'pulado', motivo = 'A rotina foi desligada antes do envio', tentar_em = null
    where status = 'aguardando' and rotina_id = p_rotina_id;
  end if;
  return p_ligar;
end;
$$;

-- =============================================================================
-- Shopify → CRM
-- =============================================================================

-- Telefone do checkout → WhatsApp canônico do Brasil (55 + DDD + número). Número de outro país
-- ("+41 91 234…") não vira um celular brasileiro de outra pessoa: fica nulo.
create or replace function public.whatsapp_do_carrinho(p_telefone text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_telefone ~ '^\s*(\+|00)' and p_telefone !~ '^\s*(\+|00)\s*55' then null
    when n ~ '^55[1-9][0-9][0-9]{8,9}$' then n
    else null
  end
  from (select public.whatsapp_canonico(public.normalizar_whatsapp(regexp_replace(coalesce(p_telefone, ''), '^\s*00', ''))) as n) as numero;
$$;

-- Dois carrinhos são do mesmo cliente? (mesmo cliente da Shopify, mesmo e-mail ou mesmo número)
create or replace function public.mesmo_contato_carrinho(
  p_customer_a text, p_email_a text, p_whatsapp_a text,
  p_customer_b text, p_email_b text, p_whatsapp_b text
)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(p_customer_a = p_customer_b, false)
      or coalesce(p_email_a = p_email_b, false)
      or coalesce(p_whatsapp_a = p_whatsapp_b, false);
$$;

-- Interno: o carrinho virou pedido. Guarda o lembrete que veio antes da compra (se houve),
-- tira o que estava na fila e avisa as integrações (carrinho.recuperado).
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
begin
  select * into v_c from public.carrinhos where id = p_carrinho_id;
  if not found then
    return;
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

-- Servidor: grava (ou atualiza) um carrinho vindo do webhook ou da leitura da Shopify.
-- p = { shopify_checkout_id, token, cart_token, nome, link, email, telefone, nome_cliente,
--       shopify_customer_id, aceita_marketing, cidade, uf, itens, imagens, quantidade_itens,
--       subtotal, total, cupons, criado_em, atualizado_em, concluido_em, origem }
-- Devolve { id, situacao }: novo · atualizado · antigo (aviso fora de ordem) · sem_contato ·
-- concluido (o checkout virou pedido).
create or replace function public.registrar_carrinho(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_checkout   text := nullif(trim(coalesce(p ->> 'shopify_checkout_id', '')), '');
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
  perform pg_advisory_xact_lock(hashtext('carrinho:' || v_checkout));
  -- Sempre a configuração ANTES dos carrinhos (mesma ordem do registrar_pedido_carrinho: sem deadlock),
  -- e no máximo uma gravação por minuto (os avisos não fazem fila nesta linha).
  if v_origem = 'webhook' then
    update public.carrinho_config set ultimo_webhook_em = now()
    where id = 1 and (ultimo_webhook_em is null or ultimo_webhook_em < now() - interval '1 minute');
  end if;
  select * into v_atual from public.carrinhos where shopify_checkout_id = v_checkout;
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

-- Servidor: um pedido nasceu na Shopify. Fecha como recuperado o carrinho daquele checkout
-- (pelo token) ou, sem token igual, o carrinho em aberto do mesmo cliente criado antes da compra.
-- p = { pedido_id, numero, criado_em, valor, checkout_token, cart_token, shopify_customer_id,
--       email, telefone, cancelado, teste, origem }
-- Devolve o id do carrinho recuperado (nulo = o pedido não veio de carrinho conhecido).
create or replace function public.registrar_pedido_carrinho(p jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pedido    text := nullif(trim(coalesce(p ->> 'pedido_id', '')), '');
  v_quando    timestamptz := coalesce(nullif(p ->> 'criado_em', '')::timestamptz, now());
  v_token     text := nullif(p ->> 'checkout_token', '');
  v_cart      text := nullif(p ->> 'cart_token', '');
  v_customer  text := nullif(trim(coalesce(p ->> 'shopify_customer_id', '')), '');
  v_email     text := nullif(lower(trim(coalesce(p ->> 'email', ''))), '');
  v_fone      text := public.whatsapp_do_carrinho(p ->> 'telefone');
  v_valor     numeric := (p ->> 'valor')::numeric;
  v_c         public.carrinhos;
  v_validade  integer := coalesce((select cf.validade_dias from public.carrinho_config cf where cf.id = 1), 7);
begin
  if v_pedido is null then
    raise exception 'Pedido sem identificador da Shopify.' using errcode = 'P0001';
  end if;
  if coalesce((p ->> 'cancelado')::boolean, false) or coalesce((p ->> 'teste')::boolean, false) then
    return null;
  end if;
  if p ->> 'origem' = 'webhook' then
    update public.carrinho_config set ultimo_webhook_em = now()
    where id = 1 and (ultimo_webhook_em is null or ultimo_webhook_em < now() - interval '1 minute');
  end if;

  -- Guarda o pedido (o carrinho dele pode chegar depois).
  insert into public.carrinho_pedidos (pedido_shopify_id, numero, criado_na_shopify, valor, checkout_token, cart_token, shopify_customer_id, email, whatsapp)
  values (v_pedido, nullif(p ->> 'numero', ''), v_quando, v_valor, v_token, v_cart, v_customer, v_email, v_fone)
  on conflict (pedido_shopify_id) do update
    set numero = coalesce(excluded.numero, public.carrinho_pedidos.numero),
        valor = coalesce(excluded.valor, public.carrinho_pedidos.valor);

  -- Já registrado (aviso repetido ou a leitura depois do webhook).
  select * into v_c from public.carrinhos where pedido_shopify_id = v_pedido limit 1;
  if v_c.id is not null then
    return v_c.id;
  end if;

  -- 1. O próprio checkout.
  if v_token is not null or v_cart is not null then
    select * into v_c
    from public.carrinhos c
    where (v_token is not null and c.shopify_token = v_token) or (v_cart is not null and c.shopify_cart_token = v_cart)
    order by c.atividade_em desc
    limit 1;
  end if;

  -- 2. Outro checkout do mesmo cliente, aberto antes da compra e ainda dentro da validade (um
  --    carrinho de semanas atrás não é "recuperado" pela compra de hoje).
  if v_c.id is null and (v_customer is not null or v_email is not null or v_fone is not null) then
    select * into v_c
    from public.carrinhos c
    where c.status in ('aberto', 'substituido', 'perdido', 'ignorado')
      and c.anonimizado_em is null
      and c.criado_na_shopify <= v_quando + interval '5 minutes'
      and c.atividade_em >= v_quando - make_interval(days => v_validade)
      and public.mesmo_contato_carrinho(c.shopify_customer_id, c.email, c.whatsapp, v_customer, v_email, v_fone)
    order by (c.status = 'aberto') desc, c.atividade_em desc
    limit 1;
  end if;

  if v_c.id is null then
    return null;
  end if;

  -- Os outros carrinhos em aberto do mesmo cliente, de antes da compra, saem da régua e apontam
  -- para este ANTES de fechar: o fechamento olha os substituídos para saber se houve abandono e lembrete.
  update public.carrinho_envios set status = 'pulado', motivo = 'O cliente já comprou', tentar_em = null
  where status = 'aguardando' and carrinho_id in (
    select o.id from public.carrinhos o
    where o.id <> v_c.id and o.status = 'aberto' and o.criado_na_shopify <= v_quando
      and public.mesmo_contato_carrinho(o.shopify_customer_id, o.email, o.whatsapp, v_c.shopify_customer_id, v_c.email, v_c.whatsapp));
  update public.carrinhos o
  set status = 'substituido', status_em = now(), substituido_por = v_c.id
  where o.id <> v_c.id and o.status = 'aberto' and o.criado_na_shopify <= v_quando
    and public.mesmo_contato_carrinho(o.shopify_customer_id, o.email, o.whatsapp, v_c.shopify_customer_id, v_c.email, v_c.whatsapp);

  if v_c.status = 'recuperado' then
    -- O checkout concluído chegou antes: só completa com os dados do pedido.
    update public.carrinhos
    set pedido_shopify_id = v_pedido,
        pedido_numero     = coalesce(nullif(p ->> 'numero', ''), pedido_numero),
        valor_recuperado  = coalesce(v_valor, valor_recuperado)
    where id = v_c.id and pedido_shopify_id is null;
  else
    -- Aberto, vencido, fora da régua ou "comprou direto": (re)avaliado com o pedido em mãos.
    perform public.fechar_carrinho_recuperado(v_c.id, v_quando, v_pedido, nullif(p ->> 'numero', ''), v_valor);
  end if;
  update public.carrinho_pedidos set carrinho_id = v_c.id where pedido_shopify_id = v_pedido;

  return v_c.id;
end;
$$;

-- =============================================================================
-- A régua
-- =============================================================================

-- Servidor (toda rodada, mesmo com as rotinas desligadas): marca como abandonado o carrinho
-- parado há 10 minutos e como perdido o que passou da validade. Devolve quantos mudaram.
create or replace function public.atualizar_situacao_carrinhos()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_validade    integer := coalesce((select cf.validade_dias from public.carrinho_config cf where cf.id = 1), 7);
  v_abandonados integer;
  v_perdidos    integer;
begin
  -- skip locked: um carrinho que um aviso da Shopify está gravando agora fica para a próxima
  -- rodada (sem esperar nem cruzar travas com o aviso).
  update public.carrinhos c
  set abandonado_em = c.atividade_em + interval '10 minutes'
  where c.id in (
    select k.id from public.carrinhos k
    where k.status = 'aberto' and k.abandonado_em is null and k.atividade_em <= now() - interval '10 minutes'
    for update skip locked);
  get diagnostics v_abandonados = row_count;

  update public.carrinho_envios e set status = 'pulado', motivo = 'O carrinho venceu', tentar_em = null
  where e.status = 'aguardando' and e.carrinho_id in (
    select c.id from public.carrinhos c where c.status = 'aberto' and c.atividade_em < now() - make_interval(days => v_validade));
  update public.carrinhos c set status = 'perdido', status_em = now()
  where c.id in (
    select k.id from public.carrinhos k
    where k.status = 'aberto' and k.atividade_em < now() - make_interval(days => v_validade)
    for update skip locked);
  get diagnostics v_perdidos = row_count;

  -- Pedidos guardados para os avisos fora de ordem: 30 dias bastam.
  delete from public.carrinho_pedidos where criado_na_shopify < now() - interval '30 days';
  return v_abandonados + v_perdidos;
end;
$$;

-- Por que este carrinho NÃO pode receber o lembrete automático deste canal (null = pode).
-- A mesma conferência vale para a primeira vez e para cada nova tentativa.
create or replace function public.bloqueio_lembrete_carrinho(
  p_c           public.carrinhos,
  p_canal       public.carrinho_canal,
  p_publico     text,
  p_quem_recebe text
)
returns text
language plpgsql
stable
set search_path = ''
as $$
declare
  v_contato     public.email_contatos;
  v_anonimizado boolean := false;
  v_motivo      text;
begin
  if p_c.anonimizado_em is not null then
    return 'Cliente anonimizado (LGPD)';
  end if;
  -- A equipe já chamou este cliente (conversa aberta pelo carrinho ou mensagem à mão): o automático para.
  if p_c.conversa_em is not null
     or exists (select 1 from public.carrinho_envios e where e.carrinho_id = p_c.id and e.manual and e.status = 'enviado') then
    return 'A equipe já falou com este cliente';
  end if;

  if p_canal = 'whatsapp' then
    if p_c.whatsapp is null then
      return 'Não deixou WhatsApp';
    elsif p_c.whatsapp_invalido then
      return 'O número não tem WhatsApp';
    elsif exists (select 1 from public.whatsapp_descadastros d where d.whatsapp = p_c.whatsapp) then
      return 'Pediu para não receber mensagens';
    elsif exists (
      select 1 from public.atendimentos a
      join public.whatsapp_contatos wc on wc.id = a.contato_id
      where wc.whatsapp = p_c.whatsapp and a.status <> 'resolvido'
    ) then
      return 'Já está conversando com a equipe';
    end if;
    return null;
  end if;

  if p_c.email is null then
    return 'Não deixou e-mail';
  elsif p_publico = 'sem_whatsapp' and p_c.whatsapp is not null and not p_c.whatsapp_invalido then
    return 'Deixou WhatsApp (esta rotina é só para quem não deixou)';
  end if;
  if p_c.cliente_id is not null then
    select ec.* into v_contato from public.email_contatos ec where ec.cliente_id = p_c.cliente_id;
    select cl.anonimizado_em is not null into v_anonimizado from public.clientes cl where cl.id = p_c.cliente_id;
  end if;
  v_motivo := public.email_bloqueio(p_c.email, coalesce(v_anonimizado, false), v_contato, coalesce(p_quem_recebe, 'nao_recusaram'));
  -- Marcou "aceito receber e-mails" neste checkout: vale como aceite.
  if v_motivo = 'Não aceitou receber e-mail' and p_c.aceita_marketing then
    v_motivo := null;
  end if;
  return v_motivo;
end;
$$;

-- Servidor (rodada a cada poucos minutos): fecha o que venceu, decide o que sai agora e RESERVA
-- cada envio (linha "enviando") antes de devolver — a mesma mensagem nunca sai duas vezes.
-- Quem não pode receber ganha a linha "pulado" com o motivo (aparece na tela).
create or replace function public.reservar_envios_carrinho(p_limite integer default 20)
returns table (envio_id uuid, do_carrinho uuid, da_rotina uuid, por_canal public.carrinho_canal, para text, codigo_link text, tentativa integer, em_teste boolean)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cfg         public.carrinho_config;
  v_hora        time := (now() at time zone 'America/Sao_Paulo')::time;
  v_silencio    boolean;
  v_quem_recebe text;
  v_motivo      text;
  v_destino     text;
  v_id          uuid;
  v_codigo      text;
  v_n           integer := 0;
  v_limite      integer := greatest(1, least(coalesce(p_limite, 20), 100));
  v_c           public.carrinhos;
  r             record;
begin
  -- Uma rodada por vez de verdade (a trava do servidor vence em 6 min).
  perform pg_advisory_xact_lock(hashtext('carrinho:regua'));
  select * into v_cfg from public.carrinho_config where id = 1;

  -- Envio que ficou "enviando" (a rodada caiu no meio): pode ter saído, então não repete sozinho.
  update public.carrinho_envios e
  set status = 'falhou', incerto = true, motivo = 'O envio foi interrompido no meio. Confira com o cliente antes de tentar de novo.'
  where e.status = 'enviando' and e.reservado_em < now() - interval '15 minutes';

  perform public.atualizar_situacao_carrinhos();

  if v_cfg.automacoes_ligadas is not true then
    return;
  end if;
  v_silencio := case
    when v_cfg.silencio_inicio = v_cfg.silencio_fim then false
    when v_cfg.silencio_inicio < v_cfg.silencio_fim then v_hora >= v_cfg.silencio_inicio and v_hora < v_cfg.silencio_fim
    else v_hora >= v_cfg.silencio_inicio or v_hora < v_cfg.silencio_fim
  end;
  if v_silencio is not false then
    return;
  end if;
  select ec.quem_recebe into v_quem_recebe from public.email_config ec where ec.id = 1;

  -- 1. Novas tentativas (o envio anterior falhou com certeza de não ter saído). Cada uma é
  --    reconferida como se fosse a primeira: o mundo pode ter mudado desde então.
  for r in
    select e.id, e.carrinho_id, e.rotina_id, e.canal, e.destino, e.codigo, e.tentativas, e.criado_em, e.teste,
           rt.ligada as rotina_ligada, rt.canal as rotina_canal, rt.publico
    from public.carrinho_envios e
    left join public.carrinho_rotinas rt on rt.id = e.rotina_id
    where e.status = 'aguardando' and e.tentar_em <= now()
    order by e.tentar_em
    limit v_limite
    for update of e skip locked
  loop
    select * into v_c from public.carrinhos where id = r.carrinho_id;
    v_motivo := case
      when v_c.status is distinct from 'aberto' then 'O carrinho saiu da régua antes do envio'
      when r.criado_em < now() - interval '18 hours' then 'Passou da hora: o lembrete não saiu a tempo'
      when r.rotina_id is null or r.rotina_ligada is not true then 'A rotina foi desligada antes do envio'
      when r.rotina_canal is distinct from r.canal then 'A rotina mudou de canal antes do envio'
      when r.destino is distinct from (case when r.canal = 'whatsapp' then v_c.whatsapp else v_c.email end) then 'O contato do carrinho mudou antes do envio'
      when v_cfg.modo_teste is not false and not coalesce(r.destino = any (v_cfg.emails_teste || v_cfg.whatsapps_teste), false) then 'O modo de teste foi ligado antes do envio'
      else public.bloqueio_lembrete_carrinho(v_c, r.canal, r.publico, v_quem_recebe)
    end;
    if v_motivo is null and exists (
      select 1 from public.carrinho_envios e
      where e.id <> r.id and e.rotina_id = r.rotina_id and e.destino = r.destino
        and (e.status in ('enviando', 'aguardando')
             or (e.status in ('enviado', 'falhou') and (e.status = 'enviado' or e.incerto)
                 and coalesce(e.enviado_em, e.reservado_em, e.criado_em) > now() - make_interval(days => v_cfg.validade_dias)))
    ) then
      v_motivo := 'Já recebeu este lembrete em outro carrinho';
    end if;
    if v_motivo is not null then
      update public.carrinho_envios e set status = 'pulado', motivo = v_motivo, tentar_em = null where e.id = r.id;
      continue;
    end if;
    -- Outro lembrete do mesmo canal saiu há menos de 60 min: esta tentativa espera a próxima rodada.
    if exists (
      select 1 from public.carrinho_envios e
      where e.id <> r.id and e.canal = r.canal and e.destino = r.destino and (e.status in ('enviando', 'enviado', 'aguardando') or (e.status = 'falhou' and e.incerto))
        and coalesce(e.enviado_em, e.reservado_em, e.criado_em) > now() - interval '60 minutes'
    ) then
      continue;
    end if;
    update public.carrinho_envios e set status = 'enviando', reservado_em = now(), tentativas = e.tentativas + 1, tentar_em = null where e.id = r.id;
    envio_id := r.id; do_carrinho := r.carrinho_id; da_rotina := r.rotina_id; por_canal := r.canal;
    para := r.destino; codigo_link := r.codigo; tentativa := r.tentativas + 1; em_teste := r.teste;
    v_n := v_n + 1;
    return next;
  end loop;

  -- 2. Rotinas que venceram agora.
  for r in
    select c.id as c_id, c.email, c.whatsapp,
           rt.id as r_id, rt.canal as r_canal, rt.publico,
           c.atividade_em + make_interval(mins => rt.espera_minutos) as vence_em
    from public.carrinhos c
    join public.carrinho_rotinas rt on rt.ligada
    where c.status = 'aberto'
      and c.anonimizado_em is null
      and c.atividade_em + make_interval(mins => rt.espera_minutos) <= now()
      -- Atrasou demais (o CRM ficou fora do ar): não manda "você esqueceu" um dia depois da hora.
      and c.atividade_em + make_interval(mins => rt.espera_minutos) > now() - interval '18 hours'
      -- Só o que venceu DEPOIS de ligar a rotina, a chave geral e de sair do modo de teste.
      and c.atividade_em + make_interval(mins => rt.espera_minutos)
          >= greatest(rt.ligada_em, v_cfg.automacoes_ligadas_em, case when not v_cfg.modo_teste then v_cfg.modo_teste_alterado_em end)
      and (rt.valor_minimo is null or c.total >= rt.valor_minimo)
      and not exists (select 1 from public.carrinho_envios e where e.carrinho_id = c.id and e.rotina_id = rt.id and not e.manual)
      -- Rotinas do mesmo canal que venceram juntas (silêncio, atraso, reabertura) saem com 60 min entre elas.
      and not exists (
        select 1 from public.carrinho_envios e
        where e.carrinho_id = c.id and e.canal = rt.canal and (e.status in ('enviando', 'enviado', 'aguardando') or (e.status = 'falhou' and e.incerto))
          and coalesce(e.enviado_em, e.reservado_em, e.criado_em) > now() - interval '60 minutes')
      and (v_cfg.modo_teste is false
           or (rt.canal = 'whatsapp' and c.whatsapp = any (v_cfg.whatsapps_teste))
           or (rt.canal = 'email' and c.email = any (v_cfg.emails_teste)))
    order by vence_em
    limit v_limite * 3
  loop
    exit when v_n >= v_limite;
    select * into v_c from public.carrinhos where id = r.c_id;
    v_destino := case when r.r_canal = 'whatsapp' then r.whatsapp else r.email end;
    v_motivo := public.bloqueio_lembrete_carrinho(v_c, r.r_canal, r.publico, v_quem_recebe);

    -- O mesmo lembrete não chega duas vezes à mesma pessoa por carrinhos diferentes.
    if v_motivo is null and exists (
      select 1 from public.carrinho_envios e
      where e.rotina_id = r.r_id and e.destino = v_destino
        and (e.status in ('enviando', 'aguardando')
             or (e.status in ('enviado', 'falhou') and (e.status = 'enviado' or e.incerto)
                 and coalesce(e.enviado_em, e.reservado_em, e.criado_em) > now() - make_interval(days => v_cfg.validade_dias)))
    ) then
      v_motivo := 'Já recebeu este lembrete em outro carrinho';
    end if;

    -- Outro lembrete do mesmo canal acabou de sair para esta pessoa (nesta rodada ou há menos de
    -- 60 min): este fica para a próxima janela, sem linha (a régua olha de novo na rodada seguinte).
    if v_motivo is null and exists (
      select 1 from public.carrinho_envios e
      where e.canal = r.r_canal and e.destino = v_destino and (e.status in ('enviando', 'enviado', 'aguardando') or (e.status = 'falhou' and e.incerto))
        and coalesce(e.enviado_em, e.reservado_em, e.criado_em) > now() - interval '60 minutes'
    ) then
      continue;
    end if;

    v_id := null;
    insert into public.carrinho_envios as e (carrinho_id, rotina_id, canal, status, motivo, destino, reservado_em, tentativas, teste)
    values (
      r.c_id, r.r_id, r.r_canal,
      case when v_motivo is null then 'enviando'::public.carrinho_envio_status else 'pulado'::public.carrinho_envio_status end,
      v_motivo, v_destino, case when v_motivo is null then now() end, case when v_motivo is null then 1 else 0 end, v_cfg.modo_teste
    )
    on conflict (carrinho_id, rotina_id) where rotina_id is not null and not manual do nothing
    returning e.id, e.codigo into v_id, v_codigo;

    if v_id is not null and v_motivo is null then
      envio_id := v_id; do_carrinho := r.c_id; da_rotina := r.r_id; por_canal := r.r_canal;
      para := v_destino; codigo_link := v_codigo; tentativa := 1; em_teste := v_cfg.modo_teste;
      v_n := v_n + 1;
      return next;
    end if;
  end loop;
end;
$$;

-- Servidor: resultado de um envio reservado.
-- p = { status: enviado | falhou | aguardando | pulado, motivo, assunto, mensagem, wa_id,
--       resend_email_id, whatsapp_invalido, tentar_em_minutos }
create or replace function public.concluir_envio_carrinho(p_envio_id uuid, p jsonb)
returns public.carrinho_envio_status
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status public.carrinho_envio_status := (p ->> 'status')::public.carrinho_envio_status;
  v_envio  public.carrinho_envios;
begin
  if v_status not in ('enviado', 'falhou', 'aguardando', 'pulado') then
    raise exception 'Resultado de envio inválido.' using errcode = 'P0001';
  end if;
  select * into v_envio from public.carrinho_envios where id = p_envio_id for update;
  if not found then
    return null;
  end if;
  -- A confirmação chegou depois de a linha virar falha incerta: vale a confirmação (a mensagem saiu).
  if v_envio.status <> 'enviando' and not (v_envio.status = 'falhou' and v_envio.incerto and v_status = 'enviado') then
    return v_envio.status;
  end if;
  -- Depois de 4 tentativas (ou envio à mão) não fica mais na fila.
  if v_status = 'aguardando' and (v_envio.tentativas >= 4 or v_envio.manual) then
    v_status := 'falhou';
  end if;

  update public.carrinho_envios
  set status          = v_status,
      -- Falhou sem certeza de que não saiu (conta como enviado nas travas da régua).
      incerto         = v_status = 'falhou' and coalesce((p ->> 'incerto')::boolean, false),
      motivo          = case when v_status = 'enviado' then null else left(nullif(p ->> 'motivo', ''), 400) end,
      assunto         = coalesce(left(nullif(p ->> 'assunto', ''), 250), assunto),
      mensagem        = coalesce(left(nullif(p ->> 'mensagem', ''), 4096), mensagem),
      wa_id           = coalesce(nullif(p ->> 'wa_id', ''), wa_id),
      resend_email_id = coalesce(nullif(p ->> 'resend_email_id', ''), resend_email_id),
      enviado_em      = case when v_status = 'enviado' then now() else enviado_em end,
      tentar_em       = case when v_status = 'aguardando' then now() + make_interval(mins => greatest(coalesce((p ->> 'tentar_em_minutos')::integer, 10), 1)) end
  where id = p_envio_id;

  if coalesce((p ->> 'whatsapp_invalido')::boolean, false) then
    update public.carrinhos set whatsapp_invalido = true where id = v_envio.carrinho_id;
  end if;
  return v_status;
end;
$$;

-- Equipe: reserva um envio à mão ("Enviar e-mail" / "Chamar no WhatsApp" na tela do carrinho).
-- Vale mesmo com as rotinas desligadas (é uma pessoa decidindo), mas respeita quem não pode receber.
create or replace function public.preparar_envio_manual_carrinho(p_carrinho_id uuid, p_canal public.carrinho_canal, p_rotina_id uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_c           public.carrinhos;
  v_contato     public.email_contatos;
  v_anonimizado boolean := false;
  v_quem_recebe text;
  v_motivo      text;
  v_destino     text;
  v_id          uuid;
  v_codigo      text;
begin
  if not public.eh_membro_equipe() then
    raise exception 'Faça login para enviar.' using errcode = 'P0001';
  end if;
  select * into v_c from public.carrinhos where id = p_carrinho_id for update;
  if not found then
    raise exception 'Carrinho não encontrado.' using errcode = 'P0001';
  end if;
  if v_c.status in ('recuperado', 'concluido') then
    raise exception 'Este carrinho já virou pedido.' using errcode = 'P0001';
  end if;
  if v_c.anonimizado_em is not null then
    raise exception 'Este cliente foi anonimizado (LGPD): não recebe mais mensagens.' using errcode = 'P0001';
  end if;
  if v_c.link_recuperacao is null then
    raise exception 'Este carrinho ainda não tem o link de recuperação da Shopify. Tente de novo em alguns minutos.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.carrinho_envios e where e.carrinho_id = v_c.id and e.status = 'enviando' and e.reservado_em > now() - interval '2 minutes') then
    raise exception 'Já existe um envio em andamento para este carrinho. Aguarde um instante.' using errcode = 'P0001';
  end if;

  if p_canal = 'whatsapp' then
    v_destino := v_c.whatsapp;
    if v_destino is null then
      v_motivo := 'Este cliente não deixou WhatsApp.';
    elsif exists (select 1 from public.whatsapp_descadastros d where d.whatsapp = v_destino) then
      v_motivo := 'Este número pediu para não receber mensagens.';
    end if;
  else
    v_destino := v_c.email;
    if v_destino is null then
      v_motivo := 'Este cliente não deixou e-mail.';
    else
      if v_c.cliente_id is not null then
        select ec.* into v_contato from public.email_contatos ec where ec.cliente_id = v_c.cliente_id;
        select cl.anonimizado_em is not null into v_anonimizado from public.clientes cl where cl.id = v_c.cliente_id;
      end if;
      select ec.quem_recebe into v_quem_recebe from public.email_config ec where ec.id = 1;
      v_motivo := public.email_bloqueio(v_destino, coalesce(v_anonimizado, false), v_contato, coalesce(v_quem_recebe, 'nao_recusaram'));
      if v_motivo = 'Não aceitou receber e-mail' and v_c.aceita_marketing then
        v_motivo := null;
      end if;
      if v_motivo is not null then
        v_motivo := 'Este e-mail não pode receber: ' || lower(v_motivo) || '.';
      end if;
    end if;
  end if;
  if v_motivo is not null then
    raise exception '%', v_motivo using errcode = 'P0001';
  end if;

  insert into public.carrinho_envios (carrinho_id, rotina_id, canal, status, destino, reservado_em, tentativas, manual, enviado_por)
  values (v_c.id, p_rotina_id, p_canal, 'enviando', v_destino, now(), 1, true, auth.uid())
  returning id, codigo into v_id, v_codigo;

  return jsonb_build_object('envio_id', v_id, 'codigo', v_codigo, 'destino', v_destino);
end;
$$;

-- Equipe: abre (ou reaproveita) a conversa do Atendimento com quem deixou o carrinho, com quem
-- clicou como responsável, e deixa uma nota interna com o carrinho. O envio da mensagem é feito
-- depois, pelo preparar_envio_whatsapp de sempre. Mesma lógica do abrir_conversa_campanha.
create or replace function public.abrir_conversa_carrinho(p_carrinho_id uuid, p_chatid text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_eu      uuid := auth.uid();
  v_c       public.carrinhos;
  v_contato public.whatsapp_contatos;
  v_atend   public.atendimentos;
  v_itens   text;
begin
  if v_eu is null or not public.eh_membro_equipe() then
    raise exception 'Faça login para conversar com o cliente.' using errcode = 'P0001';
  end if;
  select * into v_c from public.carrinhos where id = p_carrinho_id for update;
  if not found then
    raise exception 'Carrinho não encontrado.' using errcode = 'P0001';
  end if;
  if v_c.whatsapp is null then
    raise exception 'Este cliente não deixou WhatsApp.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.perfis where whatsapp = v_c.whatsapp) then
    raise exception 'Este número é de alguém da equipe — o Atendimento não abre conversa com ele.' using errcode = 'P0001';
  end if;

  select * into v_contato
  from public.whatsapp_contatos
  where whatsapp = v_c.whatsapp
  order by atualizado_em desc
  limit 1;

  if v_contato.id is null then
    if coalesce(p_chatid, '') !~ '^[0-9]{8,15}@s\.whatsapp\.net$' then
      raise exception 'Não foi possível achar este número no WhatsApp.' using errcode = 'P0001';
    end if;
    -- Mesma trava do registrar_mensagem_whatsapp: o webhook não cria a conversa em paralelo.
    perform pg_advisory_xact_lock(hashtext('whatsapp:' || p_chatid));
    insert into public.whatsapp_contatos (chatid, whatsapp, nome)
    values (
      p_chatid,
      v_c.whatsapp,
      case when not exists (select 1 from public.clientes c where c.whatsapp = v_c.whatsapp) then v_c.nome_cliente end
    )
    on conflict (chatid) do update
      set whatsapp = coalesce(public.whatsapp_contatos.whatsapp, excluded.whatsapp)
    returning * into v_contato;
  else
    perform pg_advisory_xact_lock(hashtext('whatsapp:' || v_contato.chatid));
  end if;

  select * into v_atend
  from public.atendimentos
  where contato_id = v_contato.id and status <> 'resolvido'
  for update;

  if v_atend.id is null then
    -- Com responsável já definido, o rodízio (distribuir_atendimento) não mexe.
    insert into public.atendimentos (contato_id, status, responsavel_id, ultima_mensagem_em)
    values (v_contato.id, 'em_atendimento', v_eu, now())
    returning * into v_atend;
    insert into public.atendimento_eventos (atendimento_id, tipo, autor_id) values (v_atend.id, 'aberto', v_eu);
  elsif v_atend.responsavel_id is null then
    update public.atendimentos set responsavel_id = v_eu, status = 'em_atendimento' where id = v_atend.id;
    insert into public.atendimento_eventos (atendimento_id, tipo, autor_id, para_id)
    values (v_atend.id, 'assumido', v_eu, v_eu);
  end if;

  if v_c.conversa_em is null then
    select string_agg(format('%s× %s', coalesce(i ->> 'quantidade', '1'), coalesce(i ->> 'titulo', 'produto')), ', ')
    into v_itens
    from jsonb_array_elements(v_c.itens) as i;
    -- clock_timestamp: a nota fica depois do "Atendimento aberto" na linha do tempo.
    insert into public.atendimento_eventos (atendimento_id, tipo, autor_id, texto, criado_em)
    values (
      v_atend.id, 'nota', v_eu,
      left(format('Deixou um carrinho de R$ %s na loja em %s: %s',
                  replace(to_char(v_c.total, 'FM999999990.00'), '.', ','),
                  to_char(v_c.atividade_em at time zone 'America/Sao_Paulo', 'DD/MM "às" HH24:MI'),
                  coalesce(v_itens, '—')), 4000),
      clock_timestamp()
    );
  end if;

  update public.carrinhos
  set conversa_atendimento_id = v_atend.id,
      conversa_por            = v_eu,
      conversa_em             = now()
  where id = v_c.id;

  return jsonb_build_object('atendimento_id', v_atend.id, 'contato_id', v_contato.id, 'chatid', v_contato.chatid);
end;
$$;

-- Equipe: tira um carrinho da régua ("não insistir") ou devolve.
create or replace function public.marcar_carrinho(p_carrinho_id uuid, p_acao text)
returns public.carrinho_status
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_c public.carrinhos;
begin
  if not public.eh_membro_equipe() then
    raise exception 'Faça login para alterar o carrinho.' using errcode = 'P0001';
  end if;
  select * into v_c from public.carrinhos where id = p_carrinho_id for update;
  if not found then
    raise exception 'Carrinho não encontrado.' using errcode = 'P0001';
  end if;

  if p_acao = 'ignorar' then
    if v_c.status in ('recuperado', 'concluido') then
      raise exception 'Este carrinho já virou pedido.' using errcode = 'P0001';
    end if;
    update public.carrinhos set status = 'ignorado', status_em = now(), ignorado_por = auth.uid() where id = v_c.id;
    update public.carrinho_envios set status = 'pulado', motivo = 'A equipe tirou o carrinho da régua', tentar_em = null
    where carrinho_id = v_c.id and status = 'aguardando';
    return 'ignorado';
  elsif p_acao = 'reabrir' then
    if v_c.status not in ('ignorado', 'perdido') then
      raise exception 'Só dá para reabrir carrinho ignorado ou perdido.' using errcode = 'P0001';
    end if;
    if v_c.atividade_em < now() - make_interval(days => (select cf.validade_dias from public.carrinho_config cf where cf.id = 1)) then
      raise exception 'Este carrinho está parado há mais tempo que a validade: ele voltaria a vencer na próxima rodada.' using errcode = 'P0001';
    end if;
    if exists (
      select 1 from public.carrinhos o
      where o.id <> v_c.id and o.status = 'aberto'
        and public.mesmo_contato_carrinho(o.shopify_customer_id, o.email, o.whatsapp, v_c.shopify_customer_id, v_c.email, v_c.whatsapp)
    ) then
      raise exception 'Este cliente já tem outro carrinho em aberto na régua.' using errcode = 'P0001';
    end if;
    update public.carrinhos set status = 'aberto', status_em = now(), ignorado_por = null where id = v_c.id;
    return 'aberto';
  end if;
  raise exception 'Ação inválida.' using errcode = 'P0001';
end;
$$;

-- Servidor: o cliente abriu o link curto /c/<código>. Devolve para onde levar (link de recuperação
-- da Shopify e o cupom da rotina) e, se p_contar, anota o clique.
create or replace function public.registrar_clique_carrinho(p_codigo text, p_contar boolean default true)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_envio public.carrinho_envios;
  v_c     public.carrinhos;
  v_cupom text;
begin
  if coalesce(p_codigo, '') !~ '^[0-9a-f]{32}$' then
    return null;
  end if;
  select * into v_envio from public.carrinho_envios where codigo = p_codigo;
  if not found then
    return null;
  end if;
  select * into v_c from public.carrinhos where id = v_envio.carrinho_id;
  select rt.cupom into v_cupom from public.carrinho_rotinas rt where rt.id = v_envio.rotina_id;

  if p_contar and (v_envio.status = 'enviado' or (v_envio.status = 'falhou' and v_envio.incerto)) then
    update public.carrinho_envios set clicado_em = coalesce(clicado_em, now()), cliques = cliques + 1 where id = v_envio.id;
    update public.carrinhos set ultimo_clique_em = now() where id = v_c.id;
  end if;
  return jsonb_build_object(
    'link', v_c.link_recuperacao,
    'cupom', v_cupom,
    'status', v_c.status,
    'canal', v_envio.canal,
    'enviado_em', coalesce(v_envio.enviado_em, v_envio.criado_em)
  );
end;
$$;

-- Servidor: carrinhos que acabaram de passar de p_minutos parados e ainda não avisaram as
-- integrações (evento carrinho.abandonado, uma vez por carrinho). Devolve quantos avisou.
create or replace function public.avisar_carrinhos_abandonados(p_minutos integer default 30)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_n integer := 0;
  r   public.carrinhos;
begin
  for r in
    update public.carrinhos c
    set abandono_avisado_em = now()
    where c.status = 'aberto' and c.abandono_avisado_em is null and c.anonimizado_em is null
      and c.abandonado_em is not null
      and c.atividade_em <= now() - make_interval(mins => greatest(coalesce(p_minutos, 30), 10))
      -- Só o que acabou de passar do tempo: o histórico lido de uma vez não vira uma enxurrada de avisos.
      and c.atividade_em > now() - interval '2 hours'
    returning c.*
  loop
    perform public.registrar_evento('carrinho.abandonado', 'carrinho', r.id, jsonb_build_object(
      'carrinho_id', r.id,
      'shopify_checkout_id', r.shopify_checkout_id,
      'nome', r.nome_cliente,
      'email', r.email,
      'whatsapp', r.whatsapp,
      'total', r.total,
      'itens', r.itens,
      'link', r.link_recuperacao,
      'parado_desde', r.atividade_em
    ));
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;

-- Equipe: os números do topo da tela. p_dias = período dos recuperados/perdidos.
create or replace function public.resumo_carrinhos(p_dias integer default 30)
returns jsonb
language sql
stable
set search_path = ''
as $$
  with periodo as (
    select now() - make_interval(days => greatest(1, least(coalesce(p_dias, 30), 365))) as desde
  ),
  -- Carrinhos ABANDONADOS no período: quem comprou direto (concluido) e quem ainda está no
  -- checkout não contam; o substituído conta pelo carrinho que ficou no lugar dele.
  c as (
    select k.* from public.carrinhos k, periodo p
    where k.status not in ('substituido', 'concluido') and k.criado_na_shopify >= p.desde
      and (k.abandonado_em is not null or k.status <> 'aberto' or k.atividade_em <= now() - interval '10 minutes')
  ),
  e as (
    select v.* from public.carrinho_envios v, periodo p where v.status = 'enviado' and v.enviado_em >= p.desde and not v.teste
  ),
  abertos as (
    select k.total, (k.abandonado_em is null and k.atividade_em > now() - interval '10 minutes') as no_checkout
    from public.carrinhos k where k.status = 'aberto'
  )
  select jsonb_build_object(
    'abertos', (select count(*) from abertos where not no_checkout),
    'valor_aberto', (select coalesce(sum(total), 0) from abertos where not no_checkout),
    'no_checkout', (select count(*) from abertos where no_checkout),
    'valor_no_checkout', (select coalesce(sum(total), 0) from abertos where no_checkout),
    'no_periodo', (select count(*) from c),
    'valor_no_periodo', (select coalesce(sum(total), 0) from c),
    'recuperados', (select count(*) from c where status = 'recuperado'),
    'valor_recuperado', (select coalesce(sum(valor_recuperado), 0) from c where status = 'recuperado'),
    'recuperados_com_lembrete', (select count(*) from c where status = 'recuperado' and recuperado_envio_id is not null),
    'valor_com_lembrete', (select coalesce(sum(valor_recuperado), 0) from c where status = 'recuperado' and recuperado_envio_id is not null),
    'perdidos', (select count(*) from c where status = 'perdido'),
    'valor_perdido', (select coalesce(sum(total), 0) from c where status = 'perdido'),
    'whatsapp_enviados', (select count(*) from e where canal = 'whatsapp'),
    'email_enviados', (select count(*) from e where canal = 'email'),
    'clicados', (select count(*) from e where clicado_em is not null)
  );
$$;

-- LGPD: cliente anonimizado leva junto os dados de contato dos carrinhos dele.
create or replace function public.anonimizar_carrinhos_do_cliente()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_fone text;
  v_ids  uuid[];
begin
  if new.anonimizado_em is not null and old.anonimizado_em is null then
    v_fone := nullif(public.whatsapp_canonico(public.normalizar_whatsapp(old.whatsapp)), '');
    -- Os carrinhos do titular: os ligados ao cadastro e os que só têm o mesmo e-mail, número ou
    -- cliente da Shopify (carrinho de antes de o cadastro existir fica sem cliente_id).
    select coalesce(array_agg(c.id), '{}') into v_ids
    from public.carrinhos c
    where c.cliente_id = new.id
       or (old.email is not null and c.email = lower(old.email))
       or (v_fone is not null and c.whatsapp = v_fone)
       or (old.shopify_customer_id is not null and c.shopify_customer_id = old.shopify_customer_id);

    update public.carrinho_envios e
    set destino = null, mensagem = null, assunto = null, tentar_em = null,
        status = case when e.status = 'aguardando' then 'pulado'::public.carrinho_envio_status else e.status end,
        motivo = case when e.status = 'aguardando' then 'Cliente anonimizado (LGPD)' else e.motivo end
    where e.carrinho_id = any (v_ids);

    update public.carrinhos c
    set nome_cliente = 'Cliente anonimizado', email = null, whatsapp = null, link_recuperacao = null,
        shopify_customer_id = null, cidade = null, anonimizado_em = now(),
        status = case when c.status = 'aberto' then 'ignorado'::public.carrinho_status else c.status end
    where c.id = any (v_ids);

    -- Cópias do contato na fila das integrações (carrinho.abandonado / carrinho.recuperado).
    delete from public.eventos_integracao ev where ev.entidade = 'carrinho' and ev.entidade_id = any (v_ids);
    -- O endereço nos eventos do Resend dos e-mails de carrinho (o módulo de e-mail limpa por cliente).
    update public.email_eventos ev set email = null
    where ev.resend_email_id in (select e.resend_email_id from public.carrinho_envios e where e.carrinho_id = any (v_ids) and e.resend_email_id is not null);
    -- Os pedidos guardados com o contato dele.
    delete from public.carrinho_pedidos pd
    where (old.email is not null and pd.email = lower(old.email))
       or (v_fone is not null and pd.whatsapp = v_fone)
       or (old.shopify_customer_id is not null and pd.shopify_customer_id = old.shopify_customer_id)
       or pd.carrinho_id = any (v_ids);
  end if;
  return new;
end;
$$;

create trigger clientes_anonimizar_carrinhos
  after update of anonimizado_em on public.clientes
  for each row execute function public.anonimizar_carrinhos_do_cliente();

-- Permissões das funções ------------------------------------------------------------------------

revoke execute on function
  public.rearmar_rotina_carrinho(),
  public.conferir_espera_rotina_carrinho(),
  public.conferir_validade_carrinho(),
  public.whatsapp_do_carrinho(text),
  public.atualizar_situacao_carrinhos(),
  public.bloqueio_lembrete_carrinho(public.carrinhos, public.carrinho_canal, text, text),
  public.normalizar_config_carrinho(),
  public.autoria_rotina_carrinho(),
  public.anonimizar_carrinhos_do_cliente(),
  public.mesmo_contato_carrinho(text, text, text, text, text, text),
  public.fechar_carrinho_recuperado(uuid, timestamptz, text, text, numeric),
  public.registrar_carrinho(jsonb),
  public.registrar_pedido_carrinho(jsonb),
  public.reservar_envios_carrinho(integer),
  public.concluir_envio_carrinho(uuid, jsonb),
  public.registrar_clique_carrinho(text, boolean),
  public.avisar_carrinhos_abandonados(integer),
  public.ligar_automacoes_carrinho(boolean),
  public.definir_modo_teste_carrinho(boolean),
  public.ligar_rotina_carrinho(uuid, boolean),
  public.preparar_envio_manual_carrinho(uuid, public.carrinho_canal, uuid),
  public.abrir_conversa_carrinho(uuid, text),
  public.marcar_carrinho(uuid, text),
  public.resumo_carrinhos(integer)
  from public, anon, authenticated;

-- Só o servidor (chave secreta).
grant execute on function
  public.whatsapp_do_carrinho(text),
  public.atualizar_situacao_carrinhos(),
  public.bloqueio_lembrete_carrinho(public.carrinhos, public.carrinho_canal, text, text),
  public.mesmo_contato_carrinho(text, text, text, text, text, text),
  public.fechar_carrinho_recuperado(uuid, timestamptz, text, text, numeric),
  public.registrar_carrinho(jsonb),
  public.registrar_pedido_carrinho(jsonb),
  public.reservar_envios_carrinho(integer),
  public.concluir_envio_carrinho(uuid, jsonb),
  public.registrar_clique_carrinho(text, boolean),
  public.avisar_carrinhos_abandonados(integer)
  to service_role;

-- Equipe logada (cada função confere quem pede) e o servidor.
grant execute on function
  public.ligar_automacoes_carrinho(boolean),
  public.definir_modo_teste_carrinho(boolean),
  public.ligar_rotina_carrinho(uuid, boolean),
  public.preparar_envio_manual_carrinho(uuid, public.carrinho_canal, uuid),
  public.abrir_conversa_carrinho(uuid, text),
  public.marcar_carrinho(uuid, text),
  public.resumo_carrinhos(integer)
  to authenticated, service_role;

-- Tempo real: a tela dos carrinhos se atualiza quando a Shopify avisa ou uma mensagem sai.
alter publication supabase_realtime add table public.carrinhos, public.carrinho_envios;
