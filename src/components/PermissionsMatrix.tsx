import { Fragment } from 'react'
import type { Permissions } from '../types/process'
import { PERMISSION_GROUPS } from '../lib/permissions'
import { useAppStore } from '../hooks/useAppStore'
import { usePermissions } from '../hooks/usePermissions'
import { Select } from './ui'

/**
 * Rechteverwaltung (Konzept "Rechteverwaltung"): eine Zeile je Recht, eine Spalte je
 * Rolle - der Administrator behält dabei immer Vollzugriff, unabhängig von dieser
 * Tabelle (siehe `User.isAdmin` in Rollen & Benutzer → Benutzer).
 */
export function PermissionsMatrix() {
  const store = useAppStore()
  const { can } = usePermissions()
  const roles = store.data.roles

  const setPermission = (roleId: string, key: keyof Permissions, value: Permissions[keyof Permissions]) => {
    const role = roles.find((r) => r.id === roleId)
    if (!role) return
    store.updateRole(roleId, { permissions: { ...role.permissions, [key]: value } })
  }

  return (
    <div>
      <p className="mb-4 text-sm text-ink-soft">
        Legt fest, was eine Rolle darf. Der Administrator (markierbar bei einem Benutzer unter „Benutzer")
        hat davon unabhängig immer Vollzugriff. Hat eine Person mehrere Rollen, gilt je Recht die
        großzügigere ihrer Rollen.
      </p>

      <fieldset disabled={!can.benutzerverwaltung} className="overflow-x-auto rounded-xl border border-line disabled:opacity-70">
        <table className="w-full min-w-[900px] border-collapse text-xs">
          <thead>
            <tr className="border-b border-line bg-surface-2 text-left">
              <th className="sticky left-0 z-10 bg-surface-2 px-3 py-2.5 text-[10px] font-semibold tracking-wide text-ink-faint uppercase">
                Recht
              </th>
              {roles.map((role) => (
                <th key={role.id} className="px-3 py-2.5 text-center text-[10px] font-semibold whitespace-nowrap" style={{ color: role.color }}>
                  {role.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {PERMISSION_GROUPS.map((group) => (
              <Fragment key={group.title}>
                <tr className="border-b border-line-soft bg-surface-2/50">
                  <td colSpan={roles.length + 1} className="px-3 py-1.5 text-[10px] font-semibold tracking-wide text-ink-faint uppercase">
                    {group.title}
                  </td>
                </tr>
                {group.keys.map(({ key, label, kind }) => (
                  <tr key={key} className="border-b border-line-soft">
                    <td className="sticky left-0 z-10 bg-surface px-3 py-2 text-ink-soft">{label}</td>
                    {roles.map((role) => (
                      <td key={role.id} className="px-3 py-1.5 text-center">
                        {kind === 'bool' ? (
                          <input
                            type="checkbox"
                            checked={Boolean(role.permissions[key])}
                            onChange={(e) => setPermission(role.id, key, e.target.checked)}
                            className="size-3.5 accent-brand"
                          />
                        ) : kind === 'sichtbarkeit-projekt' ? (
                          <Select
                            value={role.permissions.projekteSichtbarkeit}
                            onChange={(e) => setPermission(role.id, 'projekteSichtbarkeit', e.target.value as Permissions['projekteSichtbarkeit'])}
                            className="py-1 text-[11px]"
                          >
                            <option value="zugewiesen">Zugewiesen</option>
                            <option value="alle">Alle</option>
                          </Select>
                        ) : (
                          <Select
                            value={role.permissions.kontakteSichtbarkeit}
                            onChange={(e) => setPermission(role.id, 'kontakteSichtbarkeit', e.target.value as Permissions['kontakteSichtbarkeit'])}
                            className="py-1 text-[11px]"
                          >
                            <option value="keine">Keine</option>
                            <option value="eingeschraenkt">Eingeschränkt</option>
                            <option value="alle">Alle</option>
                          </Select>
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </Fragment>
            ))}
          </tbody>
        </table>
      </fieldset>
    </div>
  )
}
