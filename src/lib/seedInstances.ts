import type { AppNotification, Contact, Project, ProjectActivityEntry, ProjectPhase, ProcessInstance, ProcessTemplate, Role } from '../types/process'
import { completeStep, createInstance, syncInstance } from './engine/runtime'
import { buildActivityEntry } from './activity'
import { createId } from './id'

/**
 * Bereits laufende Projekte für die Demo. Sie werden nicht als Konstante abgelegt,
 * sondern beim ersten Start echt durch die Engine gefahren - so ist der gezeigte Zustand
 * garantiert einer, den die Engine auch selbst erzeugen kann.
 */
export function createSeedInstances(
  templates: ProcessTemplate[],
  roles: Role[],
  contacts: Contact[],
): { instances: ProcessInstance[]; notifications: AppNotification[]; projects: Project[]; activity: ProjectActivityEntry[] } {
  const instances: ProcessInstance[] = []
  const notifications: AppNotification[] = []
  const projects: Project[] = []
  const activity: ProjectActivityEntry[] = []
  const findContact = (name: string) => contacts.find((c) => c.name === name)?.id
  const roleIds = (...names: string[]) =>
    names.map((n) => roles.find((r) => r.name === n)?.id).filter((id): id is string => Boolean(id))

  const baustelle = templates.find((t) => t.id === 'tpl-baustelle')
  if (baustelle) {
    let { instance, notifications: n } = createInstance(
      baustelle,
      {
        title: 'Projekt Müller – Neubau Einfamilienhaus',
        plannedStart: futureDate(-6),
        plannedEnd: futureDate(240),
        involvedRoleIds: roleIds('Projektleiter', 'Bauleiter', 'Einkauf'),
        participants: [
          { contactId: findContact('Max Müller') ?? '', label: 'Kunde' },
          { contactId: findContact('Kerstner Architekten') ?? '', label: 'Architekt' },
        ].filter((p) => p.contactId),
        folderNote: 'Server\\Projekte\\2026\\Müller_Neubau',
      },
      roles,
      true,
    )
    notifications.push(...n)
    // Auftragsübernahme und Materialbestellung sind durch; damit hängt der eine Strang
    // am Wartepunkt "Materiallieferung", die beiden anderen sind offene Aufgaben.
    const doneNodeNames: string[] = []
    for (const key of ['tpl-baustelle-uebernahme', 'tpl-baustelle-material']) {
      const step = completeStep(instance, key, roles, undefined, { completedByUserId: 'user-krueger' })
      instance = step.instance
      notifications.push(...step.notifications)
      doneNodeNames.push(baustelle.nodes.find((node) => node.id === key)?.name ?? key)
    }

    // Projektphasen (Konzept "Projektphasen/Meilensteine"): das Projekt läuft über mehrere
    // Prozesse hinweg - der Baustellenstart-Prozess hängt an der Phase "Arbeitsvorbereitung".
    const projectId = createId('projekt')
    const phases: ProjectPhase[] = [
      { id: createId('phase'), name: 'Planung', order: 0 },
      { id: createId('phase'), name: 'Arbeitsvorbereitung', order: 1 },
      { id: createId('phase'), name: 'Rohbau', order: 2 },
      { id: createId('phase'), name: 'Abnahme', order: 3 },
    ]
    instance = { ...instance, projectId, phaseId: phases[1].id }
    const createdAt = futureDate(-9)
    projects.push({
      id: projectId,
      title: instance.title,
      status: 'aktiv',
      customerContactId: findContact('Max Müller'),
      phases,
      files: [],
      documents: [],
      externalGrants: [],
      createdAt,
      updatedAt: createdAt,
    })
    activity.push(
      buildActivityEntry(projectId, 'projekt_angelegt', `Projekt „${instance.title}" angelegt`, {
        at: createdAt,
        visibility: 'intern',
      }),
      buildActivityEntry(projectId, 'phase_gewechselt', 'Phase gewechselt zu „Arbeitsvorbereitung"', {
        at: futureDate(-6),
        visibility: 'intern',
        instanceId: instance.id,
      }),
      ...doneNodeNames.map((name, i) =>
        buildActivityEntry(projectId, 'schritt_erledigt', `Schritt „${name}" abgeschlossen`, {
          at: futureDate(-6 + i * 0.3),
          visibility: 'intern',
          userId: 'user-krueger',
          instanceId: instance.id,
        }),
      ),
    )

    instances.push(backdate(instance, 6))
  }

  const angebot = templates.find((t) => t.id === 'tpl-angebot')
  if (angebot) {
    let { instance, notifications: n } = createInstance(
      angebot,
      {
        title: 'Angebot Bauhof Weber – Hallensanierung',
        participants: [{ contactId: findContact('Weber Bauhof GmbH') ?? '', label: 'Kunde' }].filter(
          (p) => p.contactId,
        ),
      },
      roles,
      true,
    )
    notifications.push(...n)
    const step = completeStep(instance, 'tpl-angebot-aufmass', roles)
    instance = step.instance
    notifications.push(...step.notifications)
    // Um 4 Tage zurückdatiert: die Kalkulation (Soll-Zeit 4 Std.) ist damit überfällig
    // und taucht in der Aufgabenliste rot auf.
    instances.push(backdate(instance, 4))
  }

  const anfrage = templates.find((t) => t.id === 'tpl-anfrage')
  if (anfrage) {
    const { instance, notifications: n } = createInstance(
      anfrage,
      { title: 'Anfrage Schneider – Dachsanierung' },
      roles,
      true,
    )
    notifications.push(...n)
    instances.push(backdate(instance, 0))
  }

  // Ein geplantes Projekt: komplett angelegt, aber noch nicht gestartet - zeigt den
  // neuen Status "Geplant" in der Demo.
  const einstellung = templates.find((t) => t.id === 'tpl-personal')
  if (einstellung) {
    const { instance } = createInstance(
      einstellung,
      {
        title: 'Neueinstellung Monteur – Frühjahr 2027',
        plannedStart: futureDate(30),
        involvedRoleIds: roleIds('Personal', 'Geschäftsführer'),
      },
      roles,
      false,
    )
    instances.push(instance)
  }

  // Ein pausiertes Projekt: lief schon, ist aber angehalten - zeigt "Pausiert".
  const maengel = templates.find((t) => t.id === 'tpl-maengel')
  if (maengel) {
    let { instance, notifications: n } = createInstance(
      maengel,
      { title: 'Mangel Dachrinne – Projekt Fischer' },
      roles,
      true,
    )
    notifications.push(...n)
    const step = completeStep(instance, 'tpl-maengel-aufnehmen', roles)
    instance = backdate(step.instance, 10)
    instance = { ...instance, status: 'pausiert' }
    instances.push(instance)
  }

  // Vier abgeschlossene Rechnungsprüfungen mit künstlich hoher Ist-Zeit - liefert der
  // Auswertung (Konzept §13-§15) genug Stichprobe, um eine Abweichung zu erkennen.
  const rechnung = templates.find((t) => t.id === 'tpl-rechnung')
  if (rechnung) {
    const jaEdge = rechnung.edges.find((e) => e.from === 'tpl-rechnung-korrekt' && e.label === 'JA')
    const lieferanten = ['Fischer Elektrotechnik', 'Stahl & Söhne Baustoffe', 'Sanitär Nowak', 'Kerstner Architekten']
    lieferanten.forEach((name, i) => {
      let { instance } = createInstance(rechnung, { title: `Rechnung ${name} – Nr. ${4200 + i}` }, roles, true)
      instance = completeStep(instance, 'tpl-rechnung-erfassen', roles).instance
      // Soll-Zeit des Schrittes ist 30 Minuten - hier real 48-54 Minuten hinterlegt.
      instance = {
        ...instance,
        steps: instance.steps.map((s) =>
          s.nodeId === 'tpl-rechnung-sachlich' ? { ...s, workSeconds: (48 + i * 2) * 60 } : s,
        ),
      }
      instance = completeStep(instance, 'tpl-rechnung-sachlich', roles, undefined, {
        completedByUserId: 'user-krueger',
      }).instance
      if (jaEdge) instance = completeStep(instance, 'tpl-rechnung-korrekt', roles, jaEdge.id).instance
      instance = completeStep(instance, 'tpl-rechnung-freigeben', roles, undefined, {
        completedByUserId: 'user-lang',
      }).instance
      instances.push(backdate(instance, 25 - i * 4))
    })
  }

  // Meldungen der Vergangenheit sollen nicht alle als frisch ungelesen erscheinen.
  const marked = notifications.map((entry, i) => ({ ...entry, read: i < notifications.length - 4 }))
  return { instances, notifications: marked, projects, activity }
}

