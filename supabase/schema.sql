-- ============================================================
-- ZeroCut — Supabase schema (Phase 1)
-- Run this whole file in the Supabase SQL Editor.
-- Safe to re-run: uses IF NOT EXISTS / CREATE OR REPLACE / DROP POLICY IF EXISTS.
-- ============================================================

create extension if not exists "pgcrypto";

-- ============================================================
-- public.users — profile row auto-created on signup (see trigger below)
-- ============================================================
create table if not exists public.users (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  full_name text,
  avatar_url text,
  plan text not null default 'free',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ============================================================
-- public.credits — server-managed balance (3 free credits on signup)
-- NOTE: no client-writable policy on balance (see RLS below).
-- ============================================================
create table if not exists public.credits (
  user_id uuid primary key references public.users(id) on delete cascade,
  balance int not null default 3 check (balance >= 0),
  monthly_allowance int not null default 3 check (monthly_allowance >= 0),
  reset_at timestamptz,
  updated_at timestamptz not null default now()
);

-- ============================================================
-- public.projects — project metadata only (never video files)
-- ============================================================
create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  name text not null,
  duration_sec numeric,
  meta jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists projects_user_id_idx on public.projects (user_id, updated_at desc);

-- ============================================================
-- public.usage_logs — audit trail for credit-consuming actions
-- ============================================================
create table if not exists public.usage_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  action text not null,
  provider text,
  audio_sec numeric,
  credits_used int not null default 0,
  status text not null default 'ok',
  created_at timestamptz not null default now()
);

create index if not exists usage_logs_user_id_idx on public.usage_logs (user_id, created_at desc);

