import { useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import clsx from 'clsx'
import { useAuth } from '../hooks/useAuth'
import { Button, Card, Field, Input } from './ui'

type Mode = 'anmelden' | 'gruenden' | 'beitreten'

/**
 * Ersetzt das frühere Demo-Nutzerwechsel-Dropdown durch echte Anmeldung (Supabase Auth).
 * Rendert `children` erst, wenn Session + Organisationsprofil vollständig aufgelöst sind -
 * AppStoreProvider kann sich deshalb intern auf eine bereits gültige Organisation verlassen.
 */
export function AuthGate({ children }: { children: ReactNode }) {
  const auth = useAuth()

  if (auth.status === 'ready') return <>{children}</>

  return (
    <div className="flex h-full items-center justify-center bg-surface-2 px-4">
      <div className="w-full max-w-sm">
        <div className="mb-6 text-center">
          <p className="text-lg font-semibold tracking-tight">BuildVision</p>
          <p className="text-sm text-ink-faint">Unternehmer-Zentrale</p>
        </div>
        <Card>
          {auth.status === 'loading' && <StatusMessage text="Wird geladen …" />}
          {auth.status === 'provisioning' && <StatusMessage text="Organisation wird eingerichtet …" />}
          {auth.status === 'error' && <ErrorPanel message={auth.message} onSignOut={auth.signOut} />}
          {auth.status === 'signed-out' && <AuthForm />}
          {auth.status === 'password-recovery' && <SetNewPasswordForm />}
        </Card>
      </div>
    </div>
  )
}

function StatusMessage({ text }: { text: string }) {
  return <p className="py-6 text-center text-sm text-ink-soft">{text}</p>
}

function ErrorPanel({ message, onSignOut }: { message: string; onSignOut: () => Promise<void> }) {
  return (
    <div className="space-y-3 py-2 text-center">
      <p className="text-sm text-red-600 dark:text-red-300">{message}</p>
      <Button variant="quiet" onClick={() => onSignOut()}>
        Zurück zur Anmeldung
      </Button>
    </div>
  )
}

function AuthForm() {
  const auth = useAuth()
  const [mode, setMode] = useState<Mode>('anmelden')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [name, setName] = useState('')
  const [orgName, setOrgName] = useState('')
  const [joinCode, setJoinCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirmPending, setConfirmPending] = useState(false)
  const [resetSent, setResetSent] = useState(false)

  const requestReset = async () => {
    if (!email) {
      setError('Bitte zuerst die E-Mail-Adresse oben eingeben.')
      return
    }
    setError(null)
    setBusy(true)
    try {
      const result = await auth.requestPasswordReset(email)
      if (result.error) setError(result.error)
      else setResetSent(true)
    } finally {
      setBusy(false)
    }
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    setBusy(true)
    try {
      if (mode === 'anmelden') {
        const result = await auth.signIn(email, password)
        if (result.error) setError(result.error)
      } else if (mode === 'gruenden') {
        const result = await auth.signUpCreateOrganization(email, password, name, orgName)
        if (result.error) setError(result.error)
        else setConfirmPending(true)
      } else {
        const result = await auth.signUpJoinOrganization(email, password, name, joinCode)
        if (result.error) setError(result.error)
        else setConfirmPending(true)
      }
    } finally {
      setBusy(false)
    }
  }

  if (confirmPending) {
    return (
      <div className="space-y-3 py-2 text-center">
        <p className="text-sm text-ink">Fast geschafft.</p>
        <p className="text-sm text-ink-soft">
          Falls Ihr Supabase-Projekt E-Mail-Bestätigung verlangt: Link in der Mail an {email} öffnen, danach hier
          anmelden. Falls nicht, sind Sie gleich angemeldet.
        </p>
        <Button
          variant="quiet"
          onClick={() => {
            setConfirmPending(false)
            setMode('anmelden')
          }}
        >
          Zur Anmeldung
        </Button>
      </div>
    )
  }

  return (
    <form onSubmit={submit}>
      <div className="mb-4 grid grid-cols-3 gap-1 rounded-lg bg-surface-2 p-1 text-xs">
        {(
          [
            ['anmelden', 'Anmelden'],
            ['gruenden', 'Neue Firma'],
            ['beitreten', 'Beitreten'],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setMode(key)}
            className={clsx(
              'rounded-md px-2 py-1.5 font-medium transition',
              mode === key ? 'bg-surface text-ink shadow-sm' : 'text-ink-faint hover:text-ink-soft',
            )}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="space-y-3">
        <Field label="E-Mail">
          <Input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@firma.de" />
        </Field>
        <Field label="Passwort">
          <Input
            type="password"
            required
            minLength={6}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="mind. 6 Zeichen"
          />
        </Field>

        {mode !== 'anmelden' && (
          <Field label="Ihr Name">
            <Input required value={name} onChange={(e) => setName(e.target.value)} placeholder="Vor- und Nachname" />
          </Field>
        )}

        {mode === 'gruenden' && (
          <Field label="Firmenname" hint="Legt Ihre Organisation neu an - Sie werden automatisch Administrator.">
            <Input required value={orgName} onChange={(e) => setOrgName(e.target.value)} placeholder="z. B. Bauer GmbH" />
          </Field>
        )}

        {mode === 'beitreten' && (
          <Field label="Einladungscode" hint="Von einem Administrator Ihrer Organisation erhalten.">
            <Input required value={joinCode} onChange={(e) => setJoinCode(e.target.value)} placeholder="8-stelliger Code" />
          </Field>
        )}

        {error && <p className="text-xs text-red-600 dark:text-red-300">{error}</p>}

        <Button type="submit" variant="primary" disabled={busy} className="w-full">
          {mode === 'anmelden' ? 'Anmelden' : 'Registrieren'}
        </Button>

        {mode === 'anmelden' && (
          resetSent ? (
            <p className="text-center text-xs text-ink-soft">
              Zurücksetzen-Mail an {email} gesendet - Link darin öffnen, um ein neues Passwort zu setzen.
            </p>
          ) : (
            <button
              type="button"
              onClick={requestReset}
              disabled={busy}
              className="w-full text-center text-xs text-ink-faint transition hover:text-brand"
            >
              Passwort vergessen?
            </button>
          )
        )}
      </div>
    </form>
  )
}

function SetNewPasswordForm() {
  const auth = useAuth()
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    if (password !== confirm) {
      setError('Die beiden Passwörter stimmen nicht überein.')
      return
    }
    setBusy(true)
    try {
      const result = await auth.updatePassword(password)
      if (result.error) setError(result.error)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit}>
      <div className="space-y-3">
        <p className="text-sm text-ink-soft">Neues Passwort für Ihr Konto festlegen.</p>
        <Field label="Neues Passwort">
          <Input
            type="password"
            required
            minLength={6}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="mind. 6 Zeichen"
            autoFocus
          />
        </Field>
        <Field label="Passwort wiederholen">
          <Input type="password" required minLength={6} value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        </Field>
        {error && <p className="text-xs text-red-600 dark:text-red-300">{error}</p>}
        <Button type="submit" variant="primary" disabled={busy} className="w-full">
          Passwort setzen
        </Button>
        <button
          type="button"
          onClick={() => auth.signOut()}
          className="w-full text-center text-xs text-ink-faint transition hover:text-brand"
        >
          Abbrechen, zurück zur Anmeldung
        </button>
      </div>
    </form>
  )
}
