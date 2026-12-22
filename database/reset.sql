-- DANGER: permanently deletes all Celia data. Shared extensions remain.
begin;
drop function if exists public.advance_timed_orders();
drop function if exists public.create_table_order(text, jsonb, integer);
drop function if exists public.match_menu_items(
    extensions.vector(768),
    double precision,
    integer
);
drop function if exists public.match_menu_items(
    extensions.vector(768), double precision, integer, text, numeric, numeric,
    integer, integer, boolean, text, text[]
);
drop function if exists public.match_menu_items(
    extensions.vector(768), double precision, integer, text, numeric, numeric,
    integer, integer, boolean, text, text, text[]
);
drop function if exists public.match_menu_items(
    extensions.vector(768), double precision, integer, text, numeric, numeric,
    integer, integer, boolean, text[]
);
drop function if exists public.update_menu_item_calories(text, integer, text);
drop function if exists public.create_order(text, jsonb);
drop function if exists public.upsert_conversation(text, text, text, jsonb);
drop table if exists public.order_items;
drop table if exists public.orders;
drop table if exists public.customer_favorites;
drop table if exists public.customer_preferences;
drop table if exists public.customer_profiles;
drop table if exists public.conversations;
drop table if exists public.menu_items;
drop table if exists public.pipeline_runs;

drop table if exists public.dining_tables;

notify pgrst, 'reload schema';
commit;
