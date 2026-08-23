import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { AuthProvider } from './hooks/useAuth'

// Synchron vor dem ersten Render setzen, damit die Seite nicht kurz im falschen
// Theme aufblitzt, bevor React (und useTheme) übernimmt.
try {
  const stored = localStorage.getItem('buildvision-theme')
  document.documentElement.dataset.theme = stored === 'light' ? 'light' : 'dark'
} catch {
  document.documentElement.dataset.theme = 'dark'
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AuthProvider>
      <App />
    </AuthProvider>
  </StrictMode>,
)
