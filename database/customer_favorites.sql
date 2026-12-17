create table if not exists public.customer_favorites (
    user_id text not null,
    menu_item_id text not null references public.menu_items(id) on delete cascade,
    created_at timestamptz not null default now(),
    primary key (user_id, menu_item_id)
);
grant select, insert, update, delete on table public.customer_favorites to service_role;
