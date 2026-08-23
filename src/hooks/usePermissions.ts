import { useAppStore } from './useAppStore'
import { effectivePermissions } from '../lib/permissions'

/** Effektive Rechte der angemeldeten Person (echte Anmeldung seit Paket 6a, siehe AuthGate). */
export function usePermissions() {
  const store = useAppStore()
  const currentUser = store.data.users.find((u) => u.id === store.data.currentUserId)
  const can = effectivePermissions(currentUser, store.data.roles)
  return { can, currentUser, isAdmin: Boolean(currentUser?.isAdmin) }
}
