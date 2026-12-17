-- Roll back the sent/confirmed workflow only if the legacy schema is required.
update public.orders set status = 'submitted' where status in ('sent', 'confirmed');
alter table public.orders drop constraint if exists orders_status_check;
alter table public.orders add constraint orders_status_check check (status in ('submitted', 'preparing', 'ready', 'completed', 'cancelled'));
alter table public.orders alter column status set default 'submitted';
