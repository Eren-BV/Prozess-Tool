# BuildVision Prozesse

Prozesse werden nicht nur gezeichnet, sondern gestartet und abgearbeitet: Zuständige
bekommen Aufgaben, Abhängigkeiten werden berücksichtigt, der Stand ist jederzeit
nachvollziehbar. Inzwischen deutlich über ein MVP hinausgewachsen — Kosten- und
Risikomanagement, Teams/Qualifikationen, Versionshistorie, Verbesserungskreislauf,
Automatisierungsregeln, Simulation und ein regelbasierter KI-Assistent sind dabei.

**Für den vollständigen aktuellen Stand, offene Punkte und wie hier gearbeitet wird:
siehe [CLAUDE.md](./CLAUDE.md).** Diese Datei hier bleibt die kurze technische Einführung.

```bash
npm install
npm run dev
```

Läuft auf Port 5175 (Eintrag `prozess-tool` in `../.claude/launch.json`).
`npm run build` erzeugt die statische Auslieferung, `npm run lint` prüft mit oxlint.

## Aufbau

```
src/
  types/process.ts        Datenmodell - Vorlage/Instanz strikt getrennt
  lib/
    engine/runtime.ts     Ausführung: Status, Zweige, Fristen, Benachrichtigungen
    ai/generator.ts       Prozess aus Freitext
    ai/copilot.ts         Analysen als bestätigungspflichtige Vorschläge
    ai/templateReview.ts  KI-Prüfung vor Freigabe
    ai/assistant.ts       Regelbasierter Frage-Antwort-Assistent
    ai/briefing.ts         Managementbriefing
    ai/knowledge.ts       Fachwissen Bau/Handwerk (Muster, Rollen, Systeme)
    cost.ts / risk.ts     Prozesskosten, Risiko-Register
    qualifications.ts     Qualifikationsmatrix, Ablauf-Warnung
    versionDiff.ts        Grafischer Versionsvergleich
    effectiveness.ts      Wirksamkeitsprüfung je Prozessversion
    automation.ts         Wenn-Dann-Regelwerk
    simulation.ts         Kritischer Pfad, Engpassanalyse
    layout.ts             Automatische Anordnung (Ebenen-Layout)
    shapes.ts             Formen je Bausteintyp und Pfeilverlauf
    graph.ts              Abgeleitete Vorgänger/Nachfolger, topologische Ordnung
  hooks/useAppStore.tsx   Zentraler Zustand, Persistenz im Browser
  components/             Oberfläche
```

## Zwei Entscheidungen, die den Rest erklären

**Grafik und Text sind eine Datenquelle.** Beide Ansichten schreiben über
`updateTemplate` auf dasselbe `ProcessTemplate`. Vorgänger und Nachfolger werden aus den
Kanten abgeleitet und nirgends zusätzlich gespeichert. Die geforderte Synchronität ist
dadurch eine Eigenschaft des Modells und keine Funktion, die man vergessen kann
aufzurufen.

**Der Status wird berechnet, nicht fortgeschrieben.** Gespeichert wird nur, was
tatsächlich passiert ist: abgeschlossen, gewählter Zweig, abgehakte Punkte. Ob ein
Schritt aktiv, blockiert oder übersprungen ist, rechnet `computeInstanceView` jedes Mal
neu aus. Deshalb funktionieren parallele Stränge, Zusammenführungen, Entscheidungen und
Rücksprünge zusammen, ohne dass sich Statusübergänge widersprechen können.

Eine Zusammenführung wirkt automatisch richtig: es zählen nur Kanten aus erreichbaren
Zweigen. Nach einer Aufspaltung heißt das „alle müssen fertig sein", nach einer
Entscheidung „einer reicht" — ohne dass jemand einen Join-Typ einstellen muss.

## Grafischer Editor

- **Hell/Dunkel**: Umschalter in der Seitenleiste (`useTheme`), Auswahl bleibt in
  `localStorage` erhalten. Läuft komplett über CSS-Variablen (`index.css`) - Tailwinds
  `@theme`-Utilities referenzieren `var(--color-x)` statt fester Werte, ein Attribut
  `data-theme="light"` auf `<html>` reicht deshalb, um die ganze Oberfläche inklusive
  Canvas/SVG umzufärben, ohne eine Komponente anzufassen.
- **Maus**: Linksklick wählt/verschiebt, Linksklick+Ziehen auf leerer Fläche zieht einen
  Mehrfachauswahl-Rahmen auf, Shift-Klick ergänzt die Auswahl, Rechtsklick+Ziehen
  verschiebt die Arbeitsfläche.
- **Direkt im Baustein**: Doppelklick auf einen Baustein oder eine Kantenbeschriftung
  schaltet auf Inline-Bearbeitung um.
- **Schnell-Einfügen**: ausgewählter Baustein zeigt Plus-Punkte an freien Seiten: Klick
  öffnet eine Typauswahl und legt den neuen Schritt direkt verbunden an
  (`lib/quickAdd.ts`).
- **Schnell-Typwechsel**: kleines Dropdown über dem ausgewählten Baustein
  (`applyKindChange` in `lib/nodeFactory.ts` behält vorhandene Inhalte).
- **Verbindungen**: ausgewählte Kante zeigt Griffe an beiden Enden zum Umhängen
  (`reassignEdgeEndpoint` im Store).
- **Anhänge**: Bilder unter 400 KB bekommen eine echte Vorschau (`lib/attachments.ts`),
  PDF/Excel/Word bleiben Referenz (Name, Größe) - localStorage ist keine Dateiablage.

## Stand der KI

Der Assistent arbeitet **regelbasiert und vollständig im Browser**. Das ist bewusst so:
die Demo läuft ohne Backend auf der Website, und ein API-Schlüssel im Frontend wäre
öffentlich einsehbar.

`generateProcess(prompt, roles)` in `src/lib/ai/generator.ts` ist der Austauschpunkt. Für
die Produktivversion wird dort ein Aufruf an die Claude-API gegen einen eigenen Server
gesetzt, der dasselbe `GeneratedProcess` zurückliefert. Editor, Engine und Oberfläche
bleiben unverändert. Die Systemregeln, nach denen ein guter BuildVision-Prozess gebaut
wird, stehen fachlich in `ai/knowledge.ts` und lassen sich direkt als Prompt-Vorgaben
weiterverwenden.

Der Co-Pilot ändert nie von sich aus etwas — jeder Befund ist ein Vorschlag mit
„Übernehmen".

## Daten

Alles liegt in `localStorage` (`buildvision-prozesse:v2`). Beim ersten Start werden
Demo-Rollen, -Benutzer, -Teams, -Qualifikationen und mehrere laufende Projekte angelegt;
die Projekte werden echt durch die Engine gefahren, damit der gezeigte Zustand einer ist,
den die Engine auch selbst erzeugen kann. „Demo zurücksetzen" stellt den
Auslieferungszustand wieder her (zweistufig: Klick, dann „Wirklich zurücksetzen").

## Noch nicht enthalten

Alles, was zwingend einen Server voraussetzt: Prozessstart per echtem Webhook/E-Mail,
echtes Cron-Scheduling für wiederkehrende Prozesse, echte Mehrbenutzer-Gleichzeitigkeit
(„Benutzer wechseln" ist eine Demo-Auswahl im selben Browser, keine echte Anmeldung),
KI-Agenten mit eigenständiger Ausführung. Das ist eine bewusste, noch offene
Architektur-Entscheidung — siehe [CLAUDE.md](./CLAUDE.md) Abschnitt „Offen".
