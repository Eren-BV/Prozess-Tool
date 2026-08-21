import { useCallback, useEffect, useState } from 'react'

export type Theme = 'dark' | 'light'

const STORAGE_KEY = 'buildvision-theme'

/**
 * Liest den von main.tsx bereits synchron gesetzten Zustand (verhindert einen
 * hellen/dunklen Blitzer beim ersten Rendern) statt selbst erneut aus localStorage zu lesen.
 */
function currentTheme(): Theme {
  return document.documentElement.dataset.theme === 'light' ? 'light' : 'dark'
}

export function useTheme() {
  const [theme, setTheme] = useState<Theme>(currentTheme)

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    try {
      localStorage.setItem(STORAGE_KEY, theme)
    } catch {
      // Speicher gesperrt (privater Modus) - Auswahl bleibt nur für diese Sitzung erhalten.
    }
  }, [theme])

  const toggle = useCallback(() => {
    setTheme((t) => (t === 'dark' ? 'light' : 'dark'))
  }, [])

  return { theme, toggle }
}
