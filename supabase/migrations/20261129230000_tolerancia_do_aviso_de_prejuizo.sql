-- =============================================================================
-- Mercado Livre › conferência de vendas: tolerância do aviso de prejuízo
--
-- Pedido do dono da loja (2026-11-29): não avisar no WhatsApp por causa de centavos — um
-- produto vendido no Full fecha 1 centavo no vermelho a cada venda. O aviso só sai quando o
-- prejuízo da venda (ou de um produto dela) PASSAR da tolerância. Começa em R$ 0,50 e pode ser
-- mudada em Mercado Livre › Avisos e ajustes (0 = avisa qualquer centavo).
--
-- Só o aviso muda: o painel continua mostrando como prejuízo qualquer resultado negativo.
-- =============================================================================

alter table public.ml_conferencia
  add column aviso_tolerancia numeric(10,2) not null default 0.50
  constraint ml_conferencia_tolerancia_check check (aviso_tolerancia >= 0 and aviso_tolerancia <= 100000);

comment on column public.ml_conferencia.aviso_tolerancia is 'O aviso de prejuízo no WhatsApp só sai quando o prejuízo passar deste valor (0 = qualquer centavo).';

-- A tela (admin) muda a tolerância junto com os números do aviso.
grant update (aviso_tolerancia) on public.ml_conferencia to authenticated;
