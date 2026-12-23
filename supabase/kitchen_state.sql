-- Run once in the Supabase SQL Editor before enabling account sync.
begin;

create table if not exists public.kitchen_state (
    user_id uuid primary key references auth.users(id) on delete cascade,
    pantry jsonb not null default '[]'::jsonb,
    cooking_history jsonb not null default '[]'::jsonb,
    version bigint not null default 1 check (version >= 1),
    updated_at timestamptz not null default now(),
    check (jsonb_typeof(pantry) = 'array'),
    check (jsonb_typeof(cooking_history) = 'array'),
    check (octet_length(pantry::text) + octet_length(cooking_history::text) <= 1048576)
);
alter table public.kitchen_state enable row level security;
revoke all on public.kitchen_state from public, anon, authenticated;
grant select, insert, update on public.kitchen_state to authenticated;

drop policy if exists kitchen_read_own on public.kitchen_state;
create policy kitchen_read_own on public.kitchen_state for select to authenticated
    using ((select auth.uid()) = user_id);
drop policy if exists kitchen_insert_own on public.kitchen_state;
create policy kitchen_insert_own on public.kitchen_state for insert to authenticated
    with check ((select auth.uid()) = user_id);
drop policy if exists kitchen_update_own on public.kitchen_state;
create policy kitchen_update_own on public.kitchen_state for update to authenticated
    using ((select auth.uid()) = user_id)
    with check ((select auth.uid()) = user_id);

commit;
