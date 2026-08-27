-- Phase 6 (CLAUDE.md, zweite Rückmeldungsrunde nach dem Alltagstest) - drei unabhängige,
-- additive Ergänzungen an bestehenden Tabellen. Keine bestehende Struktur wird verändert.

-- Trennt den rohen KI-Prompt von `description` (das bisher für KI-generierte Prozesse
-- missbraucht wurde, obwohl description auch für Suche/Versions-Diff genutzt wird) und ergänzt
-- einen fehlenden Ersteller-Bezug, den andere Entitäten (ad_hoc_tasks, project_activity) schon
-- länger haben.
alter table public.process_templates add column source_prompt text;
alter table public.process_templates add column created_by_user_id uuid references public.profiles(id) on delete set null;

-- Systeme bekommen einen Typ (für unterschiedliche Einstellungsfelder je nach Art) und
-- strukturierte Einstellungen statt nur eines Namens.
alter table public.systems add column kind text not null default 'sonstiges';
alter table public.systems add column settings jsonb;

-- Erweiterung für den Adress-Import (CSV/Excel) - deckt die Spalten ab, die in typischen
-- Adressexporten (Vorname/Nachname statt nur Name, Adresse aufgeteilt, mehrere
-- Telefonnummern, Branche/Priorität) vorkommen und im bisherigen flachen Contact-Typ fehlten.
alter table public.contacts add column first_name text;
alter table public.contacts add column last_name text;
alter table public.contacts add column salutation text;
alter table public.contacts add column title text;
alter table public.contacts add column mobile text;
alter table public.contacts add column fax text;
alter table public.contacts add column website text;
alter table public.contacts add column postal_code text;
alter table public.contacts add column city text;
alter table public.contacts add column street text;
alter table public.contacts add column industry text;
alter table public.contacts add column priority text;
