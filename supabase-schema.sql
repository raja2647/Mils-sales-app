create table if not exists public.sales_entries (
  id text primary key,
  customer_name text not null,
  product_id text not null,
  quantity integer not null check (quantity > 0),
  rate numeric not null check (rate >= 0),
  paid_amount numeric not null default 0 check (paid_amount >= 0),
  sale_date date not null,
  note text,
  auto boolean not null default false,
  settled boolean not null default false,
  created_at timestamptz not null default now()
);

alter table public.sales_entries enable row level security;

drop policy if exists "Temporary app access"
on public.sales_entries
;

drop policy if exists "Authenticated users can use sales entries"
on public.sales_entries;

create policy "Authenticated users can use sales entries"
on public.sales_entries
for all
to authenticated
using (true)
with check (true);

create index if not exists sales_entries_sale_date_idx
on public.sales_entries (sale_date);

create index if not exists sales_entries_customer_name_idx
on public.sales_entries (customer_name);
