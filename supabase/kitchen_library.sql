-- Upgrade the existing kitchen_state table. Existing pantry and history are preserved.
begin;

alter table public.kitchen_state
    add column if not exists saved_recipes jsonb not null default '[]'::jsonb,
    add column if not exists preferences jsonb not null default '{}'::jsonb;

alter table public.kitchen_state
    drop constraint if exists kitchen_saved_recipes_shape,
    drop constraint if exists kitchen_preferences_shape;

alter table public.kitchen_state
    add constraint kitchen_saved_recipes_shape check (
        jsonb_typeof(saved_recipes) = 'array'
        and octet_length(saved_recipes::text) <= 1048576
    ),
    add constraint kitchen_preferences_shape check (
        jsonb_typeof(preferences) = 'object'
        and octet_length(preferences::text) <= 8192
    );

-- Existing row-level ownership policies remain in force for the new columns.
alter table public.kitchen_state enable row level security;

commit;
