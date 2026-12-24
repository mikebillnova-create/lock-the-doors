-- A small construction app. Two made-up companies share one database, like the customers of every web app do.
-- The first block stands in for Supabase: a role for signed-in users, a role for visitors, and auth.uid().
create role anon;
create role authenticated;
create schema auth;
create function auth.uid() returns uuid language sql stable as
  $$ select (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')::uuid $$;
grant usage on schema auth, public to anon, authenticated;

create table companies (id uuid primary key default gen_random_uuid(), name text not null);
create table members (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  company_id uuid not null references companies (id),
  name text not null
);
create table projects (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references companies (id),
  name text not null,
  address text not null
);
create table budgets (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects (id) on delete cascade,
  item text not null,
  amount_usd numeric not null check (amount_usd >= 0)
);
create table drawings (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects (id) on delete cascade,
  sheet text not null,
  version int not null,
  unique (project_id, sheet, version)
);
create table contracts (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects (id) on delete cascade,
  title text not null,
  terms text not null
);
create table schedule (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects (id) on delete cascade,
  task text not null,
  starts_on date not null
);
create view project_totals as
  select p.company_id, p.name as project, sum(b.amount_usd) as total_usd
  from projects p join budgets b on b.project_id = p.id
  group by p.company_id, p.name;

-- Supabase grants every table in `public` to both roles. The policies are the only lock.
grant all on all tables in schema public to anon, authenticated;

insert into companies (id, name) values
  ('a0000000-0000-4000-8000-000000000001', 'Acorn Builders (made up)'),
  ('b0000000-0000-4000-8000-000000000001', 'Birch Development (made up)');
insert into members (user_id, company_id, name) values
  ('a0000000-0000-4000-8000-0000000000aa', 'a0000000-0000-4000-8000-000000000001', 'Ana'),
  ('b0000000-0000-4000-8000-0000000000bb', 'b0000000-0000-4000-8000-000000000001', 'Ben');
insert into projects (id, company_id, name, address) values
  ('a0000000-0000-4000-8000-000000000010', 'a0000000-0000-4000-8000-000000000001', 'Maple duplex', '12 Maple Street'),
  ('b0000000-0000-4000-8000-000000000010', 'b0000000-0000-4000-8000-000000000001', 'Riverside, 84 units', '400 River Road');
insert into budgets (project_id, item, amount_usd) values
  ('a0000000-0000-4000-8000-000000000010', 'Kitchen, unit 1', 35000),
  ('b0000000-0000-4000-8000-000000000010', 'Structural steel', 1250000);
insert into drawings (project_id, sheet, version) values
  ('a0000000-0000-4000-8000-000000000010', 'A-101 Ground floor', 3),
  ('b0000000-0000-4000-8000-000000000010', 'A-101 Ground floor', 9);
insert into contracts (project_id, title, terms) values
  ('a0000000-0000-4000-8000-000000000010', 'Plumbing subcontract', 'Net 30, 5% retainage'),
  ('b0000000-0000-4000-8000-000000000010', 'Land purchase', 'USD 4,400,000, closing 15 March');
insert into schedule (project_id, task, starts_on) values
  ('a0000000-0000-4000-8000-000000000010', 'Drywall', '2027-02-08'),
  ('b0000000-0000-4000-8000-000000000010', 'Pour foundation', '2027-03-22');
