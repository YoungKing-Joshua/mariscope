import { useCallback, useEffect, useRef, useState } from 'react'

// VITE_STATIC=1 builds read saved JSON (apps/api/export_static.py) instead of calling the API.
export const STATIC = import.meta.env.VITE_STATIC === '1'
export const BASE = import.meta.env.BASE_URL
export const reportUrl = (ext: 'csv' | 'pdf', s: string, e: string) => (STATIC ? `${BASE}data/static/${'report'}.${ext}` : `/api/report.${ext}?start=${s}&end=${e}`)

export async function get<T>(url: string, signal?: AbortSignal): Promise<T> {
  if (STATIC) url = `${BASE}data/static/${url.replace('/api/', '').split('?')[0].replace('/', '-')}.json`
  const r = await fetch(url, { signal })
  if (!r.ok) throw new Error(`HTTP ${r.status}`)
  return r.json()
}

export type Status = 'idle' | 'loading' | 'ok' | 'error'
export type Api<T> = { data: T | null; status: Status; error: string; retry: () => void }

/** Loads one endpoint on its own. url=null waits. Stale requests are cancelled when the url changes. */
export function useApi<T>(url: string | null): Api<T> {
  const [state, setState] = useState<{ data: T | null; status: Status; error: string }>({ data: null, status: 'idle', error: '' })
  const [n, setN] = useState(0)
  useEffect(() => {
    if (!url) { setState({ data: null, status: 'idle', error: '' }); return }
    const ac = new AbortController()
    setState({ data: null, status: 'loading', error: '' })
    get<T>(url, ac.signal).then(d => setState({ data: d, status: 'ok', error: '' }))
      .catch(e => { if (e.name !== 'AbortError') setState({ data: null, status: 'error', error: String(e.message || e) }) })
    return () => ac.abort()
  }, [url, n])
  const retry = useCallback(() => setN(x => x + 1), [])
  return { ...state, retry }
}

/** Seconds since `active` became true (for "still working" hints). */
export function useElapsed(active: boolean) {
  const [s, setS] = useState(0)
  const t0 = useRef(0)
  useEffect(() => {
    if (!active) { setS(0); return }
    t0.current = Date.now()
    const id = setInterval(() => setS(Math.round((Date.now() - t0.current) / 1000)), 1000)
    return () => clearInterval(id)
  }, [active])
  return s
}
