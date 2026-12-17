-- Add the explicit sent/accepted order workflow to an existing database.
-- Drop the old check first; otherwise the data migration to `confirmed`
-- is rejected by the old constraint.
alter table public.orders drop constraint if exists orders_status_check;

update public.orders set status = 'confirmed' where status = 'submitted';

alter table public.orders add constraint orders_status_check
    check (status in ('sent', 'confirmed', 'preparing', 'ready', 'completed', 'cancelled'));
alter table public.orders alter column status set default 'sent';
