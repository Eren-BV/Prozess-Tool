import { useEffect, useRef, useState } from 'react'

interface SpeechRecognitionResultLike {
  results: { [index: number]: { [index: number]: { transcript: string } }; length: number }
}

interface SpeechRecognitionLike extends EventTarget {
  lang: string
  interimResults: boolean
  continuous: boolean
  start: () => void
  stop: () => void
  onresult: ((event: SpeechRecognitionResultLike) => void) | null
  onend: (() => void) | null
  onerror: (() => void) | null
}

declare global {
  interface Window {
    SpeechRecognition?: new () => SpeechRecognitionLike
    webkitSpeechRecognition?: new () => SpeechRecognitionLike
  }
}

/**
 * Diktieren statt Tippen (Konzept "Diktieren") - überall dort einsetzbar, wo längerer Text
 * eingegeben wird. Nutzt die native Web-Speech-API des Browsers; ohne Unterstützung (z.B.
 * Firefox) rendert die Komponente gar nichts, statt einen kaputten Button zu zeigen.
 */
export function MicButton({ onResult, className }: { onResult: (text: string) => void; className?: string }) {
  const [supported, setSupported] = useState(true)
  const [listening, setListening] = useState(false)
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null)

  useEffect(() => {
    const Ctor = window.SpeechRecognition ?? window.webkitSpeechRecognition
    if (!Ctor) {
      setSupported(false)
      return
    }
    const recognition = new Ctor()
    recognition.lang = 'de-DE'
    recognition.interimResults = false
    recognition.continuous = false
    recognition.onresult = (event) => {
      const text = event.results[event.results.length - 1]?.[0]?.transcript
      if (text) onResult(text)
    }
    recognition.onend = () => setListening(false)
    recognition.onerror = () => setListening(false)
    recognitionRef.current = recognition
    return () => recognition.stop()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  if (!supported) return null

  return (
    <button
      type="button"
      title={listening ? 'Aufnahme läuft - klicken zum Beenden' : 'Diktieren'}
      onClick={() => {
        if (listening) {
          recognitionRef.current?.stop()
          setListening(false)
        } else {
          recognitionRef.current?.start()
          setListening(true)
        }
      }}
      className={className ?? `rounded-md px-1.5 py-0.5 text-ink-faint transition hover:bg-surface-3 hover:text-ink ${listening ? 'text-red-600 dark:text-red-400' : ''}`}
    >
      {listening ? '● Aufnahme' : '🎤'}
    </button>
  )
}
