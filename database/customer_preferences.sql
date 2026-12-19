-- Durable, explicitly stated customer preferences keyed to the authenticated app user.
create table if not exists public.customer_preferences (
    user_id text primary key,
    preferences jsonb not null default '{}'::jsonb,
    updated_at timestamptz not null default now()
);

grant select, insert, update on table public.customer_preferences to service_role;
