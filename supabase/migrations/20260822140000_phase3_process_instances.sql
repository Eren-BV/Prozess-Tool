-- Phase 3 der Backend-Migration (CLAUDE.md, Paket 6c): Prozessinstanzen + Schritte - die
-- laufende Engine. snapshot (eingefrorene Vorlagenkopie) und steps bleiben JSONB, gleiche
-- Begründung wie process_templates.nodes/edges in Phase 2: immer als Ganzes gelesen/
-- geschrieben (computeInstanceView in lib/engine/runtime.ts rechnet über beide zusammen),
-- kein Abfragebedarf auf einzelne Schritte, der eine eigene Tabelle rechtfertigen würde.
--
-- project_id/phase_id bewusst ohne Fremdschlüssel: projects existiert erst nach Phase 4
-- (Migration dort ergänzt den Constraint per ALTER TABLE, gleiches Muster wie
-- teams.lead_user_id in Phase 1). phase_id kann nie ein echter Fremdschlüssel werden -
-- ProjectPhase steckt in Project.phases als JSONB, ist keine eigene Tabelle.

create table public.process_instances (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  template_id uuid references public.process_templates(id) on delete set null,
  -- Eingefrorene Vorlagenkopie - überlebt absichtlich das Löschen der Vorlage selbst.
  snapshot jsonb not null,
  title text not null,
  status text not null default 'geplant',
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  steps jsonb not null default '[]'::jsonb,
  planned_start timestamptz,
  planned_end timestamptz,
  involved_role_ids jsonb,
  participants jsonb,
  folder_note text,
  files jsonb,
  project_id uuid,
  phase_id text
);

alter table public.process_instances enable row level security;

create policy process_instances_all on public.process_instances
  for all using (organization_id = public.current_user_org_id())
  with check (organization_id = public.current_user_org_id());

alter publication supabase_realtime add table public.process_instances;
