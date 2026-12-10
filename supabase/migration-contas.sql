-- Theus Systems — migração: contas de cliente + pedido por ticket.
-- Rode no SQL Editor do projeto Supabase da loja (idempotente: pode rodar
-- de novo sem duplicar). Depois de rodar, confira em
-- Integrations/Data API (ou Project Settings -> API) se as tabelas novas
-- customers e customer_sessions estão EXPOSTAS na Data API, como as demais
-- tabelas da loja — sem isso a API server-side recebe 404 do PostgREST.
-- Senha nunca é guardada em texto puro (hash scrypt) e sessão guarda só o
-- hash sha256 do token do cookie.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------- clientes
create table if not exists public.customers (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  -- sempre minúsculo (a API normaliza); único = uma conta por e-mail
  email text not null unique check (email = lower(email)),
  password_hash text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.customer_sessions (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers (id) on delete cascade,
  -- só o hash sha256 do token que vai no cookie HttpOnly
  token_hash text not null unique,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_customer_sessions_customer
  on public.customer_sessions (customer_id);
create index if not exists idx_customer_sessions_expires
  on public.customer_sessions (expires_at);

-- ------------------------------------------- pedidos: vínculo e dados ticket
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

create index if not exists idx_orders_customer
  on public.orders (customer_id);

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

drop trigger if exists trg_customers_updated_at on public.customers;
create trigger trg_customers_updated_at
  before update on public.customers
  for each row execute function public.set_updated_at();

-- --------------------------------------------------------------------- RLS
-- Sem política pública: anon/authenticated não leem nem escrevem contas ou
-- sessões. Só a API server-side (service_role) acessa, e ela ignora RLS,
-- mas ainda precisa de privilégio nas tabelas via Data API (PostgREST).
alter table public.customers enable row level security;
alter table public.customer_sessions enable row level security;

revoke all on public.customers, public.customer_sessions
  from anon, authenticated;

grant usage on schema public to service_role;
grant all on public.customers, public.customer_sessions to service_role;

-- Recarrega o cache de schema do PostgREST para enxergar tabelas/colunas novas.
notify pgrst, 'reload schema';