-- ============================================================
-- Signup trigger: auto-create users + credits (balance = 3)
-- ============================================================
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.users (id, email, full_name, avatar_url)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name', ''),
    coalesce(new.raw_user_meta_data ->> 'avatar_url', '')
  )
  on conflict (id) do nothing;

  insert into public.credits (user_id, balance, monthly_allowance)
  values (new.id, 3, 3)
  on conflict (user_id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ============================================================
-- Atomic credit deduction RPC.
-- Call from the API worker (service role) with p_user_id = caller's id.
-- Returns the new balance; NULL when balance is 0 (or row missing).
-- ============================================================
create or replace function public.deduct_credit(p_user_id uuid)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  new_balance int;
begin
  update public.credits
  set balance = balance - 1, updated_at = now()
  where user_id = p_user_id and balance >= 1
  returning balance into new_balance;

  return new_balance;
end;
$$;

-- ============================================================
-- Row Level Security — users can only touch their own rows.
-- credits: SELECT-only for the owner. The balance can never be modified
-- directly by anon/authenticated clients (no UPDATE/INSERT policy);
-- only the service role (API worker) and the SECURITY DEFINER RPC above
-- can change it.
-- ============================================================
alter table public.users enable row level security;
alter table public.credits enable row level security;
alter table public.projects enable row level security;
alter table public.usage_logs enable row level security;

-- users: read/update own profile only
drop policy if exists users_select_own on public.users;
create policy users_select_own on public.users
  for select using (auth.uid() = id);

drop policy if exists users_update_own on public.users;
create policy users_update_own on public.users
  for update using (auth.uid() = id)
  with check (auth.uid() = id);

-- credits: owner can read, nobody (client-side) can write
drop policy if exists credits_select_own on public.credits;
create policy credits_select_own on public.credits
  for select using (auth.uid() = user_id);

-- projects: full CRUD on own rows
drop policy if exists projects_select_own on public.projects;
create policy projects_select_own on public.projects
  for select using (auth.uid() = user_id);

drop policy if exists projects_insert_own on public.projects;
create policy projects_insert_own on public.projects
  for insert with check (auth.uid() = user_id);

drop policy if exists projects_update_own on public.projects;
create policy projects_update_own on public.projects
  for update using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists projects_delete_own on public.projects;
create policy projects_delete_own on public.projects
  for delete using (auth.uid() = user_id);

-- usage_logs: owner can read; inserts come from the service role only
drop policy if exists usage_logs_select_own on public.usage_logs;
create policy usage_logs_select_own on public.usage_logs
  for select using (auth.uid() = user_id);

-- ============================================================
-- Phase 1 security locks — least privilege enforcement
-- Prevent anon/authenticated clients from invoking deduct_credit
-- directly or escalating their own plan column.
-- ============================================================
REVOKE ALL ON FUNCTION public.deduct_credit(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.deduct_credit(uuid) TO service_role;

REVOKE UPDATE (plan) ON public.users FROM authenticated, anon;

-- ============================================================
-- Atomic credit refund RPC (service_role only).
-- Call from the API worker if all AI providers fail after deduction.
-- Returns the updated balance (or NULL if the credits row is missing).
-- ============================================================
create or replace function public.refund_credit(p_user_id uuid)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  new_balance int;
begin
  update public.credits
  set balance = balance + 1, updated_at = now()
  where user_id = p_user_id
  returning balance into new_balance;

  return new_balance;
end;
$$;

REVOKE ALL ON FUNCTION public.refund_credit(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.refund_credit(uuid) TO service_role;

-- ============================================================
-- Phase 5: public.billing_events — webhook idempotency & audit log
-- RLS enabled with zero client policies: service_role read/write only.
-- ============================================================
create table if not exists public.billing_events (
  id text primary key, -- provider event ID / deterministic idempotency key
  user_id uuid references public.users(id) on delete set null,
  provider text not null, -- 'razorpay' | 'lemonsqueezy' | 'google_play'
  event_type text not null,
  payload jsonb,
  created_at timestamptz not null default now()
);

create index if not exists billing_events_user_id_idx on public.billing_events (user_id, created_at desc);

alter table public.billing_events enable row level security;
revoke all on public.billing_events from anon, authenticated;

-- ============================================================
-- Phase 5: public.funnel_events — privacy-safe 5-event funnel metrics
-- RLS enabled with zero client policies: service_role write only.
-- ============================================================
create table if not exists public.funnel_events (
  id uuid primary key default gen_random_uuid(),
  event text not null check (
    event in ('visited', 'uploaded_video', 'generated_preview', 'clicked_export', 'hit_paywall')
  ),
  session_id text,
  meta jsonb,
  created_at timestamptz not null default now()
);

create index if not exists funnel_events_event_created_idx on public.funnel_events (event, created_at desc);

alter table public.funnel_events enable row level security;
revoke all on public.funnel_events from anon, authenticated;

-- ============================================================
-- Security Hardening: 3-Free-Edit Lock & Lifetime Owner Access
-- ============================================================
alter table public.users drop constraint if exists users_plan_check;
alter table public.users
  add constraint users_plan_check check (plan in ('free', 'pro', 'lifetime'));

alter table public.users add column if not exists canonical_email text;
create index if not exists idx_users_canonical_email on public.users (canonical_email);

alter table public.usage_logs add column if not exists ip_hash text;
create index if not exists idx_usage_logs_ip_hash_created
  on public.usage_logs (ip_hash, created_at desc)
  where ip_hash is not null and action = 'ai_analyze';

create table if not exists public.free_credit_grants (
  id uuid primary key default gen_random_uuid(),
  canonical_email text unique not null,
  ip_hash text,
  granted_user_id uuid not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_free_credit_grants_ip_created
  on public.free_credit_grants (ip_hash, created_at desc)
  where ip_hash is not null;

alter table public.free_credit_grants enable row level security;
revoke all on public.free_credit_grants from public, anon, authenticated;
grant all on public.free_credit_grants to service_role;

create or replace function public.grant_initial_free_credits(
  p_user_id uuid,
  p_canonical_email text,
  p_ip_hash text,
  p_initial_credits int default 3,
  p_max_per_ip int default 2
)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  v_existing_balance int;
  v_canonical text := lower(trim(coalesce(p_canonical_email, '')));
  v_ip text := nullif(trim(coalesce(p_ip_hash, '')), '');
  v_email_exists boolean := false;
  v_ip_count int := 0;
  v_initial int := greatest(0, coalesce(p_initial_credits, 3));
  v_max_ip int := greatest(1, coalesce(p_max_per_ip, 2));
begin
  select balance into v_existing_balance
  from public.credits
  where user_id = p_user_id;

  if found then
    return v_existing_balance;
  end if;

  if v_canonical = '' then
    insert into public.credits (user_id, balance, monthly_allowance)
    values (p_user_id, 0, 0)
    on conflict (user_id) do nothing;

    select balance into v_existing_balance from public.credits where user_id = p_user_id;
    return coalesce(v_existing_balance, 0);
  end if;

  select exists(
    select 1 from public.free_credit_grants where canonical_email = v_canonical
  ) into v_email_exists;

  if v_ip is not null then
    select count(*)::int into v_ip_count
    from public.free_credit_grants
    where ip_hash = v_ip
      and created_at >= now() - interval '30 days';
  end if;

  if v_email_exists or (v_ip is not null and v_ip_count >= v_max_ip) then
    insert into public.credits (user_id, balance, monthly_allowance)
    values (p_user_id, 0, 0)
    on conflict (user_id) do nothing;

    select balance into v_existing_balance from public.credits where user_id = p_user_id;
    return coalesce(v_existing_balance, 0);
  end if;

  insert into public.free_credit_grants (canonical_email, ip_hash, granted_user_id)
  values (v_canonical, v_ip, p_user_id)
  on conflict (canonical_email) do nothing;

  if found then
    insert into public.credits (user_id, balance, monthly_allowance)
    values (p_user_id, v_initial, v_initial)
    on conflict (user_id) do nothing;
  else
    insert into public.credits (user_id, balance, monthly_allowance)
    values (p_user_id, 0, 0)
    on conflict (user_id) do nothing;
  end if;

  select balance into v_existing_balance from public.credits where user_id = p_user_id;
  return coalesce(v_existing_balance, 0);
end;
$$;

create or replace function public.deduct_credit_atomic(p_user_id uuid)
returns table(success boolean, remaining int)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_new_balance int;
  v_cur_balance int;
begin
  update public.credits
  set balance = balance - 1, updated_at = now()
  where user_id = p_user_id and balance > 0
  returning balance into v_new_balance;

  if found then
    return query select true, v_new_balance;
    return;
  end if;

  select balance into v_cur_balance from public.credits where user_id = p_user_id;
  return query select false, coalesce(v_cur_balance, 0);
end;
$$;

create or replace function public.refund_credit_atomic(p_user_id uuid)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  v_new_balance int;
begin
  update public.credits
  set balance = balance + 1, updated_at = now()
  where user_id = p_user_id
  returning balance into v_new_balance;

  return v_new_balance;
end;
$$;

revoke all on function public.grant_initial_free_credits(uuid, text, text, int, int) from public, anon, authenticated;
grant execute on function public.grant_initial_free_credits(uuid, text, text, int, int) to service_role;

revoke all on function public.deduct_credit_atomic(uuid) from public, anon, authenticated;
grant execute on function public.deduct_credit_atomic(uuid) to service_role;

revoke all on function public.refund_credit_atomic(uuid) from public, anon, authenticated;
grant execute on function public.refund_credit_atomic(uuid) to service_role;

revoke insert, update, delete on public.credits from anon, authenticated;
