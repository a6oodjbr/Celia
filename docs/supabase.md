# Supabase menu vector store

1. Create a Supabase project.
2. Run [`src/infrastructure/database/menu.sql`](../src/infrastructure/database/menu.sql) in the Supabase SQL Editor.
3. Copy `.env.example` to `.env` and fill in the project URL and service-role key.
4. Run `python main.py`.

The CLI asks for a user ID. When the guest explicitly submits a non-empty
order, the app saves the user ID and item snapshots (name, quantity, and
customizations) to `public.orders` and `public.order_items` before confirming
the order. Run `menu.sql` again on an existing project to create these tables
and the atomic `create_order` function. Each chat session also upserts a
summary to `public.conversations` after every completed message, including the
guest's allergy profile. The session is identified by `(user_id, session_id)`.

`src/infrastructure/database/reset.sql` is an optional destructive teardown
script. It removes the menu, pipeline-run, and order tables plus project RPCs;
it does not remove the shared extensions or unrelated Supabase objects.

The scraper writes the processed menu to `data/main/menu.json`. When the
required environment variables are present, it also embeds the processed menu items
with the model configured by `EMBEDDING_MODEL` through Sentence Transformers and synchronizes them
with `public.menu_items` by `id`: new items are inserted, existing items are
updated, and items missing from the latest non-empty scrape are removed. Embeddings
use the dimension configured by `EMBEDDING_DIMENSIONS` and use CUDA
automatically when an NVIDIA GPU and CUDA-enabled PyTorch are available.

Each pipeline execution writes one high-level summary row to
`public.pipeline_runs`. It includes the run folder identifier, start and completion
dates, terminal status, scraped/processed/rejected/synchronized item counts,
category count, and an error message when the run fails. Rejected items are
scraped records removed during processing, such as duplicate records. Database
summary writes are best-effort;
local `scraping.log` and `errors.log` files remain available if Supabase is
unavailable. Existing per-message rows in `public.pipeline_logs` are not used by
new runs and can be retained or removed separately.

Set `EMBEDDING_DEVICE=cuda` to require GPU execution, or leave it as `auto` to
fall back to CPU when CUDA is unavailable. Set `EMBEDDING_BATCH_SIZE` to tune
indexing throughput.

The retrieval service exposes `retrieve_menu(query, filters, k=None)`.
It performs semantic vector search and metadata filtering in the same Supabase
query. `k` controls the maximum number of retrieved menu items; when omitted,
the `SEARCH_DEFAULT_LIMIT` setting is used. Supported filters are `category`,
`price`, `min_price`, `max_price`, `min_calories`, `max_calories`, `popular`,
and `tags`.

When no item matches both the semantic query and the filters, the function does
not silently return filter-violating recommendations. An exact `price` filter
may use a symmetric one-dollar interval relaxation; this is explicitly labelled
as a non-compliant fallback. Other constrained searches return an empty result
when no compliant item is available. Its response includes
`results`, `matched_query`, `matched_filters`, `filter_compliant`,
`fallback_used`, and `status`, so callers can distinguish compliant results
from explicitly labelled alternatives. Applications must not present a
fallback as satisfying the requested filters; `filter_compliant` is false for
the price-interval fallback.

Run `src/infrastructure/database/menu.sql` again after upgrading. The script
removes legacy RPC overloads and keeps only the filtered semantic RPC.

`EMBEDDING_DIMENSIONS` must match the `vector(...)` dimensions in
`src/infrastructure/database/menu.sql`. If `public.menu_items` already exists with a different vector dimension, recreate
or migrate that table before running the new indexer. Existing vectors cannot be
reused because they were produced by a different model.

For an existing 384-dimensional installation, run this migration in Supabase
SQL Editor, then run `python main.py` to recreate the embeddings:

```sql
drop function if exists public.match_menu_items(extensions.vector(384), double precision, integer);
alter table public.menu_items alter column embedding drop not null;
alter table public.menu_items
    alter column embedding type extensions.vector(768)
    using null;
```

After indexing completes, restore the constraint:

```sql
alter table public.menu_items alter column embedding set not null;
```

Keep the service-role key server-side; never expose or commit it.

The optional `diagnostics=True` argument records the initial candidate IDs,
the final reranked IDs, and the selected reranker without changing the normal
response shape. `candidate_count` can be supplied for offline candidate-pool
experiments; production defaults remain overfetching based on `k`. Use
`python evaluation.py` for the positive-query macro metrics and
`python evaluation.py --candidate-experiment` for candidate counts 20, 30, 50,
75, and 100. The enhanced reranker is the production default after improving
the untouched Top-5 and Top-10 benchmark metrics; the baseline remains
available for comparison. Top-5 and Top-10 are evaluated using their actual
benchmark cutoffs; negative queries are reported separately.