function futureDate(daysFromNow: number): string {
  return new Date(Date.now() + daysFromNow * 86_400_000).toISOString()
}

/** Verschiebt alle Zeitstempel einer Instanz um `days` in die Vergangenheit. */
function backdate(instance: ProcessInstance, days: number): ProcessInstance {
  if (days <= 0) return instance
  const offset = days * 86_400_000
  const shift = (iso: string | undefined) =>
    iso === undefined ? undefined : new Date(new Date(iso).getTime() - offset).toISOString()

  return {
    ...instance,
    startedAt: shift(instance.startedAt) ?? instance.startedAt,
    steps: instance.steps.map((s) => ({
      ...s,
      activatedAt: shift(s.activatedAt),
      completedAt: shift(s.completedAt),
      dueAt: shift(s.dueAt),
    })),
  }
}

/** Rechnet alle aktiven Instanzen neu durch (z.B. beim App-Start, Wartepunkte/Fristen). */
export function resyncAll(
  instances: ProcessInstance[],
  roles: Role[],
): { instances: ProcessInstance[]; notifications: AppNotification[] } {
  const notifications: AppNotification[] = []
  const next = instances.map((instance) => {
    if (instance.status !== 'aktiv') return instance
    const result = syncInstance(instance, roles)
    notifications.push(...result.notifications)
    return result.instance
  })
  return { instances: next, notifications }
}
