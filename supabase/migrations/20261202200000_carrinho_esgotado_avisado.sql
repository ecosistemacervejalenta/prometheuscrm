-- =============================================================================
-- Carrinho abandonado: a mensagem nunca oferece o que esgotou
--   Antes de cada mensagem (régua ou envio à mão) o servidor confere o estoque na Shopify: a
--   lista e o total levam só o que tem, o que esgotou vira um aviso com outras opções e, se
--   TUDO esgotou, sai um aviso (sem link de carrinho) uma vez só. Esta coluna guarda quando esse
--   aviso saiu: as próximas rotinas daquele carrinho não repetem.
-- =============================================================================

alter table public.carrinhos add column if not exists esgotado_avisado_em timestamptz;

comment on column public.carrinhos.esgotado_avisado_em is 'Quando o cliente recebeu o aviso de que tudo do carrinho esgotou (com outras opções). Preenchido, a régua não manda mais lembrete deste carrinho enquanto nada voltar ao estoque.';
