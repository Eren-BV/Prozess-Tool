import { useCallback, useEffect, useRef, useState } from 'react'
import type { RefObject } from 'react'

export interface Viewport {
  x: number
  y: number
  zoom: number
}

const MIN_ZOOM = 0.25
const MAX_ZOOM = 2.5

/**
 * Zoom und Verschieben der Arbeitsfläche.
 *
 * Der Zoom läuft bewusst auf den Mauszeiger zu und nicht auf die Bildmitte - beim
 * Arbeiten an einem einzelnen Schritt ist das der einzige Weg, der sich natürlich
 * anfühlt. Das Wheel-Event wird nicht-passiv registriert, weil React `onWheel`
 * passiv anhängt und `preventDefault()` dort wirkungslos wäre (die Seite würde scrollen).
 */
export function useViewport(ref: RefObject<SVGSVGElement | null>) {
  const [viewport, setViewport] = useState<Viewport>({ x: 0, y: 0, zoom: 1 })
  const panStart = useRef<{ x: number; y: number; vx: number; vy: number } | null>(null)
  const [panning, setPanning] = useState(false)

  useEffect(() => {
    const element = ref.current
    if (!element) return

    const onWheel = (event: WheelEvent) => {
      event.preventDefault()
      const rect = element.getBoundingClientRect()
      const px = event.clientX - rect.left
      const py = event.clientY - rect.top

      setViewport((prev) => {
        const factor = Math.exp(-event.deltaY * 0.0015)
        const zoom = clamp(prev.zoom * factor, MIN_ZOOM, MAX_ZOOM)
        // Weltpunkt unter dem Cursor festhalten: er darf sich beim Zoomen nicht bewegen.
        const worldX = (px - prev.x) / prev.zoom
        const worldY = (py - prev.y) / prev.zoom
        return { zoom, x: px - worldX * zoom, y: py - worldY * zoom }
      })
    }

    element.addEventListener('wheel', onWheel, { passive: false })
    return () => element.removeEventListener('wheel', onWheel)
  }, [ref])

  const startPan = useCallback(
    (event: { clientX: number; clientY: number }) => {
      panStart.current = { x: event.clientX, y: event.clientY, vx: viewport.x, vy: viewport.y }
      setPanning(true)
    },
    [viewport.x, viewport.y],
  )

  useEffect(() => {
    if (!panning) return
    const onMove = (event: PointerEvent) => {
      const start = panStart.current
      if (!start) return
      setViewport((prev) => ({
        ...prev,
        x: start.vx + (event.clientX - start.x),
        y: start.vy + (event.clientY - start.y),
      }))
    }
    const onUp = () => {
      panStart.current = null
      setPanning(false)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
    }
  }, [panning])

  /** Bildschirm- in Weltkoordinaten - für Drop-Positionen und Knoten-Drags. */
  const toWorld = useCallback(
    (clientX: number, clientY: number) => {
      const rect = ref.current?.getBoundingClientRect()
      if (!rect) return { x: 0, y: 0 }
      return {
        x: (clientX - rect.left - viewport.x) / viewport.zoom,
        y: (clientY - rect.top - viewport.y) / viewport.zoom,
      }
    },
    [ref, viewport],
  )

  const zoomBy = useCallback((factor: number) => {
    setViewport((prev) => {
      const zoom = clamp(prev.zoom * factor, MIN_ZOOM, MAX_ZOOM)
      return { ...prev, zoom }
    })
  }, [])

  /** Passt den Ausschnitt so an, dass der gesamte Prozess sichtbar ist. */
  const fitTo = useCallback(
    (bounds: { minX: number; minY: number; maxX: number; maxY: number } | null) => {
      const rect = ref.current?.getBoundingClientRect()
      if (!rect || !bounds) return
      const padding = 60
      const width = Math.max(1, bounds.maxX - bounds.minX)
      const height = Math.max(1, bounds.maxY - bounds.minY)
      const zoom = clamp(
        Math.min((rect.width - padding * 2) / width, (rect.height - padding * 2) / height),
        MIN_ZOOM,
        1.2,
      )
      setViewport({
        zoom,
        x: rect.width / 2 - ((bounds.minX + bounds.maxX) / 2) * zoom,
        y: rect.height / 2 - ((bounds.minY + bounds.maxY) / 2) * zoom,
      })
    },
    [ref],
  )

  return { viewport, startPan, panning, toWorld, zoomBy, fitTo, setViewport }
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}
