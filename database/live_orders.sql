alter table public.orders add column if not exists table_number integer check (table_number > 0);
alter table public.orders add column if not exists estimated_minutes integer check (estimated_minutes between 1 and 240);
alter table public.menu_items add column if not exists name_ar text;
alter table public.menu_items add column if not exists description_ar text;
alter table public.menu_items add column if not exists available boolean not null default true;
create or replace function public.create_table_order(p_user_id text, p_items jsonb, p_table integer)
returns table (id uuid)
language plpgsql
security invoker
as $$
declare
    new_order_id uuid;
begin
    if nullif(trim(p_user_id), '') is null then
        raise exception 'user_id is required';
    end if;
    if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
        raise exception 'at least one order item is required';
    end if;

    insert into public.orders (user_id, table_number, status) values (trim(p_user_id), p_table, 'sent')
    returning orders.id into new_order_id;

    insert into public.order_items (order_id, name, quantity, customizations)
    select new_order_id,
        item->>'name',
        (item->>'quantity')::integer,
        coalesce(item->'customizations', '[]'::jsonb)
    from jsonb_array_elements(p_items) as item;

    return query select new_order_id;
end;
$$;

grant execute on function public.create_table_order(text, jsonb, integer) to service_role;
