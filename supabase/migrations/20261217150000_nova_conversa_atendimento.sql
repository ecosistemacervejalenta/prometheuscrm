-- =============================================================================
-- PROMETHEUS CRM · ATENDIMENTO — NOVA CONVERSA PELO NÚMERO
--   A equipe chama pelo WhatsApp da loja um número que nunca escreveu: em
--   Atendimento › "Nova conversa" digita o número (e, se quiser, o nome); o CRM
--   confere na uazapi se o número tem WhatsApp e abre (ou reaproveita) a
--   conversa com quem chamou como responsável. A mensagem é enviada depois,
--   pelo preparar_envio_whatsapp de sempre.
--   Mesma lógica do abrir_conversa_campanha e do abrir_conversa_carrinho.
-- =============================================================================

-- p_whatsapp: número como foi digitado (com DDD; DDI opcional).
-- p_chatid:   JID conferido na uazapi — obrigatório só quando o número ainda não
--             conversa com a loja (o WhatsApp pode registrar o celular sem o 9º dígito).
-- p_nome:     nome para a lista de conversas; só preenche contato sem nome.
create or replace function public.abrir_conversa_whatsapp(p_whatsapp text, p_chatid text default null, p_nome text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_eu      uuid := auth.uid();
  v_numero  text := public.whatsapp_canonico(public.normalizar_whatsapp(p_whatsapp));
  v_nome    text := nullif(left(regexp_replace(trim(coalesce(p_nome, '')), '\s+', ' ', 'g'), 80), '');
  v_contato public.whatsapp_contatos;
  v_atend   public.atendimentos;
begin
  if v_eu is null or not public.eh_membro_equipe() then
    raise exception 'Faça login para conversar com o cliente.' using errcode = 'P0001';
  end if;
  if coalesce(v_numero, '') !~ '^[0-9]{12,15}$' then
    raise exception 'Número inválido. Digite com DDD, por exemplo (11) 98765-4321.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.perfis where whatsapp = v_numero) then
    raise exception 'Este número é de alguém da equipe — o Atendimento não abre conversa com ele.' using errcode = 'P0001';
  end if;

  select * into v_contato
  from public.whatsapp_contatos
  where whatsapp = v_numero
  order by atualizado_em desc
  limit 1;

  if v_contato.id is null then
    if coalesce(p_chatid, '') !~ '^[0-9]{8,15}@s\.whatsapp\.net$' then
      raise exception 'Não foi possível achar este número no WhatsApp.' using errcode = 'P0001';
    end if;
    -- Mesma trava do registrar_mensagem_whatsapp: o webhook não cria a conversa em paralelo.
    perform pg_advisory_xact_lock(hashtext('whatsapp:' || p_chatid));
    insert into public.whatsapp_contatos (chatid, whatsapp, nome)
    values (p_chatid, v_numero, v_nome)
    on conflict (chatid) do update
      set whatsapp = coalesce(public.whatsapp_contatos.whatsapp, excluded.whatsapp),
          nome     = coalesce(public.whatsapp_contatos.nome, excluded.nome)
    returning * into v_contato;
  else
    perform pg_advisory_xact_lock(hashtext('whatsapp:' || v_contato.chatid));
    if v_contato.nome is null and v_nome is not null then
      update public.whatsapp_contatos set nome = v_nome where id = v_contato.id returning * into v_contato;
    end if;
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
    update public.atendimentos set responsavel_id = v_eu, status = 'em_atendimento' where id = v_atend.id
    returning * into v_atend;
    insert into public.atendimento_eventos (atendimento_id, tipo, autor_id, para_id)
    values (v_atend.id, 'assumido', v_eu, v_eu);
  end if;

  return jsonb_build_object(
    'atendimento_id', v_atend.id,
    'contato_id', v_contato.id,
    'chatid', v_contato.chatid,
    -- Outra pessoa já atende este cliente: a conversa continua com ela.
    'responsavel_id', v_atend.responsavel_id
  );
end;
$$;

comment on function public.abrir_conversa_whatsapp(text, text, text) is
  'Atendimento › Nova conversa: abre (ou reaproveita) a conversa com um número digitado pela equipe, com quem chamou como responsável.';

revoke execute on function public.abrir_conversa_whatsapp(text, text, text) from public, anon;
grant execute on function public.abrir_conversa_whatsapp(text, text, text) to authenticated, service_role;
