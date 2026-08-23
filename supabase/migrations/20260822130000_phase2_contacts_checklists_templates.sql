-- Phase 2 der Backend-Migration (CLAUDE.md, Paket 6b): Kontakte, Checklisten-Bibliothek,
-- Prozessvorlagen nach Supabase. nodes/edges/versionHistory/reviewFindings/risks/suggestions/
-- readAcknowledgments bleiben als JSONB auf process_templates - dieselbe Begründung wie
-- roles.permissions in Phase 1: eng gekoppelte, immer gemeinsam gelesene/geschriebene Struktur,
-- kein eigener Abfragebedarf, der eine Normalisierung rechtfertigen würde.
--
-- RLS-Grenze bewusst anders als bei roles/teams (Phase 1): dort war "nur Admins schreiben"
-- richtig (Sicherheits-/Organisationsstruktur). Hier ist "wer editieren darf" eine
-- App-Rollen-Frage (Permissions.prozesseBearbeiten etc.), die weiterhin nur clientseitig
-- geprüft wird (wie schon vor dieser Migration) - RLS sichert hier nur die Mandantengrenze,
-- nicht die feingranulare Rechtematrix. Kein Rückschritt gegenüber dem bisherigen Stand, nur
-- eine zusätzliche, vorher gar nicht vorhandene Organisationsgrenze.

create table public.contacts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  name text not null,
  kind text not null,
  company text,
  email text,
  phone text,
  address text,
  notes text
);

create table public.checklist_templates (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  name text not null,
  items jsonb not null default '[]'::jsonb,
  version integer not null default 1,
  updated_at timestamptz not null default now()
);

create table public.process_templates (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  name text not null,
  category text not null,
  description text,
  status text not null default 'entwurf',
  version integer not null default 1,
  template_version text,
  based_on_template_id uuid references public.process_templates(id) on delete set null,
  based_on_template_version text,
  main_role_id uuid references public.roles(id) on delete set null,
  deputy_role_id uuid references public.roles(id) on delete set null,
  priority text,
  recurrence jsonb,
  review_findings jsonb,
  risks jsonb,
  version_history jsonb,
  read_acknowledgments jsonb,
  suggestions jsonb,
  nodes jsonb not null default '[]'::jsonb,
  edges jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.contacts enable row level security;
alter table public.checklist_templates enable row level security;
alter table public.process_templates enable row level security;

create policy contacts_all on public.contacts
  for all using (organization_id = public.current_user_org_id())
  with check (organization_id = public.current_user_org_id());

create policy checklist_templates_all on public.checklist_templates
  for all using (organization_id = public.current_user_org_id())
  with check (organization_id = public.current_user_org_id());

create policy process_templates_all on public.process_templates
  for all using (organization_id = public.current_user_org_id())
  with check (organization_id = public.current_user_org_id());

alter publication supabase_realtime add table public.contacts;
alter publication supabase_realtime add table public.checklist_templates;
alter publication supabase_realtime add table public.process_templates;
