-- =============================================================================
-- E-mail marketing (Resend): layouts, campanhas, rotinas automáticas e descadastro.
--
-- Como funciona:
--   · email_templates            — layouts feitos no editor (design do editor + HTML compilado);
--   · email_campanhas            — uma campanha = um Broadcast do Resend para um segment temporário;
--   · email_campanha_destinatarios — quem entrou em cada envio (liga os eventos do webhook ao cliente);
--   · email_eventos              — o que o Resend contou (entregue, aberto, clicado, bounce, spam…);
--   · email_rotinas / email_rotina_fila — rotinas automáticas (boas-vindas, pós-compra…) e a fila;
--   · email_contatos             — situação de e-mail de cada cliente (consentimento, descadastro,
--                                  bounce/spam, contato no Resend). Fica fora de `clientes` de propósito:
--                                  toda alteração em `clientes` vira evento de integração.
--   · email_config               — chave geral das automações, modo de teste e regras de envio.
--
-- Travas (valem para tudo, inclusive para quem chama a API direto):
--   · nada automático sai sem a chave geral (automacoes_ligadas) E a rotina ligada — as duas nascem
--     desligadas e só um administrador liga (ligar_automacoes_email / ligar_rotina_email);
--   · modo de teste nasce LIGADO: enquanto estiver ligado, campanha só vai para os e-mails de teste;
--   · quem descadastrou, recusou na Shopify, deu bounce ou marcou spam nunca recebe;
--   · só administrador envia/agenda campanha (agendar_campanha_email).
--
-- Segredos (chave da API do Resend, segredo do webhook, chave do link de descadastro) ficam no
-- Vault e só a service role lê (credenciais_email).
-- =============================================================================

-- Tipos ---------------------------------------------------------------------------------------

create type public.email_consentimento as enum ('inscrito', 'nao_inscrito', 'pendente', 'recusou');
create type public.email_status as enum ('ativo', 'bounce', 'spam');
create type public.email_campanha_status as enum ('rascunho', 'agendada', 'enviando', 'enviada', 'falhou', 'cancelada');
create type public.email_origem as enum ('manual', 'rotina');
create type public.email_evento_tipo as enum (
  'enviado', 'entregue', 'atrasado', 'aberto', 'clicado', 'bounce', 'spam', 'descadastro', 'falhou', 'suprimido'
);
create type public.email_gatilho as enum ('novo_cliente', 'primeira_compra', 'compra_concluida', 'sem_comprar', 'agenda');
create type public.email_fila_status as enum ('pendente', 'em_campanha', 'enviado', 'pulado', 'falhou');

-- Configuração geral (linha única) --------------------------------------------------------------

