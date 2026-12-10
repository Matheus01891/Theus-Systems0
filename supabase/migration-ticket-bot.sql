-- Theus Systems — migração: fila de tickets site -> bot do Discord.
-- Rode no SQL Editor do projeto Supabase da loja (idempotente: pode rodar
-- de novo sem duplicar). Não cria tabela nova, só colunas em orders, então
-- não precisa mexer na exposição da Data API.
-- O site grava ticket_status='awaiting_bot'; o bot consulta /api/bot-tickets
-- (protegida por BOT_API_TOKEN), cria o canal privado no Discord e marca
-- ticket_status='open' com discord_channel_id e ticket_opened_at.

alter table public.orders
  add column if not exists ticket_type text not null default 'compra'
    check (ticket_type in ('compra', 'suporte'));
alter table public.orders
  add column if not exists discord_channel_id text;
alter table public.orders
  add column if not exists ticket_status text
    check (ticket_status in ('awaiting_bot', 'open', 'closed'));
alter table public.orders
  add column if not exists ticket_opened_at timestamptz;

-- Pedidos de ticket antigos (source='ticket') entram na fila se ainda não
-- tiverem status, para o bot abrir o canal quando estiver online.
update public.orders
  set ticket_status = 'awaiting_bot'
  where source = 'ticket' and ticket_status is null;

create index if not exists idx_orders_ticket_queue
  on public.orders (ticket_status, created_at)
  where ticket_status = 'awaiting_bot';

-- Recarrega o cache de schema do PostgREST para enxergar as colunas novas.
notify pgrst, 'reload schema';
