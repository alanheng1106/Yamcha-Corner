-- ============================================================
-- Smart Purchasing: AI drafts supplier orders, owner approves.
--
-- purchase_orders: one draft per supplier, status
--   draft -> approved -> sent -> delivered (+ rejected/cancelled)
-- purchase_order_items: one line per ingredient with the AI's
--   reasoning (need/have/order quantities), urgency and a
--   price-change flag.
-- receive_purchase_order(): marks delivered + adds stock via
--   add_stock() so the movement audit trail stays consistent.
--
-- RLS: everyone authenticated reads; only owners write
-- (same split as expenses, 20261204000000_expenses_recurring.sql).
-- ============================================================

create type public.purchase_status as enum (
  'draft', 'approved', 'sent', 'delivered', 'rejected', 'cancelled'
);

create type public.urgency_level as enum ('critical', 'soon', 'normal');

create table if not exists public.purchase_orders (
  id uuid primary key default gen_random_uuid(),
  supplier_id uuid not null references public.suppliers (id) on delete restrict,
  branch_id uuid not null references public.branches (id),
  status public.purchase_status not null default 'draft',
  total_cost numeric(12, 2) not null default 0 check (total_cost >= 0),
  -- ready-to-send message composed when the draft was generated
  message_text text,
  generated_reason text,
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  approved_at timestamptz,
  sent_at timestamptz,
  delivered_at timestamptz,
  unique (supplier_id, branch_id, created_at)
);

create table if not exists public.purchase_order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.purchase_orders (id) on delete cascade,
  ingredient_id uuid not null references public.ingredients (id) on delete cascade,
  quantity numeric(12, 3) not null check (quantity > 0),
  unit text not null,
  unit_cost numeric(12, 2) not null default 0 check (unit_cost >= 0),
  urgency public.urgency_level not null default 'normal',
  price_increased boolean not null default false,
  reason text not null,
  unique (order_id, ingredient_id)
);

create index if not exists purchase_orders_status_idx on public.purchase_orders (status);
create index if not exists purchase_orders_supplier_idx on public.purchase_orders (supplier_id);
create index if not exists purchase_order_items_order_idx on public.purchase_order_items (order_id);
create index if not exists purchase_order_items_ingredient_idx on public.purchase_order_items (ingredient_id);

-- === Row Level Security: read for all, writes owner-only ===

alter table public.purchase_orders enable row level security;
alter table public.purchase_order_items enable row level security;

drop policy if exists "purchase_orders: read for authenticated" on public.purchase_orders;
create policy "purchase_orders: read for authenticated"
  on public.purchase_orders for select
  to authenticated
  using (true);

drop policy if exists "purchase_orders: owner insert" on public.purchase_orders;
create policy "purchase_orders: owner insert"
  on public.purchase_orders for insert
  to authenticated
  with check (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role = 'owner'
    )
  );

drop policy if exists "purchase_orders: owner update" on public.purchase_orders;
create policy "purchase_orders: owner update"
  on public.purchase_orders for update
  to authenticated
  using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role = 'owner'
    )
  )
  with check (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role = 'owner'
    )
  );

drop policy if exists "purchase_orders: owner delete" on public.purchase_orders;
create policy "purchase_orders: owner delete"
  on public.purchase_orders for delete
  to authenticated
  using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role = 'owner'
    )
  );

-- items: readable when the parent order is readable; writes owner-only
drop policy if exists "purchase_order_items: read for authenticated" on public.purchase_order_items;
create policy "purchase_order_items: read for authenticated"
  on public.purchase_order_items for select
  to authenticated
  using (true);

drop policy if exists "purchase_order_items: owner insert" on public.purchase_order_items;
create policy "purchase_order_items: owner insert"
  on public.purchase_order_items for insert
  to authenticated
  with check (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role = 'owner'
    )
  );

drop policy if exists "purchase_order_items: owner update" on public.purchase_order_items;
create policy "purchase_order_items: owner update"
  on public.purchase_order_items
  for update
  to authenticated
  using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role = 'owner'
    )
  )
  with check (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role = 'owner'
    )
  );

drop policy if exists "purchase_order_items: owner delete" on public.purchase_order_items;
create policy "purchase_order_items: owner delete"
  on public.purchase_order_items
  for delete
  to authenticated
  using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role = 'owner'
    )
  );

-- === Delivery RPC: mark delivered + add stock atomically ===
-- Reuses public.add_stock so inventory and stock_movements stay consistent.
drop function if exists public.receive_purchase_order(uuid);
create or replace function public.receive_purchase_order(
  p_order_id uuid
)
returns integer
language plpgsql
security definer set search_path = public
as $$
declare
  v_order public.purchase_orders;
  v_added integer := 0;
  v_item record;
begin
  -- SECURITY DEFINER bypasses RLS; check the caller is an owner here.
  if not exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role = 'owner'
  ) then
    raise exception 'Only owners can receive purchase orders';
  end if;

  select * into v_order from public.purchase_orders where id = p_order_id;
  if not found then
    raise exception 'Purchase order not found';
  end if;
  if v_order.status <> 'sent' then
    raise exception 'Only sent orders can be marked delivered (current: %)', v_order.status;
  end if;

  for v_item in
    select i.*, o.branch_id
    from public.purchase_order_items i
    join public.purchase_orders o on o.id = i.order_id
    where i.order_id = p_order_id
  loop
    perform public.add_stock(
      v_item.ingredient_id, v_item.branch_id, v_item.quantity,
      'purchase order ' || p_order_id
    );
    v_added := v_added + 1;
  end loop;

  update public.purchase_orders
  set status = 'delivered', delivered_at = now()
  where id = p_order_id;

  return v_added;
end;
$$;

-- === Grants ===

grant select, insert, update, delete on public.purchase_orders to authenticated;
grant select, insert, update, delete on public.purchase_order_items to authenticated;
grant execute on function public.receive_purchase_order(uuid) to authenticated;
