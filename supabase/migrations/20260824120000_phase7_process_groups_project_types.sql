-- Phase 7 (CLAUDE.md, dritte Rückmeldungsrunde) - Stammdaten: Prozessgruppen als übergeordnete
-- Gliederung der Prozessbibliothek, Projektarten mit Standard-Phasen/automatisch gestarteten
-- Prozessen, Projektstatus-Automatisierung. Additiv - keine bestehende Struktur wird verändert.

create table public.process_groups (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  name text not null,
  description text,
  sort_order integer not null default 0
);
create unique index process_groups_org_name_key on public.process_groups (organization_id, name);

alter table public.process_templates
  add column process_group_id uuid references public.process_groups(id) on delete set null;

-- default_template_ids/default_process_group_ids bleiben JSONB (unenforced id-Arrays) - gleiche
-- Begründung wie involved_role_ids/participants anderswo im Schema: kein eigener Abfragebedarf,
-- Auflösung passiert clientseitig beim Anlegen eines Projekts dieser Art.
create table public.project_types (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  name text not null,
  description text,
  default_phases jsonb not null default '[]'::jsonb,
  default_template_ids jsonb,
  default_process_group_ids jsonb
);
create unique index project_types_org_name_key on public.project_types (organization_id, name);

alter table public.projects
  add column project_type_id uuid references public.project_types(id) on delete set null;

-- Keine Änderung an automation_rules nötig - conditions/actions sind bereits jsonb, der neue
-- 'schritt'-Bedingungstyp und 'projekt_status_setzen'-Aktionstyp brauchen kein Schema-Update.

alter table public.process_groups enable row level security;
alter table public.project_types enable row level security;

create policy process_groups_all on public.process_groups
  for all using (organization_id = public.current_user_org_id())
  with check (organization_id = public.current_user_org_id());
create policy project_types_all on public.project_types
  for all using (organization_id = public.current_user_org_id())
  with check (organization_id = public.current_user_org_id());

alter publication supabase_realtime add table public.process_groups;
alter publication supabase_realtime add table public.project_types;
