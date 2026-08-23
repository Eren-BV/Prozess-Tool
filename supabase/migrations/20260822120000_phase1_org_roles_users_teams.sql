-- Phase 1 der Backend-Migration (siehe CLAUDE.md, Paket 6a): Mandantentrennung, echte
-- Anmeldung, Rollen/Benutzer/Teams. Alles andere (Vorlagen, Instanzen, Projekte, ...) bleibt
-- vorerst in localStorage - siehe Plan-Dokument dieser Sitzung.
--
-- Reihenfolge wegen zirkulärer Referenz teams.lead_user_id <-> profiles.team_id: teams zuerst
-- ohne lead_user_id-Constraint anlegen, profiles danach, Constraint per ALTER TABLE nachziehen.

create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  -- Einladungscode, mit dem weitere Mitglieder derselben Organisation beitreten
  -- (siehe join_organization unten) - ohne das braeuchte "Kollege einladen" eine
  -- service_role-gestuetzte Admin-API, die niemals im Browser landen darf.
  join_code text not null default substr(md5(random()::text), 1, 8),
  created_at timestamptz not null default now()
);
create unique index organizations_join_code_key on public.organizations (join_code);

create table public.teams (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  name text not null,
  description text,
  color text not null,
  lead_user_id uuid
);

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  name text not null,
  email text,
  is_admin boolean not null default false,
  permission_overrides jsonb,
  team_id uuid references public.teams(id) on delete set null,
  absences jsonb,
  qualifications jsonb,
  created_at timestamptz not null default now()
);

alter table public.teams
  add constraint teams_lead_user_id_fkey foreign key (lead_user_id) references public.profiles(id) on delete set null;

create table public.roles (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  name text not null,
  description text,
  color text not null,
  hourly_rate numeric,
  permissions jsonb not null
);

create table public.user_roles (
  user_id uuid not null references public.profiles(id) on delete cascade,
  role_id uuid not null references public.roles(id) on delete cascade,
  primary key (user_id, role_id)
);

-- --- Hilfsfunktionen für RLS -------------------------------------------------------------
-- security definer, damit sie beim Nachschlagen der eigenen profiles-Zeile nicht an ihrer
-- eigenen RLS-Policy scheitern (sonst "infinite recursion detected in policy" auf profiles).

create or replace function public.current_user_org_id()
returns uuid
language sql
security definer
stable
set search_path = public
as $$
  select organization_id from public.profiles where id = auth.uid()
$$;

create or replace function public.current_user_is_admin()
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select coalesce((select is_admin from public.profiles where id = auth.uid()), false)
$$;

-- --- RLS: Mandantentrennung ---------------------------------------------------------------

alter table public.organizations enable row level security;
alter table public.profiles enable row level security;
alter table public.teams enable row level security;
alter table public.roles enable row level security;
alter table public.user_roles enable row level security;

create policy organizations_select_own on public.organizations
  for select using (id = public.current_user_org_id());

create policy profiles_select_own_org on public.profiles
  for select using (organization_id = public.current_user_org_id());

