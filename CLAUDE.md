# BuildVision Prozesse — Übergabe-Dokument

Dieses Dokument existiert, damit eine neue Claude-Code-Sitzung (auch unter einem anderen
Account) sofort weiß, was dieses Projekt ist, wie hier gearbeitet wird und wo genau
weiterzumachen ist. Es wird nicht automatisch aktuell gehalten — bei größeren Änderungen
bitte den Abschnitt "Stand" nachziehen.

## Was das hier ist

Ein Prozess-Management-Tool für Bauunternehmen (Sanierung/Renovierung), das die Funktionsbreite
von GBTEC/CWA SmartProcess/Babtec/Asana/Jira/Process Street/Tallyfy/Pipefy in einer Anwendung
bündeln soll. Vite/React/TypeScript. Seit Paket 6 (a-e, siehe unten) ein echtes
**Mehrmandanten-Produkt** mit Supabase-Backend (Postgres + Auth + Realtime, Row-Level-Security
pro Organisation) - nicht mehr die reine clientseitige Demo der ursprünglichen 7-Pakete-Roadmap.
Port 5175.

```bash
npm install
npm run dev      # Port 5175
npm run build    # tsc -b && vite build
npm run lint      # oxlint
```

Braucht zusätzlich ein Supabase-Projekt: `.env.local` (siehe `.env.local.example`) mit
`VITE_SUPABASE_URL`/`VITE_SUPABASE_ANON_KEY`, SQL-Schema in `supabase/migrations/` (fünf Dateien,
der Reihe nach im Supabase SQL Editor ausführen - keine Supabase-CLI im Projekt eingerichtet).

Der Dev-Server-Eintrag `prozess-tool` liegt normalerweise in `../.claude/launch.json`
(gemeinsam mit den Nachbarprojekten `virtual-tour`, `hausplaner` im Workspace
`P:\03_Dino\Webseite`). **Wenn dieser Ordner allein verschoben/kopiert wird, fehlt diese
Datei** — dann entweder die Elternstruktur mitkopieren oder ein eigenes
`.claude/launch.json` mit `{"runtimeExecutable": "npm", "runtimeArgs": ["run", "dev"], "port": 5175}`
direkt in diesem Ordner anlegen.

Git-Repository wurde am Ende dieser Sitzung angelegt (ein Commit mit dem kompletten Stand)
— `git log` ist ab jetzt die verlässlichste Quelle für weitere Chronologie, dieses
Dokument nur der Startpunkt. **Falls `git status`/`git commit` mit "detected dubious
ownership" abbricht**: der Ordner liegt auf einem Netzlaufwerk (`P:\` → UNC-Pfad), Git
verweigert das ohne Vertrauens-Ausnahme. Entweder jeden Befehl mit `git -c safe.directory='*' <befehl>`
aufrufen (nichts wird dauerhaft gespeichert), oder falls der Ordner auf eine lokale
Festplatte kopiert wurde, tritt das Problem dort ohnehin nicht auf.

## Architektur — die Prinzipien, die alles andere erklären

1. **Vorlage/Instanz strikt getrennt.** `ProcessTemplate` (Vorlage) → beim Start friert ein
   `ProcessInstance.snapshot` die Vorlage ein. Spätere Vorlagenänderungen wirken nie
   rückwirkend auf laufende Fälle. `instance.snapshot.version` verrät, welche
   Vorlagenversion beim Start aktiv war (Grundlage für Wirksamkeitsprüfung/Simulation).
2. **Status wird berechnet, nicht fortgeschrieben.** `computeInstanceView` in
   `lib/engine/runtime.ts` rechnet bei jedem Aufruf neu aus, was aktiv/blockiert/offen/
   erledigt/übersprungen ist. Gespeichert wird nur, was tatsächlich passiert ist.
3. **Grafik- und Textansicht sind eine Datenquelle** (`updateTemplate` auf dasselbe
   `ProcessTemplate`), keine zweite abgeleitete Struktur.
4. **Additive Datenmodell-Erweiterung.** Jede neue Fähigkeit wurde als optionales Feld/neuer
   Typ ergänzt, nie durch Umbau bestehender Felder — alte Daten bleiben ohne Migration
   gültig (`loadData` in `lib/storage.ts` backfillt fehlende Felder aus `createSeedData()`
   statt die Demo zurückzusetzen). Bei jeder neuen Erweiterung genauso verfahren.
5. **KI ist regelbasiert, nie ein echter Modellaufruf.** Kein Server, kein API-Schlüssel im
   Frontend. Jede KI-Datei (`lib/ai/*.ts`) beschreibt oben in einem Kommentar ihren
   **Austauschpunkt** für eine spätere echte Modellanbindung. Beim Erweitern diesem Muster
   folgen, nicht heimlich einen echten API-Call einbauen.
6. **Rechte steuern die Oberfläche über `usePermissions()`/`can.*`**, meist per
   `<fieldset disabled={!can.x}>` um einen ganzen Formularblock, nicht Feld für Feld.
7. **Kein Dummy-Zustand.** Jede sichtbare Funktion muss echt verdrahtet sein (echte
   Store-Aktion, echte Berechnung) — keine Mock-Daten, keine kosmetischen Buttons ohne
   Wirkung. Das ist eine explizite, wiederholt bestätigte Vorgabe des Nutzers.

## Arbeitsweise, die sich in dieser Session bewährt hat

