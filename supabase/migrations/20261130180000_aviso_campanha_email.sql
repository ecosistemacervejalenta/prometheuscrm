-- =============================================================================
-- Sino: aviso quando uma campanha de e-mail NÃO sai (status 'falhou').
--
-- Vale para qualquer motivo gravado em email_campanhas.erro: preço de produto da loja mudou ou
-- produto saiu da loja, Shopify fora por mais de 2 h, limite de contatos do Resend, ninguém pode
-- receber, Resend recusou… Recebem os administradores ativos e quem criou a campanha. O aviso
-- abre a campanha (/email/campanhas/<id>).
-- =============================================================================

alter table public.notificacoes
  add column email_campanha_id uuid references public.email_campanhas (id) on delete cascade;

comment on column public.notificacoes.email_campanha_id is 'Campanha de e-mail que não saiu: o aviso abre a campanha.';

create index notificacoes_email_campanha_idx on public.notificacoes (email_campanha_id) where email_campanha_id is not null;

alter table public.notificacoes drop constraint notificacoes_tipo_check;
alter table public.notificacoes add constraint notificacoes_tipo_check check (tipo in (
  'tarefa_atribuida', 'tarefa_comentario', 'tarefa_impedida', 'tarefa_desimpedida', 'tarefa_prazo', 'tarefa_concluida',
  'whatsapp_mensagem', 'atendimento_transferido', 'pix_recebido', 'estoque_olist', 'caixa_vencida', 'campanha_aprovada',
  'lote_sem_registro', 'email_campanha_falhou'
));

-- Uma vez por falha: só quando o status MUDA para 'falhou' (regravar o erro não repete o aviso).
create or replace function public.avisar_campanha_email_falhou()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.notificacoes (perfil_id, tipo, email_campanha_id, titulo, texto)
  select p.id,
         'email_campanha_falhou',
         new.id,
         left('Campanha de e-mail não saiu · ' || new.nome, 200),
         left(coalesce(nullif(btrim(new.erro), ''), 'Abra a campanha para ver o motivo.'), 300)
  from public.perfis p
  where p.ativo and (p.papel = 'admin' or p.id = new.criado_por);
  return new;
end;
$$;

comment on function public.avisar_campanha_email_falhou() is 'Gatilho: campanha de e-mail virou "falhou" → aviso no sino dos administradores e de quem criou.';

create trigger email_campanhas_aviso_falhou
  after update of status on public.email_campanhas
  for each row
  when (new.status = 'falhou' and old.status is distinct from 'falhou')
  execute function public.avisar_campanha_email_falhou();

revoke all on function public.avisar_campanha_email_falhou() from public, anon, authenticated;
