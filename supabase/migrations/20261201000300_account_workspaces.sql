-- Private, account-scoped cloud storage for order drafts and social conversations.
create table if not exists public.farmi_account_workspaces (
 user_id uuid not null references auth.users(id) on delete cascade,
 scope text not null check (scope in ('order_drafts','social_sales')),
 payload jsonb not null check (jsonb_typeof(payload)='object' and octet_length(payload::text)<=2097152),
 revision uuid not null default gen_random_uuid(),
 updated_at timestamptz not null default now(),
 primary key (user_id,scope)
);
alter table public.farmi_account_workspaces enable row level security;
revoke all on public.farmi_account_workspaces from public, anon, authenticated;
grant select, insert, update on public.farmi_account_workspaces to authenticated;

-- The scope is authorized by both a recognized role and its granted module.
drop policy if exists farmi_workspace_select on public.farmi_account_workspaces;
create policy farmi_workspace_select on public.farmi_account_workspaces for select to authenticated using (
  user_id=(select auth.uid()) and (select auth.jwt())->'app_metadata'->>'farmi_active'='true'
  and (
   (select auth.jwt())->'app_metadata'->>'farmi_role'='Administrador'
   or ((select auth.jwt())->'app_metadata'->>'farmi_role' in ('Supervisor','Ventas') and
      case scope when 'order_drafts' then coalesce((select auth.jwt())->'app_metadata'->'farmi_permissions','[]'::jsonb) @> '["ventas"]'::jsonb
                 when 'social_sales' then coalesce((select auth.jwt())->'app_metadata'->'farmi_permissions','[]'::jsonb) @> '["redes_sociales"]'::jsonb
                 else false end)
  )
);
drop policy if exists farmi_workspace_insert on public.farmi_account_workspaces;
create policy farmi_workspace_insert on public.farmi_account_workspaces for insert to authenticated with check (
  user_id=(select auth.uid()) and (select auth.jwt())->'app_metadata'->>'farmi_active'='true'
  and (
   (select auth.jwt())->'app_metadata'->>'farmi_role'='Administrador'
   or ((select auth.jwt())->'app_metadata'->>'farmi_role' in ('Supervisor','Ventas') and
      case scope when 'order_drafts' then coalesce((select auth.jwt())->'app_metadata'->'farmi_permissions','[]'::jsonb) @> '["ventas"]'::jsonb
                 when 'social_sales' then coalesce((select auth.jwt())->'app_metadata'->'farmi_permissions','[]'::jsonb) @> '["redes_sociales"]'::jsonb
                 else false end)
  )
);
drop policy if exists farmi_workspace_update on public.farmi_account_workspaces;
create policy farmi_workspace_update on public.farmi_account_workspaces for update to authenticated
using (
  user_id=(select auth.uid()) and (select auth.jwt())->'app_metadata'->>'farmi_active'='true'
  and (
   (select auth.jwt())->'app_metadata'->>'farmi_role'='Administrador'
   or ((select auth.jwt())->'app_metadata'->>'farmi_role' in ('Supervisor','Ventas') and
      case scope when 'order_drafts' then coalesce((select auth.jwt())->'app_metadata'->'farmi_permissions','[]'::jsonb) @> '["ventas"]'::jsonb
                 when 'social_sales' then coalesce((select auth.jwt())->'app_metadata'->'farmi_permissions','[]'::jsonb) @> '["redes_sociales"]'::jsonb
                 else false end)
  )
)
with check (
  user_id=(select auth.uid()) and (select auth.jwt())->'app_metadata'->>'farmi_active'='true'
  and (
   (select auth.jwt())->'app_metadata'->>'farmi_role'='Administrador'
   or ((select auth.jwt())->'app_metadata'->>'farmi_role' in ('Supervisor','Ventas') and
      case scope when 'order_drafts' then coalesce((select auth.jwt())->'app_metadata'->'farmi_permissions','[]'::jsonb) @> '["ventas"]'::jsonb
                 when 'social_sales' then coalesce((select auth.jwt())->'app_metadata'->'farmi_permissions','[]'::jsonb) @> '["redes_sociales"]'::jsonb
                 else false end)
  )
);
-- Owner and scope are immutable. A fresh revision is required on every change.
create or replace function public.farmi_workspace_revision_guard() returns trigger language plpgsql
security invoker set search_path='' as $$
begin
 if new.user_id is distinct from old.user_id or new.scope is distinct from old.scope then
  raise exception 'Workspace identity is immutable' using errcode='42501';
 end if;
 if new.revision is not distinct from old.revision then
  raise exception 'A fresh workspace revision is required' using errcode='22023';
 end if;
 new.updated_at=clock_timestamp();
 return new;
end; $$;
revoke all on function public.farmi_workspace_revision_guard() from public, anon, authenticated;
drop trigger if exists farmi_workspace_revision_guard on public.farmi_account_workspaces;
create trigger farmi_workspace_revision_guard before update on public.farmi_account_workspaces
for each row execute function public.farmi_workspace_revision_guard();
