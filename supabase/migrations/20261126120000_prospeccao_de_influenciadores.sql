-- =============================================================================
-- PROMETHEUS CRM · PROSPECÇÃO DE INFLUENCIADORES
--
-- A equipe acompanha os perfis que ainda vai procurar para parcerias:
--   • influenciador_prospectos: cada perfil (em geral um Instagram), com nicho,
--     público, potencial, a lista de onde veio, a ETAPA da conversa, o RESPONSÁVEL
--     e a data de RETORNO.
--   • influenciador_contatos: cada contato feito — quem falou, por onde, qual foi a
--     resposta, uma nota e (opcional) quando retornar. É o histórico que o admin
--     consulta para saber com quem a equipe já falou e o que ouviu.
--   • registrar_contato_prospecto(): grava o contato e, na mesma operação, atualiza
--     a etapa, o retorno e o responsável do perfil.
--   • Quando um influenciador é cadastrado com o mesmo Instagram, o perfil passa a
--     "Fechado" e fica ligado à ficha dele.
-- A primeira lista (Curso Sopro Dourado, 39 perfis) entrou direto no banco de produção;
-- os perfis não ficam neste arquivo porque o repositório é público.
-- =============================================================================

create type public.etapa_prospeccao as enum ('a_contatar', 'aguardando', 'em_conversa', 'fechado', 'recusou', 'arquivado');

comment on type public.etapa_prospeccao is
  'a_contatar = ninguém falou ainda · aguardando = contatado, sem resposta · em_conversa = respondeu · fechado = parceria fechada · recusou · arquivado = a equipe desistiu';

-- -----------------------------------------------------------------------------
-- Perfis a contatar
-- -----------------------------------------------------------------------------