create table public.email_config (
  id                      smallint primary key default 1 check (id = 1),
  -- Chave geral das rotinas automáticas: desligada, nada automático sai.
  automacoes_ligadas      boolean not null default false,
  automacoes_alterado_em  timestamptz,
  automacoes_alterado_por uuid references public.perfis (id) on delete set null,
  -- Modo de teste: campanhas e rotinas só saem para os e-mails de teste.
  modo_teste              boolean not null default true,
  modo_teste_alterado_em  timestamptz,
  modo_teste_alterado_por uuid references public.perfis (id) on delete set null,
  emails_teste            text[] not null default '{}',
  -- Quem pode receber: só quem aceitou (inscrito) ou todo cliente que não recusou.
  quem_recebe             text not null default 'nao_recusaram' check (quem_recebe in ('inscritos', 'nao_recusaram')),
  -- Rotinas: no máximo 1 e-mail automático por cliente a cada N dias (0 = sem limite).
  limite_frequencia_dias  integer not null default 3 check (limite_frequencia_dias between 0 and 90),
  -- Envios transacionais do dia guardados para testes.
  reserva_testes          integer not null default 10 check (reserva_testes between 0 and 100),
  -- Limites do plano do Resend (grátis: 100/dia, 3.000/mês, 1.000 contatos, 3 segments).
  cota_diaria             integer not null default 100 check (cota_diaria > 0),
  cota_mensal             integer not null default 3000 check (cota_mensal > 0),
  limite_contatos         integer not null default 1000 check (limite_contatos > 0),
  limite_segments         integer not null default 3 check (limite_segments > 0),
  -- Remetente (o endereço vem da variável EMAIL_REMETENTE; aqui só o "responder para").
  responder_para          text check (responder_para is null or responder_para ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  -- Rodapé: razão social, CNPJ e endereço (o Resend exige empresa e endereço em envio em massa).
  rodape_empresa          text check (rodape_empresa is null or char_length(rodape_empresa) <= 400),
  -- Conexão com o Resend (conferida pelo servidor).
  resend_conectado_em     timestamptz,
  resend_verificado_em    timestamptz,
  resend_erro             text,
  dominio                 text,
  dominio_status          text,
  webhook_id              text,
  webhook_url             text,
  webhook_criado_em       timestamptz,
  ultimo_webhook_em       timestamptz,
  -- Consentimento da Shopify.
  shopify_webhook_id      text,
  shopify_consentimento_ate timestamptz,
  shopify_consentimento_em  timestamptz,
  shopify_consentimento_erro text,
  -- Última conferência completa/incremental pela rotina (o webhook não conta).
  shopify_conferido_em    timestamptz,
  -- Uso lido do Resend (GET /usage), para o indicador de cota.
  uso                     jsonb,
  uso_lido_em             timestamptz,
  -- Fim da última rodada do envio (cron ou "Executar agora") e até quando vale a trava da rodada em curso.
  rotina_rodou_em         timestamptz,
  rotina_trava_ate        timestamptz,
  atualizado_em           timestamptz not null default now(),
  atualizado_por          uuid references public.perfis (id) on delete set null
);

comment on table public.email_config is 'E-mail marketing: chave geral das automações (nasce desligada), modo de teste (nasce ligado) e regras de envio.';

insert into public.email_config (id) values (1) on conflict (id) do nothing;

create trigger email_config_atualizado_em
  before update on public.email_config
  for each row execute function public.definir_atualizado_em();

-- Quem mexeu na configuração: sempre quem está logado (a tela não manda).
create or replace function public.autoria_config_email()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if auth.uid() is not null then
    new.atualizado_por := auth.uid();
  end if;
  return new;
end;
$$;

create trigger email_config_autoria
  before update on public.email_config
  for each row execute function public.autoria_config_email();

-- Situação de e-mail de cada cliente --------------------------------------------------------------

create table public.email_contatos (
  cliente_id            uuid primary key references public.clientes (id) on delete cascade,
  consentimento         public.email_consentimento not null default 'nao_inscrito',
  consentimento_em      timestamptz,
  consentimento_origem  text check (consentimento_origem in ('shopify', 'manual')),
  consentimento_nota    text check (consentimento_nota is null or char_length(consentimento_nota) <= 500),
  consentimento_por     uuid references public.perfis (id) on delete set null,
  shopify_estado        text,
  shopify_atualizado_em timestamptz,
  descadastrado_em      timestamptz,
  descadastro_origem    text check (descadastro_origem in ('link', 'resend', 'equipe')),
  -- Bounce/spam valem para o endereço que deu o problema (se o cliente trocar o e-mail, volta a valer).
  status                public.email_status not null default 'ativo',
  status_em             timestamptz,
  status_email          text,
  resend_contato_id     text,
  resend_email          text,
  -- O CRM criou este contato no Resend (só esses o CRM altera ou apaga: a conta é dividida com outra marca).
  resend_criado_pelo_crm boolean not null default false,
  atualizado_em         timestamptz not null default now()
);

comment on table public.email_contatos is 'Situação de e-mail do cliente: consentimento (Shopify ou registro manual), descadastro, bounce/spam e o contato no Resend. Sem linha = não inscrito e ativo.';

create index email_contatos_resend_idx on public.email_contatos (resend_contato_id) where resend_contato_id is not null;

create trigger email_contatos_atualizado_em
  before update on public.email_contatos
  for each row execute function public.definir_atualizado_em();

-- Supressões por endereço: descadastro, spam e bounce valem para o e-mail, mesmo que o cliente
-- seja excluído e volte a ser cadastrado (ex.: nova compra na Shopify) ----------------------------

create table public.email_supressoes (
  email      text primary key check (email = lower(email)),
  motivo     text not null check (motivo in ('descadastro', 'spam', 'bounce')),
  origem     text,
  criado_em  timestamptz not null default now()
);

comment on table public.email_supressoes is 'E-mails que não recebem mais nada (descadastro, spam, bounce), independente do cadastro do cliente.';

-- Layouts --------------------------------------------------------------------------------------

create table public.email_templates (
  id              uuid primary key default gen_random_uuid(),
  nome            text not null check (char_length(trim(nome)) between 1 and 120),
  assunto         text check (assunto is null or char_length(assunto) <= 200),
  -- Estado do editor (GrapesJS) e o HTML compilado (MJML → HTML), com as variáveis {{...}}.
  design          jsonb not null default '{}',
  html            text not null default '' check (char_length(html) <= 500000),
  base            boolean not null default false,
  criado_por      uuid default auth.uid() references public.perfis (id) on delete set null,
  atualizado_por  uuid default auth.uid() references public.perfis (id) on delete set null,
  criado_em       timestamptz not null default now(),
  atualizado_em   timestamptz not null default now()
);

comment on table public.email_templates is 'Layouts de e-mail feitos no editor do CRM. Variáveis: {{primeiro_nome}}, {{link_descadastro}}, {{rodape_empresa}}.';

-- Um layout base só (duas abas abertas ao mesmo tempo não criam dois).
create unique index email_templates_um_base on public.email_templates ((true)) where base;

create trigger email_templates_atualizado_em
  before update on public.email_templates
  for each row execute function public.definir_atualizado_em();

-- Quem editou o layout: sempre quem está logado (a tela não manda).
create or replace function public.autoria_template_email()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.atualizado_por := coalesce(auth.uid(), new.atualizado_por);
  return new;
end;
$$;

create trigger email_templates_autoria
  before update on public.email_templates
  for each row execute function public.autoria_template_email();

-- Rotinas automáticas (criadas antes das campanhas: a campanha pode vir de uma rotina) -----------

create table public.email_rotinas (
  id                 uuid primary key default gen_random_uuid(),
  nome               text not null check (char_length(trim(nome)) between 1 and 120),
  gatilho            public.email_gatilho not null,
  -- Mesmos filtros do público da campanha (colecoes, ufs, vip…) + parâmetros do gatilho:
  --   sem_comprar: { "dias_sem_comprar": 60 }; compra_concluida: { "colecoes": [...] } filtra a compra.
  condicoes          jsonb not null default '{}',
  template_id        uuid not null references public.email_templates (id) on delete restrict,
  assunto            text not null check (char_length(trim(assunto)) between 1 and 200),
  preview_texto      text check (preview_texto is null or char_length(preview_texto) <= 200),
  -- Quanto tempo depois do gatilho (ex.: 2 dias = 2880 min).
  atraso_minutos     integer not null default 0 check (atraso_minutos between 0 and 129600),
  -- Janela de envio (horário de Brasília).
  janela_inicio      time not null default '09:00',
  janela_fim         time not null default '20:00',
  -- Gatilho "agenda": dias da semana (0 = domingo) e hora.
  agenda_dias        smallint[] not null default '{}',
  agenda_hora        time,
  -- Nasce desligada. Só administrador liga (ligar_rotina_email).
  ativa              boolean not null default false,
  -- Cópia do HTML do layout feita ao ligar: o que sai automático é o que o admin ligou (editar o
  -- layout depois não muda a rotina ligada; para mudar, desligue e ligue de novo).
  html_congelado     text,
  ativada_em         timestamptz,
  ativada_por        uuid references public.perfis (id) on delete set null,
  ultima_varredura_em timestamptz,
  ultima_execucao_em  timestamptz,
  criado_por         uuid default auth.uid() references public.perfis (id) on delete set null,
  criado_em          timestamptz not null default now(),
  atualizado_em      timestamptz not null default now(),
  constraint email_rotinas_janela_check check (janela_inicio < janela_fim),
  constraint email_rotinas_condicoes_check check (
    jsonb_typeof(condicoes) = 'object'
    and coalesce(condicoes ->> 'janela_dias', '1') ~ '^[0-9]{1,4}$'
    and coalesce(condicoes ->> 'dias_sem_comprar', '1') ~ '^[0-9]{1,4}$'
  ),
  constraint email_rotinas_agenda_check check (
    gatilho <> 'agenda' or (agenda_hora is not null and cardinality(agenda_dias) > 0 and agenda_dias <@ array[0, 1, 2, 3, 4, 5, 6]::smallint[])
  )
);

comment on table public.email_rotinas is 'Rotinas de e-mail (boas-vindas, pós-compra, reativação, agenda). Nascem desligadas; só rodam sozinhas com a rotina E a chave geral ligadas.';

create trigger email_rotinas_atualizado_em
  before update on public.email_rotinas
  for each row execute function public.definir_atualizado_em();

-- Rotina ligada que troca de layout (só admin consegue): congela o HTML do layout novo.
create or replace function public.recongelar_html_rotina_email()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.ativa and new.template_id is distinct from old.template_id then
    select t.html into new.html_congelado from public.email_templates t where t.id = new.template_id;
    if coalesce(trim(new.html_congelado), '') = '' or position('{{link_descadastro}}' in new.html_congelado) = 0 then
      raise exception 'O layout novo precisa estar salvo e ter o link de descadastro ({{link_descadastro}}).' using errcode = 'P0001';
    end if;
  end if;
  -- Regra mudou com a rotina ligada: só conta o que acontecer daqui para frente (nada antigo dispara).
  if new.ativa and (new.gatilho, new.condicoes, new.atraso_minutos, new.agenda_dias, new.agenda_hora)
     is distinct from (old.gatilho, old.condicoes, old.atraso_minutos, old.agenda_dias, old.agenda_hora) then
    new.ativada_em := now();
  end if;
  return new;
end;
$$;

create trigger email_rotinas_recongelar_html
  before update of template_id, gatilho, condicoes, atraso_minutos, agenda_dias, agenda_hora on public.email_rotinas
  for each row execute function public.recongelar_html_rotina_email();

revoke all on function public.recongelar_html_rotina_email() from public, anon, authenticated;

-- Campanhas ------------------------------------------------------------------------------------

create table public.email_campanhas (
  id                   uuid primary key default gen_random_uuid(),
  nome                 text not null check (char_length(trim(nome)) between 1 and 120),
  assunto              text check (assunto is null or char_length(assunto) <= 200),
  preview_texto        text check (preview_texto is null or char_length(preview_texto) <= 200),
  remetente_nome       text,
  remetente_email      text,
  responder_para       text,
  template_id          uuid references public.email_templates (id) on delete set null,
  -- HTML escolhido (cópia do layout, com as variáveis {{...}}) e a cópia congelada no envio.
  html                 text check (html is null or char_length(html) <= 500000),
  html_snapshot        text,
  -- Público: os filtros do CRM (ver email_publico) e a descrição para a tela.
  filtro               jsonb not null default '{}',
  publico_descricao    text,
  total_destinatarios  integer,
  modo_teste           boolean,
  origem               public.email_origem not null default 'manual',
  rotina_id            uuid references public.email_rotinas (id) on delete set null,
  -- Campanha de rotina disparada pelo "Executar agora" (sai mesmo com a chave geral desligada).
  rotina_manual        boolean not null default false,
  status               public.email_campanha_status not null default 'rascunho',
  agendada_para        timestamptz,
  confirmada_por       uuid references public.perfis (id) on delete set null,
  confirmada_em        timestamptz,
  iniciada_em          timestamptz,
  enviada_em           timestamptz,
  resend_segment_id    text,
  resend_broadcast_id  text unique,
  -- Última vez que o servidor falou com o Resend sobre este Broadcast (envio ou conferência que deu
  -- certo): o prazo de "não dá para conferir" conta a partir daqui.
  broadcast_conferido_em timestamptz,
  segment_apagado_em   timestamptz,
  erro                 text,
  tentativas           integer not null default 0,
  teste_enviado_em     timestamptz,
  teste_enviado_para   text,
  criado_por           uuid default auth.uid() references public.perfis (id) on delete set null,
  criado_em            timestamptz not null default now(),
  atualizado_em        timestamptz not null default now()
);

comment on table public.email_campanhas is 'Campanhas de e-mail. Cada envio vira um Broadcast do Resend para um segment temporário (o plano grátis só tem 3).';

create index email_campanhas_fila_idx on public.email_campanhas (agendada_para) where status in ('agendada', 'enviando');
create index email_campanhas_criado_idx on public.email_campanhas (criado_em desc);

create trigger email_campanhas_atualizado_em
  before update on public.email_campanhas
  for each row execute function public.definir_atualizado_em();

create table public.email_campanha_destinatarios (
  campanha_id        uuid not null references public.email_campanhas (id) on delete cascade,
  email              text not null,
  cliente_id         uuid references public.clientes (id) on delete set null,
  primeiro_nome      text,
  resend_contato_id  text,
  sincronizado_em    timestamptz,
  primary key (campanha_id, email)
);

comment on table public.email_campanha_destinatarios is 'Quem entrou em cada envio de campanha (o webhook do Resend não diz o contato, só o e-mail).';

create index email_destinatarios_cliente_idx on public.email_campanha_destinatarios (cliente_id);
create index email_destinatarios_pendentes_idx on public.email_campanha_destinatarios (campanha_id) where sincronizado_em is null;

-- Fila das rotinas -------------------------------------------------------------------------------

create table public.email_rotina_fila (
  id               uuid primary key default gen_random_uuid(),
  rotina_id        uuid not null references public.email_rotinas (id) on delete cascade,
  cliente_id       uuid not null references public.clientes (id) on delete cascade,
  -- O que disparou (id da compra, data da agenda…): a mesma referência nunca entra duas vezes.
  referencia       text not null default '',
  manual           boolean not null default false,
  disparado_em     timestamptz not null,
  agendado_para    timestamptz not null,
  status           public.email_fila_status not null default 'pendente',
  motivo           text,
  email            text,
  campanha_id      uuid references public.email_campanhas (id) on delete set null,
  resend_email_id  text,
  tentativas       smallint not null default 0,
  -- Reserva da rodada que pegou o item (duas rodadas nunca mandam o mesmo item).
  reservado_ate    timestamptz,
  -- 1ª tentativa de envio pelo transacional (a chave de idempotência do Resend vale 24 h: depois
  -- disso, um resultado incerto não é reenviado).
  primeira_tentativa_em timestamptz,
  enviado_em       timestamptz,
  criado_em        timestamptz not null default now(),
  atualizado_em    timestamptz not null default now(),
  constraint email_rotina_fila_unica unique (rotina_id, cliente_id, referencia)
);

comment on table public.email_rotina_fila is 'Fila das rotinas: o que vai sair, o que saiu e o que foi pulado (e por quê). Nunca repete rotina + cliente + referência.';

create index email_fila_vencidos_idx on public.email_rotina_fila (agendado_para) where status = 'pendente';
create index email_fila_cliente_idx on public.email_rotina_fila (cliente_id, enviado_em desc) where status = 'enviado';
create index email_fila_rotina_idx on public.email_rotina_fila (rotina_id, criado_em desc);

create trigger email_rotina_fila_atualizado_em
  before update on public.email_rotina_fila
  for each row execute function public.definir_atualizado_em();

-- Eventos do Resend ------------------------------------------------------------------------------

create table public.email_eventos (
  id               uuid primary key default gen_random_uuid(),
  -- Id da entrega do webhook (svix-id): o mesmo nos reenvios → idempotente.
  evento_id        text not null unique,
  tipo             public.email_evento_tipo not null,
  resend_email_id  text,
  campanha_id      uuid references public.email_campanhas (id) on delete set null,
  rotina_id        uuid references public.email_rotinas (id) on delete set null,
  fila_id          uuid references public.email_rotina_fila (id) on delete set null,
  cliente_id       uuid references public.clientes (id) on delete set null,
  email            text,
  link             text,
  teste            boolean not null default false,
  ocorrido_em      timestamptz not null,
  payload          jsonb,
  criado_em        timestamptz not null default now()
);

comment on table public.email_eventos is 'Eventos dos e-mails (webhook do Resend): enviado, entregue, aberto, clicado, bounce, spam, descadastro…';

create index email_eventos_campanha_idx on public.email_eventos (campanha_id, tipo) where campanha_id is not null;
create index email_eventos_rotina_idx on public.email_eventos (rotina_id, tipo) where rotina_id is not null;
create index email_eventos_cliente_idx on public.email_eventos (cliente_id, ocorrido_em desc) where cliente_id is not null;
create index email_eventos_resend_idx on public.email_eventos (resend_email_id) where resend_email_id is not null;
-- Conta local da cota do dia/mês (testes e transacionais já enviados).
create index email_eventos_testes_enviados_idx on public.email_eventos (ocorrido_em) where teste and tipo = 'enviado';
create index email_fila_transacional_enviados_idx on public.email_rotina_fila (enviado_em) where status = 'enviado' and campanha_id is null;

-- =============================================================================
-- Segurança
-- A equipe lê tudo. Layouts e rascunhos a equipe edita; enviar, agendar, ligar rotina e mudar
-- as travas só administrador (pelas funções). Eventos, fila e contatos quem grava é o servidor.
-- =============================================================================

alter table public.email_config enable row level security;
alter table public.email_contatos enable row level security;
alter table public.email_templates enable row level security;
alter table public.email_rotinas enable row level security;
alter table public.email_campanhas enable row level security;
alter table public.email_campanha_destinatarios enable row level security;
alter table public.email_rotina_fila enable row level security;
alter table public.email_eventos enable row level security;
alter table public.email_supressoes enable row level security;

revoke all on public.email_config, public.email_contatos, public.email_templates, public.email_rotinas,
  public.email_campanhas, public.email_campanha_destinatarios, public.email_rotina_fila, public.email_eventos,
  public.email_supressoes
  from anon, authenticated;

create policy "Equipe vê a configuração de e-mail" on public.email_config for select to authenticated
  using ((select public.eh_membro_equipe()));
create policy "Admin ajusta a configuração de e-mail" on public.email_config for update to authenticated
  using ((select public.eh_admin())) with check ((select public.eh_admin()));
grant select on public.email_config to authenticated;
-- As travas (automacoes_ligadas, modo_teste) e os dados da conexão NÃO estão aqui: só pelas funções.
grant update (emails_teste, quem_recebe, limite_frequencia_dias, reserva_testes, cota_diaria, cota_mensal,
  limite_contatos, limite_segments, responder_para, rodape_empresa) on public.email_config to authenticated;

create policy "Equipe vê a situação de e-mail dos clientes" on public.email_contatos for select to authenticated
  using ((select public.eh_membro_equipe()));
grant select on public.email_contatos to authenticated;

create policy "Equipe vê os layouts" on public.email_templates for select to authenticated
  using ((select public.eh_membro_equipe()));
create policy "Equipe cria layouts" on public.email_templates for insert to authenticated
  with check ((select public.eh_membro_equipe()));
create policy "Equipe edita layouts" on public.email_templates for update to authenticated
  using ((select public.eh_membro_equipe())) with check ((select public.eh_membro_equipe()));
create policy "Equipe exclui layouts" on public.email_templates for delete to authenticated
  using ((select public.eh_membro_equipe()) and not base);
grant select, delete on public.email_templates to authenticated;
grant insert (nome, assunto, design, html) on public.email_templates to authenticated;
grant update (nome, assunto, design, html) on public.email_templates to authenticated;

create policy "Equipe vê as rotinas" on public.email_rotinas for select to authenticated
  using ((select public.eh_membro_equipe()));
create policy "Equipe cria rotinas" on public.email_rotinas for insert to authenticated
  with check ((select public.eh_membro_equipe()) and not ativa);
-- Rotina ligada só o administrador edita.
create policy "Equipe edita rotinas desligadas e sem fila" on public.email_rotinas for update to authenticated
  using ((select public.eh_membro_equipe()) and ((select public.eh_admin()) or (not ativa and not exists (
    select 1 from public.email_rotina_fila f where f.rotina_id = email_rotinas.id and f.status in ('pendente', 'em_campanha')))))
  with check ((select public.eh_membro_equipe()) and (not ativa or (select public.eh_admin())));
-- Com histórico na fila a rotina não é excluída (o histórico segura o limite de frequência e a
-- trava contra repetição): desligue em vez de excluir.
create policy "Equipe exclui rotinas desligadas sem histórico" on public.email_rotinas for delete to authenticated
  using ((select public.eh_membro_equipe()) and not ativa
    and not exists (select 1 from public.email_rotina_fila f where f.rotina_id = email_rotinas.id));
grant select, delete on public.email_rotinas to authenticated;
grant insert (nome, gatilho, condicoes, template_id, assunto, preview_texto, atraso_minutos, janela_inicio, janela_fim,
  agenda_dias, agenda_hora) on public.email_rotinas to authenticated;
grant update (nome, gatilho, condicoes, template_id, assunto, preview_texto, atraso_minutos, janela_inicio, janela_fim,
  agenda_dias, agenda_hora) on public.email_rotinas to authenticated;

create policy "Equipe vê as campanhas de e-mail" on public.email_campanhas for select to authenticated
  using ((select public.eh_membro_equipe()));
create policy "Equipe cria rascunhos de e-mail" on public.email_campanhas for insert to authenticated
  with check ((select public.eh_membro_equipe()) and status = 'rascunho' and origem = 'manual');
create policy "Equipe edita rascunhos de e-mail" on public.email_campanhas for update to authenticated
  using ((select public.eh_membro_equipe()) and status = 'rascunho')
  with check ((select public.eh_membro_equipe()) and status = 'rascunho');
create policy "Equipe exclui rascunhos de e-mail" on public.email_campanhas for delete to authenticated
  using ((select public.eh_membro_equipe()) and (status = 'rascunho' or (status = 'cancelada' and coalesce(total_destinatarios, 0) = 0)));
grant select, delete on public.email_campanhas to authenticated;
grant insert (nome, assunto, preview_texto, template_id, html, filtro, publico_descricao) on public.email_campanhas to authenticated;
grant update (nome, assunto, preview_texto, template_id, html, filtro, publico_descricao) on public.email_campanhas to authenticated;

create policy "Equipe vê os destinatários" on public.email_campanha_destinatarios for select to authenticated
  using ((select public.eh_membro_equipe()));
create policy "Equipe vê a fila das rotinas" on public.email_rotina_fila for select to authenticated
  using ((select public.eh_membro_equipe()));
create policy "Equipe vê os eventos de e-mail" on public.email_eventos for select to authenticated
  using ((select public.eh_membro_equipe()));
create policy "Equipe vê as supressões de e-mail" on public.email_supressoes for select to authenticated
  using ((select public.eh_membro_equipe()));
grant select on public.email_campanha_destinatarios, public.email_rotina_fila, public.email_eventos, public.email_supressoes to authenticated;

grant select, insert, update, delete on public.email_config, public.email_contatos, public.email_templates, public.email_rotinas,
  public.email_campanhas, public.email_campanha_destinatarios, public.email_rotina_fila, public.email_eventos,
  public.email_supressoes
  to service_role;

-- Storage: imagens dos e-mails (públicas: o programa de e-mail do cliente busca pelo link) -----------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('email-imagens', 'email-imagens', true, 5242880, array['image/png', 'image/jpeg', 'image/gif', 'image/webp'])
on conflict (id) do update
set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create policy "Equipe envia imagens de e-mail"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'email-imagens' and name ~ '^templates/[0-9a-f-]{36}\.(png|jpe?g|gif|webp)$' and (select public.eh_membro_equipe()));
create policy "Equipe vê imagens de e-mail"
  on storage.objects for select to authenticated
  using (bucket_id = 'email-imagens' and (select public.eh_membro_equipe()));
-- Apagar imagem quebra e-mails já enviados e rotinas ligadas: só administrador.
create policy "Admin remove imagens de e-mail"
  on storage.objects for delete to authenticated
  using (bucket_id = 'email-imagens' and (select public.eh_admin()));

-- =============================================================================
-- Segredos (Vault)
-- =============================================================================

