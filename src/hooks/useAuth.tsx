import { createContext, useContext, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase } from '../lib/supabaseClient'
import { mapOrganizationFromDb } from '../lib/supabaseMappers'
import type { OrganizationRow } from '../lib/supabaseMappers'

/**
 * Registrierung legt entweder eine neue Organisation an (`create_organization_and_admin`) oder
 * tritt einer bestehenden über deren Einladungscode bei (`join_organization`) - beides
 * security-definer-RPCs (siehe supabase/migrations), weil RLS das erste Insert in `profiles`
 * sonst blockieren würde. `signUp` selbst legt nur den auth.users-Eintrag an; welche RPC danach
 * läuft, steht in `user_metadata` (siehe unten), damit es sowohl direkt nach der Registrierung
 * (wenn die E-Mail-Bestätigung deaktiviert ist und sofort eine Session existiert) als auch erst
 * bei der ersten echten Anmeldung nach Bestätigung funktioniert - derselbe Code-Pfad deckt
 * beide Supabase-Projekteinstellungen ab.
 */
type PendingSignupMeta =
  | { mode: 'create'; org_name: string; admin_name: string }
  | { mode: 'join'; join_code: string; member_name: string }

type AuthState =
  | { status: 'loading' }
  | { status: 'signed-out' }
  | { status: 'provisioning' }
  | { status: 'error'; message: string }
  | { status: 'ready'; userId: string; organization: { id: string; name: string; joinCode: string } }
  // Session stammt aus einem Passwort-Zurücksetzen-Link (Supabase-Ereignis PASSWORD_RECOVERY) -
  // bewusst kein normales Provisionieren/Laden der Organisation, solange kein neues Passwort
  // gesetzt wurde (Konzept "Passwort vergessen").
  | { status: 'password-recovery'; userId: string }

type AuthContextValue = AuthState & {
  signIn: (email: string, password: string) => Promise<{ error?: string }>
  signUpCreateOrganization: (email: string, password: string, name: string, orgName: string) => Promise<{ error?: string }>
  signUpJoinOrganization: (email: string, password: string, name: string, joinCode: string) => Promise<{ error?: string }>
  requestPasswordReset: (email: string) => Promise<{ error?: string }>
  updatePassword: (newPassword: string) => Promise<{ error?: string }>
  signOut: () => Promise<void>
}

const AuthContext = createContext<AuthContextValue | null>(null)

