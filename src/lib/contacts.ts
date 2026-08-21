import type { ContactKind } from '../types/process'

export const CONTACT_KIND_LABEL: Record<ContactKind, string> = {
  kunde: 'Kunde',
  partner: 'Partner',
  nachunternehmer: 'Nachunternehmer',
  lieferant: 'Lieferant',
  architekt: 'Architekt',
  planer: 'Planer',
  sonstige: 'Sonstige',
}
