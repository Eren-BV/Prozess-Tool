import * as pdfjsLib from 'pdfjs-dist'

// Vite-Muster aus der pdfjs-dist-Dokumentation: `new URL(..., import.meta.url)` wird von
// Vite statisch erkannt und zu einer echten Asset-URL aufgelöst - robuster als `?url`/
// `?worker`, die im Dev-Server bei dieser pdfjs-dist-Version hängen blieben.
pdfjsLib.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString()

export { pdfjsLib }
