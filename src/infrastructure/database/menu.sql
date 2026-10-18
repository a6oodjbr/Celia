-- Create the vector extension if it doesn't exist
create extension if not exists vector with schema extensions;

create table if not exists public.menu_items (
    id text primary key,
    name text not null,
    slug text not null,
    category text not null,
    description text not null default '',
    price numeric(10, 2) not null default 0,
    calories integer not null default 0,
    image text not null default '',
    ingredients jsonb not null default '[]'::jsonb,
    tags jsonb not null default '[]'::jsonb,
    popular boolean not null default false,
    customizations jsonb not null default '[]'::jsonb,
    embedding extensions.vector(768) not null,
    updated_at timestamptz not null default now()
);

create index if not exists menu_items_embedding_idx
on public.menu_items using hnsw (embedding vector_cosine_ops);

create or replace function public.match_menu_items(
    query_embedding extensions.vector(768),
    match_threshold float default 0.2,
    match_count int default 10
)
returns table (
    id text, name text, slug text, category text, description text,
    price numeric, calories integer, image text, ingredients jsonb,
    tags jsonb, popular boolean, customizations jsonb, similarity float
)
language sql stable
as $$
    select menu_items.id, menu_items.name, menu_items.slug, menu_items.category,
        menu_items.description, menu_items.price, menu_items.calories,
        menu_items.image, menu_items.ingredients, menu_items.tags,
        menu_items.popular, menu_items.customizations,
        1 - (menu_items.embedding <=> query_embedding) as similarity
    from public.menu_items
    where 1 - (menu_items.embedding <=> query_embedding) >= match_threshold
    order by menu_items.embedding <=> query_embedding
    limit match_count;
$$;