-- Jede/r darf das eigene Profil ändern, Admins dürfen jedes Profil ihrer Organisation ändern
-- (deckt UserManager.tsx's admin-gesteuerte Bearbeitung fremder Benutzer ab).
create policy profiles_update on public.profiles
  for update
  using (organization_id = public.current_user_org_id() and (id = auth.uid() or public.current_user_is_admin()))
  with check (organization_id = public.current_user_org_id() and (id = auth.uid() or public.current_user_is_admin()));

create policy profiles_delete_admin_only on public.profiles
  for delete using (organization_id = public.current_user_org_id() and public.current_user_is_admin());

create policy teams_select on public.teams
  for select using (organization_id = public.current_user_org_id());

create policy teams_write_admin_only on public.teams
  for insert with check (organization_id = public.current_user_org_id() and public.current_user_is_admin());
create policy teams_update_admin_only on public.teams
  for update using (organization_id = public.current_user_org_id() and public.current_user_is_admin())
  with check (organization_id = public.current_user_org_id() and public.current_user_is_admin());
create policy teams_delete_admin_only on public.teams
  for delete using (organization_id = public.current_user_org_id() and public.current_user_is_admin());

create policy roles_select on public.roles
  for select using (organization_id = public.current_user_org_id());

create policy roles_write_admin_only on public.roles
  for insert with check (organization_id = public.current_user_org_id() and public.current_user_is_admin());
create policy roles_update_admin_only on public.roles
  for update using (organization_id = public.current_user_org_id() and public.current_user_is_admin())
  with check (organization_id = public.current_user_org_id() and public.current_user_is_admin());
create policy roles_delete_admin_only on public.roles
  for delete using (organization_id = public.current_user_org_id() and public.current_user_is_admin());

create policy user_roles_select on public.user_roles
  for select using (exists (
    select 1 from public.profiles p where p.id = user_roles.user_id and p.organization_id = public.current_user_org_id()
  ));

create policy user_roles_write_admin_only on public.user_roles
  for insert with check (exists (
    select 1 from public.profiles p where p.id = user_roles.user_id and p.organization_id = public.current_user_org_id()
  ) and public.current_user_is_admin());
create policy user_roles_delete_admin_only on public.user_roles
  for delete using (exists (
    select 1 from public.profiles p where p.id = user_roles.user_id and p.organization_id = public.current_user_org_id()
  ) and public.current_user_is_admin());

-- --- Registrierung: neue Organisation + erstes Admin-Profil in einem Schritt --------------
-- security definer umgeht das Henne-Ei-Problem (RLS würde das erste Insert in profiles sonst
-- blockieren, weil noch keine profiles-Zeile existiert, aus der current_user_org_id() lesen
-- könnte). Wird vom Client nach supabase.auth.signUp()/signIn() aufgerufen, siehe useAuth.tsx.

create or replace function public.create_organization_and_admin(org_name text, admin_name text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  new_org_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Nicht angemeldet';
  end if;
  if exists (select 1 from public.profiles where id = auth.uid()) then
    raise exception 'Profil existiert bereits';
  end if;

  insert into public.organizations (name) values (org_name) returning id into new_org_id;
  insert into public.profiles (id, organization_id, name, email, is_admin)
    values (auth.uid(), new_org_id, admin_name, auth.email(), true);

  return new_org_id;
end;
$$;

grant execute on function public.create_organization_and_admin(text, text) to authenticated;

-- --- Beitritt zu einer bestehenden Organisation über deren Einladungscode -----------------
-- Gegenstück zu create_organization_and_admin: legt kein neues organizations-Row an, sondern
-- haengt das Profil an eine bestehende Organisation (is_admin = false). security definer, weil
-- der Aufrufer vor dem Beitritt naturgemäss noch kein Mitglied ist und organizations sonst per
-- RLS nicht nach dem Code durchsuchen könnte.

create or replace function public.join_organization(p_join_code text, p_member_name text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  target_org_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Nicht angemeldet';
  end if;
  if exists (select 1 from public.profiles where id = auth.uid()) then
    raise exception 'Profil existiert bereits';
  end if;

  select id into target_org_id from public.organizations where join_code = p_join_code;
  if target_org_id is null then
    raise exception 'Ungültiger Einladungscode';
  end if;

  insert into public.profiles (id, organization_id, name, email, is_admin)
    values (auth.uid(), target_org_id, p_member_name, auth.email(), false);

  return target_org_id;
end;
$$;

grant execute on function public.join_organization(text, text) to authenticated;

-- --- Realtime ------------------------------------------------------------------------------
-- Neu angelegte Tabellen sind nicht automatisch Teil der supabase_realtime-Publikation - ohne
-- das feuert postgres_changes nie, egal wie der Client abonniert (siehe useAppStore.tsx).

alter publication supabase_realtime add table public.roles;
alter publication supabase_realtime add table public.teams;
alter publication supabase_realtime add table public.profiles;
alter publication supabase_realtime add table public.user_roles;
