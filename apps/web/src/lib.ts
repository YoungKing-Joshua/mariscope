// Shared types and small helpers for the UI.

export type Cell = { lat: number; lon: number; gear: string; hours: number }
export type Vessel = { id: string; name: string; flag: string | null; type: string | null; ssvid: string | null; gear: string | null; events: number; hours: number; last: string; lat: number; lon: number; shore_km: number | null }
export type Port = { name: string; kind: string; lat: number; lon: number; visits: number }
export type Flag = { id: string; kind: string; title: string; detail: string; lat: number; lon: number; when: string; vessel: string | null }
export type Hab = { cells: { lat: number; lon: number; sst: number | null; chl: number | null }[]; cell_deg: number; sst: { period: string[]; source: string }; chl: { period: string[]; source: string; note: string }; caveat: string; comparison: Record<'sst' | 'chl', { bin: string; area_pct: number; effort_pct: number }[]> }
export type Det = { lat: number; lon: number; detections: number; near_offshore: boolean }
export type SumRow = { metric: string; current: number; previous: number; change: string }
export type Monthly = { month: string; gear: string; hours: number }

/** One fixed colour per gear, used on the map, legend, charts and lists. Chosen to stay apart from the flag (violet) and radar (grey) colours. */
export const GEAR_COLOR: Record<string, string> = {
  trawlers: '#38bdf8', tuna_purse_seines: '#fb923c', drifting_longlines: '#facc15', fishing: '#2dd4bf', inactive: '#9ca3af',
  set_longlines: '#f472b6', pole_and_line: '#a3e635', purse_seines: '#f87171', squid_jigger: '#818cf8', fixed_gear: '#fcd34d',
}
export const GEAR_OTHER = '#cbd5e1'
export const gearColor = (g: string | null | undefined) => (g && GEAR_COLOR[g]) || GEAR_OTHER

const GEAR_NAME: Record<string, string> = { fishing: 'Fishing (gear unspecified)', inactive: 'Inactive (not fishing)' }
/** Sentence-case gear name, e.g. tuna_purse_seines -> "Tuna purse seines". */
export const gearName = (g: string | null | undefined) => {
  if (!g) return 'Unknown'
  if (GEAR_NAME[g]) return GEAR_NAME[g]
  const s = g.replace(/_/g, ' ').toLowerCase()
  return s.charAt(0).toUpperCase() + s.slice(1)
}

export const FLAG_COLOR = '#c084fc'    // watch flags (diamond)
export const RADAR_COLOR = '#e2e8f0'   // radar detections (hollow ring): neutral on purpose
export const PORT_COLOR = '#f8fafc'    // ports (square)
export const HAB_COLORS = { area: '#7c93b8', effort: '#f1f5f9' } // habitat charts: a palette that shares nothing with the gear colours

export const FLAG_KIND: Record<string, string> = { gap: 'AIS gap', loitering: 'Loitering', encounter: 'Encounter', edge: 'Near EEZ edge', mpa: 'Inside MPA box', port: 'Port activity' }
export const flagKindName = (k: string) => FLAG_KIND[k] ?? k

/** Habitat colour ramps. The same stops feed the map paint and the colour bars. */
export const RAMPS = {
  sst: { label: 'Sea-surface temperature', unit: '°C', stops: [[26.5, '#2563eb'], [27.5, '#fde68a'], [28.5, '#dc2626']] as [number, string][], ticks: ['26.5', '27.5', '28.5 or more'], low: 'below 26.5 shown as the coolest colour' },
  chl: { label: 'Chlorophyll-a', unit: 'mg m⁻³', stops: [[0.1, '#164e63'], [0.4, '#4ade80'], [1, '#fef08a']] as [number, string][], ticks: ['0.1', '0.4', '1 or more'], low: 'values outside the range are clamped to its ends' },
}

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
/** "2026-09-15" (or a full ISO timestamp) -> "15 Sep 2026". Anything else is returned unchanged. */
export function fmtDate(iso: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? '')
  return m ? `${+m[3]} ${MON[+m[2] - 1]} ${m[1]}` : (iso ?? '')
}
export const fmtDateTime = (iso: string) => { const m = /T(\d{2}:\d{2})/.exec(iso); return m ? `${fmtDate(iso)}, ${m[1]} UTC` : fmtDate(iso) }
/** "2026-10" -> "Oct 2026" */
export const fmtMonth = (ym: string) => { const m = /^(\d{4})-(\d{2})$/.exec(ym); return m ? `${MON[+m[2] - 1]} ${m[1]}` : ym }
/** "15 Sep – 14 Dec 2026" (year shown once when equal). */
export function fmtRange(a: string, b: string): string {
  if (!a || !b) return ''
  return a.slice(0, 4) === b.slice(0, 4) ? `${fmtDate(a).replace(/ \d{4}$/, '')} – ${fmtDate(b)}` : `${fmtDate(a)} – ${fmtDate(b)}`
}

export const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!))
export const dayShift = (d: string, n: number) => new Date(new Date(d + 'T00:00:00Z').getTime() + n * 864e5).toISOString().slice(0, 10)
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5)

/** The one place the caveat is stated in full. */
export const CAVEAT = [
  'Recent activity from public data with about 72 hours of lag. It is not live tracking.',
  'This is not an enforcement system.',
  '“Apparent fishing” is an algorithm’s estimate, not confirmed fishing.',
  'AIS misses most canoes and small boats, so artisanal fishing is largely invisible here.',
  'Flags and radar detections are indicators to review, never accusations; each has ordinary explanations.',
  'The protected-area box is approximate: no official boundary file exists.',
]