- Nach jeder Änderung: `npx tsc -b` → `npx oxlint src` → `npm run build`, alle drei sauber,
  bevor eine Aufgabe als fertig gilt.
- Danach **echte Browser-Verifikation** (nicht nur Compile-Erfolg): Dev-Server starten, mit
  einem echten Konto anmelden, die neue Funktion tatsächlich benutzen.
- **Neue Supabase-Tabelle/Spalte → Migration muss VOR der Browser-Verifikation im Supabase
  SQL Editor ausgeführt sein.** Ohne das schlägt jeder Schreibzugriff still im Hintergrund
  fehl (optimistisches lokales `setData` zeigt trotzdem Erfolg) - das wurde in Paket 6e genau
  so übersehen (siehe dort) und hat eine ganze Verifikationsrunde ungültig gemacht, bis
  `read_console_messages`/`read_network_requests` den echten 400/404 zeigte. Faustregel: nach
  jeder neuen Migration IMMER zuerst `read_console_messages` prüfen, bevor man der UI traut.
- **Verlässlicher als Konsole/UI-Lesen: direkte authentifizierte REST-Abfrage aus der
  Browser-Konsole.** `localStorage.getItem('sb-<project-ref>-auth-token')` liefert
  `access_token` der laufenden Session; damit `fetch(<url>/rest/v1/<tabelle>?select=...,
  { headers: { apikey: <anon-key>, Authorization: 'Bearer '+access_token } })` - läuft durch
  RLS wie die App selbst, zeigt aber den wirklichen DB-Stand statt optimistischem
  Client-State. Für Aufräumen nach dem Testen genauso: `method: 'DELETE'`/`'PATCH'` gegen
  einzelne Zeilen, schneller als jeden Testdatensatz durch die UI zu entfernen.
- **Klicks per Koordinate/Ref auf Sidebar-Buttons und Modal-Submit-Buttons waren in dieser
  Session teils unzuverlässig** (Klick registriert nicht, kein Fehler, UI bleibt einfach
  unverändert) - führte einmal sogar zu einer stillen Dateneingabe-Verwechslung (zweites
  `type` landete mangels erfolgreichem Zwischenklick im noch fokussierten ersten Feld statt im
  zweiten). Zuverlässiger: `document.querySelectorAll(...).find(el =>
  el.textContent.includes(...)).click()` bzw. für React-kontrollierte Inputs der native-Setter-
  Pattern (`Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,
  'value').set.call(el, wert)` + `dispatchEvent(new Event('input', {bubbles:true}))`) über
  `javascript_tool`, mit Zwischen-Reads zur Bestätigung statt mehrerer Aktionen blind
  hintereinander.
- Änderungen an `useAppStore.tsx` betreffen bei neuen `AppData`-Feldern auch `lib/storage.ts`
  (`emptyAppData()`) und `lib/seed.ts` (unreferenziert, aber weiterhin mitkompiliert - `tsc`
  bricht sonst mit "Property fehlt in Typ AppData").

## Stand: was bereits gebaut ist

Ausgangspunkt war eine 55-Abschnitte-Zielarchitektur-Vorgabe vom Nutzer (GBTEC/Asana/Jira-
Umfang). Es folgte zuerst eine Bestandsaufnahme (was existiert schon, was fehlt, wo stößt
die Architektur an Grenzen), dann eine Paket-Reihenfolge, die seither Paket für Paket
abgearbeitet wird — jedes Paket einzeln implementiert, verifiziert, Demo zurückgesetzt.

**Fertig: Pakete 1, 2, 3, 4, 5, 7.**

