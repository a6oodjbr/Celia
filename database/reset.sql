drop function if exists public.create_table_order(text, jsonb, integer);
-- DANGER: This permanently deletes all menu data, pipeline history, and the
-- search functions created by menu.sql.
--
-- This script only removes objects owned by this project. It does not remove
-- the shared `vector` extension or unrelated objects in the public schema.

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
drop function if exists public.update_menu_item_calories(text, integer, text);
drop function if exists public.create_order(text, jsonb);
drop function if exists public.upsert_conversation(text, text, text, jsonb);
drop table if exists public.order_items;
drop table if exists public.orders;
drop table if exists public.customer_favorites;
drop table if exists public.customer_profiles;
drop table if exists public.conversations;
drop table if exists public.menu_items;
drop table if exists public.pipeline_runs;

drop table if exists public.dining_tables;