create table public.influenciador_prospectos (
  id                uuid primary key default gen_random_uuid(),
  nome              text constraint influenciador_prospectos_nome_check check (nome is null or length(trim(nome)) between 1 and 120),
  instagram         text constraint influenciador_prospectos_instagram_check check (instagram is null or instagram ~ '^[a-z0-9._]{1,30}$'),
  whatsapp          text constraint influenciador_prospectos_whatsapp_check check (whatsapp is null or whatsapp ~ '^[0-9]{8,15}$'),
  email             text constraint influenciador_prospectos_email_check check (email is null or (email = lower(email) and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$')),
  seguidores        integer constraint influenciador_prospectos_seguidores_check check (seguidores is null or seguidores >= 0),
  nicho             text constraint influenciador_prospectos_nicho_check check (nicho is null or length(nicho) <= 80),
  audiencia         text constraint influenciador_prospectos_audiencia_check check (audiencia is null or length(audiencia) <= 80),
  potencial         text constraint influenciador_prospectos_potencial_check check (potencial is null or length(potencial) <= 80),
  lista             text constraint influenciador_prospectos_lista_check check (lista is null or length(trim(lista)) between 1 and 80),
  etapa             public.etapa_prospeccao not null default 'a_contatar',
  responsavel_id    uuid references public.perfis (id) on delete set null,
  retornar_em       date,
  influenciador_id  uuid references public.influenciadores (id) on delete set null,
  observacoes       text constraint influenciador_prospectos_observacoes_check check (observacoes is null or length(observacoes) <= 4000),
  criado_por        uuid references public.perfis (id) on delete set null default auth.uid(),
  criado_em         timestamptz not null default now(),
  atualizado_em     timestamptz not null default now(),
  constraint influenciador_prospectos_identificacao_check check (nome is not null or instagram is not null),
  constraint influenciador_prospectos_instagram_key unique (instagram)
);

comment on table public.influenciador_prospectos is 'Perfis que a equipe vai procurar para parcerias (prospecção). Cada contato fica em influenciador_contatos.';
comment on column public.influenciador_prospectos.instagram is 'Nome de usuário do Instagram, sem @ e em minúsculas. Não se repete.';
comment on column public.influenciador_prospectos.lista is 'De onde veio o perfil (ex.: "Curso Sopro Dourado"). Serve de filtro.';
comment on column public.influenciador_prospectos.retornar_em is 'Próximo contato combinado. Vencido ou hoje = aparece em "Retornar hoje".';
comment on column public.influenciador_prospectos.influenciador_id is 'Ficha do influenciador quando a parceria vira cadastro (ligada pelo Instagram).';

create index influenciador_prospectos_etapa_idx on public.influenciador_prospectos (etapa, retornar_em);
create index influenciador_prospectos_responsavel_idx on public.influenciador_prospectos (responsavel_id) where responsavel_id is not null;

create trigger influenciador_prospectos_atualizado_em
  before update on public.influenciador_prospectos
  for each row execute function public.definir_atualizado_em();

-- -----------------------------------------------------------------------------
-- Contatos feitos (histórico)
-- -----------------------------------------------------------------------------

create table public.influenciador_contatos (
  id            uuid primary key default gen_random_uuid(),
  prospecto_id  uuid not null references public.influenciador_prospectos (id) on delete cascade,
  autor_id      uuid references public.perfis (id) on delete set null default auth.uid(),
  canal         text not null constraint influenciador_contatos_canal_check
                  check (canal in ('instagram', 'whatsapp', 'email', 'telefone', 'presencial', 'outro')),
  resposta      text not null constraint influenciador_contatos_resposta_check
                  check (resposta in ('sem_resposta', 'interessado', 'pediu_proposta', 'vai_pensar', 'so_publi_paga', 'fechou', 'recusou')),
  nota          text constraint influenciador_contatos_nota_check check (nota is null or length(nota) <= 4000),
  retornar_em   date,
  etapa         public.etapa_prospeccao not null,
  feito_em      timestamptz not null default now(),
  criado_em     timestamptz not null default now()
);

comment on table public.influenciador_contatos is 'Cada contato da equipe com um perfil da prospecção: quem, por onde, resposta, nota e retorno combinado.';
comment on column public.influenciador_contatos.etapa is 'Etapa em que o perfil ficou depois deste contato.';
comment on column public.influenciador_contatos.feito_em is 'Quando o contato aconteceu (pode ser registrado depois).';

create index influenciador_contatos_prospecto_idx on public.influenciador_contatos (prospecto_id, feito_em desc);
create index influenciador_contatos_feito_em_idx on public.influenciador_contatos (feito_em desc);
create index influenciador_contatos_autor_idx on public.influenciador_contatos (autor_id, feito_em desc);

-- -----------------------------------------------------------------------------
-- Visão para as telas: último contato, responsável e prioridade
-- -----------------------------------------------------------------------------

create view public.vw_influenciador_prospectos
with (security_invoker = true) as
select
  p.*,
  r.nome                          as responsavel_nome,
  coalesce(n.contatos, 0)::integer as contatos,
  u.feito_em                      as ultimo_contato_em,
  u.canal                         as ultimo_canal,
  u.resposta                      as ultima_resposta,
  u.nota                          as ultima_nota,
  u.autor_id                      as ultimo_autor_id,
  ua.nome                         as ultimo_autor_nome,
  (p.etapa in ('a_contatar', 'aguardando', 'em_conversa') and p.retornar_em is not null and p.retornar_em <= public.hoje_brasilia())
                                  as retorno_pendente,
  -- Ordem de trabalho: retornos vencidos, quem nunca foi procurado, conversas, aguardando, fechados e o resto.
  case
    when p.etapa in ('a_contatar', 'aguardando', 'em_conversa') and p.retornar_em <= public.hoje_brasilia() then 0
    when p.etapa = 'a_contatar' then 1
    when p.etapa = 'em_conversa' then 2
    when p.etapa = 'aguardando' then 3
    when p.etapa = 'fechado' then 4
    else 5
  end::integer                    as prioridade,
  i.nome                          as influenciador_nome,
  i.cupom                         as influenciador_cupom
from public.influenciador_prospectos p
left join public.perfis r on r.id = p.responsavel_id
left join lateral (
  select count(*) as contatos from public.influenciador_contatos c where c.prospecto_id = p.id
) n on true
left join lateral (
  select c.feito_em, c.canal, c.resposta, c.nota, c.autor_id
  from public.influenciador_contatos c
  where c.prospecto_id = p.id
  order by c.feito_em desc, c.criado_em desc
  limit 1
) u on true
left join public.perfis ua on ua.id = u.autor_id
left join public.influenciadores i on i.id = p.influenciador_id;

comment on view public.vw_influenciador_prospectos is 'Prospecção com o último contato, o responsável e a prioridade de trabalho (0 = retorno vencido).';

-- -----------------------------------------------------------------------------
-- Registrar um contato (contato + etapa + retorno + responsável, juntos)
--
-- Etapa depois do contato (quando a equipe não escolhe outra):
--   fechou → fechado · recusou → recusou
--   sem resposta → aguardando (se ainda não havia conversa) ou continua onde estava
--   qualquer outra resposta → em conversa
-- O retorno do perfil passa a ser o combinado neste contato (vazio = sem retorno).
-- Quem registra vira o responsável, se o perfil ainda não tinha um.
-- Roda com as permissões de quem chama: o RLS da equipe vale aqui também.
-- -----------------------------------------------------------------------------

create or replace function public.registrar_contato_prospecto(
  p_prospecto_id uuid,
  p_canal text,
  p_resposta text,
  p_nota text default null,
  p_retornar_em date default null,
  p_feito_em date default null,
  p_etapa public.etapa_prospeccao default null
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_hoje date := public.hoje_brasilia();
  v_atual public.etapa_prospeccao;
  v_nova public.etapa_prospeccao;
  v_quando timestamptz;
  v_id uuid;
begin
  if not public.eh_membro_equipe() then
    raise exception 'Apenas a equipe registra contatos.' using errcode = '42501';
  end if;
  if p_feito_em is not null and p_feito_em > v_hoje then
    raise exception 'A data do contato não pode ser no futuro.';
  end if;
  if p_retornar_em is not null and p_retornar_em < coalesce(p_feito_em, v_hoje) then
    raise exception 'O retorno precisa ser depois do contato.';
  end if;

  select etapa into v_atual from public.influenciador_prospectos where id = p_prospecto_id for update;
  if not found then
    raise exception 'Perfil não encontrado.';
  end if;

  v_nova := coalesce(p_etapa, case p_resposta
    when 'fechou' then 'fechado'::public.etapa_prospeccao
    when 'recusou' then 'recusou'::public.etapa_prospeccao
    when 'sem_resposta' then case when v_atual in ('a_contatar', 'recusou', 'arquivado') then 'aguardando'::public.etapa_prospeccao else v_atual end
    else 'em_conversa'::public.etapa_prospeccao
  end);

  -- Contato de hoje fica com a hora de agora; de outro dia, meio-dia daquele dia.
  v_quando := case
    when p_feito_em is null or p_feito_em = v_hoje then now()
    else (p_feito_em + time '12:00') at time zone 'America/Sao_Paulo'
  end;

  insert into public.influenciador_contatos (prospecto_id, canal, resposta, nota, retornar_em, etapa, feito_em)
  values (p_prospecto_id, p_canal, p_resposta, nullif(trim(p_nota), ''), p_retornar_em, v_nova, v_quando)
  returning id into v_id;

  update public.influenciador_prospectos
  set etapa = v_nova,
      retornar_em = p_retornar_em,
      responsavel_id = coalesce(responsavel_id, auth.uid())
  where id = p_prospecto_id;

  return v_id;
end;
$$;

comment on function public.registrar_contato_prospecto(uuid, text, text, text, date, date, public.etapa_prospeccao) is
  'Grava um contato da prospecção e atualiza etapa, retorno e responsável do perfil (RLS da equipe).';

-- Influenciador cadastrado com o mesmo Instagram: o perfil da prospecção fecha e fica ligado à ficha.
create or replace function public.ligar_prospecto_ao_influenciador()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.influenciador_prospectos
  set influenciador_id = new.id,
      etapa = 'fechado',
      retornar_em = null
  where instagram = new.instagram and influenciador_id is null;
  return null;
end;
$$;

create trigger influenciadores_ligar_prospecto
  after insert or update of instagram on public.influenciadores
  for each row when (new.instagram is not null)
  execute function public.ligar_prospecto_ao_influenciador();

-- -----------------------------------------------------------------------------
-- Segurança
-- -----------------------------------------------------------------------------

alter table public.influenciador_prospectos enable row level security;
alter table public.influenciador_contatos enable row level security;

create policy "Equipe vê a prospecção"
  on public.influenciador_prospectos for select to authenticated
  using ((select public.eh_membro_equipe()));

create policy "Equipe adiciona perfis à prospecção"
  on public.influenciador_prospectos for insert to authenticated
  with check ((select public.eh_membro_equipe()));

create policy "Equipe atualiza a prospecção"
  on public.influenciador_prospectos for update to authenticated
  using ((select public.eh_membro_equipe()))
  with check ((select public.eh_membro_equipe()));

create policy "Administradores excluem perfis da prospecção"
  on public.influenciador_prospectos for delete to authenticated
  using ((select public.eh_admin()));

create policy "Equipe vê os contatos da prospecção"
  on public.influenciador_contatos for select to authenticated
  using ((select public.eh_membro_equipe()));

-- Cada um registra os próprios contatos (o autor é sempre quem está logado).
create policy "Equipe registra os próprios contatos"
  on public.influenciador_contatos for insert to authenticated
  with check ((select public.eh_membro_equipe()) and autor_id = (select auth.uid()));

-- Apagar um contato: quem registrou ou um administrador. Ninguém edita o histórico.
create policy "Autor ou administrador apaga um contato"
  on public.influenciador_contatos for delete to authenticated
  using ((select public.eh_membro_equipe()) and (autor_id = (select auth.uid()) or (select public.eh_admin())));

revoke all on public.influenciador_prospectos, public.influenciador_contatos, public.vw_influenciador_prospectos from anon, authenticated;
grant select, insert, update, delete on public.influenciador_prospectos to authenticated, service_role;
grant select, insert, delete on public.influenciador_contatos to authenticated;
grant select, insert, update, delete on public.influenciador_contatos to service_role;
grant select on public.vw_influenciador_prospectos to authenticated, service_role;

revoke execute on function
  public.registrar_contato_prospecto(uuid, text, text, text, date, date, public.etapa_prospeccao),
  public.ligar_prospecto_ao_influenciador()
from public, anon, authenticated;

grant execute on function public.registrar_contato_prospecto(uuid, text, text, text, date, date, public.etapa_prospeccao) to authenticated;

-- -----------------------------------------------------------------------------
-- Primeira lista (Curso Sopro Dourado, 39 perfis)
-- Foi carregada direto no banco de produção junto com esta migration. As linhas não ficam
-- neste arquivo: o repositório é público e a lista de prospecção é dado da loja.
-- -----------------------------------------------------------------------------

-- Quem já é influenciador do programa entra na prospecção como "Fechado" e ligado à ficha.
update public.influenciador_prospectos p
set influenciador_id = i.id, etapa = 'fechado', retornar_em = null
from public.influenciadores i
where i.instagram = p.instagram and p.influenciador_id is null;
