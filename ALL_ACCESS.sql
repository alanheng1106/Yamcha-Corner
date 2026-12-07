-- ============================================================
-- Open all module features to every authenticated user (no
-- owner-only gates). Replaces the owner-check RLS policies on
-- purchase orders, expenses and recurring expenses, and removes
-- the owner check inside receive_purchase_order.
-- Paste into Supabase Studio SQL Editor and Run once.
-- ============================================================

-- purchase_orders: authenticated full access (read was already open)
drop policy if exists "purchase_orders: owner insert" on public.purchase_orders;
create policy "purchase_orders: authenticated insert"
  on public.purchase_orders for insert to authenticated with check (true);

drop policy if exists "purchase_orders: owner update" on public.purchase_orders;
create policy "purchase_orders: authenticated update"
  on public.purchase_orders for update to authenticated using (true) with check (true);

drop policy if exists "purchase_orders: owner delete" on public.purchase_orders;
create policy "purchase_orders: authenticated delete"
  on public.purchase_orders for delete to authenticated using (true);

drop policy if exists "purchase_order_items: owner insert" on public.purchase_order_items;
create policy "purchase_order_items: authenticated insert"
  on public.purchase_order_items for insert to authenticated with check (true);

drop policy if exists "purchase_order_items: owner update" on public.purchase_order_items;
create policy "purchase_order_items: authenticated update"
  on public.purchase_order_items for update to authenticated using (true) with check (true);

drop policy if exists "purchase_order_items: owner delete" on public.purchase_order_items;
create policy "purchase_order_items: authenticated delete"
  on public.purchase_order_items for delete to authenticated using (true);

-- expenses: open writes to all authenticated (read already open)
drop policy if exists "expenses: owner insert" on public.expenses;
create policy "expenses: authenticated insert"
  on public.expenses for insert to authenticated with check (true);

drop policy if exists "expenses: owner update" on public.expenses;
create policy "expenses: authenticated update"
  on public.expenses for update to authenticated using (true) with check (true);

drop policy if exists "expenses: owner delete" on public.expenses;
create policy "expenses: authenticated delete"
  on public.expenses for delete to authenticated using (true);

-- recurring_expenses: same
drop policy if exists "recurring_expenses: owner insert" on public.recurring_expenses;
create policy "recurring_expenses: authenticated insert"
  on public.recurring_expenses for insert to authenticated with check (true);

drop policy if exists "recurring_expenses: owner update" on public.recurring_expenses;
create policy "recurring_expenses: authenticated update"
  on public.recurring_expenses for update to authenticated using (true) with check (true);

drop policy if exists "recurring_expenses: owner delete" on public.recurring_expenses;
create policy "recurring_expenses: authenticated delete"
  on public.recurring_expenses for delete to authenticated using (true);

-- receive_purchase_order: remove the owner check (keep the status guard)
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

-- generate_recurring_expenses: drop its owner check too (same open-access model)
create or replace function public.generate_recurring_expenses(
  p_branch_id uuid default null
)
returns integer
language plpgsql
security definer set search_path = public
as $$
declare
  v_today date := (now() at time zone 'Asia/Kuala_Lumpur')::date;
  v_current_month date := date_trunc('month', v_today)::date;
  v_month date;
  v_expense_date date;
  v_last date;
  v_created integer := 0;
  r public.recurring_expenses;
begin
  for r in
    select * from public.recurring_expenses
    where is_active
      and (p_branch_id is null or branch_id = p_branch_id)
    order by id
    for update
  loop
    v_month := coalesce(
      (r.last_generated_month + interval '1 month')::date,
      date_trunc('month', (r.created_at at time zone 'Asia/Kuala_Lumpur'))::date
    );
    v_last := null;

    while v_month <= v_current_month loop
      v_expense_date := make_date(
        extract(year from v_month)::int,
        extract(month from v_month)::int,
        r.day_of_month
      );

      insert into public.expenses
        (branch_id, category, amount, expense_date, description, data_source, recurring_id)
      values
        (r.branch_id, r.category, r.amount, v_expense_date, r.description, 'real', r.id);

      v_created := v_created + 1;
      v_last := v_month;
      v_month := (v_month + interval '1 month')::date;
    end loop;

    if v_last is not null then
      update public.recurring_expenses
      set last_generated_month = v_last
      where id = r.id;
    end if;
  end loop;

  return v_created;
end;
$$;

notify pgrst, 'reload schema';