async function provisionAndLoad(session: Session): Promise<AuthState> {
  const { data: profile, error: profileError } = await supabase
    .from('profiles')
    .select('id, organization_id')
    .eq('id', session.user.id)
    .maybeSingle()

  if (profileError) return { status: 'error', message: profileError.message }

  let organizationId = profile?.organization_id as string | undefined

  if (!organizationId) {
    const meta = session.user.user_metadata as Partial<PendingSignupMeta> | undefined
    let rpcError: string | undefined
    if (meta?.mode === 'create' && meta.org_name && meta.admin_name) {
      const { data, error } = await supabase.rpc('create_organization_and_admin', {
        org_name: meta.org_name,
        admin_name: meta.admin_name,
      })
      if (error) rpcError = error.message
      else organizationId = data as string
    } else if (meta?.mode === 'join' && meta.join_code && meta.member_name) {
      const { data, error } = await supabase.rpc('join_organization', {
        p_join_code: meta.join_code,
        p_member_name: meta.member_name,
      })
      if (error) rpcError = error.message
      else organizationId = data as string
    } else {
      return { status: 'error', message: 'Kein Organisationsprofil gefunden und keine ausstehende Registrierung.' }
    }

    // React StrictMode (Entwicklung) führt Effekte bewusst doppelt aus - ein zweiter,
    // gleichzeitiger Aufruf hier trifft dann auf "Profil existiert bereits" (siehe Migration),
    // obwohl der erste Aufruf bereits erfolgreich war. Statt das als Fehler zu zeigen: einmal
    // nachschauen, ob in der Zwischenzeit doch ein Profil entstanden ist, bevor aufgegeben wird.
    if (rpcError) {
      const { data: retryProfile } = await supabase
        .from('profiles')
        .select('organization_id')
        .eq('id', session.user.id)
        .maybeSingle()
      if (retryProfile?.organization_id) organizationId = retryProfile.organization_id
      else return { status: 'error', message: rpcError }
    }
  }

  const { data: orgRow, error: orgError } = await supabase
    .from('organizations')
    .select('id, name, join_code, created_at')
    .eq('id', organizationId)
    .single()
  if (orgError || !orgRow) return { status: 'error', message: orgError?.message ?? 'Organisation nicht gefunden.' }

  return { status: 'ready', userId: session.user.id, organization: mapOrganizationFromDb(orgRow as OrganizationRow) }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ status: 'loading' })
  // Spiegelt `state` für den Event-Handler weiter unten (der Effekt läuft nur einmal, `state` in
  // seiner Closure wäre sonst dauerhaft der Stand vom Mount) - Zuweisung bewusst in einem eigenen
  // Effekt statt direkt im Funktionskörper, Refs sollen nicht während des Renderns mutiert werden.
  const stateRef = useRef(state)
  useEffect(() => {
    stateRef.current = state
  }, [state])
  // Sperre statt einer reinen Statusprüfung: `getSession()` (unten) und `onAuthStateChange`s
  // erstes Ereignis (u.a. INITIAL_SESSION) laufen beim Laden nebenläufig und liefern bei einem
  // frisch aus einem Zurücksetzen-Link erzeugten Login-Fenster denselben, technisch gültigen
  // Recovery-Nutzer - ohne diese Sperre gewinnt manchmal der allgemeine Pfad das Wettrennen und
  // loggt normal ein, bevor `PASSWORD_RECOVERY` überhaupt verarbeitet wird (genau der Fehler, der
  // beim Testen auftrat: kurz das Zurücksetzen-Formular, dann sofort angemeldet). Wird nur von
  // `updatePassword` wieder gelöst, nie durch einen weiteren Ladevorgang.
  const recoveryLockRef = useRef(false)

  useEffect(() => {
    let cancelled = false

    async function handleSession(session: Session | null) {
      if (recoveryLockRef.current) return
      if (!session) {
        if (!cancelled) setState({ status: 'signed-out' })
        return
      }
      if (!cancelled) setState({ status: 'provisioning' })
      const result = await provisionAndLoad(session)
      if (!cancelled && !recoveryLockRef.current) setState(result)
    }

    supabase.auth.getSession().then(({ data }) => handleSession(data.session))
    const { data: subscription } = supabase.auth.onAuthStateChange((event, session) => {
      // Der Klick auf den Link aus einer Passwort-Zurücksetzen-Mail liefert eine echte, gültige
      // Sitzung (beweist nur den Mailzugriff) - ganz normal weiterzuladen würde den Nutzer ohne
      // Umweg direkt in die Anwendung einloggen, ohne je ein neues Passwort gesetzt zu haben.
      // Eigener Zustand stattdessen, `updatePassword` unten führt danach normal weiter.
      if (event === 'PASSWORD_RECOVERY' && session) {
        recoveryLockRef.current = true
        if (!cancelled) setState({ status: 'password-recovery', userId: session.user.id })
        return
      }
      // TOKEN_REFRESHED/USER_UPDATED feuern u.a. bei jedem Tab-Fokuswechsel (Supabase prüft dann
      // automatisch die Session) - für denselben, bereits bekannten Nutzer gibt es dabei nichts
      // neu zu laden. Ein erneutes Provisionieren würde AppStoreProvider/Shell komplett neu
      // mounten: spürbare Ladezeit durch zwei Netzwerk-Roundtrips (profiles + organizations) UND
      // Shells lokaler Ansichts-Status geht verloren - man landet wieder auf der Übersicht statt
      // dort, wo man zuletzt gearbeitet hat. Echte Wechsel (anderer Nutzer, Abmeldung, erster
      // Ladevorgang) laufen weiterhin ganz normal durch `handleSession`.
      const alreadyReadyForSameUser =
        (event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED') &&
        session &&
        stateRef.current.status === 'ready' &&
        stateRef.current.userId === session.user.id
      if (alreadyReadyForSameUser) return
      handleSession(session)
    })

    return () => {
      cancelled = true
      subscription.subscription.unsubscribe()
    }
  }, [])

  const value: AuthContextValue = {
    ...state,

    async signIn(email, password) {
      const { error } = await supabase.auth.signInWithPassword({ email, password })
      return error ? { error: error.message } : {}
    },

    async signUpCreateOrganization(email, password, name, orgName) {
      const meta: PendingSignupMeta = { mode: 'create', org_name: orgName, admin_name: name }
      const { error } = await supabase.auth.signUp({ email, password, options: { data: meta } })
      return error ? { error: error.message } : {}
    },

    async signUpJoinOrganization(email, password, name, joinCode) {
      const meta: PendingSignupMeta = { mode: 'join', join_code: joinCode, member_name: name }
      const { error } = await supabase.auth.signUp({ email, password, options: { data: meta } })
      return error ? { error: error.message } : {}
    },

    async requestPasswordReset(email) {
      // `redirectTo` explizit auf die aktuell laufende Adresse setzen - sonst greift Supabase'
      // Projekt-Standard (Site URL), der bei einem frisch angelegten Projekt meist noch auf
      // `localhost:3000` steht, unabhängig davon, auf welchem Port diese Anwendung tatsächlich
      // läuft. Setzt voraus, dass diese Adresse in Supabase unter Authentication → URL
      // Configuration → Redirect URLs erlaubt ist - sonst greift dort trotzdem der Standard.
      const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin })
      return error ? { error: error.message } : {}
    },

    async updatePassword(newPassword) {
      const { error } = await supabase.auth.updateUser({ password: newPassword })
      if (error) return { error: error.message }
      // Sperre erst jetzt lösen - genau der Moment, den sie schützen soll, ist vorbei.
      recoveryLockRef.current = false
      // Regulär weiterladen (Organisation/Profil auflösen), statt den Nutzer nach dem Setzen des
      // neuen Passworts auf der Zurücksetzen-Seite stehen zu lassen.
      const { data } = await supabase.auth.getSession()
      if (data.session) {
        setState({ status: 'provisioning' })
        setState(await provisionAndLoad(data.session))
      }
      return {}
    },

    async signOut() {
      // Sonst bliebe die Recovery-Sperre aktiv und der nächste Ladevorgang (der nach dem
      // Abmelden ausgelöste SIGNED_OUT-Event eingeschlossen) würde stillschweigend nichts tun -
      // man bliebe auf dem Zurücksetzen-Formular hängen, ganz ohne Rückweg zur Anmeldung.
      recoveryLockRef.current = false
      await supabase.auth.signOut()
    },
  }

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth muss innerhalb von AuthProvider verwendet werden')
  return ctx
}
