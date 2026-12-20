-- Only the API service role may read or issue table credentials.
create table if not exists public.dining_tables (
    table_number integer generated always as identity primary key,
    token uuid not null unique default gen_random_uuid()
);
alter table public.dining_tables enable row level security;
revoke all on public.dining_tables from public, anon, authenticated;
grant select, insert on public.dining_tables to service_role;
grant usage, select on sequence public.dining_tables_table_number_seq to service_role;
notify pgrst, 'reload schema';