create or replace function public.guardar_segredo_email(p_nome text, p_valor text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if p_nome not in ('email_resend_api_key', 'email_resend_webhook_secret', 'email_token_descadastro', 'email_shopify_webhook_secret') then
    raise exception 'Segredo desconhecido.' using errcode = 'P0001';
  end if;
  select id into v_id from vault.secrets where name = p_nome;
  if coalesce(p_valor, '') = '' then
    if v_id is not null then
      delete from vault.secrets where id = v_id;
    end if;
    return;
  end if;
  if v_id is null then
    perform vault.create_secret(p_valor, p_nome, 'E-mail marketing (Prometheus CRM)');
  else
    perform vault.update_secret(v_id, p_valor);
  end if;
end;
$$;

-- Chave do link de descadastro: cria só se não existir e devolve a que vale (duas rodadas ao mesmo
-- tempo não trocam a chave e não invalidam links já enviados). Servidor.
create or replace function public.garantir_chave_descadastro_email(p_valor text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_atual text;
begin
  perform pg_advisory_xact_lock(hashtext('email_token_descadastro'));
  select s.decrypted_secret into v_atual from vault.decrypted_secrets s where s.name = 'email_token_descadastro';
  if v_atual is not null then
    return v_atual;
  end if;
  if coalesce(length(p_valor), 0) < 32 then
    raise exception 'Chave curta demais.' using errcode = 'P0001';
  end if;
  perform vault.create_secret(p_valor, 'email_token_descadastro', 'E-mail marketing (Prometheus CRM)');
  return p_valor;
end;
$$;

-- Admin cola a chave da API do Resend (Configurações › E-mail). O servidor confere logo depois.
create or replace function public.salvar_chave_resend(p_chave text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.eh_admin() then
    raise exception 'Só administradores mudam a conexão com o Resend.' using errcode = 'P0001';
  end if;
  if coalesce(trim(p_chave), '') !~ '^re_[A-Za-z0-9_]{10,200}$' then
    raise exception 'A chave do Resend começa com "re_". Confira e cole de novo.' using errcode = 'P0001';
  end if;
  perform public.guardar_segredo_email('email_resend_api_key', trim(p_chave));
  update public.email_config
  set resend_conectado_em = now(), resend_verificado_em = null, resend_erro = null, atualizado_por = auth.uid()
  where id = 1;
end;
$$;

-- Desconectar: apaga a chave e o segredo do webhook.
create or replace function public.desconectar_resend()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.eh_admin() then
    raise exception 'Só administradores mudam a conexão com o Resend.' using errcode = 'P0001';
  end if;
  perform public.guardar_segredo_email('email_resend_api_key', null);
  perform public.guardar_segredo_email('email_resend_webhook_secret', null);
  update public.email_config
  set resend_conectado_em = null, resend_verificado_em = null, resend_erro = null, webhook_id = null,
      webhook_url = null, webhook_criado_em = null, automacoes_ligadas = false, automacoes_alterado_em = now(),
      automacoes_alterado_por = auth.uid(), atualizado_por = auth.uid()
  where id = 1;
end;
$$;

-- O que está guardado (sem abrir os segredos), para a tela.
create or replace function public.estado_segredos_email()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when public.eh_membro_equipe() then jsonb_build_object(
    'tem_chave', exists (select 1 from vault.secrets s where s.name = 'email_resend_api_key'),
    'tem_webhook', exists (select 1 from vault.secrets s where s.name = 'email_resend_webhook_secret'),
    'tem_shopify_webhook', exists (select 1 from vault.secrets s where s.name = 'email_shopify_webhook_secret')
  ) end;
$$;

-- Segredos abertos. EXCLUSIVA do servidor (service role).
create or replace function public.credenciais_email()
returns table (api_key text, webhook_secret text, token_descadastro text, shopify_webhook_secret text)
language sql
stable
security definer
set search_path = ''
as $$
  select
    (select s.decrypted_secret from vault.decrypted_secrets s where s.name = 'email_resend_api_key'),
    (select s.decrypted_secret from vault.decrypted_secrets s where s.name = 'email_resend_webhook_secret'),
    (select s.decrypted_secret from vault.decrypted_secrets s where s.name = 'email_token_descadastro'),
    (select s.decrypted_secret from vault.decrypted_secrets s where s.name = 'email_shopify_webhook_secret');
$$;

-- =============================================================================
-- Travas (só administrador)
-- =============================================================================

-- Chave geral das rotinas automáticas.
create or replace function public.ligar_automacoes_email(p_ligar boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_antes boolean;
begin
  if not public.eh_admin() then
    raise exception 'Só administradores ligam ou desligam as rotinas automáticas.' using errcode = 'P0001';
  end if;
  select automacoes_ligadas into v_antes from public.email_config where id = 1 for update;
  if v_antes is not distinct from coalesce(p_ligar, false) then
    return; -- já estava assim: um clique repetido não mexe em nada
  end if;
  update public.email_config
  set automacoes_ligadas = coalesce(p_ligar, false), automacoes_alterado_em = now(), automacoes_alterado_por = auth.uid()
  where id = 1;
  -- Desligar para TUDO o que ainda não saiu (inclusive sobras de "Executar agora").
  if not coalesce(p_ligar, false) then
    update public.email_rotina_fila
    set status = 'pulado', motivo = 'A chave geral foi desligada antes do envio', reservado_ate = null
    where status = 'pendente';
    update public.email_rotina_fila f
    set status = 'pulado', motivo = 'A chave geral foi desligada antes do envio'
    from public.email_campanhas c
    where f.campanha_id = c.id and f.status = 'em_campanha' and c.origem = 'rotina'
      and c.status in ('agendada', 'enviando') and c.resend_broadcast_id is null;
    update public.email_campanhas
    set status = 'falhou', erro = 'A chave geral foi desligada antes do envio.'
    where origem = 'rotina' and status in ('agendada', 'enviando') and resend_broadcast_id is null;
  end if;
end;
$$;

-- Modo de teste. Para desligar precisa ter a conexão conferida e o rodapé da empresa preenchido.
create or replace function public.definir_modo_teste_email(p_ligado boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cfg public.email_config;
begin
  if not public.eh_admin() then
    raise exception 'Só administradores mudam o modo de teste.' using errcode = 'P0001';
  end if;
  select * into v_cfg from public.email_config where id = 1 for update;
  if not coalesce(p_ligado, true) then
    if v_cfg.resend_verificado_em is null then
      raise exception 'Conecte e confira o Resend antes de sair do modo de teste.' using errcode = 'P0001';
    end if;
    if coalesce(trim(v_cfg.rodape_empresa), '') = '' then
      raise exception 'Preencha o rodapé com a razão social e o endereço antes de sair do modo de teste.' using errcode = 'P0001';
    end if;
  end if;
  if v_cfg.modo_teste is not distinct from coalesce(p_ligado, true) then
    return; -- já estava assim: um clique repetido não mexe em nada
  end if;
  update public.email_config
  set modo_teste = coalesce(p_ligado, true), modo_teste_alterado_em = now(), modo_teste_alterado_por = auth.uid()
  where id = 1;
end;
$$;

-- Liga ou desliga uma rotina. Ligar marca ativada_em: gatilhos de evento (cliente novo, compra)
-- só contam o que acontecer DEPOIS disso — nada antigo dispara de uma vez.
create or replace function public.ligar_rotina_email(p_rotina_id uuid, p_ligar boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_html text;
begin
  if not public.eh_admin() then
    raise exception 'Só administradores ligam ou desligam rotinas.' using errcode = 'P0001';
  end if;
  select t.html into v_html
  from public.email_rotinas r
  join public.email_templates t on t.id = r.template_id
  where r.id = p_rotina_id;
  if not found then
    raise exception 'Rotina não encontrada.' using errcode = 'P0001';
  end if;
  if coalesce(p_ligar, false) then
    if coalesce(trim(v_html), '') = '' then
      raise exception 'O layout desta rotina ainda não foi salvo no editor. Abra e salve o layout antes de ligar.' using errcode = 'P0001';
    end if;
    if position('{{link_descadastro}}' in v_html) = 0 then
      raise exception 'O layout desta rotina não tem o link de descadastro ({{link_descadastro}}). Sem ele a rotina não pode ser ligada.' using errcode = 'P0001';
    end if;
  end if;
  -- Desligar (de fato: estava ligada) para o que ainda não saiu desta rotina, inclusive sobras de
  -- "Executar agora". Desligar de novo uma rotina já desligada não derruba nada.
  if not coalesce(p_ligar, false) and exists (select 1 from public.email_rotinas where id = p_rotina_id and ativa) then
    update public.email_rotina_fila
    set status = 'pulado', motivo = 'A rotina foi desligada antes do envio', reservado_ate = null
    where rotina_id = p_rotina_id and status = 'pendente';
    update public.email_rotina_fila f
    set status = 'pulado', motivo = 'A rotina foi desligada antes do envio'
    from public.email_campanhas c
    where f.campanha_id = c.id and f.status = 'em_campanha' and c.rotina_id = p_rotina_id and c.origem = 'rotina'
      and c.status in ('agendada', 'enviando') and c.resend_broadcast_id is null;
    update public.email_campanhas
    set status = 'falhou', erro = 'A rotina foi desligada antes do envio.'
    where rotina_id = p_rotina_id and origem = 'rotina' and status in ('agendada', 'enviando') and resend_broadcast_id is null;
  end if;
  update public.email_rotinas
  set ativa = coalesce(p_ligar, false),
      ativada_em = case when coalesce(p_ligar, false) and not ativa then now() else ativada_em end,
      ativada_por = case when coalesce(p_ligar, false) and not ativa then auth.uid() else ativada_por end,
      html_congelado = case when coalesce(p_ligar, false) then v_html else html_congelado end
  where id = p_rotina_id;
end;
$$;

-- =============================================================================
-- Consentimento e descadastro
-- =============================================================================

-- Registro manual (perfil do cliente): a equipe diz como o cliente aceitou (ou que pediu para sair).
create or replace function public.registrar_consentimento_email(p_cliente_id uuid, p_aceitou boolean, p_nota text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_nota  text := nullif(trim(coalesce(p_nota, '')), '');
  v_email text;
begin
  if not public.eh_membro_equipe() then
    raise exception 'Acesso negado.' using errcode = '42501';
  end if;
  select lower(c.email) into v_email from public.clientes c where c.id = p_cliente_id and c.anonimizado_em is null;
  if not found then
    raise exception 'Cliente não encontrado.' using errcode = 'P0001';
  end if;

  if p_aceitou then
    if v_nota is null or char_length(v_nota) < 5 then
      raise exception 'Conte como o cliente aceitou receber e-mails (ex.: "pediu pelo WhatsApp em 27/11").' using errcode = 'P0001';
    end if;
    -- Quem saiu por conta própria (link, Resend), recusou na Shopify ou deu spam/bounce: só um
    -- administrador registra a volta.
    if not public.eh_admin() and (
         exists (select 1 from public.email_contatos e
                 join public.clientes oc on oc.id = e.cliente_id
                 where (oc.id = p_cliente_id or (v_email is not null and oc.email = v_email))
                   and (e.consentimento = 'recusou' or e.descadastro_origem in ('link', 'resend')))
      or exists (select 1 from public.email_supressoes s where s.email = v_email
                 and (s.motivo <> 'descadastro' or s.origem in ('link', 'resend')))
    ) then
      raise exception 'Este cliente saiu da lista por conta própria (ou recusou na Shopify). Só um administrador pode registrar a volta.' using errcode = 'P0001';
    end if;
    insert into public.email_contatos as c (cliente_id, consentimento, consentimento_em, consentimento_origem, consentimento_nota, consentimento_por)
    values (p_cliente_id, 'inscrito', now(), 'manual', left(v_nota, 500), auth.uid())
    on conflict (cliente_id) do update
    set consentimento = 'inscrito', consentimento_em = now(), consentimento_origem = 'manual',
        consentimento_nota = left(v_nota, 500), consentimento_por = auth.uid(),
        -- Aceitar de novo desfaz um descadastro antigo.
        descadastrado_em = null, descadastro_origem = null;
    delete from public.email_supressoes s where s.email = v_email and s.motivo = 'descadastro';
    update public.email_contatos o
    set descadastrado_em = null, descadastro_origem = null
    from public.clientes oc
    where oc.email = v_email and o.cliente_id = oc.id and o.descadastrado_em is not null;
  else
    insert into public.email_contatos as c (cliente_id, descadastrado_em, descadastro_origem, consentimento_nota, consentimento_por)
    values (p_cliente_id, now(), 'equipe', left(v_nota, 500), auth.uid())
    on conflict (cliente_id) do update
    set descadastrado_em = coalesce(c.descadastrado_em, now()),
        descadastro_origem = coalesce(c.descadastro_origem, 'equipe'),
        consentimento_nota = coalesce(left(v_nota, 500), c.consentimento_nota),
        consentimento_por = auth.uid();
    if v_email is not null then
      insert into public.email_supressoes (email, motivo, origem) values (v_email, 'descadastro', 'equipe')
      on conflict (email) do nothing;
    end if;
  end if;
end;
$$;

-- Descadastro pelo link (transacional) ou pelo Resend (Broadcast). Servidor.
-- Retorna o cliente_id (ou null se o e-mail não é de nenhum cliente).
create or replace function public.descadastrar_email(p_cliente_id uuid, p_email text, p_origem text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text := nullif(lower(trim(coalesce(p_email, ''))), '');
  v_email_cad text;
  v_id uuid := p_cliente_id;
begin
  if p_origem not in ('link', 'resend', 'equipe') then
    raise exception 'Origem inválida.' using errcode = 'P0001';
  end if;
  if v_id is null and v_email is not null then
    select c.id into v_id from public.clientes c
    left join public.email_contatos e on e.cliente_id = c.id
    where c.email = v_email or e.resend_email = v_email
    order by c.anonimizado_em nulls first, c.criado_em desc
    limit 1;
  end if;
  if v_id is not null then
    select lower(c.email) into v_email_cad from public.clientes c where c.id = v_id;
  end if;
  v_email := coalesce(v_email, v_email_cad);
  -- Supressão para o e-mail do aviso e para o e-mail atual do cadastro (se ele trocou de e-mail).
  -- Saída pelo próprio cliente promove a origem e renova a data (uma inscrição antiga não a desfaz).
  insert into public.email_supressoes as s (email, motivo, origem)
  select distinct x, 'descadastro', p_origem from unnest(array[v_email, v_email_cad]) as x where x is not null
  on conflict (email) do update
  set origem = case when excluded.origem in ('link', 'resend') then excluded.origem else s.origem end,
      criado_em = now()
  where s.motivo = 'descadastro';
  if v_id is null then
    return null;
  end if;
  -- Todos os clientes com o mesmo e-mail saem juntos.
  insert into public.email_contatos as c (cliente_id, descadastrado_em, descadastro_origem)
  select cl.id, now(), p_origem
  from public.clientes cl
  where cl.id = v_id or (v_email is not null and cl.email = v_email) or (v_email_cad is not null and cl.email = v_email_cad)
  on conflict (cliente_id) do update
  -- O pedido mais recente de sair vale (uma inscrição antiga não o desfaz).
  set descadastrado_em = now(),
      -- Saída pelo próprio cliente (link, Resend) vale mais que o registro da equipe.
      descadastro_origem = case when p_origem in ('link', 'resend') then p_origem else coalesce(c.descadastro_origem, p_origem) end;
  return v_id;
end;
$$;

-- Consentimento lido da Shopify (webhook customers_email_marketing_consent/update ou a conferência
-- da rotina). p_itens = [{ shopify_customer_id, estado, atualizado_em }], estado = marketingState
-- (SUBSCRIBED, NOT_SUBSCRIBED, PENDING, UNSUBSCRIBED, INVALID, REDACTED).
-- Regras: só aplica se a data da Shopify for mais nova que o que o CRM já sabe; o registro manual
-- só é desfeito por uma recusa mais nova; um descadastro no CRM só é desfeito por uma inscrição
-- feita na Shopify DEPOIS dele. Retorna quantos clientes mudaram.
create or replace function public.registrar_consentimento_shopify(p_itens jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item        jsonb;
  v_cliente     uuid;
  v_estado      text;
  v_novo        public.email_consentimento;
  v_quando      timestamptz;
  v_atual       public.email_contatos;
  v_manual_vale boolean;
  v_mantem      boolean;
  v_qtd         integer := 0;
begin
  for v_item in select value from jsonb_array_elements(coalesce(p_itens, '[]')) loop
    v_estado := upper(coalesce(v_item ->> 'estado', ''));
    v_quando := nullif(v_item ->> 'atualizado_em', '')::timestamptz;
    v_novo := case v_estado
      when 'SUBSCRIBED' then 'inscrito'
      when 'PENDING' then 'pendente'
      -- Recusou, dados apagados a pedido do cliente (REDACTED) ou endereço inválido: não recebe.
      when 'UNSUBSCRIBED' then 'recusou'
      when 'REDACTED' then 'recusou'
      when 'INVALID' then 'recusou'
      else 'nao_inscrito'
    end::public.email_consentimento;

    for v_cliente in
      select id from public.clientes
      where shopify_customer_id = nullif(v_item ->> 'shopify_customer_id', '') and anonimizado_em is null
    loop
      insert into public.email_contatos (cliente_id, consentimento, consentimento_em, consentimento_origem, shopify_estado, shopify_atualizado_em)
      values (v_cliente, v_novo, v_quando, 'shopify', v_estado, v_quando)
      on conflict (cliente_id) do nothing;
      if found then
        v_qtd := v_qtd + 1;
        continue;
      end if;

      select * into v_atual from public.email_contatos where cliente_id = v_cliente for update;
      -- Nada novo, ou um aviso/leitura ANTIGO chegando depois de um mais novo (reenvio atrasado,
      -- replay): o mais novo vale.
      if v_atual.shopify_estado = v_estado and v_atual.shopify_atualizado_em is not distinct from v_quando then
        continue;
      end if;
      if v_atual.shopify_atualizado_em is not null and (v_quando is null or v_quando <= v_atual.shopify_atualizado_em) then
        continue;
      end if;

      -- O registro manual só é desfeito por uma recusa mais nova; "recusou" só sai com uma inscrição
      -- (ou confirmação pendente) nova — "não inscrito" não reabre quem recusou.
      v_manual_vale := v_atual.consentimento_origem = 'manual'
        and (v_novo <> 'recusou' or (v_atual.consentimento_em is not null and v_quando is not null and v_quando < v_atual.consentimento_em));
      v_mantem := v_manual_vale or (v_atual.consentimento = 'recusou' and v_novo in ('nao_inscrito', 'pendente'));

      update public.email_contatos c
      set shopify_estado = v_estado,
          shopify_atualizado_em = v_quando,
          consentimento = case when v_mantem then c.consentimento else v_novo end,
          consentimento_em = case when v_mantem then c.consentimento_em else v_quando end,
          consentimento_origem = case when v_mantem then c.consentimento_origem else 'shopify' end,
          descadastrado_em = case
            when v_novo = 'inscrito' and c.descadastrado_em is not null and v_quando is not null and v_quando > c.descadastrado_em then null
            else c.descadastrado_em
          end,
          descadastro_origem = case
            when v_novo = 'inscrito' and c.descadastrado_em is not null and v_quando is not null and v_quando > c.descadastrado_em then null
            else c.descadastro_origem
          end
      where c.cliente_id = v_cliente;
      if v_novo = 'inscrito' and v_quando is not null then
        -- A inscrição é do endereço: o descadastro mais antigo sai de todos os cadastros com este e-mail.
        delete from public.email_supressoes s
        using public.clientes c
        where c.id = v_cliente and s.email = lower(c.email) and s.motivo = 'descadastro' and s.criado_em < v_quando;
        update public.email_contatos o
        set descadastrado_em = null, descadastro_origem = null
        from public.clientes c, public.clientes oc
        where c.id = v_cliente and oc.email = c.email and o.cliente_id = oc.id
          and o.descadastrado_em is not null and o.descadastrado_em < v_quando;
      end if;
      v_qtd := v_qtd + 1;
    end loop;
  end loop;

  update public.email_config set shopify_consentimento_em = now(), shopify_consentimento_erro = null where id = 1;
  return v_qtd;
end;
$$;

-- =============================================================================
-- Quem pode receber
-- =============================================================================

-- Motivo para NÃO enviar a um cliente (null = pode receber). Não olha o modo de teste.
create or replace function public.email_bloqueio(
  p_email text,
  p_anonimizado boolean,
  p_contato public.email_contatos,
  p_quem_recebe text
)
returns text
language sql
stable
set search_path = ''
as $$
  select case
    when p_anonimizado then 'Cliente anonimizado (LGPD)'
    when p_email is null then 'Sem e-mail'
    when p_email !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' then 'E-mail inválido'
    when p_contato.descadastrado_em is not null or s.motivo = 'descadastro' then 'Descadastrou'
    when s.motivo = 'spam' or (p_contato.status = 'spam' and p_contato.status_email is not distinct from p_email) then 'Marcou como spam'
    when s.motivo = 'bounce' or (p_contato.status = 'bounce' and p_contato.status_email is not distinct from p_email) then 'E-mail não existe (bounce)'
    when p_contato.consentimento = 'recusou' then 'Recusou e-mail na Shopify'
    -- O mesmo e-mail em outro cadastro que recusou ou saiu: vale para o endereço.
    when exists (
      select 1 from public.clientes o
      join public.email_contatos oe on oe.cliente_id = o.id
      where o.email = lower(p_email) and (oe.consentimento = 'recusou' or oe.descadastrado_em is not null)
    ) then 'Recusou ou saiu em outro cadastro com este e-mail'
    when p_quem_recebe = 'inscritos' and coalesce(p_contato.consentimento, 'nao_inscrito') <> 'inscrito' then 'Não aceitou receber e-mail'
    else null
  end
  from (select 1) as um
  left join public.email_supressoes s on s.email = lower(p_email);
$$;

-- Público de e-mail com os filtros do CRM. p_filtro (todos opcionais):
--   colecoes: ["123", ...]   — comprou alguma destas collections (estilo/cervejaria) — publico_por_colecoes()
--   periodo_dias: 90         — … nos últimos N dias (vale para as collections)
--   sem_compra_dias: 60      — não compra NADA na loja há N dias (já comprou antes)
--   novos_dias: 7            — 1ª compra nos últimos N dias
--   min_pedidos: 2, min_gasto: 300 — frequência e valor (compras pagas: loja + pedidos do CRM)
--   vip: true, ufs: ["SP"], clientes: [uuid, ...]
-- Devolve todos os que batem com o filtro e o motivo de quem não pode receber (null = recebe).
-- E-mail repetido em mais de um cliente recebe uma vez só (fica o cadastro mais recente).
create or replace function public.email_publico(p_filtro jsonb default '{}')
returns table (
  cliente_id       uuid,
  nome             text,
  primeiro_nome    text,
  email            text,
  pedidos          integer,
  gasto            numeric,
  primeira_compra  timestamptz,
  ultima_compra    timestamptz,
  consentimento    public.email_consentimento,
  motivo           text
)
language plpgsql
stable
set search_path = ''
as $$
declare
  v_filtro      jsonb := coalesce(p_filtro, '{}');
  v_colecoes    text[] := array(select jsonb_array_elements_text(coalesce(v_filtro -> 'colecoes', '[]')));
  v_periodo     integer := nullif(v_filtro ->> 'periodo_dias', '')::integer;
  v_sem_compra  integer := nullif(v_filtro ->> 'sem_compra_dias', '')::integer;
  v_novos       integer := nullif(v_filtro ->> 'novos_dias', '')::integer;
  v_min_pedidos integer := nullif(v_filtro ->> 'min_pedidos', '')::integer;
  v_min_gasto   numeric := nullif(v_filtro ->> 'min_gasto', '')::numeric;
  v_vip         boolean := nullif(v_filtro ->> 'vip', '')::boolean;
  v_ufs         text[] := array(select upper(x) from jsonb_array_elements_text(coalesce(v_filtro -> 'ufs', '[]')) as x);
  v_clientes    uuid[] := array(select x::uuid from jsonb_array_elements_text(coalesce(v_filtro -> 'clientes', '[]')) as x);
  v_quem        text;
begin
  select c.quem_recebe into v_quem from public.email_config c where c.id = 1;

  return query
  with base as (
    -- Com collections: o mesmo público da tela Clientes › Por estilo.
    select p.cliente_id as id
    from public.publico_por_colecoes(
      v_colecoes,
      case when v_periodo is not null then now() - make_interval(days => v_periodo) end,
      null
    ) p
    where cardinality(v_colecoes) > 0
    union
    select c.id from public.clientes c where cardinality(v_colecoes) = 0
  ),
  compras as (
    select x.cliente_id, count(*)::integer as pedidos, sum(x.valor) as gasto, min(x.quando) as primeira, max(x.quando) as ultima
    from (
      select s.cliente_id, s.valor, s.comprado_em as quando
      from public.shopify_compras s
      where s.valida and s.cliente_id is not null
      union all
      select pe.cliente_id, pe.total, coalesce(pe.pago_em, pe.criado_em)
      from public.pedidos pe
      where pe.status <> 'cancelado' and pe.status_pagamento = 'pago' and pe.cliente_id is not null
    ) x
    group by x.cliente_id
  ),
  filtrados as (
    select c.id, c.nome, c.email, c.anonimizado_em, c.criado_em,
           coalesce(k.pedidos, 0) as pedidos, coalesce(k.gasto, 0) as gasto, k.primeira, k.ultima,
           e as contato
    from base b
    join public.clientes c on c.id = b.id
    left join compras k on k.cliente_id = c.id
    left join public.email_contatos e on e.cliente_id = c.id
    where (v_sem_compra is null or (k.ultima is not null and k.ultima < now() - make_interval(days => v_sem_compra)))
      and (v_novos is null or (k.primeira is not null and k.primeira >= now() - make_interval(days => v_novos)))
      and (v_min_pedidos is null or coalesce(k.pedidos, 0) >= v_min_pedidos)
      and (v_min_gasto is null or coalesce(k.gasto, 0) >= v_min_gasto)
      and (v_vip is null or c.vip = v_vip)
      and (cardinality(v_ufs) = 0 or c.uf = any (v_ufs))
      and (cardinality(v_clientes) = 0 or c.id = any (v_clientes))
  ),
  bloqueados as (
    select f.*,
           public.email_bloqueio(f.email, f.anonimizado_em is not null, f.contato, coalesce(v_quem, 'nao_recusaram')) as bloqueio
    from filtrados f
  ),
  -- Mesmo e-mail em mais de um cadastro: fica o que pode receber, depois o mais recente.
  avaliados as (
    select b.*,
           row_number() over (partition by b.email order by (b.bloqueio is null) desc, b.criado_em desc, b.id) as ordem
    from bloqueados b
  )
  select a.id, a.nome,
         nullif(split_part(regexp_replace(trim(coalesce(a.nome, '')), '\s+', ' ', 'g'), ' ', 1), ''),
         a.email, a.pedidos, a.gasto, a.primeira, a.ultima,
         coalesce((a.contato).consentimento, 'nao_inscrito'::public.email_consentimento),
         coalesce(a.bloqueio, case when a.email is not null and a.ordem > 1 then 'E-mail repetido em outro cliente' end)
  from avaliados a
  order by (coalesce(a.bloqueio, case when a.email is not null and a.ordem > 1 then 'x' end) is null) desc, a.nome;
end;
$$;

-- Contagem para a tela (ao vivo enquanto a equipe mexe nos filtros).
create or replace function public.contar_publico_email(p_filtro jsonb default '{}')
returns jsonb
language sql
stable
set search_path = ''
as $$
  with p as (select * from public.email_publico(p_filtro))
  select jsonb_build_object(
    'total', (select count(*) from p),
    'elegiveis', (select count(*) from p where motivo is null),
    'bloqueados', coalesce((select jsonb_object_agg(motivo, n) from (select motivo, count(*) as n from p where motivo is not null group by motivo) m), '{}'),
    'inscritos', (select count(*) from p where motivo is null and consentimento = 'inscrito')
  );
$$;

-- =============================================================================
-- Campanhas: enviar ou agendar (admin), cancelar, preparar o envio (servidor)
-- =============================================================================

-- Impressão digital do que sai (assunto, prévia, HTML, público e layout): a tela guarda a do
-- rascunho que o admin revisou e o envio confere.
create or replace function public.versao_campanha_email(p_campanha_id uuid)
returns text
language sql
stable
set search_path = ''
as $$
  select md5(concat_ws(chr(31), coalesce(c.assunto, ''), coalesce(c.preview_texto, ''), coalesce(c.html, ''),
                       c.filtro::text, coalesce(c.template_id::text, ''), c.nome, coalesce(c.publico_descricao, '')))
  from public.email_campanhas c
  where c.id = p_campanha_id;
$$;

-- p_versao = versao_campanha_email() do rascunho que o admin revisou: se o conteúdo mudou depois
-- (outra aba, outra pessoa, layout recopiado), o envio é recusado e a revisão tem de ser refeita.
create or replace function public.agendar_campanha_email(p_campanha_id uuid, p_versao text, p_modo_teste_esperado boolean, p_quando timestamptz default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_c public.email_campanhas;
  v_quando timestamptz := coalesce(p_quando, now());
  v_modo   boolean;
begin
  if not public.eh_admin() then
    raise exception 'Só administradores enviam ou agendam campanhas.' using errcode = 'P0001';
  end if;
  select * into v_c from public.email_campanhas where id = p_campanha_id for update;
  if not found then
    raise exception 'Campanha não encontrada.' using errcode = 'P0001';
  end if;
  if v_c.status <> 'rascunho' then
    raise exception 'Esta campanha já foi confirmada.' using errcode = 'P0001';
  end if;
  if p_versao is null or public.versao_campanha_email(p_campanha_id) is distinct from p_versao then
    raise exception 'A campanha mudou depois da revisão (outra aba ou outra pessoa editou). Confira a revisão de novo antes de enviar.' using errcode = 'P0001';
  end if;
  -- A tela diz para quem vai (teste ou clientes reais): se o modo de teste mudou desde então, recusa.
  -- Lido uma vez só e travado até o fim (ninguém troca o modo entre conferir e gravar).
  select c.modo_teste into v_modo from public.email_config c where c.id = 1 for share;
  if p_modo_teste_esperado is distinct from v_modo then
    raise exception 'O modo de teste mudou depois que você abriu a revisão. Confira de novo para quem a campanha vai.' using errcode = 'P0001';
  end if;
  if coalesce(trim(v_c.assunto), '') = '' then
    raise exception 'Escreva o assunto antes de enviar.' using errcode = 'P0001';
  end if;
  if coalesce(trim(v_c.html), '') = '' then
    raise exception 'Escolha o layout antes de enviar.' using errcode = 'P0001';
  end if;
  if position('{{link_descadastro}}' in v_c.html) = 0 then
    raise exception 'O layout precisa ter o link de descadastro ({{link_descadastro}}). Sem ele o envio fica bloqueado.' using errcode = 'P0001';
  end if;
  if v_quando > now() + interval '60 days' then
    raise exception 'Agende para no máximo 60 dias.' using errcode = 'P0001';
  end if;
  update public.email_campanhas
  set status = 'agendada', agendada_para = greatest(v_quando, now()), confirmada_por = auth.uid(), confirmada_em = now(),
      erro = null,
      -- Confirmada em teste, sai em teste mesmo que o teste seja desligado antes do horário.
      modo_teste = v_modo
  where id = p_campanha_id;
end;
$$;

-- Cancelar: agendada volta a rascunho. Já enviando não dá (o servidor cancela o Broadcast se der).
create or replace function public.cancelar_campanha_email(p_campanha_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.eh_admin() then
    raise exception 'Só administradores cancelam campanhas.' using errcode = 'P0001';
  end if;
  -- Agendada volta a rascunho; "enviando" que ainda não virou Broadcast fica cancelada (o servidor
  -- apaga o segment temporário). O que já saiu para o Resend não dá para cancelar aqui.
  update public.email_campanhas
  set status = case when status = 'agendada' then 'rascunho'::public.email_campanha_status else 'cancelada'::public.email_campanha_status end,
      agendada_para = case when status = 'agendada' then null else agendada_para end,
      confirmada_por = case when status = 'agendada' then null else confirmada_por end,
      confirmada_em = case when status = 'agendada' then null else confirmada_em end,
      modo_teste = case when status = 'agendada' then null else modo_teste end,
      erro = case when status = 'enviando' then 'Cancelada por um administrador antes de sair.' else erro end
  where id = p_campanha_id and (status = 'agendada' or (status = 'enviando' and resend_broadcast_id is null));
  if not found then
    raise exception 'Só dá para cancelar campanha agendada ou que ainda não saiu para o Resend.' using errcode = 'P0001';
  end if;
end;
$$;

-- Servidor: pega as campanhas que venceram (agendada → enviando) e as que já estão saindo.
create or replace function public.campanhas_email_para_processar()
returns setof public.email_campanhas
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cfg public.email_config;
begin
  select * into v_cfg from public.email_config where id = 1;

  update public.email_campanhas
  set status = 'enviando', iniciada_em = coalesce(iniciada_em, now())
  where status = 'agendada' and agendada_para <= now();

  -- Travas conferidas a cada rodada, enquanto o Broadcast ainda não existe:
  -- campanha automática de rotina com a chave geral ou a rotina desligada…
  update public.email_campanhas c
  set status = 'falhou', erro = 'A chave geral ou a rotina foi desligada antes do envio.'
  where c.status = 'enviando' and c.resend_broadcast_id is null and c.origem = 'rotina' and not c.rotina_manual
    and not (v_cfg.automacoes_ligadas and exists (select 1 from public.email_rotinas r where r.id = c.rotina_id and r.ativa));
  -- …modo de teste ligado depois da confirmação de uma campanha para o público real…
  update public.email_campanhas c
  set status = 'falhou', erro = 'O modo de teste foi ligado depois da confirmação. Confirme de novo para enviar.'
  where c.status = 'enviando' and c.resend_broadcast_id is null and v_cfg.modo_teste and c.modo_teste is false;
  -- …e campanha presa há mais de 48 h sem sair (libera o segment).
  update public.email_campanhas c
  set status = 'falhou', erro = left(coalesce(c.erro || ' · ', '') || 'Não saiu em 48 horas.', 1000)
  where c.status = 'enviando' and c.resend_broadcast_id is null and coalesce(c.iniciada_em, c.criado_em) < now() - interval '48 hours';

  return query
  select * from public.email_campanhas
  where status = 'enviando'
  order by agendada_para nulls first, criado_em;
end;
$$;

-- Servidor: monta a lista de destinatários (uma vez só; rodar de novo devolve a mesma contagem).
-- Modo de teste: a lista são os e-mails de teste (com o nome do cliente, se for cliente).
-- Congela o HTML do envio. Retorna { total, modo_teste }.
create or replace function public.preparar_destinatarios_campanha_email(p_campanha_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_c   public.email_campanhas;
  v_cfg public.email_config;
  v_qtd integer;
begin
  select * into v_c from public.email_campanhas where id = p_campanha_id for update;
  if not found or v_c.status <> 'enviando' then
    raise exception 'Campanha fora de envio.' using errcode = 'P0001';
  end if;
  if v_c.total_destinatarios is not null then
    return jsonb_build_object('total', v_c.total_destinatarios, 'modo_teste', v_c.modo_teste);
  end if;
  select * into v_cfg from public.email_config where id = 1;
  -- Confirmada para clientes reais e o teste foi ligado depois: não vira teste em silêncio.
  if v_cfg.modo_teste and v_c.modo_teste is false then
    update public.email_campanhas
    set status = 'falhou', erro = 'O modo de teste foi ligado depois da confirmação. Confirme de novo para enviar.'
    where id = p_campanha_id;
    return jsonb_build_object('total', 0, 'modo_teste', true, 'cancelada', true);
  end if;
  -- Teste se o modo de teste está ligado agora OU estava na confirmação.
  v_cfg.modo_teste := v_cfg.modo_teste or coalesce(v_c.modo_teste, false);

  if v_cfg.modo_teste then
    insert into public.email_campanha_destinatarios (campanha_id, email, cliente_id, primeiro_nome)
    select p_campanha_id, t.email, cl.id,
           nullif(split_part(regexp_replace(trim(coalesce(cl.nome, '')), '\s+', ' ', 'g'), ' ', 1), '')
    from (select distinct lower(trim(x)) as email from unnest(v_cfg.emails_teste) as x where trim(x) <> '') t
    left join lateral (
      select c.id, c.nome from public.clientes c where c.email = t.email and c.anonimizado_em is null order by c.criado_em desc limit 1
    ) cl on true
    -- Campanha de rotina: só os e-mails de teste que estão entre os clientes dela. Supressão e
    -- bloqueio valem também no teste.
    where (v_c.origem <> 'rotina' or cl.id::text in (select jsonb_array_elements_text(coalesce(v_c.filtro -> 'clientes', '[]'))))
      and not exists (select 1 from public.email_supressoes s where s.email = t.email)
      and (cl.id is null or public.email_bloqueio(t.email, false,
            (select e from public.email_contatos e where e.cliente_id = cl.id), v_cfg.quem_recebe) is null)
    on conflict do nothing;
  else
    insert into public.email_campanha_destinatarios (campanha_id, email, cliente_id, primeiro_nome)
    select p_campanha_id, p.email, p.cliente_id, p.primeiro_nome
    from public.email_publico(v_c.filtro) p
    where p.motivo is null
    on conflict do nothing;
  end if;
  get diagnostics v_qtd = row_count;

  -- A conferência do segment antes do envio lê até 20 mil membros: acima disso não dá para garantir
  -- que ninguém bloqueado ficou na lista. Recusa com aviso (o plano grátis guarda até 1.000 contatos).
  if v_qtd >= 20000 then
    delete from public.email_campanha_destinatarios where campanha_id = p_campanha_id;
    update public.email_campanhas
    set status = 'falhou', erro = 'Campanha com 20 mil destinatários ou mais não é suportada. Divida o público em campanhas menores.'
    where id = p_campanha_id;
    return jsonb_build_object('total', 0, 'modo_teste', v_cfg.modo_teste, 'cancelada', true);
  end if;

  -- Campanha de rotina: cliente que ficou fora da lista não fica como "enviado" no fim.
  if v_c.origem = 'rotina' then
    update public.email_rotina_fila f
    set status = 'pulado',
        motivo = case when v_cfg.modo_teste then 'Fora dos e-mails de teste' else 'Deixou de poder receber antes do envio' end
    where f.campanha_id = p_campanha_id and f.status = 'em_campanha'
      and not exists (select 1 from public.email_campanha_destinatarios d
                      where d.campanha_id = p_campanha_id and d.cliente_id = f.cliente_id);
  end if;

  update public.email_campanhas
  set total_destinatarios = v_qtd, modo_teste = v_cfg.modo_teste, html_snapshot = coalesce(html_snapshot, html)
  where id = p_campanha_id;
  return jsonb_build_object('total', v_qtd, 'modo_teste', v_cfg.modo_teste);
end;
$$;

-- =============================================================================
-- Rotinas: prévia ("quem receberia agora"), varredura dos gatilhos e itens a enviar
-- =============================================================================

-- Candidatos de uma rotina agora. p_modo:
--   'agora'   — "Executar agora": eventos dos últimos N dias (condicoes.janela_dias, padrão 30)
--               ou quem está na situação (sem comprar / agenda);
--   'ao_ligar'— o que entra de imediato se a rotina for ligada agora (gatilhos de evento: ninguém);
--   'novos'   — a varredura: eventos depois de ativada_em (rotina ligada).
-- Devolve também quem já recebeu (ja_na_fila) e o motivo de bloqueio.
create or replace function public.candidatos_rotina_email(p_rotina_id uuid, p_modo text default 'agora')
returns table (
  cliente_id    uuid,
  nome          text,
  primeiro_nome text,
  email         text,
  referencia    text,
  disparado_em  timestamptz,
  ja_na_fila    boolean,
  motivo        text
)
language plpgsql
stable
set search_path = ''
as $$
declare
  r          public.email_rotinas;
  v_cfg      public.email_config;
  v_desde    timestamptz;
  v_janela   integer;
  v_dias     integer;
  v_colecoes text[];
  v_filtro   jsonb;
  v_hoje     text := to_char(now() at time zone 'America/Sao_Paulo', 'YYYY-MM-DD');
begin
  select * into r from public.email_rotinas where id = p_rotina_id;
  if not found then
    return;
  end if;
  if p_modo not in ('agora', 'ao_ligar', 'novos') then
    raise exception 'Modo inválido.' using errcode = 'P0001';
  end if;
  select * into v_cfg from public.email_config where id = 1;

  v_janela := coalesce(nullif(r.condicoes ->> 'janela_dias', '')::integer, 30);
  -- 'novos' (varredura): só o que aconteceu depois de ligar a rotina E depois da última mudança da
  -- chave geral e do modo de teste — religar ou sair do teste não solta de uma vez o que ficou para trás.
  v_desde := case p_modo
    when 'novos' then greatest(coalesce(r.ativada_em, now()),
                               coalesce(v_cfg.automacoes_alterado_em, '-infinity'::timestamptz),
                               coalesce(v_cfg.modo_teste_alterado_em, '-infinity'::timestamptz))
    when 'ao_ligar' then now()
    else now() - make_interval(days => v_janela)
  end;
  v_dias := coalesce(nullif(r.condicoes ->> 'dias_sem_comprar', '')::integer, 60);
  v_colecoes := array(select jsonb_array_elements_text(coalesce(r.condicoes -> 'colecoes', '[]')));
  -- Na compra concluída, as collections filtram a COMPRA; os outros filtros valem para o cliente.
  v_filtro := case when r.gatilho = 'compra_concluida' then r.condicoes - 'colecoes' else r.condicoes end
              - 'janela_dias' - 'dias_sem_comprar';

  return query
  with compras as (
    -- Compras pagas na loja (Shopify) e pedidos pagos do CRM (pré-venda, Caixa VIP).
    select s.cliente_id as cid, s.id as ref, s.comprado_em as quando
    from public.shopify_compras s
    where s.valida and s.cliente_id is not null
    union all
    select pe.cliente_id, 'pedido:' || pe.id::text, coalesce(pe.pago_em, pe.criado_em)
    from public.pedidos pe
    where pe.status <> 'cancelado' and pe.status_pagamento = 'pago' and pe.cliente_id is not null
  ),
  eventos as (
    -- Cliente novo no CRM.
    select c.id as cid, ''::text as ref, c.criado_em as quando
    from public.clientes c
    where r.gatilho = 'novo_cliente' and c.criado_em >= v_desde and c.anonimizado_em is null
    union all
    -- Primeira compra paga (loja ou CRM).
    select x.cid, x.ref, x.quando
    from (select distinct on (k.cid) k.cid, k.ref, k.quando from compras k order by k.cid, k.quando, k.ref) x
    where r.gatilho = 'primeira_compra' and x.quando >= v_desde
    union all
    -- Cada compra paga (com collections escolhidas: só compras da loja que têm alguma delas).
    select k.cid, k.ref, k.quando
    from compras k
    where r.gatilho = 'compra_concluida' and k.quando >= v_desde
      and (cardinality(v_colecoes) = 0 or (k.ref !~ '^pedido:' and exists (
        select 1 from public.shopify_compra_itens i
        join public.shopify_produtos pr on pr.id = i.produto_id
        where i.compra_id = k.ref and pr.colecao_ids && v_colecoes
      )))
    union all
    -- Sem comprar há N dias (situação). Referência = a última compra (loja ou CRM).
    select x.cid, x.ref, x.quando + make_interval(days => v_dias)
    from (select distinct on (k.cid) k.cid, k.ref, k.quando from compras k order by k.cid, k.quando desc, k.ref) x
    where r.gatilho = 'sem_comprar' and x.quando < now() - make_interval(days => v_dias)
    union all
    -- Agenda: o público inteiro, uma vez por dia marcado (referência = a data).
    select c.id, v_hoje, now()
    from public.clientes c
    where r.gatilho = 'agenda' and c.anonimizado_em is null
      and (p_modo = 'agora' or (
        extract(dow from now() at time zone 'America/Sao_Paulo')::smallint = any (r.agenda_dias)
        and (now() at time zone 'America/Sao_Paulo')::time >= r.agenda_hora
      ))
  )
  select p.cliente_id, p.nome, p.primeiro_nome, p.email, e.ref, e.quando,
         exists (select 1 from public.email_rotina_fila f where f.rotina_id = r.id and f.cliente_id = e.cid and f.referencia = e.ref),
         p.motivo
  from eventos e
  join public.email_publico(v_filtro || jsonb_build_object('clientes', (select coalesce(jsonb_agg(distinct ev.cid), '[]') from eventos ev))) p
    on p.cliente_id = e.cid
  order by e.quando desc, p.nome;
end;
$$;

-- Servidor: varre as rotinas ligadas e põe na fila o que disparou. Nada acontece com a chave geral
-- desligada. No modo de teste só entram os e-mails de teste (os clientes reais não são "gastos":
-- continuam livres para quando o teste acabar). Retorna quantos itens entraram.
create or replace function public.varrer_rotinas_email()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  r     public.email_rotinas;
  v_cfg public.email_config;
  v_qtd integer := 0;
  v_n   integer;
begin
  select * into v_cfg from public.email_config where id = 1;
  if not coalesce(v_cfg.automacoes_ligadas, false) then
    return 0;
  end if;

  for r in select * from public.email_rotinas where ativa loop
    -- Uma rotina com problema não derruba as outras.
    begin
      insert into public.email_rotina_fila (rotina_id, cliente_id, referencia, disparado_em, agendado_para, email)
      select r.id, c.cliente_id, c.referencia, c.disparado_em,
             greatest(c.disparado_em + make_interval(mins => r.atraso_minutos), now()), c.email
      from public.candidatos_rotina_email(r.id, 'novos') c
      -- Só quem pode receber agora (repetidos e bloqueados não "gastam" a referência).
      where not c.ja_na_fila and c.motivo is null
        and (not v_cfg.modo_teste or c.email = any (array(select lower(trim(x)) from unnest(v_cfg.emails_teste) as x)))
      on conflict (rotina_id, cliente_id, referencia) do nothing;
      get diagnostics v_n = row_count;
      v_qtd := v_qtd + v_n;
      update public.email_rotinas set ultima_varredura_em = now() where id = r.id;
    exception when others then
      raise warning 'varrer_rotinas_email: rotina % — %', r.id, sqlerrm;
    end;
  end loop;
  return v_qtd;
end;
$$;

-- "Executar agora" (admin): põe na fila, para sair já, quem bate com a regra agora e ainda não recebeu.
-- Fica marcado como manual (sai mesmo com a chave geral desligada — é a equipe disparando).
-- Retorna quantos entraram.
create or replace function public.executar_rotina_email_agora(p_rotina_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_qtd  integer;
  v_cfg  public.email_config;
  v_html text;
begin
  if not public.eh_admin() then
    raise exception 'Só administradores disparam rotinas.' using errcode = 'P0001';
  end if;
  -- O que sai: rotina ligada → a cópia de quando foi ligada; desligada → o layout de agora.
  select coalesce(case when r.ativa then r.html_congelado end, t.html) into v_html
  from public.email_rotinas r
  join public.email_templates t on t.id = r.template_id
  where r.id = p_rotina_id;
  if not found then
    raise exception 'Rotina não encontrada.' using errcode = 'P0001';
  end if;
  if coalesce(trim(v_html), '') = '' or position('{{link_descadastro}}' in v_html) = 0 then
    raise exception 'O layout desta rotina precisa estar salvo e ter o link de descadastro.' using errcode = 'P0001';
  end if;
  select * into v_cfg from public.email_config where id = 1;
  -- Modo de teste: só entram os e-mails de teste (os clientes reais ficam livres para o disparo de verdade).
  insert into public.email_rotina_fila (rotina_id, cliente_id, referencia, manual, disparado_em, agendado_para, email)
  select p_rotina_id, c.cliente_id, c.referencia, true, c.disparado_em, now(), c.email
  from public.candidatos_rotina_email(p_rotina_id, 'agora') c
  where not c.ja_na_fila and c.motivo is null
    and (not v_cfg.modo_teste or c.email = any (array(select lower(trim(x)) from unnest(v_cfg.emails_teste) as x)))
  on conflict (rotina_id, cliente_id, referencia) do nothing;
  get diagnostics v_qtd = row_count;
  -- O que sai é o layout que o admin viu agora (a equipe editar o layout depois não muda este envio).
  update public.email_rotinas
  set ultima_execucao_em = now(),
      -- Rotina ligada continua com a cópia de quando foi ligada; desligada, vale o layout de agora.
      html_congelado = case when v_qtd > 0 and not ativa then v_html else html_congelado end
  where id = p_rotina_id;
  return v_qtd;
end;
$$;

-- Servidor: itens vencidos que podem sair agora, já com a decisão de cada um:
--   acao = 'enviar' | 'pular' (motivo) | 'adiar' (fora da janela: proximo = início da próxima janela).
-- Automáticos só com a chave geral E a rotina ligadas; manuais sempre. Respeita o limite de
-- frequência (e-mails automáticos por cliente) e o modo de teste.
create or replace function public.itens_fila_email_para_enviar(p_limite integer default 200)
returns table (
  fila_id        uuid,
  rotina_id      uuid,
  gatilho        public.email_gatilho,
  cliente_id     uuid,
  manual         boolean,
  email          text,
  primeiro_nome  text,
  assunto        text,
  preview_texto  text,
  html           text,
  acao           text,
  motivo         text,
  proximo        timestamptz,
  primeira_tentativa_em timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cfg         public.email_config;
  v_agora_local timestamp := now() at time zone 'America/Sao_Paulo';
  v_corte       timestamptz;
begin
  select * into v_cfg from public.email_config where id = 1;
  v_corte := greatest(coalesce(v_cfg.automacoes_alterado_em, '-infinity'::timestamptz),
                      coalesce(v_cfg.modo_teste_alterado_em, '-infinity'::timestamptz));

  return query
  with alvo as (
    -- Reserva atômica: duas rodadas nunca pegam o mesmo item (a reserva vence em 10 min se a rodada cair).
    select f.id
    from public.email_rotina_fila f
    join public.email_rotinas r on r.id = f.rotina_id
    where f.status = 'pendente' and f.agendado_para <= now()
      and (f.reservado_ate is null or f.reservado_ate < now())
      and (f.manual or (v_cfg.automacoes_ligadas and r.ativa))
    order by f.agendado_para
    limit greatest(coalesce(p_limite, 200), 1)
    for update of f skip locked
  ),
  reservados as (
    update public.email_rotina_fila f
    set reservado_ate = now() + interval '10 minutes'
    from alvo
    where f.id = alvo.id
    returning f.*
  ),
  vencidos as (
    select f.id as f_id, f.rotina_id as f_rotina, f.cliente_id as f_cliente, f.manual as f_manual,
           f.disparado_em as f_disparado, f.agendado_para as f_agendado, f.criado_em as f_criado,
           f.primeira_tentativa_em as f_primeira,
           r.ativada_em as r_ativada, r.atraso_minutos as r_atraso,
           r.gatilho as r_gatilho, r.janela_inicio, r.janela_fim, r.assunto as r_assunto, r.preview_texto as r_preview,
           coalesce(r.html_congelado, t.html) as t_html,
           c.email as c_email, c.nome as c_nome, c.anonimizado_em, e as contato,
           row_number() over (partition by f.cliente_id, f.manual order by f.agendado_para, f.id) as ordem_cliente
    from reservados f
    join public.email_rotinas r on r.id = f.rotina_id
    join public.email_templates t on t.id = r.template_id
    join public.clientes c on c.id = f.cliente_id
    left join public.email_contatos e on e.cliente_id = c.id
  ),
  decididos as (
    select v.*,
           public.email_bloqueio(v.c_email, v.anonimizado_em is not null, v.contato, v_cfg.quem_recebe) as bloqueio,
           (v_cfg.modo_teste and not coalesce(v.c_email = any (array(select lower(trim(x)) from unnest(v_cfg.emails_teste) as x)), false)) as fora_do_teste,
           (position('{{link_descadastro}}' in coalesce(v.t_html, '')) = 0) as sem_link,
           (not v.f_manual and (
              -- entrou na fila antes da última mudança da chave geral/modo de teste ou de religar a rotina
              v.f_criado < greatest(v_corte, coalesce(v.r_ativada, '-infinity'::timestamptz))
              -- evento de antes da mudança, ou mais de 7 dias depois do previsto (adiamentos não renovam)
              or (v.r_gatilho in ('novo_cliente', 'primeira_compra', 'compra_concluida')
                  and (v.f_disparado < v_corte or v.f_disparado + make_interval(mins => v.r_atraso) < now() - interval '7 days'))
              -- a "agenda" de um dia não sai em outro
              or (v.r_gatilho = 'agenda' and v.f_disparado < now() - interval '24 hours'))) as antigo,
           (not v.f_manual and v_cfg.limite_frequencia_dias > 0 and exists (
             select 1 from public.email_rotina_fila o
             where o.cliente_id = v.f_cliente and o.status in ('enviado', 'em_campanha') and not o.manual and o.id <> v.f_id
               and coalesce(o.enviado_em, o.atualizado_em) > now() - make_interval(days => v_cfg.limite_frequencia_dias)
           )) as frequencia,
           (not v.f_manual and v_cfg.limite_frequencia_dias > 0 and (v.ordem_cliente > 1 or exists (
             -- outro item do cliente reservado por uma leitura anterior desta rodada (ex.: agenda indo por campanha)
             select 1 from public.email_rotina_fila o
             where o.cliente_id = v.f_cliente and o.id <> v.f_id and not o.manual and o.status = 'pendente' and o.reservado_ate > now()
           ))) as outro_na_rodada,
           (not v.f_manual and (v_agora_local::time < v.janela_inicio or v_agora_local::time >= v.janela_fim)) as fora_janela
    from vencidos v
  )
  select d.f_id, d.f_rotina, d.r_gatilho, d.f_cliente, d.f_manual, d.c_email,
         nullif(split_part(regexp_replace(trim(coalesce(d.c_nome, '')), '\s+', ' ', 'g'), ' ', 1), ''),
         d.r_assunto, d.r_preview, d.t_html,
         case
           when d.bloqueio is not null or d.fora_do_teste or d.sem_link or d.antigo or d.frequencia then 'pular'
           when d.fora_janela or d.outro_na_rodada then 'adiar'
           else 'enviar'
         end,
         case
           when d.bloqueio is not null then d.bloqueio
           when d.fora_do_teste then 'Modo de teste (não é e-mail de teste)'
           when d.sem_link then 'Layout sem link de descadastro'
           when d.antigo then 'Evento antigo (de antes da última mudança da chave geral ou do modo de teste, ou atrasado há mais de 7 dias)'
           when d.frequencia then format('Limite de frequência (1 e-mail automático a cada %s dias)', v_cfg.limite_frequencia_dias)
           when d.fora_janela then 'Fora da janela de envio'
           when d.outro_na_rodada then 'Outro e-mail automático para este cliente nesta rodada'
         end,
         case
           when d.fora_janela then
             ((case when v_agora_local::time < d.janela_inicio then v_agora_local::date else v_agora_local::date + 1 end)
               + d.janela_inicio) at time zone 'America/Sao_Paulo'
           when d.outro_na_rodada then now() + interval '30 minutes'
         end,
         d.f_primeira
  from decididos d;
end;
$$;

-- Servidor: anota o resultado de um item da fila.
--   p_status: 'enviado' | 'pulado' | 'falhou' | 'pendente' (adiar até p_proximo, ex.: cota do dia ou janela).
create or replace function public.marcar_item_fila_email(
  p_fila_id uuid,
  p_status public.email_fila_status,
  p_motivo text default null,
  p_resend_email_id text default null,
  p_campanha_id uuid default null,
  p_proximo timestamptz default null
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_status = 'em_campanha' then
    raise exception 'Use criar_campanha_da_rotina_email para mandar itens por campanha.' using errcode = 'P0001';
  end if;
  -- Só item ainda pendente muda (um "falhou" atrasado não desfaz um "enviado"). Exceção: o e-mail
  -- que saiu de fato vira "enviado" mesmo se o item foi pulado no meio do envio (chave desligada,
  -- fila cancelada) — o registro tem de dizer a verdade.
  update public.email_rotina_fila
  set status = p_status,
      motivo = left(p_motivo, 300),
      resend_email_id = coalesce(p_resend_email_id, resend_email_id),
      campanha_id = coalesce(p_campanha_id, campanha_id),
      agendado_para = case when p_status = 'pendente' then coalesce(p_proximo, now() + interval '30 minutes') else agendado_para end,
      enviado_em = case when p_status = 'enviado' then now() else enviado_em end,
      tentativas = tentativas + case when p_status in ('falhou', 'enviado') then 1 else 0 end,
      reservado_ate = null
  where id = p_fila_id
    and (status = 'pendente' or (p_status = 'enviado' and status = 'pulado'));
  return found;
end;
$$;

-- =============================================================================
-- Eventos do webhook do Resend
-- =============================================================================

-- Servidor: grava um evento (idempotente pelo evento_id) e aplica o efeito no cliente.
-- p = { evento_id, tipo, resend_email_id, broadcast_id, email, link, ocorrido_em, bounce_tipo,
--       tags: { campanha_id, rotina_id, fila_id, cliente_id, teste }, payload }
-- Retorna true se o evento era novo.
create or replace function public.registrar_evento_email(p jsonb)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tipo      public.email_evento_tipo := (p ->> 'tipo')::public.email_evento_tipo;
  v_email     text := nullif(lower(trim(coalesce(p ->> 'email', ''))), '');
  v_tags      jsonb := coalesce(p -> 'tags', '{}');
  v_campanha  uuid;
  v_rotina    uuid;
  v_fila      uuid;
  v_cliente   uuid;
  v_quando    timestamptz := coalesce(nullif(p ->> 'ocorrido_em', '')::timestamptz, now());
  v_teste     boolean := coalesce(v_tags ->> 'teste', '') = 'true';
  v_id        uuid;
  v_fila_achada   uuid;
  v_rotina_fila   uuid;
  v_cliente_fila  uuid;
begin
  -- Ligações: Broadcast → campanha; tags do transacional → fila/rotina/cliente.
  if nullif(p ->> 'broadcast_id', '') is not null then
    select id, rotina_id into v_campanha, v_rotina from public.email_campanhas where resend_broadcast_id = p ->> 'broadcast_id';
  end if;
  -- Tags só valem se a linha ainda existir (rotina/cliente/campanha excluídos não derrubam o evento).
  if v_campanha is null and (v_tags ->> 'campanha_id') ~ '^[0-9a-f-]{36}$' then
    select id into v_campanha from public.email_campanhas where id = (v_tags ->> 'campanha_id')::uuid;
  end if;
  if (v_tags ->> 'fila_id') ~ '^[0-9a-f-]{36}$' then
    select f.id, f.rotina_id, f.cliente_id into v_fila_achada, v_rotina_fila, v_cliente_fila
    from public.email_rotina_fila f where f.id = (v_tags ->> 'fila_id')::uuid;
    v_fila := v_fila_achada;
    v_rotina := coalesce(v_rotina, v_rotina_fila);
    v_cliente := coalesce(v_cliente, v_cliente_fila);
  end if;
  if v_rotina is null and (v_tags ->> 'rotina_id') ~ '^[0-9a-f-]{36}$' then
    select id into v_rotina from public.email_rotinas where id = (v_tags ->> 'rotina_id')::uuid;
  end if;
  if v_cliente is null and (v_tags ->> 'cliente_id') ~ '^[0-9a-f-]{36}$' then
    select id into v_cliente from public.clientes where id = (v_tags ->> 'cliente_id')::uuid;
  end if;
  if v_cliente is null and v_campanha is not null and v_email is not null then
    select cliente_id into v_cliente from public.email_campanha_destinatarios where campanha_id = v_campanha and email = v_email;
  end if;
  if v_cliente is null and v_email is not null and not v_teste then
    select c.id into v_cliente from public.clientes c where c.email = v_email and c.anonimizado_em is null order by c.criado_em desc limit 1;
  end if;
  -- Descadastro pelo Resend não diz a campanha: fica com o último envio para este e-mail (30 dias).
  if v_tipo = 'descadastro' and v_campanha is null and v_email is not null then
    select d.campanha_id into v_campanha
    from public.email_campanha_destinatarios d
    join public.email_campanhas c on c.id = d.campanha_id
    where d.email = v_email and c.enviada_em > now() - interval '30 days'
    order by c.enviada_em desc
    limit 1;
  end if;

  insert into public.email_eventos (evento_id, tipo, resend_email_id, campanha_id, rotina_id, fila_id, cliente_id, email, link, teste, ocorrido_em, payload)
  values (p ->> 'evento_id', v_tipo, nullif(p ->> 'resend_email_id', ''), v_campanha, v_rotina, v_fila, v_cliente, v_email,
          left(nullif(p ->> 'link', ''), 2000), v_teste, v_quando, p -> 'payload')
  on conflict (evento_id) do nothing
  returning id into v_id;

  if v_id is null then
    return false; -- já registrado (reenvio do webhook)
  end if;

  update public.email_config set ultimo_webhook_em = now() where id = 1;

  -- Efeito no cliente (e-mail de teste para endereço digitado não mexe em ninguém).
  if v_teste and v_cliente is null then
    if v_email is not null and v_tipo = 'spam' then
      insert into public.email_supressoes as s (email, motivo, origem) values (v_email, 'spam', 'resend')
      on conflict (email) do update set motivo = 'spam';
    elsif v_email is not null and (v_tipo = 'suprimido' or (v_tipo = 'bounce' and coalesce(p ->> 'bounce_tipo', 'Permanent') = 'Permanent')) then
      insert into public.email_supressoes (email, motivo, origem) values (v_email, 'bounce', 'resend')
      on conflict (email) do nothing;
    end if;
    return true;
  end if;
  if v_tipo = 'descadastro' then
    perform public.descadastrar_email(v_cliente, v_email, 'resend');
  -- Spam e bounce valem para o endereço: todos os cadastros com este e-mail.
  elsif v_tipo = 'spam' and v_email is not null then
    insert into public.email_supressoes as s (email, motivo, origem) values (v_email, 'spam', 'resend')
    on conflict (email) do update set motivo = 'spam';
    insert into public.email_contatos as c (cliente_id, status, status_em, status_email)
    select cl.id, 'spam', v_quando, v_email
    from public.clientes cl
    where cl.id = v_cliente or cl.email = v_email
    on conflict (cliente_id) do update set status = 'spam', status_em = v_quando, status_email = v_email;
  elsif v_tipo in ('bounce', 'suprimido') and v_email is not null
        and (v_tipo = 'suprimido' or coalesce(p ->> 'bounce_tipo', 'Permanent') = 'Permanent') then
    insert into public.email_supressoes as s (email, motivo, origem) values (v_email, 'bounce', 'resend')
    on conflict (email) do nothing;
    insert into public.email_contatos as c (cliente_id, status, status_em, status_email)
    select cl.id, 'bounce', v_quando, v_email
    from public.clientes cl
    where cl.id = v_cliente or cl.email = v_email
    on conflict (cliente_id) do update
    set status = case when c.status = 'spam' and c.status_email = v_email then 'spam'::public.email_status else 'bounce'::public.email_status end,
        status_em = v_quando, status_email = v_email;
  elsif v_tipo = 'falhou' and v_fila is not null then
    update public.email_rotina_fila set status = 'falhou', motivo = left(coalesce(p ->> 'motivo', 'O Resend não conseguiu enviar.'), 300)
    where id = v_fila and status = 'enviado';
  end if;
  return true;
end;
$$;

-- =============================================================================
-- Contatos no Resend
-- =============================================================================

-- Servidor: anota o contato do Resend de um cliente (e do destinatário da campanha).
create or replace function public.anotar_contato_resend_email(p_campanha_id uuid, p_email text, p_cliente_id uuid, p_contato_id text, p_criado_pelo_crm boolean default false)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_campanha_id is not null then
    update public.email_campanha_destinatarios
    set resend_contato_id = p_contato_id, sincronizado_em = now()
    where campanha_id = p_campanha_id and email = lower(p_email);
  end if;
  if p_cliente_id is not null then
    insert into public.email_contatos as c (cliente_id, resend_contato_id, resend_email, resend_criado_pelo_crm)
    values (p_cliente_id, p_contato_id, lower(p_email), coalesce(p_criado_pelo_crm, false))
    on conflict (cliente_id) do update
    set resend_contato_id = p_contato_id,
        resend_email = lower(p_email),
        -- Uma vez criado pelo CRM, continua sendo do CRM (o mesmo id).
        resend_criado_pelo_crm = (c.resend_criado_pelo_crm and c.resend_contato_id is not distinct from p_contato_id)
                                 or coalesce(p_criado_pelo_crm, false);
  end if;
end;
$$;

-- Servidor: contatos que estão no Resend e não podem mais receber (descadastro, recusa, bounce,
-- spam, anonimização, e-mail trocado): a rotina apaga do Resend para liberar a cota de contatos.
-- Também limpa o e-mail dos eventos de clientes anonimizados (LGPD).
create or replace function public.contatos_resend_para_remover(p_limite integer default 100)
returns table (cliente_id uuid, resend_contato_id text, resend_email text, criado_pelo_crm boolean)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_quem text := coalesce((select quem_recebe from public.email_config where id = 1), 'nao_recusaram');
begin
  -- LGPD: o que sobra de dado pessoal de cliente anonimizado.
  update public.email_eventos ev
  set email = null, payload = null, link = null
  from public.clientes c
  where ev.cliente_id = c.id and c.anonimizado_em is not null and (ev.email is not null or ev.payload is not null or ev.link is not null);
  update public.email_rotina_fila f
  set email = null
  from public.clientes c
  where f.cliente_id = c.id and c.anonimizado_em is not null and f.email is not null;
  update public.email_contatos e
  set status_email = null, consentimento_nota = null
  from public.clientes c
  where e.cliente_id = c.id and c.anonimizado_em is not null and (e.status_email is not null or e.consentimento_nota is not null);
  delete from public.email_campanha_destinatarios d
  using public.clientes c
  where d.cliente_id = c.id and c.anonimizado_em is not null;

  -- Contatos no Resend que não podem mais receber (o servidor só APAGA no Resend os que o CRM criou;
  -- os outros — que podem ser da outra marca — só deixam de ser ligados ao cliente).
  return query
  select e.cliente_id, e.resend_contato_id, e.resend_email, e.resend_criado_pelo_crm
  from public.email_contatos e
  join public.clientes c on c.id = e.cliente_id
  where e.resend_contato_id is not null
    and (c.email is distinct from e.resend_email
         or public.email_bloqueio(c.email, c.anonimizado_em is not null, e, v_quem) is not null)
  limit greatest(coalesce(p_limite, 100), 1);
end;
$$;

create or replace function public.contato_resend_removido_email(p_cliente_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.email_contatos
  set resend_contato_id = null, resend_email = null, resend_criado_pelo_crm = false
  where cliente_id = p_cliente_id;
$$;


-- Servidor: itens da fila que saem juntos numa campanha (agenda, ou "Executar agora" acima da cota).
-- Cria a campanha e reserva os itens na mesma transação: item já reservado por outra rodada não
-- entra (nunca dois Broadcasts para os mesmos clientes). Itens ficam 'em_campanha' e só viram
-- 'enviado' quando o Broadcast sai (gatilho abaixo). Retorna o id da campanha, ou null se não sobrou item.
create or replace function public.criar_campanha_da_rotina_email(p_rotina_id uuid, p_fila_ids uuid[], p_manual boolean)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  r          public.email_rotinas;
  v_cfg      public.email_config;
  v_html     text;
  v_id       uuid;
  v_clientes uuid[];
begin
  select * into r from public.email_rotinas where id = p_rotina_id;
  if not found then
    raise exception 'Rotina não encontrada.' using errcode = 'P0001';
  end if;
  select * into v_cfg from public.email_config where id = 1;
  if not coalesce(p_manual, false) and not (v_cfg.automacoes_ligadas and r.ativa) then
    raise exception 'A chave geral ou a rotina está desligada.' using errcode = 'P0001';
  end if;
  select coalesce(r.html_congelado, t.html) into v_html from public.email_templates t where t.id = r.template_id;
  if position('{{link_descadastro}}' in coalesce(v_html, '')) = 0 then
    raise exception 'O layout desta rotina não tem o link de descadastro.' using errcode = 'P0001';
  end if;

  insert into public.email_campanhas (
    nome, assunto, preview_texto, template_id, html, filtro, origem, rotina_id, rotina_manual, status,
    agendada_para, iniciada_em, modo_teste, publico_descricao
  )
  values (
    left(r.nome || ' · ' || to_char(now() at time zone 'America/Sao_Paulo', 'DD/MM HH24:MI'), 120),
    r.assunto, r.preview_texto, r.template_id, v_html, '{}', 'rotina', r.id, coalesce(p_manual, false), 'enviando',
    now(), now(), v_cfg.modo_teste, null
  )
  returning id into v_id;

  with reservados as (
    update public.email_rotina_fila f
    set status = 'em_campanha', campanha_id = v_id, reservado_ate = null
    where f.id = any (coalesce(p_fila_ids, '{}')) and f.rotina_id = p_rotina_id and f.status = 'pendente'
      and f.manual = coalesce(p_manual, false)
      -- Já tentado pelo transacional (resultado incerto): só volta pelo transacional, com a mesma chave.
      and f.primeira_tentativa_em is null
    returning f.cliente_id
  )
  select array_agg(distinct x.cliente_id) into v_clientes from reservados x;

  if v_clientes is null then
    delete from public.email_campanhas where id = v_id;
    return null;
  end if;
  update public.email_campanhas
  set filtro = jsonb_build_object('clientes', to_jsonb(v_clientes)),
      publico_descricao = format('Rotina "%s": %s cliente(s)', r.nome, cardinality(v_clientes))
  where id = v_id;
  return v_id;
end;
$$;

-- Itens de rotina que foram numa campanha acompanham o resultado dela.
create or replace function public.sincronizar_fila_da_campanha_email()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.origem = 'rotina' and new.status is distinct from old.status then
    if new.status = 'enviada' then
      update public.email_rotina_fila
      set status = 'enviado', enviado_em = coalesce(new.enviada_em, now()), tentativas = tentativas + 1
      where campanha_id = new.id and status = 'em_campanha';
    elsif new.status in ('falhou', 'cancelada') then
      update public.email_rotina_fila
      set status = 'falhou', motivo = left(coalesce(new.erro, 'A campanha da rotina não saiu.'), 300)
      where campanha_id = new.id and status = 'em_campanha';
    end if;
  end if;
  return null;
end;
$$;

create trigger email_campanhas_sincronizar_fila
  after update of status on public.email_campanhas
  for each row execute function public.sincronizar_fila_da_campanha_email();

-- Trava final: gravar o id do Broadcast (o passo antes do envio) só passa se o modo de teste, a chave
-- geral e a rotina ainda permitem. Se não, a gravação é ignorada e o servidor apaga o rascunho.
create or replace function public.trava_broadcast_campanha_email()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cfg public.email_config;
begin
  if old.resend_broadcast_id is null and new.resend_broadcast_id is not null then
    select * into v_cfg from public.email_config where id = 1;
    if (v_cfg.modo_teste and new.modo_teste is not true)
       or (new.origem = 'rotina' and not new.rotina_manual and not (v_cfg.automacoes_ligadas
           and exists (select 1 from public.email_rotinas r where r.id = new.rotina_id and r.ativa))) then
      return null;
    end if;
  end if;
  return new;
end;
$$;

create trigger email_campanhas_trava_broadcast
  before update of resend_broadcast_id on public.email_campanhas
  for each row execute function public.trava_broadcast_campanha_email();

-- Servidor: antes de criar o Broadcast, tira da lista congelada quem deixou de poder receber
-- (descadastrou, spam, bounce, trocou de e-mail…). Devolve os e-mails tirados (para sair do segment).
create or replace function public.remover_bloqueados_campanha_email(p_campanha_id uuid)
returns table (email text, resend_contato_id text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_c    public.email_campanhas;
  v_quem text;
begin
  select * into v_c from public.email_campanhas where id = p_campanha_id;
  if not found then
    return;
  end if;
  v_quem := coalesce((select quem_recebe from public.email_config where id = 1), 'nao_recusaram');

  return query
  with bloqueados as (
    select d.email as b_email
    from public.email_campanha_destinatarios d
    left join public.clientes c on c.id = d.cliente_id
    left join public.email_contatos e on e.cliente_id = c.id
    where d.campanha_id = p_campanha_id
      and (
        exists (select 1 from public.email_supressoes s where s.email = d.email)
        or (c.id is not null and c.email is distinct from d.email)
        or (c.id is not null and public.email_bloqueio(c.email, c.anonimizado_em is not null, e, v_quem) is not null)
      )
  )
  , removidos as (
    delete from public.email_campanha_destinatarios d
    using bloqueados b
    where d.campanha_id = p_campanha_id and d.email = b.b_email
    returning d.email, d.resend_contato_id, d.cliente_id
  ),
  fila as (
    update public.email_rotina_fila f
    set status = 'pulado', motivo = 'Deixou de poder receber antes do envio'
    from removidos r
    where f.campanha_id = p_campanha_id and f.cliente_id = r.cliente_id and f.status = 'em_campanha'
    returning f.id
  )
  select r.email, r.resend_contato_id from removidos r;
end;
$$;

-- "Parar a fila" (admin): itens pendentes de uma rotina (ou de todas) deixam de sair.
create or replace function public.cancelar_fila_rotina_email(p_rotina_id uuid default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_qtd integer;
begin
  if not public.eh_admin() then
    raise exception 'Só administradores cancelam a fila.' using errcode = 'P0001';
  end if;
  update public.email_rotina_fila
  set status = 'pulado', motivo = 'Cancelado por um administrador', reservado_ate = null
  where status = 'pendente' and (p_rotina_id is null or rotina_id = p_rotina_id);
  get diagnostics v_qtd = row_count;
  return v_qtd;
end;
$$;


-- Servidor: a campanha ainda pode sair? (chamada logo antes de criar e de enviar o Broadcast, e antes
-- de reenviar um rascunho). Devolve o motivo para NÃO sair, ou null.
create or replace function public.campanha_pode_sair_email(p_campanha_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_c   public.email_campanhas;
  v_cfg public.email_config;
begin
  select * into v_c from public.email_campanhas where id = p_campanha_id;
  if not found then
    return 'Campanha não encontrada.';
  end if;
  select * into v_cfg from public.email_config where id = 1;
  if v_c.status <> 'enviando' then
    return 'A campanha não está mais em envio.';
  end if;
  if v_cfg.modo_teste and v_c.modo_teste is not true then
    return 'O modo de teste foi ligado depois da confirmação. Confirme de novo para enviar.';
  end if;
  if v_c.origem = 'rotina' and not v_c.rotina_manual
     and not (v_cfg.automacoes_ligadas and exists (select 1 from public.email_rotinas r where r.id = v_c.rotina_id and r.ativa)) then
    return 'A chave geral ou a rotina foi desligada antes do envio.';
  end if;
  if position('{{link_descadastro}}' in coalesce(v_c.html_snapshot, v_c.html, '')) = 0 then
    return 'O layout não tem o link de descadastro.';
  end if;
  return null;
end;
$$;

-- Equipe: salva o rascunho e devolve, da MESMA gravação, a versão e o conteúdo (é o que a revisão
-- mostra e o que o agendar confere). p_versao_base = versão que a tela tinha; se outra aba/pessoa
-- gravou depois, recusa em vez de sobrescrever. p_campanha_id nulo cria.
-- p_dados = { nome, assunto, preview_texto, template_id, html?, filtro, publico_descricao }
create or replace function public.salvar_rascunho_campanha_email(p_campanha_id uuid, p_versao_base text, p_dados jsonb)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_id   uuid := p_campanha_id;
  v_c    public.email_campanhas;
begin
  if not public.eh_membro_equipe() then
    raise exception 'Acesso negado.' using errcode = '42501';
  end if;
  if v_id is null then
    insert into public.email_campanhas (nome, assunto, preview_texto, template_id, html, filtro, publico_descricao)
    values (p_dados ->> 'nome', nullif(p_dados ->> 'assunto', ''), nullif(p_dados ->> 'preview_texto', ''),
            nullif(p_dados ->> 'template_id', '')::uuid, p_dados ->> 'html', coalesce(p_dados -> 'filtro', '{}'),
            nullif(p_dados ->> 'publico_descricao', ''))
    returning * into v_c;
  else
    select * into v_c from public.email_campanhas where id = v_id for update;
    if not found or v_c.status <> 'rascunho' then
      raise exception 'Esta campanha já foi confirmada e não pode mais ser editada.' using errcode = 'P0001';
    end if;
    if p_versao_base is null or public.versao_campanha_email(v_id) is distinct from p_versao_base then
      raise exception 'Outra aba ou outra pessoa salvou esta campanha depois de você. Recarregue para ver a versão atual.' using errcode = 'P0001';
    end if;
    -- Campo ausente em p_dados fica como está (salvar parcial nunca amplia o público por engano).
    update public.email_campanhas c
    set nome = case when p_dados ? 'nome' then p_dados ->> 'nome' else c.nome end,
        assunto = case when p_dados ? 'assunto' then nullif(p_dados ->> 'assunto', '') else c.assunto end,
        preview_texto = case when p_dados ? 'preview_texto' then nullif(p_dados ->> 'preview_texto', '') else c.preview_texto end,
        template_id = case when p_dados ? 'template_id' then nullif(p_dados ->> 'template_id', '')::uuid else c.template_id end,
        html = case when p_dados ? 'html' then p_dados ->> 'html' else c.html end,
        filtro = case when p_dados ? 'filtro' then coalesce(p_dados -> 'filtro', '{}') else c.filtro end,
        publico_descricao = case when p_dados ? 'publico_descricao' then nullif(p_dados ->> 'publico_descricao', '') else c.publico_descricao end
    where c.id = v_id
    returning * into v_c;
  end if;
  return jsonb_build_object(
    'id', v_c.id,
    'nome', v_c.nome,
    'versao', public.versao_campanha_email(v_c.id),
    'assunto', v_c.assunto,
    'preview_texto', v_c.preview_texto,
    'html', v_c.html,
    'filtro', v_c.filtro,
    'template_id', v_c.template_id,
    'publico_descricao', v_c.publico_descricao
  );
end;
$$;

-- =============================================================================
-- Leitura para as telas
-- =============================================================================

-- Campanhas com as métricas (e-mails distintos por tipo de evento).
create view public.vw_email_campanhas
with (security_invoker = true) as
select c.id, c.nome, c.assunto, c.status, c.origem, c.rotina_id, c.template_id, c.agendada_para, c.iniciada_em,
       c.enviada_em, c.total_destinatarios, c.modo_teste, c.publico_descricao, c.erro, c.criado_em, c.criado_por,
       coalesce(m.entregues, 0) as entregues,
       coalesce(m.aberturas, 0) as aberturas,
       coalesce(m.cliques, 0) as cliques,
       coalesce(m.bounces, 0) as bounces,
       coalesce(m.spam, 0) as spam,
       coalesce(m.descadastros, 0) as descadastros
from public.email_campanhas c
left join lateral (
  select count(distinct e.email) filter (where e.tipo = 'entregue') as entregues,
         count(distinct e.email) filter (where e.tipo = 'aberto') as aberturas,
         count(distinct e.email) filter (where e.tipo = 'clicado') as cliques,
         count(distinct e.email) filter (where e.tipo = 'bounce') as bounces,
         count(distinct e.email) filter (where e.tipo = 'spam') as spam,
         count(distinct e.email) filter (where e.tipo = 'descadastro') as descadastros
  from public.email_eventos e
  where e.campanha_id = c.id and not e.teste
) m on true;

comment on view public.vw_email_campanhas is 'Campanhas de e-mail com entregues, aberturas, cliques, bounces, spam e descadastros (e-mails distintos).';

-- Rotinas com o resumo da fila e dos eventos.
create view public.vw_email_rotinas
with (security_invoker = true) as
select r.*,
       coalesce(f.pendentes, 0) as pendentes,
       coalesce(f.enviados, 0) as enviados,
       coalesce(f.pulados, 0) as pulados,
       coalesce(f.falhas, 0) as falhas,
       coalesce(m.aberturas, 0) as aberturas,
       coalesce(m.cliques, 0) as cliques
from public.email_rotinas r
left join lateral (
  select count(*) filter (where q.status in ('pendente', 'em_campanha')) as pendentes,
         count(*) filter (where q.status = 'enviado') as enviados,
         count(*) filter (where q.status = 'pulado') as pulados,
         count(*) filter (where q.status = 'falhou') as falhas
  from public.email_rotina_fila q
  where q.rotina_id = r.id
) f on true
left join lateral (
  select count(distinct e.email) filter (where e.tipo = 'aberto') as aberturas,
         count(distinct e.email) filter (where e.tipo = 'clicado') as cliques
  from public.email_eventos e
  where e.rotina_id = r.id and not e.teste
) m on true;

revoke all on public.vw_email_campanhas, public.vw_email_rotinas from anon;
grant select on public.vw_email_campanhas, public.vw_email_rotinas to authenticated, service_role;

-- =============================================================================
-- Permissões das funções (toda função nova fechada para anon/public e aberta só a quem precisa)
-- =============================================================================

revoke all on function public.guardar_segredo_email(text, text) from public, anon, authenticated;
revoke all on function public.salvar_chave_resend(text) from public, anon;
revoke all on function public.desconectar_resend() from public, anon;
revoke all on function public.estado_segredos_email() from public, anon;
revoke all on function public.credenciais_email() from public, anon, authenticated;
revoke all on function public.garantir_chave_descadastro_email(text) from public, anon, authenticated;
revoke all on function public.ligar_automacoes_email(boolean) from public, anon;
revoke all on function public.definir_modo_teste_email(boolean) from public, anon;
revoke all on function public.ligar_rotina_email(uuid, boolean) from public, anon;
revoke all on function public.registrar_consentimento_email(uuid, boolean, text) from public, anon;
revoke all on function public.descadastrar_email(uuid, text, text) from public, anon, authenticated;
revoke all on function public.registrar_consentimento_shopify(jsonb) from public, anon, authenticated;
revoke all on function public.email_bloqueio(text, boolean, public.email_contatos, text) from public, anon;
revoke all on function public.email_publico(jsonb) from public, anon;
revoke all on function public.contar_publico_email(jsonb) from public, anon;
revoke all on function public.agendar_campanha_email(uuid, text, boolean, timestamptz) from public, anon;
revoke all on function public.versao_campanha_email(uuid) from public, anon;
revoke all on function public.cancelar_campanha_email(uuid) from public, anon;
revoke all on function public.campanhas_email_para_processar() from public, anon, authenticated;
revoke all on function public.preparar_destinatarios_campanha_email(uuid) from public, anon, authenticated;
revoke all on function public.candidatos_rotina_email(uuid, text) from public, anon;
revoke all on function public.varrer_rotinas_email() from public, anon, authenticated;
revoke all on function public.executar_rotina_email_agora(uuid) from public, anon;
revoke all on function public.itens_fila_email_para_enviar(integer) from public, anon, authenticated;
revoke all on function public.marcar_item_fila_email(uuid, public.email_fila_status, text, text, uuid, timestamptz) from public, anon, authenticated;
revoke all on function public.registrar_evento_email(jsonb) from public, anon, authenticated;
revoke all on function public.anotar_contato_resend_email(uuid, text, uuid, text, boolean) from public, anon, authenticated;
revoke all on function public.criar_campanha_da_rotina_email(uuid, uuid[], boolean) from public, anon, authenticated;
revoke all on function public.sincronizar_fila_da_campanha_email() from public, anon, authenticated;
revoke all on function public.remover_bloqueados_campanha_email(uuid) from public, anon, authenticated;
revoke all on function public.cancelar_fila_rotina_email(uuid) from public, anon;
revoke all on function public.campanha_pode_sair_email(uuid) from public, anon, authenticated;
revoke all on function public.salvar_rascunho_campanha_email(uuid, text, jsonb) from public, anon;
revoke all on function public.autoria_config_email() from public, anon;
revoke all on function public.trava_broadcast_campanha_email() from public, anon, authenticated;
revoke all on function public.autoria_template_email() from public, anon;
revoke all on function public.contatos_resend_para_remover(integer) from public, anon, authenticated;
revoke all on function public.contato_resend_removido_email(uuid) from public, anon, authenticated;

-- Equipe (as funções conferem admin onde precisa).
grant execute on function public.salvar_chave_resend(text) to authenticated;
grant execute on function public.desconectar_resend() to authenticated;
grant execute on function public.estado_segredos_email() to authenticated;
grant execute on function public.ligar_automacoes_email(boolean) to authenticated;
grant execute on function public.definir_modo_teste_email(boolean) to authenticated;
grant execute on function public.ligar_rotina_email(uuid, boolean) to authenticated;
grant execute on function public.registrar_consentimento_email(uuid, boolean, text) to authenticated;
grant execute on function public.email_bloqueio(text, boolean, public.email_contatos, text) to authenticated, service_role;
grant execute on function public.email_publico(jsonb) to authenticated, service_role;
grant execute on function public.contar_publico_email(jsonb) to authenticated, service_role;
grant execute on function public.agendar_campanha_email(uuid, text, boolean, timestamptz) to authenticated;
grant execute on function public.versao_campanha_email(uuid) to authenticated, service_role;
grant execute on function public.cancelar_campanha_email(uuid) to authenticated;
grant execute on function public.candidatos_rotina_email(uuid, text) to authenticated, service_role;
grant execute on function public.executar_rotina_email_agora(uuid) to authenticated;

-- Servidor (service role).
-- O público por estilo (Clientes › Por estilo) também é montado pela rotina de envio.
grant execute on function public.publico_por_colecoes(text[], timestamptz, integer) to service_role;
grant execute on function public.guardar_segredo_email(text, text) to service_role;
grant execute on function public.credenciais_email() to service_role;
grant execute on function public.garantir_chave_descadastro_email(text) to service_role;
grant execute on function public.descadastrar_email(uuid, text, text) to service_role;
grant execute on function public.registrar_consentimento_shopify(jsonb) to service_role;
grant execute on function public.campanhas_email_para_processar() to service_role;
grant execute on function public.preparar_destinatarios_campanha_email(uuid) to service_role;
grant execute on function public.varrer_rotinas_email() to service_role;
grant execute on function public.itens_fila_email_para_enviar(integer) to service_role;
grant execute on function public.marcar_item_fila_email(uuid, public.email_fila_status, text, text, uuid, timestamptz) to service_role;
grant execute on function public.registrar_evento_email(jsonb) to service_role;
grant execute on function public.anotar_contato_resend_email(uuid, text, uuid, text, boolean) to service_role;
grant execute on function public.criar_campanha_da_rotina_email(uuid, uuid[], boolean) to service_role;
grant execute on function public.remover_bloqueados_campanha_email(uuid) to service_role;
grant execute on function public.cancelar_fila_rotina_email(uuid) to authenticated;
grant execute on function public.campanha_pode_sair_email(uuid) to service_role;
grant execute on function public.salvar_rascunho_campanha_email(uuid, text, jsonb) to authenticated;
grant execute on function public.contatos_resend_para_remover(integer) to service_role;
grant execute on function public.contato_resend_removido_email(uuid) to service_role;
