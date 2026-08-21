import { useAppStore } from './useAppStore'
import { effectivePermissions } from '../lib/permissions'

/** Effektive Rechte des aktuell "angemeldeten" Demo-Benutzers (siehe App.tsx Umschalter). */
export function usePermissions() {
  const store = useAppStore()
  const currentUser = store.data.users.find((u) => u.id === store.data.currentUserId)
  const can = effectivePermissions(currentUser, store.data.roles)
  return { can, currentUser, isAdmin: Boolean(currentUser?.isAdmin) || !currentUser }
}
