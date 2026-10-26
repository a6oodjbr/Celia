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
drop function if exists public.search_menu_items_exact(text, integer);
drop function if exists public.hybrid_search_menu_items(
    extensions.vector(768),
    text,
    double precision,
    integer,
    double precision,
    double precision
);

drop table if exists public.menu_items;
drop table if exists public.pipeline_runs;