### Paket 1 — Kosten- & Risikofundament
Stundensatz an `Role` (`hourlyRate`), Fixkosten an `ProcessNode` (`fixedCost`), einfaches
Risiko-Register (`Risk`) je Vorlage/Projekt. `lib/cost.ts` (geplante/Ist-/Verzögerungskosten),
`lib/risk.ts` (Score = Wahrscheinlichkeit × Auswirkung, kritisch ab 6). UI: `RoleManager.tsx`,
`Inspector.tsx`, `RiskPanel.tsx`, Kosten/Risiko-Kacheln in `AnalyticsPage.tsx` und
`ProjectDetail.tsx` (Tab „Kosten & Risiken").

### Paket 2 — Teams, Abteilungen, Qualifikationen
`Team` (Organisationsebene über Rollen hinaus), `QualificationType` + `UserQualification`
(Katalog + Nachweis mit Ablaufdatum), `ProcessNode.requiredQualificationTypeIds` (Warnung
bei Zuweisung ohne gültigen Nachweis, blockiert nicht). `lib/qualifications.ts`,
`lib/capacity.ts` erweitert um `computeCapacityByTeam`. UI: `TeamManager.tsx`,
`QualificationManager.tsx` (inkl. Qualifikationsmatrix), Team-Zuordnung + Nachweis-Editor
in `UserManager.tsx`, Warnung in `TaskList.tsx`.

### Paket 3 — Versionshistorie & grafischer Vergleich
`ProcessTemplate.versionHistory` (echte, bei jeder Freigabe eingefrorene Stände — **nicht**
zu verwechseln mit dem älteren `basedOnTemplateId`-Mechanismus, der weiterhin für "neue
Vorlage auf Basis dieser Version" existiert), `readAcknowledgments` (Lesebestätigung, wird
bei jeder neuen Freigabe geleert). Versionsnummer kommt aus `versionHistory.length + 1`,
**nicht** aus einem vorab inkrementierten Zähler (das war ein Bug, siehe Git-Historie/Fix).
`lib/versionDiff.ts` (Diff zweier Stände nach Node-ID, da IDs über Freigaben hinweg stabil
bleiben), `lib/templateAudience.ts` (wer ist betroffen = Rolleninhaber im Prozess).
UI: neuer Tab „Versionen" in `ProcessEditor.tsx` → `VersionHistoryPanel.tsx`.

### Paket 4 — Verbesserungskreislauf
`ImprovementSuggestion` (Vorschlag an Prozess oder einzelnen Schritt, Status offen/
angenommen/abgelehnt/umgesetzt), `LessonsLearned` (dreigeteilter Rückblick bei
Projektabschluss). `lib/effectiveness.ts` (Wirksamkeitsprüfung: Soll-Ist-Abweichung/
Termintreue gruppiert nach `instance.snapshot.version` — vergleicht Prozessversionen
ehrlich anhand echter gelaufener Fälle). UI: Vorschläge + Wirksamkeitstabelle im selben
„Versionen"-Tab (`VersionHistoryPanel.tsx`), Projekt-Status jetzt änderbar in
`ProjectDetail.tsx` (Select statt Badge), Lessons-Learned-Karte erscheint automatisch bei
Status „Abgeschlossen".

### Paket 5 — Wenn-Dann-Regelwerk
`AutomationRule` (Trigger: Schritt abgeschlossen/überfällig, Prozess gestartet; beliebig
viele UND-Bedingungen: Rolle/Priorität/Vorlage; beliebig viele Aktionen: Rolle
benachrichtigen/Priorität setzen/in Projektakte eintragen). Ergänzt die bestehenden
Eskalationsstufen, ersetzt sie nicht. `lib/automation.ts` (reine Matching-Funktion),
verdrahtet in `useAppStore.tsx` an drei echten Ereignisquellen: `finishStep`,
`createProject`/`reportProblem` (Prozessstart), Mount-Effekt-Resync (Überfälligkeit — per
Vorher/Nachher-Vergleich der Steps erkannt, **nicht** über die optionalen
Benachrichtigungs-Meldungen, sonst greifen Regeln nur bei Schritten mit bereits
konfigurierter `NotifyRule`). UI: `AutomationRulesManager.tsx`, neuer Tab
„Automatisierung" bei Rollen & Benutzer.

### Paket 7 — KI-Unternehmensassistent, Managementbriefing, Prozesssimulation
`lib/simulation.ts`: echte Graph-Analyse (kritischer Pfad = längster Weg durch den
Prozessgraphen nach Zeit, Engpass-Ranking, Zeitaufwand je Rolle) — deterministisch, nutzt
denselben Zeit-Mechanismus wie `computeDueAt` in der Engine. UI: neuer Tab „Simulation" in
`ProcessEditor.tsx` (`SimulationPanel.tsx`). `lib/ai/assistant.ts`: regelbasierte
Stichwort-Erkennung über 8 Themen (überfällig/Risiken/Kosten/Kapazität/Qualifikationen/
Eskalation/Freigaben/Probleme), jede Antwort nutzt echte, bereits vorhandene
Auswertungsfunktionen. `lib/ai/briefing.ts`: Managementbriefing aus denselben
Dashboard-Funktionen (`lib/dashboard.ts`), nach Dringlichkeit sortiert. Neue Seite
„KI-Assistent" in der Hauptnavigation (`AssistantPage.tsx`, `App.tsx`).

### Paket 6a — Backend-Fundament: Mandanten, Auth, Rollen/Benutzer/Teams
Nutzer-Entscheidung (diese Sitzung): BuildVision Prozesse wird ein Mehrmandanten-**Produkt**
(mehrere Kunden, nicht nur ein interner Betrieb), Backend ist **Supabase**. Paket 6 damit nicht
mehr offen als Entscheidung, sondern als erste umgesetzte Phase - siehe Plan-Dokument dieser
Sitzung für die vollständige Herleitung.

`supabase/migrations/20260822120000_phase1_org_roles_users_teams.sql`: `organizations`
(inkl. `join_code` für Selbst-Beitritt ohne Admin-API), `profiles` (= `User`, referenziert
`auth.users`), `roles`, `teams`, `user_roles` (Join-Tabelle statt `User.roleIds`-Array). RLS auf
allen fünf Tabellen (`current_user_org_id()`/`current_user_is_admin()` als security-definer-
Hilfsfunktionen, sonst "infinite recursion" beim Nachschlagen der eigenen `profiles`-Zeile).
Zwei security-definer-RPCs lösen das Henne-Ei-Problem beim ersten Insert in `profiles`:
`create_organization_and_admin` (Registrierung → neue Organisation), `join_organization`
(Registrierung mit Einladungscode → bestehender Organisation beitreten, `is_admin = false`).

`src/hooks/useAuth.tsx` (`AuthProvider`/`useAuth`, in `main.tsx` um `<App/>` gelegt): Session
+ Organisationsprofil. `signUp` legt in `user_metadata` ab, ob `create` oder `join` gemeint war
(nötig, weil bei aktivierter E-Mail-Bestätigung direkt nach `signUp` noch keine Session
existiert - die passende RPC läuft dann bei der ersten echten Anmeldung nach Bestätigung, nicht
sofort). `src/components/AuthGate.tsx` rendert Login/Registrieren-Formular oder `children`
(erst wenn Session **und** Profil aufgelöst sind) - `App.tsx`s alter Demo-Nutzer-Dropdown
(`CurrentUserSwitcher`) ist komplett weg, ebenso `store.setCurrentUser`.

**"Benutzer hinzufügen" gibt es nicht mehr als Aktion.** Ein Admin lädt per E-Mail einzuladen
bräuchte Supabase' Admin-API und damit den `service_role`-Key, der niemals im Browser landen
darf. Stattdessen zeigt `UserManager.tsx` den Einladungscode der Organisation
(`store.organization.joinCode`) - neue Kolleg:innen registrieren sich selbst darüber
(`AuthGate`-Tab „Beitreten"). Eine echte E-Mail-Einladung bräuchte eine Supabase Edge Function
und ist bewusst nicht Teil dieser Phase.

`src/hooks/useAppStore.tsx`: `roles`/`users`/`teams` in `AppData` kommen jetzt aus einem
Fetch+Realtime-Effekt (`supabase.channel(...).on('postgres_changes', ...)`, komplettes
Neuladen bei jeder Änderung statt Payload-Patching - bei Organisationsgröße einfacher und
robuster). `addRole`/`updateRole`/`deleteRole`, `updateUser`/`deleteUser`,
`addTeam`/`updateTeam`/`deleteTeam`, `addUserQualification`/`updateUserQualification`/
`deleteUserQualification` sind jetzt async und schreiben direkt gegen Supabase.
`deleteRole` behält seine lokale Kaskade (Vorlagen/Instanzen-Referenzen entfernen) zusätzlich
zum Supabase-Delete, weil diese Entitäten noch lokal sind. `resetDemo()` lässt roles/users/teams
unangetastet (echte Organisationsdaten, keine Demo-Daten mehr) und setzt nur noch Vorlagen/
Projekte/etc. zurück. `lib/storage.ts#saveData` schreibt roles/users/teams/currentUserId
bewusst nicht mehr nach localStorage (kommen aus Supabase); `loadData`s bestehende
`?? seedDefaults.x`-Rückwärtskompatibilität deckt die dadurch fehlenden Schlüssel automatisch
ab, ohne dass dort etwas geändert werden musste. `lib/permissions.ts#effectivePermissions`:
"kein Benutzer" gibt jetzt `BASE_PERMISSIONS` statt `FULL_PERMISSIONS` zurück (war bewusster
Demo-Vorschau-Modus, mit echter Anmeldung ist "kein Benutzer" nur noch der kurze Ladezustand
vor dem ersten Fetch - sicherer Default). Die eigentliche Sicherheitsgrenze ist ohnehin RLS,
nicht diese Client-Prüfung.

**Bekannte, für diese Phase akzeptierte Lücken:**
- Alte, lokal gespeicherte Demo-Vorlagen/-Instanzen referenzieren weiterhin die alten
  `rolle-xxx`/`user-xxx`-Seed-IDs, die nach einer echten Registrierung nicht mehr existieren
  (neue Rollen/Benutzer sind jetzt UUIDs) - Zuweisungen zeigen dann "nicht zugewiesen" statt zu
  crashen. Betrifft nur Alt-Daten vor dieser Migration; "Demo zurücksetzen" umgeht es nicht mehr
  vollständig, weil roles/users/teams davon ausgenommen sind (siehe oben).
- `addUserQualification`/`updateUserQualification`/`deleteUserQualification` lesen-ändern-
  schreiben das ganze `qualifications`-JSONB-Feld aus dem zuletzt bekannten Client-Stand -
  zwei Admins, die **gleichzeitig dieselbe Person** bearbeiten, können sich überschreiben.
  Eng genug (eine Person, gleichzeitig, zwei Admins), um für Phase 1 hinnehmbar zu sein.
- Ladefenster zwischen "Session da" und "Rollen/Benutzer/Teams geladen": `AppStoreProvider`
  zeigt aktuell einen einfachen Ladetext statt der eigentlichen Oberfläche, keine
  Layout-Shift-Politur darüber hinaus.

### Paket 6b — Phase 2: Kontakte, Checklisten-Bibliothek, Prozessvorlagen
`supabase/migrations/20260822130000_phase2_contacts_checklists_templates.sql`: `contacts`
(flach), `checklist_templates` (`items` als JSONB), `process_templates` (`nodes`/`edges`/
`versionHistory`/`reviewFindings`/`risks`/`suggestions`/`readAcknowledgments` als JSONB, gleiche
Begründung wie `roles.permissions` in Phase 1 - `main_role_id`/`deputy_role_id` dagegen echte
Fremdschlüssel zu `roles`, `on delete set null` erledigt einen Teil der alten `deleteRole`-
Kaskade jetzt automatisch in Postgres statt in JS). RLS-Grenze bewusst **nicht** admin-only
(anders als roles/teams in Phase 1) - wer Vorlagen/Kontakte/Checklisten bearbeiten darf, ist
eine App-Rollen-Frage (`Permissions.prozesseBearbeiten` etc.), die weiterhin nur clientseitig
geprüft wird, RLS sichert hier nur die Mandantengrenze.

**Hochfrequenter Schreibzugriff berücksichtigt:** der Prozess-Editor bindet Textfelder direkt an
`updateTemplate` (jeder Tastendruck ein Aufruf) - ein Netzwerk-Write pro Tastendruck wäre spürbar
träge. `patchTemplate` in `useAppStore.tsx` aktualisiert lokalen State deshalb weiterhin
synchron/optimistisch (wie vor der Migration), persistiert aber gebündelt über einen
600ms-Debounce (`schedulePersist`, pro Tabellenzeile). `addContact`/`addChecklistTemplate`/
`createTemplate`/`duplicateTemplate`/`createTemplateFromVersion` erzeugen die ID clientseitig
(`crypto.randomUUID()` statt DB-Default), damit sie wie bisher synchron zurückgegeben werden
können (Aufrufer navigieren sofort zum neuen Datensatz) - **wichtig:** die Mapper in
`supabaseMappers.ts` müssen `id` deshalb explizit mitschreiben, sonst generiert Postgres eine
eigene und lokaler State/DB-Zeile laufen mit zwei verschiedenen IDs auseinander (genau dieser
Bug ist beim Verifizieren aufgetreten und wurde behoben - `mapContactToDb`/
`mapChecklistTemplateToDb`/`mapProcessTemplateToDb` schreiben `id` jetzt mit, wenn gesetzt).

`deleteRole`/`deleteQualificationType`s Kaskaden in Vorlagen (nodes[].roleId/
requiredQualificationTypeIds) laufen jetzt über `patchTemplate` statt direktem `setData`, sonst
würde die Kaskade nur lokal sichtbar sein und nie persistieren - `deleteQualificationType`s
Kaskade in `users.qualifications` (Phase-1-Entität) hatte denselben Fehler und wurde beim
Umsetzen dieser Phase gleich mitgefixt (war zwischen Phase 1 und 2 kurz kaputt).

### Paket 6c — Phase 3: Prozessinstanzen + Schritte (die laufende Engine)
`supabase/migrations/20260822140000_phase3_process_instances.sql`: `process_instances` -
`snapshot` (eingefrorene Vorlagenkopie) und `steps` als JSONB, gleiche Begründung wie
`process_templates.nodes/edges`. `project_id`/`phase_id` bewusst ohne Fremdschlüssel (`projects`
existiert erst nach Phase 4 - Constraint kommt dort per `ALTER TABLE` nach, gleiches Muster wie
`teams.lead_user_id` in Phase 1; `phase_id` wird nie ein echter Fremdschlüssel, `ProjectPhase`
steckt in `Project.phases` als JSONB). RLS wieder nicht admin-only (wie Phase 2).

**Zentraler Hebel: `patchInstance`/`mapInstance`.** Fast alle ~20 instanzverändernden Aktionen
liefen schon vor der Migration über diese zwei internen Helfer (wenden eine Engine-Funktion aus
`lib/engine/runtime.ts` an, schreiben Ergebnis + Notifications/Activity zurück) - beide jetzt um
`schedulePersist('process_instances', ...)` ergänzt, wodurch der Großteil der Aktionen "gratis"
migriert war. Nur echte Ausnahmen brauchten Einzelbehandlung: `createProject`/`reportProblem`
(legen neue Zeilen an, clientseitige UUID wie bei Vorlagen/Kontakten - `createInstance()` in
`lib/engine/runtime.ts` generiert die Instanz-ID seit dieser Phase mit `crypto.randomUUID()`
statt `createId('inst')`, sonst wäre sie keine gültige uuid für die Spalte), `deleteInstance`
(Supabase-Delete ergänzt), `addStepUpload`/`cancelInstance` (liefen bisher an `mapInstance`
vorbei direkt auf `setData` - für Konsistenz umgestellt, sonst hätten genau diese zwei Aktionen
nicht persistiert).

**Der Mount-Resync-Effekt** (überfällige Schritte beim Öffnen der App nachrechnen,
Automatisierungsregeln für `schritt_ueberfaellig` auslösen) schrieb ebenfalls direkt auf
`prev.instances` und wurde übersehen, bis beim Verifizieren auffiel, dass er sonst nie
persistiert - `overdueNotifiedAt` wäre bei jedem Reload/auf jedem Gerät neu "gerade erkannt"
worden, Automatisierungsregeln hätten mehrfach statt einmal ausgelöst. Läuft jetzt erst, wenn
`instancesLoaded` echte Daten bestätigt (vorher: liefe auf dem lokalen Platzhalter, dessen
Ergebnis der anschließende Supabase-Fetch ohnehin verworfen hätte), und persistiert geänderte
Instanzen einzeln. `schedulePersist`/`pendingWrites` mussten dafür im Komponentenkörper nach
oben wandern (vor diesen Effekt) - waren ursprünglich erst nach den Fetch-Effekten deklariert.

### Paket 6d — Phase 4: Projekte, Aktivität, Benachrichtigungen, Regeln (Migration vollständig)

`supabase/migrations/20260822150000_phase4_projects_activity_rules.sql`: `projects`
(phases/files/documents/externalGrants/risks/lessonsLearned als JSONB, gleiche Begründung wie
überall zuvor), plus **zwei echte Tabellen statt JSONB-auf-Parent** - `project_activity` und
`notifications` sind chronologisch wachsende Protokolle mit echtem Abfragebedarf (Zeitstrahl,
ungelesene Benachrichtigungen), keine "immer als Ganzes gelesen/geschriebene" Struktur wie
`process_templates.nodes`. Dazu `escalation_rules`, `automation_rules`, `document_comparisons`,
`systems` und `qualification_types` (dessen Fehlen sonst die letzte lokale AppData-Lücke gewesen
wäre). Der in Phase 3 zurückgestellte Fremdschlüssel `process_instances.project_id → projects.id`
wurde per `ALTER TABLE` nachgezogen.

**Kein gemeinsamer `patchX`-Helfer für Aktivität/Benachrichtigungen möglich** (anders als
`patchTemplate`/`patchInstance`/das neue `patchProject`) - rund 15 verstreute Aktionen (Kommentare,
Änderungen, Freigaben, Dokumentversionen, Automatisierungs-Ereignisse, der Engine-Notify-Pfad in
`lib/engine/runtime.ts`, ...) hängen Einträge direkt per `setData` an `prev.activity`/
`prev.notifications` an. Lösung: zwei Diff-Effekte in `useAppStore.tsx` beobachten
`data.activity`/`data.notifications`, vergleichen **inhaltlich** (nicht per Referenz - ein
Realtime-Refetch erzeugt sonst bei jedem Lauf neue Array-Referenzen mit gleichem Inhalt, das darf
keine Endlosschleife/unnötige Schreibvorgänge auslösen) gegen den zuletzt bekannten Stand
(`prevActivityRef`/`prevNotificationsRef`) und schreiben nur echte Neuzugänge/Änderungen.
`createProjectContainer` hat (Stand dieser Migration) **keine UI-Anbindung** - vorbestehende
Lücke, nicht Teil dieser Migration, wurde nur per Rohzugriff auf die DB verifiziert.

**Drei Bugklassen beim Verifizieren gefunden und behoben, alle strukturell wie schon in Phase
1-3 (jeweils "kannte den neuen Stand/Constraint noch nicht"):**
1. **Fünf vergessene `createId(...)`-Aufrufe für jetzt-uuid-Spalten**, systematisch nachgesucht
   nach dem ersten Fund (Aktivität ließ sich nicht speichern: "invalid input syntax for type
   uuid"): `lib/activity.ts` (`ProjectActivityEntry.id`), zwei Stellen in `useAppStore.tsx`
   (`AppNotification.id` in `runAutomationRules` und `addComment`s Erwähnungs-Benachrichtigungen),
   `lib/engine/runtime.ts` (`AppNotification.id` im **Haupt**-Notify-Pfad der Engine - der
   folgenreichste der fünf, da er bei jedem Schrittwechsel mit Benachrichtigungsregel greift, nicht
   nur bei einem Randfall), `compareDocumentVersions` (`DocumentComparison.id`). Alle auf
   `crypto.randomUUID()` umgestellt, gleiches Muster wie `createInstance()` in Phase 3.
2. **`resetDemo()`/`ResetButton` komplett entfernt.** Nach Phase 4 ist jedes AppData-Feld
   Supabase-backed - ein Klick hätte lokale Felder auf frische Seed-Daten zurückgesetzt, ohne das
   in Supabase nachzuziehen, und der nächste Realtime-Refetch hätte die echten (unveränderten)
   Daten sofort wieder drübergeschrieben. Stehenlassen wäre gegen das eigene "kein
   Dummy-Zustand"-Prinzip gewesen (Abschnitt Architektur, Punkt 7). `lib/storage.ts` liefert seitdem
   nur noch eine leere `AppData`-Ausgangsform vor dem ersten echten Fetch; `saveData` schreibt
   nichts mehr. **`lib/seed.ts`/`lib/seedInstances.ts` sind seitdem unreferenziert** (nur noch
   von `bootstrapData()` aus aufgerufen, das mit `resetDemo()` mitentfernt wurde) - bewusst nicht
   in dieser Phase gelöscht, um das Risiko am Ende einer großen Änderung nicht zu erhöhen; wäre ein
   sauberer eigenständiger Aufräum-Commit.
3. **Race Condition zwischen Instanz-Insert und Benachrichtigungs-Insert.** `createProject`/
   `reportProblem` legen eine neue Instanz UND ihre ersten Benachrichtigungen im selben lokalen
   `setData` an, feuern die beiden Supabase-Schreibvorgänge aber unabhängig voneinander ab (der
   Instanz-Insert direkt in der Aktion, die Benachrichtigung über den Diff-Effekt oben) - der
   Diff-Effekt kann schneller sein und an der Fremdschlüsselprüfung scheitern (Postgres-Code
   23503: die referenzierte Instanz existiert serverseitig noch nicht). Live beim Verifizieren
   aufgetreten (Testaufgabe mit Benachrichtigungsregel gestartet → "violates foreign key
   constraint"). Fix: `upsertWithRetryOnMissingParent()` in `useAppStore.tsx` - bei 23503 einmal
   kurz verzögert erneut versuchen, statt einen echten Fehler zu zeigen. Generisch für jeden
   ähnlichen Fall, nicht nur die zwei bekannten Aufrufer.

Alle vier Phasen live gegen ein echtes Supabase-Projekt verifiziert (nicht nur Build-grün):
Insert/Update/Delete je migrierter Tabelle, RLS-Mandantentrennung mit zwei echten Organisationen
bewiesen (Firma 2 sieht Firma 1 nicht, selbst bei gezielter Abfrage per ID), Realtime ohne Reload
bestätigt, Konto-Registrierung/Anmeldung/Beitreten per Einladungscode durchgespielt.

### Paket 6e — Erster produktiver Alltagstest: zwei Bugfixes + fünf neue Funktionen

Erster echter Alltagstest nach Abschluss der Migration (Paket 6a-6d) meldete acht Punkte.
Zwei waren klare Bugs, sofort behoben, vor dem eigentlichen Plan für die restlichen fünf:

- **Auth-Reset bei Tab-Fokuswechsel.** Supabase feuert `TOKEN_REFRESHED`/`USER_UPDATED` bei
  jedem Tab-Fokuswechsel; `useAuth.tsx` provisionierte darauf naiv neu und mountete
  `AppStoreProvider`/die ganze Oberfläche neu (spürbare Ladezeit, Rücksprung zur Übersicht).
  Fix: `stateRef` (in eigenem Effekt aktualisiert, nicht während des Renderns - oxlints
  `react(refs)`-Regel) plus Guard "schon `ready` für denselben Nutzer? Dann nichts tun".
- **KI-generierter Text größer als sein Feld.** `Textarea` in `components/ui.tsx` wächst
  jetzt automatisch mit dem Inhalt (`useLayoutEffect`, `scrollHeight`), `resize-none
  overflow-hidden` statt `resize-y`.

**Migration:** `supabase/migrations/20260823120000_phase5_project_folder_note_adhoc_tasks.sql` -
`projects.folder_note` (neue Spalte, gleiches Konzept wie `process_instances.folder_note`) plus
neue eigenständige Tabelle `ad_hoc_tasks`. RLS/Realtime-Muster identisch zu Phase 2-4
(org-gescoped, nicht admin-only).

**Bauvorhaben-Container: anlegen, auffinden, verknüpfen.** Größter Befund der Planungsphase:
`store.createProjectContainer` existierte bereits vollständig (legt `Project` lokal + in
Supabase an), hatte aber **keine einzige Aufrufstelle im gesamten Code** - ebenso
`ProjectDetail.tsx`s fünf Tabs. Es fehlte nur die Oberfläche, nicht die Fachlogik. Neu:
`CreateProjectContainerDialog.tsx` (Titel, Kunde, Ablage-Pfad - `ContactPicker` aus
`CreateProjectDialog.tsx` exportiert und wiederverwendet), ein "Bauvorhaben"-Abschnitt oberhalb
der bestehenden Instanzliste in `InstanceList.tsx` (bewusst **kein** Nav-Umbau - rein interne
Prozesse ohne Bauvorhaben, z.B. "Mitarbeiter einstellen", bleiben sichtbar), eine neue Karte
"Bestehenden Prozess verknüpfen" in `ProjectDetail.tsx`s Phasen-Tab (ruft die schon vorhandene
`assignInstanceToPhase` mit einer bislang unverknüpften Instanz auf - die bestehende
"Noch keiner Phase zugeordnet"-Anzeige übernimmt danach automatisch die Phasenzuordnung, ohne
eigenen Code), ein berechneter "Intern beteiligt"-Abschnitt im Extern-Tab (Rollen aus
`involvedRoleIds` + Snapshot-Knoten, Mitwirkende aus `step.completedByUserId` der verknüpften
Instanzen - rein abgeleitet, nichts Neues gespeichert).

**Eigenständige Aufgaben.** Neue Entität `AdHocTask`, bewusst getrennt von
`ProcessTemplate`/`ProcessInstance` (Architektur-Prinzip 1) - kein Graph, kein berechneter
Status, da nichts abzuleiten ist. `TaskList.tsx` bekam einen eigenen "Eigene Aufgaben"-Abschnitt
statt den bestehenden `{instance, step}`-Task-Typ auf eine Union umzubauen (ursprünglich so
geplant, während der Umsetzung bewusst verworfen: die bestehende Komponente ist für
Prozessschritte fein abgestimmt - Prioritäts-Sortierung, Vertretungs-Auflösung,
Qualifikationsprüfung, Zweig-Buttons - all das hätte für eine Entität ohne Prozessbezug nur
Sonderfälle erzeugt). `AdHocTaskDialog` dient sowohl Anlegen als auch Bearbeiten.
**Beim Verifizieren gefunden:** `reopenAdHocTask` existierte im Store, hatte aber keinen
UI-Auslöser - eine erledigte Aufgabe verschwand endgültig aus jeder Ansicht. Nachgezogen:
"Erledigte anzeigen (n)"-Umschalter im selben Abschnitt, mit "Wieder öffnen" je Zeile.

**Auswertungen: Mitarbeiter/Projekt/Prozess umschaltbar.** Pillenförmige Tab-Reihe (Muster aus
`ProjectDetail.tsx`/`ProcessEditor.tsx` übernommen) über der bestehenden Soll-Ist-Tabelle in
`AnalyticsPage.tsx`. "Nach Mitarbeiter" ist die unveränderte Bestandsfunktion
(`computeUserPerformance`). Neu in `lib/analytics.ts`: `computeProjectPerformance` (identische
Form, nach `instance.projectId` statt `userId` gruppiert) und `computeStepAdherence` (neu
gruppiert nach `(templateId, nodeId)` statt nach Nutzer/Version - "wie genau ein Prozess
eingehalten wird" heißt Schritt-Genauigkeit, nicht `computeEffectivenessByVersion`s
Versionsvergleich, der unverändert in `VersionHistoryPanel.tsx` bleibt). `CompletedEntry` (interne
Zwischenform in `analytics.ts`) bekam dafür `templateId`/`nodeId` zusätzlich zu den bestehenden
Feldern.

**Checklisten mit KI erstellen.** Neue Datei `lib/ai/checklistGenerator.ts`
(`generateChecklist`), spiegelt `generateProcess`s Austauschpunkt-Prinzip (Architektur, Punkt 5)
bewusst genau. Erst Abgleich gegen `STEP_PATTERNS`-Einträge mit hinterlegter Checkliste
(dieselbe Wissensbasis wie der Prozessgenerator, direkt statt nur indirekt genutzt), sonst
Zerlegung des Freitexts in einzelne Punkte (`splitIntoClauses`/`capitalize` aus `generator.ts`
dafür exportiert - keine zweite Zerlegung nachgebaut). Dialog `AiCreateChecklistDialog.tsx`
spiegelt `AiCreateDialog.tsx`s Ablauf (Vorschau vor Übernahme, Hinweis auf ggf. bereits
existierende gleichnamige Checkliste).

**Versionierung überarbeitet - der eigentlich gemeldete Fehler.**
`updateChecklistTemplate` erhöhte bisher **bei jedem Aufruf** `.version`, auch bei einem
einzelnen Tastendruck im Namen oder einem Checkbox-Klick (live nachvollzogen: eine Testcheckliste
stand bei Version 18). Jetzt patcht `updateChecklistTemplate` nur noch, eine neue, bewusste
Aktion `publishChecklistVersion` erhöht die Version gezielt (Button "Neue Version
veröffentlichen" in `ChecklistLibrary.tsx`) - identisches Prinzip wie `ProcessTemplate.version`,
das schon immer nur bei `approveTemplate` steigt. `duplicateTemplate`/`createTemplateFromVersion`
(Prozesse) setzen bewusst weiterhin `version: 1` auf der Kopie - kein Bug, ein neuer,
unabhängiger Entwurf beginnt korrekt bei Version 1.

**Beim Verifizieren gefunden: Migration vergessen vor dem ersten Testlauf.** Bauvorhaben-
Anlegen und Aufgabe-Anlegen sahen in der Oberfläche sofort erfolgreich aus (optimistisches
`setData`), scheiterten aber bei jedem Supabase-Schreibzugriff im Hintergrund still
(`folder_note`-Spalte/`ad_hoc_tasks`-Tabelle existierten serverseitig noch nicht) - erst
`read_console_messages` zeigte die echten Fehler. Nach Ausführen der Migration erneut
verifiziert, diesmal per direkter authentifizierter REST-Abfrage gegen die echten Tabellen
bestätigt (nicht nur UI-Anschein) - siehe Abschnitt „Arbeitsweise" oben für die daraus
gezogenen zwei Lehren (Migration-vor-Test-Reihenfolge, REST-Ground-Truth statt optimistischem
Client-State vertrauen).

## Damit ist die ursprüngliche 7-Pakete-Roadmap vollständig abgearbeitet

Jedes Feld von `AppData` liegt jetzt in Supabase, mandantengetrennt per RLS. Was clientseitig
(`lib/ai/*.ts`) blieb, ist eine bewusste, dokumentierte Entscheidung (Abschnitt Architektur, Punkt
5), kein Rest der Migration. Weitere Vertiefung (echte LLM-Anbindung an den bestehenden
Austauschpunkten, Undo/Redo, Mehrsprachigkeit, feingranulare Rechtematrix serverseitig statt nur
clientseitig, `lib/seed.ts`/`lib/seedInstances.ts` löschen) wäre eigenständig neu zu scopen,
nicht Teil der ursprünglichen Vorgabe.

## Vor echtem Launch noch zu erledigen

**Erledigt: Eigener SMTP-Anbieter.** Der eingebaute Mailer (Authentication → Emails,
Standardeinstellung) war von Supabase bewusst stark ratenlimitiert und nur für
Entwicklung/Tests gedacht - beim Verifizieren von Paket 6a lief das Projekt live in "email rate
limit exceeded", schon nach zwei, drei Registrierungen kurz hintereinander. Jetzt behoben: Resend
an `build-vision.de` angebunden (Domain per DKIM/SPF-Einträgen verifiziert), Zugangsdaten unter
Project Settings → Auth → SMTP Settings hinterlegt. Per Auth Logs bestätigt (`Env
GOTRUE_RATE_LIMIT_EMAIL_SENT changed, updating Email limiter from 2/1h to 30`) und per echter
Zustellung verifiziert (Passwort-Zurücksetzen-Mail an `info@build-vision.de` ausgelöst über
`POST /auth/v1/recover`, im Postfach angekommen).

**Bewusste Produktentscheidung (nicht mehr offen):** "Confirm email" (Authentication →
Providers → Email) bleibt ausgeschaltet - neue Registrierungen bekommen sofort eine aktive
Session, ohne die E-Mail-Adresse zu bestätigen. Nutzer-Entscheidung nach Abwägung, kein
technischer Kompromiss - falls das später doch geändert werden soll, ist es ein einzelner
Schalter in Supabase, keine Code-Änderung.

## Falls die Architektur-Review nicht mehr zugänglich ist

Es existiert ein als Claude-Artifact veröffentlichtes Analyse-Dokument ("Architektur-
Review") mit vollständiger Ist/Soll-Gegenüberstellung und der oben zusammengefassten
Paket-Reihenfolge. Falls der Link/Account-Zugriff fehlt: dieses Dokument hier plus ein
Blick in `types/process.ts` (alle Datentypen sind großzügig kommentiert mit "Konzept
„...""-Verweisen) ersetzt es vollständig.
