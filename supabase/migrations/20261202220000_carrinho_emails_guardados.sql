-- =============================================================================
-- Carrinho abandonado: aba E-mails (o que saiu e o que vai sair)
--   Cada e-mail de recuperação passa a ser guardado exatamente como saiu (com o rodapé e o link
--   de descadastro), para a equipe ver na tela com a hora e o modelo que o cliente recebeu. Os
--   que saíram antes disto são buscados no Resend pela rodada (enquanto o Resend ainda os guarda).
--   A tela mostra o e-mail com os links desativados (um clique da equipe não pode contar como
--   clique do cliente nem descadastrá-lo).
--   LGPD: anonimizar o cliente apaga também os e-mails guardados dos carrinhos dele.
-- =============================================================================

alter table public.carrinho_envios add column if not exists html text;

comment on column public.carrinho_envios.html is 'E-mail: o HTML exatamente como saiu (nulo = ainda não guardado; vazio = não disponível: o Resend não tem mais ou o cliente foi anonimizado). Só a equipe vê, na aba E-mails, com os links desativados.';

-- Anonimizar o cliente: igual à de 20261202120000, apagando também os e-mails guardados.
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
    -- Os e-mails guardados como saíram (nome, itens e o link de descadastro dele).
    -- Vazio (não nulo): a rodada não volta a buscar no Resend.
    update public.carrinho_envios e set html = '' where e.carrinho_id = any (v_ids) and e.canal = 'email' and e.html is distinct from '';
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
