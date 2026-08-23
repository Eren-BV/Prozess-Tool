-- Phase 4 der Backend-Migration (CLAUDE.md, Paket 6d) - letzte Phase, macht die Migration
-- vollständig. projects: phases/files/documents/externalGrants/risks/lessonsLearned bleiben
-- JSONB (gleiche Begründung wie überall zuvor). project_activity/notifications werden dagegen
-- ECHTE Tabellen statt JSONB-auf-Parent: beides sind chronologisch wachsende Protokolle mit
-- echtem Abfragebedarf (Zeitstrahl je Projekt, ungelesene Benachrichtigungen), nicht "immer als
-- Ganzes gelesen/geschrieben" wie z.B. process_templates.nodes.

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  title text not null,
  status text not null default 'aktiv',
  customer_contact_id uuid references public.contacts(id) on delete set null,
  phases jsonb not null default '[]'::jsonb,
  files jsonb,
  documents jsonb,
  external_grants jsonb,
  risks jsonb,
  lessons_learned jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Von Phase 3 zurückgestellter Fremdschlüssel - process_instances existierte vorher, projects
-- noch nicht (gleiches Muster wie teams.lead_user_id in Phase 1).
alter table public.process_instances
  add constraint process_instances_project_id_fkey foreign key (project_id) references public.projects(id) on delete set null;

create table public.project_activity (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  at timestamptz not null default now(),
  user_id uuid references public.profiles(id) on delete set null,
  contact_id uuid references public.contacts(id) on delete set null,
  kind text not null,
  visibility text not null default 'intern',
  text text not null,
  instance_id uuid references public.process_instances(id) on delete set null,
  node_id text,
  change_reason text,
  requires_approval boolean,
  approved_by_user_id text
);

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  instance_id uuid not null references public.process_instances(id) on delete cascade,
  node_id text,
  role_id uuid references public.roles(id) on delete set null,
  user_id uuid references public.profiles(id) on delete set null,
  trigger text not null,
  text text not null,
  created_at timestamptz not null default now(),
  read boolean not null default false
);

create table public.escalation_rules (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  category text not null,
  name text not null,
  active boolean not null default true,
  termin_stages jsonb,
  zeit_schwelle_percent numeric,
  wiederholungen_schwelle integer
);

create table public.automation_rules (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  name text not null,
  active boolean not null default true,
  trigger text not null,
  conditions jsonb not null default '[]'::jsonb,
  actions jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

-- document_id ohne Fremdschlüssel: ProjectDocument steckt in projects.documents als JSONB,
-- ist keine eigene Tabelle (gleiche Situation wie process_instances.phase_id in Phase 3).
create table public.document_comparisons (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  document_id text not null,
  version_a_id text not null,
  version_b_id text not null,
  created_at timestamptz not null default now(),
  summary text not null,
  changes jsonb not null default '[]'::jsonb
);

create table public.systems (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  name text not null
);
create unique index systems_org_name_key on public.systems (organization_id, name);

-- Nachgezogen aus Phase 1/2: qualification_types war das letzte noch lokale Stück von AppData -
-- ohne diese Tabelle bliebe "Demo zurücksetzen" nach Phase 4 nur noch dafür sinnvoll, was eine
-- unnötige Lücke wäre. Klein genug (3 Felder, 3 Aktionen), um in Phase 4 mitzunehmen.
create table public.qualification_types (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  name text not null,
  category text not null,
  description text
);

alter table public.projects enable row level security;
alter table public.project_activity enable row level security;
alter table public.notifications enable row level security;
alter table public.escalation_rules enable row level security;
alter table public.automation_rules enable row level security;
alter table public.document_comparisons enable row level security;
alter table public.systems enable row level security;
alter table public.qualification_types enable row level security;

-- Alle acht Tabellen: gleiche Grenze wie Phase 2/3 (Mandantentrennung per RLS, feingranulare
-- App-Rechte bleiben clientseitig über usePermissions()/can.*), nicht admin-only wie roles/teams
-- in Phase 1 - wer Projekte/Regeln bearbeiten darf, ist eine App-Rollen-Frage.
create policy projects_all on public.projects
  for all using (organization_id = public.current_user_org_id())
  with check (organization_id = public.current_user_org_id());
create policy project_activity_all on public.project_activity
  for all using (organization_id = public.current_user_org_id())
  with check (organization_id = public.current_user_org_id());
create policy notifications_all on public.notifications
  for all using (organization_id = public.current_user_org_id())
  with check (organization_id = public.current_user_org_id());
create policy escalation_rules_all on public.escalation_rules
  for all using (organization_id = public.current_user_org_id())
  with check (organization_id = public.current_user_org_id());
create policy automation_rules_all on public.automation_rules
  for all using (organization_id = public.current_user_org_id())
  with check (organization_id = public.current_user_org_id());
create policy document_comparisons_all on public.document_comparisons
  for all using (organization_id = public.current_user_org_id())
  with check (organization_id = public.current_user_org_id());
create policy systems_all on public.systems
  for all using (organization_id = public.current_user_org_id())
  with check (organization_id = public.current_user_org_id());
create policy qualification_types_all on public.qualification_types
  for all using (organization_id = public.current_user_org_id())
  with check (organization_id = public.current_user_org_id());

alter publication supabase_realtime add table public.projects;
alter publication supabase_realtime add table public.project_activity;
alter publication supabase_realtime add table public.notifications;
alter publication supabase_realtime add table public.escalation_rules;
alter publication supabase_realtime add table public.automation_rules;
alter publication supabase_realtime add table public.document_comparisons;
alter publication supabase_realtime add table public.systems;
alter publication supabase_realtime add table public.qualification_types;
