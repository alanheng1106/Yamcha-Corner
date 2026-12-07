-- Demo setup: make your account Owner + set low stock so Purchasing has data.
-- Paste into Supabase Studio SQL Editor and Run once.

-- 1) your login becomes owner (Generate / Approve buttons appear)
insert into public.profiles (id, display_name, role)
select id, split_part(email, '@', 1), 'owner' from auth.users
on conflict (id) do update set role = 'owner';

-- 2) reorder levels above current stock for 8 ingredients (branch #1)
update public.inventory set reorder_level = 100
where branch_id = (select id from public.branches order by name limit 1)
  and ingredient_id in (select id from public.ingredients where name in
    ('Chicken','Vegetables','Beef','Eggs','Rice','Potatoes','Burger Buns','Fish'));

-- 3) urgency mix: Chicken critical (~0 left), Vegetables soon, others normal
update public.inventory set quantity = 5
where branch_id = (select id from public.branches order by name limit 1)
  and ingredient_id = (select id from public.ingredients where name = 'Chicken');

update public.inventory set quantity = 45
where branch_id = (select id from public.branches order by name limit 1)
  and ingredient_id = (select id from public.ingredients where name = 'Vegetables');

update public.inventory set quantity = 30
where branch_id = (select id from public.branches order by name limit 1)
  and ingredient_id = (select id from public.ingredients where name = 'Beef');
