# BuildVision Prozesse — Übergabe-Dokument

Dieses Dokument existiert, damit eine neue Claude-Code-Sitzung (auch unter einem anderen
Account) sofort weiß, was dieses Projekt ist, wie hier gearbeitet wird und wo genau
weiterzumachen ist. Es wird nicht automatisch aktuell gehalten — bei größeren Änderungen
bitte den Abschnitt "Stand" nachziehen.

## Was das hier ist

Ein Prozess-Management-Tool für ein Bauunternehmen (Sanierung/Renovierung), das die
Funktionsbreite von GBTEC/CWA SmartProcess/Babtec/Asana/Jira/Process Street/Tallyfy/Pipefy
in einer Anwendung bündeln soll. Vite/React/TypeScript, läuft **komplett clientseitig**
(kein Server, Daten in `localStorage`). Port 5175.

```bash
npm install
npm run dev      # Port 5175
npm run build    # tsc -b && vite build
npm run lint      # oxlint
```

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
- Danach **echte Browser-Verifikation** (nicht nur Compile-Erfolg): Dev-Server starten,
  als passender Demo-Nutzer anmelden (Dropdown oben, z.B. `user-bauer` = Michael Bauer,
  Geschäftsführer mit Vollrechten), die neue Funktion tatsächlich benutzen, Werte in
  `localStorage` (`buildvision-prozesse:v2`) stichprobenartig gegenlesen.
- **"Demo zurücksetzen"** ist zweistufig (Klick → Bestätigungs-Klick "Wirklich
  zurücksetzen") — beim Testen per Skript beide Klicks simulieren.
- Nach direkten `localStorage`-Edits per Skript **immer neu laden** (`navigate`), bevor man
  weiterklickt — React hält sonst noch den alten Stand im Speicher und überschreibt die
  manuelle Änderung beim nächsten Save-Effect wieder.
- Änderungen an `useAppStore.tsx` betreffen fast immer auch `lib/storage.ts` (Migration
  alter Daten) und `lib/seed.ts` (`createSeedData()` + `AppData`-Rückgabe) — beide immer
  mitziehen, sonst bricht `tsc` sofort mit "Property fehlt in Typ AppData".
- Am Ende jedes Arbeitsblocks Demo zurücksetzen, damit der nächste Test sauber startet.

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

## Offen — hier weitermachen

**Paket 6 — Backend-Entscheidung.** Explizit als *bewusste Entscheidung des Nutzers*
markiert, nicht einfach weiterzubauen. Kernfrage: bleibt die App ein reines Demo-/
Single-User-Werkzeug (aktueller Zustand, komplett clientseitig), oder wird in ein echtes
Backend investiert (Datenbank, Auth, Server-Scheduler)? Nur Letzteres schaltet frei:

- Prozessstart per echtem API/Webhook/E-Mail (aktuell unmöglich ohne erreichbaren Server)
- Wiederkehrende Prozesse mit echtem Cron statt "wird beim App-Öffnen nachgerechnet"
- Echte Mehrbenutzer-Gleichzeitigkeit (aktuell ist "Benutzer wechseln" eine Demo-Auswahl im
  selben Browser, keine echte Anmeldung — zwei Personen an zwei Rechnern sehen nicht
  dieselben Daten)
- KI-Agenten, die selbstständig etwas ausführen (brauchen eine Ausführungsumgebung
  außerhalb eines einzelnen Browser-Tabs)

Nächster Schritt: mit dem Nutzer klären, welche Richtung gewünscht ist, **nicht** diese
Entscheidung stillschweigend treffen. Danach entweder bei einem reinen Frontend-Tool
bleiben (nichts weiter zu tun) oder eine Backend-Migration als eigenes, größeres Vorhaben
planen (Datenmodell in `types/process.ts` ist weitgehend backend-tauglich, da schon relational
gedacht — die eigentliche Arbeit liegt in Auth, Sync-Strategie für `localStorage` → DB, und
welcher Teil zuerst migriert wird).

Danach ist die ursprüngliche 7-Pakete-Roadmap vollständig abgearbeitet. Weitere Vertiefung
(z.B. echte Backend-Migration, echte LLM-Anbindung an den bestehenden Austauschpunkten,
Undo/Redo, Mehrsprachigkeit) wäre eigenständig neu zu scopen, nicht Teil der ursprünglichen
Vorgabe.

## Falls die Architektur-Review nicht mehr zugänglich ist

Es existiert ein als Claude-Artifact veröffentlichtes Analyse-Dokument ("Architektur-
Review") mit vollständiger Ist/Soll-Gegenüberstellung und der oben zusammengefassten
Paket-Reihenfolge. Falls der Link/Account-Zugriff fehlt: dieses Dokument hier plus ein
Blick in `types/process.ts` (alle Datentypen sind großzügig kommentiert mit "Konzept
„...""-Verweisen) ersetzt es vollständig.
