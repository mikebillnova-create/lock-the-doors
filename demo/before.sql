-- The first version. Every table was tested by signing in and clicking around, and everything worked.
alter table companies enable row level security;
create policy "members see their company" on companies for select to authenticated
  using (id in (select company_id from members where user_id = auth.uid()));

alter table members enable row level security;
create policy "see yourself" on members for select to authenticated using (user_id = auth.uid());
create policy "edit yourself" on members for update to authenticated using (user_id = auth.uid());

alter table projects enable row level security;
create policy "company projects" on projects for all to authenticated
  using (company_id in (select company_id from members where user_id = auth.uid()));

alter table budgets enable row level security;
create policy "signed-in users can read" on budgets for select to authenticated using (true);
create policy "company can write" on budgets for all to authenticated using (project_id in (select id from projects));

-- drawings: row level security was never switched on.

alter table contracts enable row level security;
create policy "company can read" on contracts for select to authenticated using (project_id in (select id from projects));
create policy "company can add" on contracts for insert to authenticated with check (project_id in (select id from projects));
create policy "signed-in users can edit" on contracts for update to authenticated using (auth.uid() is not null);

alter table schedule enable row level security;
create policy "company tasks" on schedule for select to authenticated using (project_id in (select id from projects));
create policy "company edits" on schedule for update to authenticated using (project_id in (select id from projects));
create policy "company deletes" on schedule for delete to authenticated using (project_id in (select id from projects));
create policy "add a task" on schedule for insert to authenticated with check (true);
