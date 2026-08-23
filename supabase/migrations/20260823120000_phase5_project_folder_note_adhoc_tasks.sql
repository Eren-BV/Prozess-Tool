-- Phase 5 (CLAUDE.md, erste Migration nach dem produktiven Alltagstest) - zwei unabhängige,
-- additive Ergänzungen: ein neues Feld auf einer bestehenden Tabelle, eine neue eigenständige
-- Tabelle. Keine bestehende Struktur wird verändert.

-- Freitext-Verweis auf die Unterlagenablage direkt am Bauvorhaben (Project-Container) - gleiches
-- Feld wie process_instances.folder_note (Phase 3), dort nur pro Prozess statt pro Bauvorhaben.
alter table public.projects add column folder_note text;

-- Aufgabe unabhängig von einem laufenden Prozess (Konzept "Aufgabe direkt zuweisen") - bewusst
-- eine eigene Tabelle statt einer künstlichen process_instance, siehe TaskList.tsx/useAppStore.tsx.
create table public.ad_hoc_tasks (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  title text not null,
  description text,
  assigned_user_id uuid references public.profiles(id) on delete set null,
  due_at timestamptz,
  priority text,
  status text not null default 'offen',
  created_by_user_id uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz
);

alter table public.ad_hoc_tasks enable row level security;

-- Gleiche Grenze wie Projekte/Regeln (Phase 4): Mandantentrennung per RLS, wer Aufgaben anlegen/
-- zuweisen darf, ist eine App-Rollen-Frage (usePermissions()/can.*), nicht Datenbank-Ebene.
create policy ad_hoc_tasks_all on public.ad_hoc_tasks
  for all using (organization_id = public.current_user_org_id())
  with check (organization_id = public.current_user_org_id());

alter publication supabase_realtime add table public.ad_hoc_tasks;
