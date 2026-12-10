-- Theus Systems — schema do Supabase (idempotente: pode rodar de novo).
-- Aplique no SQL Editor do projeto Supabase da loja.
-- A API (api/*.js) acessa via REST com a service role key (server-side,
-- ignora RLS). O público (anon/authenticated) só lê produtos ativos.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------- produtos
create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  description text not null default '',
  category text not null default '',
  -- null = sob consulta (sem preço e sem checkout online)
  price_cents integer check (price_cents is null or price_cents >= 0),
  currency text not null default 'BRL',
  billing_period text not null default 'one_time'
    check (billing_period in ('one_time', 'monthly', 'quote')),
  checkout_enabled boolean not null default false,
  is_active boolean not null default true,
  sort_order integer not null default 0,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ----------------------------------------------------------------- pedidos
create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  status text not null default 'pending'
    check (status in ('pending', 'in_process', 'approved', 'rejected',
                      'cancelled', 'refunded', 'charged_back', 'expired')),
  customer_name text not null,
  customer_email text not null,
  discord_user_id text,
  guild_id text,
  total_cents integer not null check (total_cents >= 0),
  currency text not null default 'BRL',
  -- Só o hash (sha256 hex) do token público de consulta; nunca o token puro.
  public_token_hash text not null,
  mercadopago_preference_id text,
  mercadopago_payment_id text,
  payment_status text,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id) on delete cascade,
  product_id uuid references public.products (id) on delete set null,
  product_slug text not null,
  product_name text not null,
  unit_price_cents integer not null check (unit_price_cents >= 0),
  quantity integer not null check (quantity >= 1),
  subtotal_cents integer not null check (subtotal_cents >= 0),
  created_at timestamptz not null default now()
);

-- ------------------------------------------------------- licenças do bot
create table if not exists public.bot_licenses (
  id uuid primary key default gen_random_uuid(),
  guild_id text not null unique,
  discord_user_id text,
  status text not null default 'active'
    check (status in ('active', 'expired', 'suspended')),
  expires_at timestamptz not null,
  last_order_id uuid references public.orders (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ------------------------------------------------- idempotência do webhook
create table if not exists public.webhook_events (
  id uuid primary key default gen_random_uuid(),
  provider text not null default 'mercadopago',
  event_key text not null,
  payment_id text,
  topic text,
  payload jsonb not null default '{}'::jsonb,
  processed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (provider, event_key)
);

-- ---------------------------------------------------------------- clientes
-- Contas da loja (conta.html): senha só como hash scrypt; sessão guarda só
-- o hash sha256 do token do cookie. Ver supabase/migration-contas.sql.
create table if not exists public.customers (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  email text not null unique check (email = lower(email)),
  password_hash text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.customer_sessions (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers (id) on delete cascade,
  token_hash text not null unique,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

-- Pedidos: vínculo com a conta e dados do pedido por ticket.
alter table public.orders
  add column if not exists customer_id uuid
    references public.customers (id) on delete set null;
alter table public.orders
  add column if not exists discord_username text;
alter table public.orders
  add column if not exists ticket_subject text;
alter table public.orders
  add column if not exists ticket_note text;
alter table public.orders
  add column if not exists source text not null default 'checkout';

-- Fila site -> bot do Discord: tipo do ticket e canal criado pelo bot.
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

-- ----------------------------------------------------------------- índices
create index if not exists idx_products_active_sort
  on public.products (is_active, sort_order);
create index if not exists idx_orders_status_created
  on public.orders (status, created_at desc);
create index if not exists idx_orders_guild
  on public.orders (guild_id);
create index if not exists idx_orders_mp_payment
  on public.orders (mercadopago_payment_id);
create index if not exists idx_order_items_order
  on public.order_items (order_id);
create index if not exists idx_bot_licenses_expires
  on public.bot_licenses (expires_at);
create index if not exists idx_webhook_events_payment
  on public.webhook_events (payment_id);
create index if not exists idx_customer_sessions_customer
  on public.customer_sessions (customer_id);
create index if not exists idx_customer_sessions_expires
  on public.customer_sessions (expires_at);
create index if not exists idx_orders_customer
  on public.orders (customer_id);
create index if not exists idx_orders_ticket_queue
  on public.orders (ticket_status, created_at)
  where ticket_status = 'awaiting_bot';

-- ------------------------------------------------------------- updated_at
create or replace function public.set_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_products_updated_at on public.products;
create trigger trg_products_updated_at
  before update on public.products
  for each row execute function public.set_updated_at();

drop trigger if exists trg_orders_updated_at on public.orders;
create trigger trg_orders_updated_at
  before update on public.orders
  for each row execute function public.set_updated_at();

drop trigger if exists trg_customers_updated_at on public.customers;
create trigger trg_customers_updated_at
  before update on public.customers
  for each row execute function public.set_updated_at();

drop trigger if exists trg_bot_licenses_updated_at on public.bot_licenses;
create trigger trg_bot_licenses_updated_at
  before update on public.bot_licenses
  for each row execute function public.set_updated_at();

-- --------------------------------------------------------------------- RLS
alter table public.products enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.bot_licenses enable row level security;
alter table public.webhook_events enable row level security;
alter table public.customers enable row level security;
alter table public.customer_sessions enable row level security;

-- Público só lê produtos ativos. Nenhuma política nas demais tabelas:
-- anon/authenticated não leem nem escrevem pedidos, licenças ou eventos.
-- A service role (usada só no servidor) ignora RLS por design do Supabase.
drop policy if exists "public read active products" on public.products;
create policy "public read active products"
  on public.products
  for select
  to anon, authenticated
  using (is_active = true);

revoke all on public.orders, public.order_items, public.bot_licenses,
  public.webhook_events, public.customers, public.customer_sessions
  from anon, authenticated;
revoke insert, update, delete on public.products from anon, authenticated;
grant select on public.products to anon, authenticated;

-- A API server-side usa a chave secreta (service_role): ela ignora RLS,
-- mas ainda precisa de privilégio nas tabelas via Data API (PostgREST).
grant usage on schema public to service_role;
grant all on public.products, public.orders, public.order_items,
  public.bot_licenses, public.webhook_events, public.customers,
  public.customer_sessions to service_role;

-- -------------------------------------------------------------------- seed
-- Bot de tickets: R$ 12,90/mês por servidor, com checkout.
-- Demais: sob consulta (sem preço, checkout desligado).
insert into public.products
  (slug, name, description, category, price_cents, currency,
   billing_period, checkout_enabled, is_active, sort_order)
values
  ('bot-ticket-theus-systems',
   'Bot de Tickets — Theus Systems',
   'Bot de tickets para Discord com painel, categorias, claim, fechamento e transcript. Licença mensal por servidor (guild).',
   'bots', 1290, 'BRL', 'monthly', true, true, 1),
  ('painel-gestao-faccao-fivem',
   'Painel de Gestão de Facção FiveM',
   'Painel para organizar a gestão da facção no FiveM. Preço sob consulta — fale com a Theus Systems pelo Discord.',
   'fivem', null, 'BRL', 'quote', false, true, 2),
  ('sistema-logs-seguranca',
   'Sistema de Logs e Segurança',
   'Logs e segurança para sua operação. Preço sob consulta — fale com a Theus Systems pelo Discord.',
   'seguranca', null, 'BRL', 'quote', false, true, 3)
on conflict (slug) do update set
  name = excluded.name,
  description = excluded.description,
  category = excluded.category,
  price_cents = excluded.price_cents,
  currency = excluded.currency,
  billing_period = excluded.billing_period,
  checkout_enabled = excluded.checkout_enabled,
  is_active = excluded.is_active,
  sort_order = excluded.sort_order;
