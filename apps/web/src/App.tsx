import { useEffect, useMemo, useRef, useState } from 'react'
import * as maplibregl from 'maplibre-gl'
// Bundle the worker with its shared chunk so it also loads in production builds.
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { BASE, STATIC, reportUrl, useApi } from './api'
import { Panel, Tile } from './Panel'
maplibregl.setWorkerUrl(workerUrl)

type Cell = { lat: number; lon: number; gear: string; hours: number }
type Vessel = { id: string; name: string; flag: string | null; type: string | null; ssvid: string | null; gear: string | null; events: number; hours: number; last: string; lat: number; lon: number; shore_km: number | null }
type Port = { name: string; kind: string; lat: number; lon: number; visits: number }
type Flag = { id: string; kind: string; title: string; detail: string; lat: number; lon: number; when: string; vessel: string | null }
type Hab = { cells: { lat: number; lon: number; sst: number | null; chl: number | null }[]; cell_deg: number; sst: { period: string[]; source: string }; chl: { period: string[]; source: string; note: string }; caveat: string; comparison: Record<'sst' | 'chl', { bin: string; area_pct: number; effort_pct: number }[]> }
type Det = { lat: number; lon: number; detections: number; near_offshore: boolean }
type SumRow = { metric: string; current: number; previous: number; change: string }
type Monthly = { month: string; gear: string; hours: number }

const GEAR_COLORS = ['#14b8a6', '#38bdf8', '#6366f1', '#f59e0b', '#f472b6', '#a3e635', '#94a3b8']
const nice = (g: string) => g.replace(/_/g, ' ')
const chip = (on: boolean) => `px-2 py-0.5 rounded-full text-xs border ${on ? 'bg-teal-500 text-[#0b1f3a] border-teal-300 font-medium' : 'border-[#6b9bd1] text-sky-100'}`
const dayShift = (d: string, n: number) => new Date(new Date(d + 'T00:00:00Z').getTime() + n * 864e5).toISOString().slice(0, 10)

