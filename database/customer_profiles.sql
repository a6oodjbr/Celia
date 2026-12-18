-- Customer identity used by the simple phone + birth-date sign in flow.
create table if not exists public.customer_profiles (
    id uuid primary key default gen_random_uuid(),
    name text not null,
    phone text not null unique,
    birth_date_hash text not null,
    created_at timestamptz not null default now()
);

create unique index if not exists customer_profiles_phone_idx
on public.customer_profiles (phone);

grant select, insert on table public.customer_profiles to service_role;
