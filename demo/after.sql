-- The fix, on top of before.sql. One idea carries it: a row belongs to whoever may see its project.

-- 1. You could move yourself into another company. Now you can only change your own name.
revoke insert, update, delete on members from anon, authenticated;
grant update (name) on members to authenticated;

-- 2. Budgets were readable by everyone who can sign in.
drop policy "signed-in users can read" on budgets;

-- 3. Drawings had no lock at all.
alter table drawings enable row level security;
create policy "company drawings" on drawings for all to authenticated using (project_id in (select id from projects));

-- 4. Contracts could be overwritten by people who could not even read them.
drop policy "signed-in users can edit" on contracts;
create policy "company can edit" on contracts for update to authenticated using (project_id in (select id from projects));

-- 5. Anyone could add tasks to another company's schedule.
drop policy "add a task" on schedule;
create policy "add a task" on schedule for insert to authenticated with check (project_id in (select id from projects));

-- 6. A view runs with its owner's rights unless you say otherwise, so it walked past every lock above.
alter view project_totals set (security_invoker = true);