export default function App() {
  const meta = useApi<{ data_end: string; period?: string[]; generated?: string }>('/api/meta')
  const presets = useApi<{ ranges: { days: number; start: string; end: string }[] }>(STATIC ? null : '/api/presets')
  const latestStr = meta.data?.data_end ?? ''
  const generated = meta.data?.generated ?? ''
  // draft = what the inputs show; range = what is loaded (applied after a short pause, so typing does not fire heavy calls)
  const [draft, setDraft] = useState<{ start: string; end: string } | null>(null)
  const [range, setRange] = useState<{ start: string; end: string } | null>(null)
  useEffect(() => {
    const m = meta.data; if (!m) return
    const r = m.period ? { start: m.period[0], end: m.period[1] } : { start: dayShift(m.data_end, -90), end: m.data_end }
    setDraft(r); setRange(r)
  }, [meta.data])
  useEffect(() => {
    if (!draft || (range && draft.start === range.start && draft.end === range.end)) return
    if (draft.start > draft.end || draft.start.length !== 10 || draft.end.length !== 10) return
    const id = setTimeout(() => setRange(draft), 800)
    return () => clearTimeout(id)
  }, [draft, range])
  const start = range?.start ?? '', end = range?.end ?? ''
  const q = range ? `start=${start}&end=${end}` : null
  const effort = useApi<{ cells: Cell[] }>(q && `/api/effort?${q}`)
  const vesselsApi = useApi<{ vessels: Vessel[] }>(q && `/api/vessels?${q}`)
  const portsApi = useApi<{ ports: Port[] }>(q && `/api/ports?${q}`)
  const monthlyApi = useApi<{ rows: Monthly[] }>(q && `/api/effort/monthly?${q}`)
  const flagsApi = useApi<{ flags: Flag[]; mpa_extent: { lat: number[]; lon: number[] } }>(q && `/api/flags?${q}`)
  const detApi = useApi<{ unmatched: Det[]; unmatched_total: number; matched_total: number; note: string }>(q && `/api/detections?${q}`)
  const habApi = useApi<Hab>(q && `/api/habitat?${q}`)
  const sumApi = useApi<{ rows: SumRow[]; previous: { period: string[] } }>(q && `/api/summary?${q}`)

  const [gear, setGear] = useState('all')
  const [flagKind, setFlagKind] = useState('all'); const [layer, setLayer] = useState<'none' | 'sst' | 'chl'>('none')
  const [showDet, setShowDet] = useState(true)
  const [sel, setSel] = useState<Vessel | null>(null)
  const mapEl = useRef<HTMLDivElement>(null); const map = useRef<maplibregl.Map | null>(null); const ready = useRef(false)
  const vesselsRef = useRef<Vessel[]>([])

  const cells = effort.data?.cells ?? [], vessels = vesselsApi.data?.vessels ?? [], ports = portsApi.data?.ports ?? [], monthly = monthlyApi.data?.rows ?? []
  const flags = flagsApi.data?.flags ?? [], mpa = flagsApi.data?.mpa_extent ?? null, det = detApi.data, hab = habApi.data
  vesselsRef.current = vessels

  const gears = useMemo(() => [...new Set([...cells.map(c => c.gear), ...vessels.map(v => v.gear).filter(Boolean) as string[]])].sort(), [cells, vessels])
  const shownVessels = useMemo(() => vessels.filter(v => gear === 'all' || v.gear === gear), [vessels, gear])
  const shown = useMemo(() => cells.filter(c => gear === 'all' || c.gear === gear), [cells, gear])
  const totalHours = Math.round(shown.reduce((s, c) => s + c.hours, 0))
  const lastEvent = vessels.reduce((m, v) => (v.last > m ? v.last : m), '')
  const nearShore = useMemo(() => [...shownVessels].filter(v => v.shore_km != null).sort((a, b) => a.shore_km! - b.shore_km!).slice(0, 8), [shownVessels])
  const flagKinds = useMemo(() => [...new Set(flags.map(f => f.kind))], [flags])
  const shownFlags = useMemo(() => flags.filter(f => flagKind === 'all' || f.kind === flagKind), [flags, flagKind])
  const chart = useMemo(() => {
    const by: Record<string, Record<string, number>> = {}
    monthly.filter(r => gear === 'all' || r.gear === gear).forEach(r => { (by[r.month] ||= {})[r.gear] = r.hours })
    return Object.keys(by).sort().map(m => ({ month: m, ...by[m] }))
  }, [monthly, gear])
  const chartGears = [...new Set(monthly.map(r => r.gear))].filter(g => gear === 'all' || g === gear)

  // map init
  useEffect(() => {
    const m = new maplibregl.Map({ container: mapEl.current!, style: 'https://tiles.openfreemap.org/styles/positron', bounds: [[-3.8, 1.6], [1.8, 6.4]], fitBoundsOptions: { padding: 20 } })
    map.current = m; m.addControl(new maplibregl.NavigationControl(), 'top-right')
    m.on('load', () => {
      m.addSource('eez', { type: 'geojson', data: `${BASE}data/ghana_eez.geojson` })
      m.addLayer({ id: 'eez-fill', type: 'fill', source: 'eez', paint: { 'fill-color': '#0ea5e9', 'fill-opacity': 0.06 } })
      m.addLayer({ id: 'eez-line', type: 'line', source: 'eez', paint: { 'line-color': '#0369a1', 'line-width': 1.5, 'line-dasharray': [3, 2] } })
      for (const s of ['habitat', 'effort', 'ports', 'vessels', 'flags', 'mpa', 'det']) m.addSource(s, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
      m.addLayer({ id: 'habitat', type: 'fill', source: 'habitat', paint: { 'fill-color': ['interpolate', ['linear'], ['get', 'v'], 0, '#1e3a8a'], 'fill-opacity': 0.55, 'fill-antialias': false } })
      m.addLayer({ id: 'effort', type: 'circle', source: 'effort', paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 5, 1.5, 9, 6], 'circle-color': ['interpolate', ['linear'], ['get', 'hours'], 0, '#5eead4', 5, '#14b8a6', 20, '#0f766e', 60, '#134e4a'], 'circle-opacity': 0.7 } })
      m.addLayer({ id: 'ports', type: 'circle', source: 'ports', paint: { 'circle-radius': 5, 'circle-color': '#0b1f3a', 'circle-stroke-color': '#fff', 'circle-stroke-width': 2 } })
      m.addLayer({ id: 'port-label', type: 'symbol', source: 'ports', layout: { 'text-field': ['get', 'name'], 'text-size': 11, 'text-offset': [0, 1.1], 'text-font': ['Noto Sans Regular'] }, paint: { 'text-color': '#0b1f3a', 'text-halo-color': '#fff', 'text-halo-width': 1.5 } })
      m.addLayer({ id: 'vessels', type: 'circle', source: 'vessels', paint: { 'circle-radius': 5, 'circle-color': '#f59e0b', 'circle-stroke-color': '#0b1f3a', 'circle-stroke-width': 1.5 } })
      m.addLayer({ id: 'det', type: 'circle', source: 'det', paint: { 'circle-radius': 4, 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': '#ef4444', 'circle-stroke-width': 1.2, 'circle-stroke-opacity': 0.7 } })
      m.addLayer({ id: 'mpa-line', type: 'line', source: 'mpa', paint: { 'line-color': '#a855f7', 'line-width': 2, 'line-dasharray': [1, 2] } })
      m.addLayer({ id: 'flags', type: 'circle', source: 'flags', paint: { 'circle-radius': 6, 'circle-color': '#a855f7', 'circle-stroke-color': '#fff', 'circle-stroke-width': 2 } })
      m.on('click', 'flags', e => { const p = e.features![0].properties as any; new maplibregl.Popup({ offset: 8 }).setLngLat((e.features![0].geometry as any).coordinates).setHTML(`<b>${p.title}</b><br/>${p.vessel ?? ''} ${p.when}<br/>${p.detail}<br/><i>Indicator to review, not an accusation.</i>`).addTo(m) })
      const pop = new maplibregl.Popup({ closeButton: false, closeOnClick: false, offset: 8 })
      m.on('mousemove', 'vessels', e => {
        m.getCanvas().style.cursor = 'pointer'; const p = e.features![0].properties as any
        pop.setLngLat((e.features![0].geometry as any).coordinates).setHTML(`<b>${p.name}</b><br/>Flag: ${p.flag ?? 'n/a'} · ${p.gear ? String(p.gear).replace(/_/g, ' ') : (p.type ?? 'n/a')}<br/>${p.shore_km ?? '?'} km from shore<br/>Last fishing event: ${String(p.last).slice(0, 10)}`).addTo(m)
      })
      m.on('mouseleave', 'vessels', () => { m.getCanvas().style.cursor = ''; pop.remove() })
      m.on('click', 'vessels', e => { const id = (e.features![0].properties as any).id; setSel(vesselsRef.current.find(v => v.id === id) ?? null) })
      ready.current = true; setReadyTick(t => t + 1)
    })
    return () => m.remove()
  }, [])
  const [tick, setReadyTick] = useState(0)

  useEffect(() => {
    if (!ready.current || !map.current) return
    const set = (id: string, features: any[]) => (map.current!.getSource(id) as maplibregl.GeoJSONSource).setData({ type: 'FeatureCollection', features })
    set('effort', shown.map(c => ({ type: 'Feature', properties: { hours: c.hours }, geometry: { type: 'Point', coordinates: [c.lon, c.lat] } })))
    set('ports', ports.filter(p => p.kind === 'port').map(p => ({ type: 'Feature', properties: { name: p.name }, geometry: { type: 'Point', coordinates: [p.lon, p.lat] } })))
    if (hab) {
      const k = layer === 'sst' ? 'sst' : 'chl'; const h = hab.cell_deg / 2
      const f = hab.cells.filter(c => layer !== 'none' && c[k] != null).map(c => ({ type: 'Feature', properties: { v: c[k] }, geometry: { type: 'Polygon', coordinates: [[[c.lon - h, c.lat - h], [c.lon + h, c.lat - h], [c.lon + h, c.lat + h], [c.lon - h, c.lat + h], [c.lon - h, c.lat - h]]] } }))
      set('habitat', f)
      map.current!.setPaintProperty('habitat', 'fill-color', layer === 'sst' ? ['interpolate', ['linear'], ['get', 'v'], 26.5, '#2563eb', 27.5, '#fde68a', 28.5, '#dc2626'] : ['interpolate', ['linear'], ['get', 'v'], 0.1, '#e0f2fe', 0.4, '#4ade80', 1, '#14532d'])
    }
    set('det', (det?.unmatched ?? []).filter(d => showDet).map(d => ({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [d.lon, d.lat] } })))
    set('flags', shownFlags.filter(f => f.kind !== 'port').map(f => ({ type: 'Feature', properties: f, geometry: { type: 'Point', coordinates: [f.lon, f.lat] } })))
    if (mpa) { const [[a, b], [c, d]] = [mpa.lat, mpa.lon]; set('mpa', [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [[c, a], [d, a], [d, b], [c, b], [c, a]] } }]) }
    set('vessels', shownVessels.map(v => ({ type: 'Feature', properties: v, geometry: { type: 'Point', coordinates: [v.lon, v.lat] } })))
  }, [shown, ports, shownVessels, shownFlags, mpa, hab, layer, det, showDet, tick])

  useEffect(() => {
    if (!ready.current || !map.current) return
    const set = (id: string, features: any[]) => (map.current!.getSource(id) as maplibregl.GeoJSONSource).setData({ type: 'FeatureCollection', features })
    set('effort', shown.map(c => ({ type: 'Feature', properties: { hours: c.hours }, geometry: { type: 'Point', coordinates: [c.lon, c.lat] } })))
    set('ports', ports.filter(p => p.kind === 'port').map(p => ({ type: 'Feature', properties: { name: p.name }, geometry: { type: 'Point', coordinates: [p.lon, p.lat] } })))
    if (hab) {
      const k = layer === 'sst' ? 'sst' : 'chl'; const h = hab.cell_deg / 2
      const f = hab.cells.filter(c => layer !== 'none' && c[k] != null).map(c => ({ type: 'Feature', properties: { v: c[k] }, geometry: { type: 'Polygon', coordinates: [[[c.lon - h, c.lat - h], [c.lon + h, c.lat - h], [c.lon + h, c.lat + h], [c.lon - h, c.lat + h], [c.lon - h, c.lat - h]]] } }))
      set('habitat', f)
      map.current!.setPaintProperty('habitat', 'fill-color', layer === 'sst' ? ['interpolate', ['linear'], ['get', 'v'], 26.5, '#2563eb', 27.5, '#fde68a', 28.5, '#dc2626'] : ['interpolate', ['linear'], ['get', 'v'], 0.1, '#e0f2fe', 0.4, '#4ade80', 1, '#14532d'])
    }
    set('det', (det?.unmatched ?? []).filter(d => showDet).map(d => ({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [d.lon, d.lat] } })))
    set('flags', shownFlags.filter(f => f.kind !== 'port').map(f => ({ type: 'Feature', properties: f, geometry: { type: 'Point', coordinates: [f.lon, f.lat] } })))
    if (mpa) { const [[a, b], [c, d]] = [mpa.lat, mpa.lon]; set('mpa', [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [[c, a], [d, a], [d, b], [c, b], [c, a]] } }]) }
    set('vessels', shownVessels.map(v => ({ type: 'Feature', properties: v, geometry: { type: 'Point', coordinates: [v.lon, v.lat] } })))
  }, [shown, ports, shownVessels, shownFlags, mpa, hab, layer, det, showDet, tick])

  const input = 'w-full mt-1 rounded bg-[#10294a] border border-[#6b9bd1] p-1 text-slate-100 disabled:opacity-60'
  const panelsLoading = effort.status === 'loading'
  return (
    <div className="h-full flex flex-col md:flex-row">
      <a href="#map" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-white focus:text-black focus:p-2">Skip to map</a>
      <aside aria-label="Controls and panels" className="md:w-[420px] md:h-full overflow-y-auto p-4 space-y-4 bg-[#0b1f3a] order-2 md:order-1">
        <header><h1 className="text-2xl font-bold tracking-wide text-teal-300">MARISCOPE</h1><p className="text-sm text-sky-200">Ghana maritime observation: recent activity, not live tracking.</p></header>
        {STATIC && <p className="text-xs text-amber-300">Saved snapshot{generated ? ` generated ${generated}` : ''}: the period is fixed. Run the API for other dates.</p>}
        {meta.status === 'error' && <p role="alert" className="text-sm text-amber-200">Cannot reach the API ({meta.error}). Start it, then <button className="underline" onClick={meta.retry}>retry</button>.</p>}
        <section aria-label="Filters" className="grid grid-cols-2 gap-2 text-sm">
          <label className="text-sky-200">From<input type="date" disabled={STATIC} value={draft?.start ?? ''} max={draft?.end} onChange={e => setDraft(d => d && { ...d, start: e.target.value })} className={input} /></label>
          <label className="text-sky-200">To<input type="date" disabled={STATIC} value={draft?.end ?? ''} min={draft?.start} max={latestStr} onChange={e => setDraft(d => d && { ...d, end: e.target.value })} className={input} /></label>
          {!STATIC && presets.data && <div className="col-span-2 flex gap-1 items-center" role="group" aria-label="Quick ranges (precomputed, load fast)"><span className="text-xs text-slate-300 mr-1">Quick:</span>{presets.data.ranges.slice().sort((a, b) => a.days - b.days).map(p => <button key={p.days} onClick={() => { setDraft({ start: p.start, end: p.end }); setRange({ start: p.start, end: p.end }) }} aria-pressed={start === p.start && end === p.end} className={chip(start === p.start && end === p.end)}>{p.days} days</button>)}</div>}
          <label className="col-span-2 text-sky-200">Gear<select value={gear} onChange={e => setGear(e.target.value)} className={input}><option value="all">All gear</option>{gears.map(g => <option key={g} value={g}>{nice(g)}</option>)}</select></label>
        </section>
        <section aria-label="Summary" className="grid grid-cols-2 gap-2">
          <Tile loading={effort.status === 'loading' || !range} label="Apparent fishing hours" value={totalHours.toLocaleString()} sub="algorithm estimate, not confirmed fishing" />
          <Tile loading={vesselsApi.status === 'loading' || !range} label="Vessels with fishing events" value={String(shownVessels.length)} sub="AIS-equipped vessels only" />
          <Tile loading={effort.status === 'loading' || !range} label="Gear types" value={String(gears.length)} />
          <Tile loading={!latestStr} label="Data covers up to" value={latestStr || '–'} sub={`latest vessel event ${lastEvent ? lastEvent.slice(0, 10) : '–'} · ~72 h lag`} />
        </section>
        {(effort.status === 'error' || vesselsApi.status === 'error') && <p role="alert" className="text-xs text-amber-200">Fishing data could not load. <button className="underline" onClick={() => { effort.retry(); vesselsApi.retry(); portsApi.retry() }}>Retry</button></p>}
        <Panel title="Monthly apparent fishing hours by gear" api={monthlyApi} h="h-56" slow="Loading monthly totals…">{() =>
          <div className="h-56 bg-[#10294a] rounded-lg p-2"><ResponsiveContainer><BarChart data={chart}><CartesianGrid stroke="#1e4976" strokeDasharray="3 3" /><XAxis dataKey="month" stroke="#cbd5e1" fontSize={11} /><YAxis stroke="#cbd5e1" fontSize={11} /><Tooltip contentStyle={{ background: '#0b1f3a', border: '1px solid #14b8a6' }} /><Legend wrapperStyle={{ fontSize: 11 }} />
            {chartGears.map((g, i) => <Bar key={g} isAnimationActive={false} dataKey={g} name={nice(g)} stackId="a" fill={GEAR_COLORS[i % GEAR_COLORS.length]} />)}</BarChart></ResponsiveContainer></div>}</Panel>
        <section aria-label="Closest to shore"><h2 className="text-sm font-semibold text-sky-200 mb-1">Closest to shore (last fishing event)</h2>
          {vesselsApi.status === 'loading' ? <div className="h-24 rounded-lg bg-[#10294a] animate-pulse" role="status" aria-label="Loading vessels" /> :
          <ul className="text-sm divide-y divide-[#1e4976]">{nearShore.map(v => <li key={v.id}><button onClick={() => { setSel(v); map.current?.flyTo({ center: [v.lon, v.lat], zoom: 9 }) }} className="w-full text-left py-1.5 hover:text-teal-300 flex justify-between"><span>{v.name}</span><span className="text-slate-300">{v.shore_km} km</span></button></li>)}</ul>}</section>
        {sel && <section aria-label="Vessel panel" className="rounded-lg border border-teal-500 bg-[#10294a] p-3 text-sm space-y-1">
          <div className="flex justify-between"><h2 className="font-semibold text-teal-300">{sel.name}</h2><button onClick={() => setSel(null)} aria-label="Close vessel panel">✕</button></div>
          <div>Flag: {sel.flag ?? 'n/a'} · Type: {sel.type ?? 'n/a'} · Gear: {sel.gear ? nice(sel.gear) : 'n/a'} · MMSI: {sel.ssvid ?? 'n/a'}</div>
          <div>Fishing events in window: {sel.events} (~{sel.hours} h)</div>
          <div>Last event: {sel.last.slice(0, 16).replace('T', ' ')} UTC at {sel.lat.toFixed(2)}, {sel.lon.toFixed(2)}</div>
          <div>Distance to shore then: {sel.shore_km ?? '?'} km</div>
          <p className="text-[11px] text-slate-300">Position is the last fishing event, not a live position. Vessel details come from AIS and GFW estimates and may be wrong or incomplete.</p></section>}
        <Panel title="Radar detections to review" api={detApi} slow="Loading radar detections…">{d => <>
          <div className="grid grid-cols-2 gap-2 mb-1"><Tile label="No AIS match found" value={String(d.unmatched_total)} sub={`${d.unmatched.filter(x => x.near_offshore).length} places near offshore oil/gas sites`} /><Tile label="Matched to AIS" value={String(d.matched_total)} /></div>
          <label className="text-xs text-sky-200"><input type="checkbox" checked={showDet} onChange={e => setShowDet(e.target.checked)} /> Show detections with no AIS match (red rings)</label>
          <p className="text-[11px] text-slate-300">{d.note} Source: GFW SAR presence (Sentinel-1).</p></>}</Panel>
        <section aria-label="Fish habitat indicators"><h2 className="text-sm font-semibold text-sky-200">Fish habitat indicators</h2>
          <p className="text-[11px] text-slate-300 mb-1">Sea-surface temperature and chlorophyll describe habitat conditions in open water. They are NOT fish locations.</p>
          <div className="flex gap-1 mb-1" role="group" aria-label="Habitat map layer">{(['none', 'sst', 'chl'] as const).map(l => <button key={l} onClick={() => setLayer(l)} aria-pressed={layer === l} className={chip(layer === l)}>{l === 'none' ? 'Off' : l === 'sst' ? 'Sea temp' : 'Chlorophyll'}</button>)}</div>
          <Panel title="Where effort sits vs. habitat" api={habApi} h="h-44" slow="Fetching NOAA habitat data. First time for a new range can take up to a minute.">{h => <>
            <p className="text-[11px] text-slate-300">SST {h.sst.period.join(' → ')} · chlorophyll {h.chl.period.join(' → ')}. Sources: NOAA CoastWatch ERDDAP (NASA JPL MUR SST; NOAA VIIRS chlorophyll). Clouds leave chlorophyll gaps.</p>
            {(layer === 'chl' ? ['chl'] : ['sst']).map(v => <div key={v} className="h-44 bg-[#10294a] rounded-lg p-2 mt-1"><ResponsiveContainer><BarChart data={h.comparison[v as 'sst' | 'chl']}><CartesianGrid stroke="#1e4976" strokeDasharray="3 3" /><XAxis dataKey="bin" stroke="#cbd5e1" fontSize={10} /><YAxis stroke="#cbd5e1" fontSize={10} unit="%" /><Tooltip contentStyle={{ background: '#0b1f3a', border: '1px solid #14b8a6' }} /><Legend wrapperStyle={{ fontSize: 11 }} /><Bar isAnimationActive={false} dataKey="area_pct" name="% of sea area" fill="#38bdf8" /><Bar isAnimationActive={false} dataKey="effort_pct" name="% of fishing effort" fill="#14b8a6" /></BarChart></ResponsiveContainer></div>)}
            <p className="text-[11px] text-slate-300 mt-1">{layer === 'chl' ? 'Chlorophyll (mg m⁻³)' : 'Sea temperature (°C)'}: where fishing effort sits compared with the share of sea in each range. An association only, not a cause or a fish location.</p></>}</Panel>
        </section>
        <Panel title={<>Watch flags{flagsApi.status === 'ok' && <span className="font-normal text-slate-300"> ({shownFlags.length})</span>}</>} api={flagsApi} h="h-40" slow="Building flags from GFW events. First time for a new range can take up to a minute.">{() => <>
          <p className="text-[11px] text-slate-300 mb-1">Indicators to review, not findings and never accusations: each has innocent explanations. Purple dashed box: published extent of the Greater Cape Three Points MPA, approximate (the legal boundary is not available as map data). “Moving together” is not shown: it needs vessel tracks we cannot access.</p>
          <div className="flex flex-wrap gap-1 mb-1" role="group" aria-label="Flag type">{['all', ...flagKinds].map(k => <button key={k} onClick={() => setFlagKind(k)} aria-pressed={flagKind === k} className={chip(flagKind === k)}>{k}</button>)}</div>
          <ul className="max-h-60 overflow-y-auto text-sm divide-y divide-[#1e4976]">{shownFlags.map((f, i) => <li key={f.id + i}><button onClick={() => map.current?.flyTo({ center: [f.lon, f.lat], zoom: 8 })} className="w-full text-left py-1.5 hover:text-teal-300"><span className="text-purple-300">{f.title}</span>{f.vessel ? ` · ${f.vessel}` : ''}<div className="text-[11px] text-slate-300">{f.when} · {f.detail}</div></button></li>)}</ul></>}</Panel>
        <Panel title="Period comparison and reports" api={sumApi} h="h-40" slow="Comparing with the previous period. First time for a new range can take up to a minute.">{s => <>
          <p className="text-[11px] text-slate-300 mb-1">{start} → {end} compared with the previous period of equal length ({s.previous.period.join(' → ')}).</p>
          <table className="w-full text-xs"><thead><tr className="text-slate-300 text-left"><th scope="col">Metric</th><th scope="col" className="text-right">Now</th><th scope="col" className="text-right">Before</th><th scope="col" className="text-right">Change</th></tr></thead>
            <tbody>{s.rows.map(r => <tr key={r.metric} className="border-t border-[#1e4976]"><td className="py-0.5">{r.metric}</td><td className="text-right">{r.current.toLocaleString()}</td><td className="text-right">{r.previous.toLocaleString()}</td><td className="text-right text-teal-300">{r.change}</td></tr>)}</tbody></table>
          <div className="flex gap-2 mt-2"><a className="px-3 py-1 rounded bg-teal-500 text-[#0b1f3a] text-sm font-medium" href={reportUrl('csv', start, end)}>Download CSV</a><a className="px-3 py-1 rounded bg-teal-500 text-[#0b1f3a] text-sm font-medium" href={reportUrl('pdf', start, end)}>Download PDF</a></div></>}</Panel>
        <footer className="text-[11px] text-slate-300 space-y-1 pt-2 border-t border-[#1e4976]">
          <p>Powered by <a className="underline text-sky-300" href="https://globalfishingwatch.org" target="_blank" rel="noreferrer">Global Fishing Watch</a>. EEZ: Marine Regions (CC-BY). Habitat: NOAA CoastWatch. Basemap: OpenFreeMap / OpenStreetMap.</p>
          <p>Limits: not an enforcement system. “Apparent fishing” is an algorithm estimate. AIS misses most canoes and small boats, so artisanal fishing is largely invisible here. Data lags about 72 hours. Vessel dots are last fishing-event positions, not live tracking. The MPA box is approximate.</p>
        </footer>
      </aside>
      <main className="flex-1 min-h-[50vh] order-1 md:order-2 relative" id="map"><div className="absolute inset-0"><div ref={mapEl} className="w-full h-full" role="img" aria-label="Map of Ghana's EEZ with fishing effort, ports, vessels and watch flags. The same information is in the lists beside it." /></div>
        <div className="absolute top-2 left-2 bg-white/90 text-[#0b1f3a] text-[11px] rounded p-2 max-w-[70%]">Teal: fishing effort · Amber: vessels · Purple: watch flags · Dark dots: ports · Dashed: Ghana EEZ{panelsLoading ? ' · loading…' : ''}</div>
        <div className="absolute bottom-14 sm:bottom-6 left-2 right-2 sm:right-auto sm:max-w-md bg-[#0b1f3a]/90 text-slate-100 text-[11px] rounded p-2 border border-[#1e4976]">Indicators to review, not accusations. “Apparent fishing” is an algorithm estimate. AIS misses most canoes and small boats. Data lags ~72 h. Protected-area box is approximate.</div></main>
    </div>)
}
