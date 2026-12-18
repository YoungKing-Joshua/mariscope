import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { STATIC, reportUrl, useApi } from './api'
import { MapView, type Layers, type MapHandle } from './MapView'
import { Panel, Tile } from './Panel'
import { FLAG_COLOR, HAB_COLORS, RADAR_COLOR, RAMPS, dayShift, daysBetween, flagKindName, fmtDate, fmtMonth, fmtRange, gearColor, gearName, type Cell, type Det, type Flag, type Hab, type Monthly, type Port, type SumRow, type Vessel } from './lib'

const TABS = [['overview', 'Overview'], ['fishing', 'Fishing'], ['vessels', 'Vessels'], ['habitat', 'Habitat'], ['flags', 'Flags'], ['reports', 'Reports']] as const
type Tab = (typeof TABS)[number][0]
const OFF: Layers = { effort: false, vessels: false, ports: false, habitat: false, flags: false, det: false }
/** Each tab draws only its own map layers. Overview: effort and vessels. */
const TAB_LAYERS: Record<Tab, Partial<Layers>> = {
  overview: { effort: true, vessels: true }, fishing: { effort: true, ports: true }, vessels: { vessels: true, ports: true },
  habitat: { habitat: true }, flags: { flags: true, det: true }, reports: { effort: true, vessels: true },
}

const chip = (on: boolean) => `px-2.5 py-1 rounded-full text-xs border ${on ? 'bg-teal-500 text-[#0b1f3a] border-teal-300 font-medium' : 'border-[#6b9bd1] text-sky-100'}`
const axis = { stroke: '#cbd5e1', fontSize: 11 }
const tipStyle = { contentStyle: { background: '#0b1f3a', border: '1px solid #6b9bd1', color: '#e2e8f0' }, labelStyle: { color: '#e2e8f0' }, itemStyle: { color: '#e2e8f0' } }
const legendText = (v: string) => <span style={{ color: '#e2e8f0' }}>{v}</span>
const kfmt = (v: number) => (v >= 1000 ? `${+(v / 1000).toFixed(1)}k` : String(v))
const note = 'text-xs text-slate-300'

function useMedia(q: string) {
  const [m, setM] = useState(() => window.matchMedia(q).matches)
  useEffect(() => { const mq = window.matchMedia(q), f = () => setM(mq.matches); mq.addEventListener('change', f); return () => mq.removeEventListener('change', f) }, [q])
  return m
}

export default function App() {
  const meta = useApi<{ data_end: string; period?: string[]; generated?: string }>('/api/meta')
  const presets = useApi<{ ranges: { days: number; start: string; end: string }[] }>(STATIC ? null : '/api/presets')
  const latestStr = meta.data?.data_end ?? '', generated = meta.data?.generated ?? ''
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

  const [tab, setTab] = useState<Tab>('overview')
  const [gear, setGear] = useState('all')
  const [flagKind, setFlagKind] = useState('all')
  const [habVar, setHabVar] = useState<'sst' | 'chl'>('sst')
  const [showDet, setShowDet] = useState(true)
  const [smooth, setSmooth] = useState(false)
  const desktop = useMedia('(min-width: 768px)')
  const [filtersOpen, setFiltersOpen] = useState(false)
  const mapRef = useRef<MapHandle>(null)

  const cells = effort.data?.cells ?? [], vessels = vesselsApi.data?.vessels ?? [], ports = portsApi.data?.ports ?? [], monthly = monthlyApi.data?.rows ?? []
  const flags = flagsApi.data?.flags ?? [], mpa = flagsApi.data?.mpa_extent ?? null, det = detApi.data, hab = habApi.data

  const gears = useMemo(() => [...new Set([...cells.map(c => c.gear), ...vessels.map(v => v.gear).filter(Boolean) as string[]])].sort(), [cells, vessels])
  const shownVessels = useMemo(() => vessels.filter(v => gear === 'all' || v.gear === gear), [vessels, gear])
  const shown = useMemo(() => cells.filter(c => gear === 'all' || c.gear === gear), [cells, gear])
  const totalHours = Math.round(shown.reduce((s, c) => s + c.hours, 0))
  const hoursByGear = useMemo(() => { const m: Record<string, number> = {}; shown.forEach(c => { m[c.gear] = (m[c.gear] ?? 0) + c.hours }); return Object.entries(m).sort((a, b) => b[1] - a[1]) }, [shown])
  const lastEvent = vessels.reduce((m, v) => (v.last > m ? v.last : m), '')
  const nearShore = useMemo(() => [...shownVessels].filter(v => v.shore_km != null).sort((a, b) => a.shore_km! - b.shore_km!).slice(0, 8), [shownVessels])
  const flagKinds = useMemo(() => [...new Set(flags.map(f => f.kind))], [flags])
  const shownFlags = useMemo(() => flags.filter(f => flagKind === 'all' || f.kind === flagKind), [flags, flagKind])
  const mapFlags = useMemo(() => flags.filter(f => f.kind !== 'port'), [flags])
  const chartData = useMemo(() => {
    const by: Record<string, Record<string, number>> = {}
    monthly.filter(r => gear === 'all' || r.gear === gear).forEach(r => { (by[r.month] ||= {})[r.gear] = r.hours })
    return Object.keys(by).sort().map(m => ({ month: fmtMonth(m), key: m, ...by[m] }))
  }, [monthly, gear])
  const chartGears = [...new Set(monthly.map(r => r.gear))].filter(g => gear === 'all' || g === gear)
  const detPts = (det?.unmatched ?? [])

  // one-line, data-driven observation for the Overview tab
  const headline = useMemo(() => {
    if (effort.status !== 'ok' || !totalHours) return ''
    const tot = (r: Record<string, unknown>) => chartGears.reduce((s, g) => s + ((r[g] as number) ?? 0), 0)
    const peak = [...chartData].sort((x, y) => tot(y) - tot(x))[0]
    const top = hoursByGear[0]
    const who = gear !== 'all' ? `for ${gearName(gear).toLowerCase()}` : top ? `${Math.round((100 * top[1]) / totalHours)}% of it by ${gearName(top[0]).toLowerCase()}` : ''
    return `Between ${fmtDate(start).replace(/ \d{4}$/, '')} and ${fmtDate(end)}, the algorithm estimated ${totalHours.toLocaleString()} hours of apparent fishing${who ? `, ${who}` : ''}${monthlyApi.status === 'ok' && peak && chartData.length > 1 ? `; the busiest month was ${peak.month}` : ''}.`
  }, [effort.status, totalHours, hoursByGear, gear, start, end, chartData, chartGears.join(), monthlyApi.status])

  // fit the map to the results whenever the gear or the dates change; say so if there are none
  const fitPoints = useMemo<[number, number][]>(() => [...shown.map(c => [c.lon, c.lat] as [number, number]), ...shownVessels.map(v => [v.lon, v.lat] as [number, number])], [shown, shownVessels])
  const fitKey = effort.status === 'ok' && vesselsApi.status === 'ok' ? `${gear}|${start}|${end}` : ''
  const noResults = fitKey !== '' && !fitPoints.length
  const layers: Layers = { ...OFF, ...TAB_LAYERS[tab], det: !!TAB_LAYERS[tab].det && showDet }
  const loading = [effort, vesselsApi, portsApi, flagsApi, detApi].some(a => a.status === 'loading') || (tab === 'habitat' && habApi.status === 'loading')
  const periodDays = range ? daysBetween(start, end) : 0

  const onTabKey = (e: KeyboardEvent) => {
    const i = TABS.findIndex(t => t[0] === tab); const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
    if (!d) return; e.preventDefault(); const n = TABS[(i + d + TABS.length) % TABS.length][0]; setTab(n)
    requestAnimationFrame(() => document.getElementById('tab-' + n)?.focus())
  }
  const input = 'w-full mt-1 rounded bg-[#10294a] border border-[#6b9bd1] p-1 text-slate-100'
  const showFilters = desktop || filtersOpen
  const gearLabel = gear === 'all' ? 'All gear' : gearName(gear)

  return (
    <div className="h-dvh flex flex-col md:flex-row">
      <a href="#map" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-white focus:text-black focus:p-2">Skip to map</a>
      {/* slim title bar on phones; on desktop the title sits at the top of the sidebar */}
      <div className="md:hidden flex-none h-9 px-3 flex items-center justify-between bg-[#0b1f3a] border-b border-[#1e4976]">
        <span className="font-bold tracking-wide text-teal-300">MARISCOPE</span><span className="text-[11px] text-sky-200">Ghana · recent activity, not live</span></div>
      <main className="h-[55vh] flex-none md:h-auto md:flex-1 md:order-2 relative" id="map" aria-label="Map">
        <MapView ref={mapRef} layers={layers} cells={shown} vessels={shownVessels} ports={ports} flags={mapFlags.filter(f => flagKind === 'all' || f.kind === flagKind)} det={detPts} mpa={mpa} hab={hab} habVar={habVar} smooth={smooth} gears={gears} loading={loading} fitKey={fitKey} fitPoints={fitPoints} />
        {noResults && ['overview', 'fishing', 'vessels', 'reports'].includes(tab) && <div role="status" className="absolute inset-x-4 top-1/2 -translate-y-1/2 mx-auto max-w-xs rounded-lg bg-[#0b1f3a]/95 border border-amber-400 p-3 text-sm text-amber-100 text-center">No results: no fishing effort or vessel events for {gear !== 'all' ? gearName(gear).toLowerCase() : 'this selection'} between {fmtDate(start)} and {fmtDate(end)}. Try another gear or a longer period.</div>}
      </main>
      <aside aria-label="Controls and panels" className="flex-1 min-h-0 md:flex-none md:w-[420px] md:order-1 flex flex-col bg-[#0b1f3a]">
        <div className="flex-none px-4 pt-3 pb-2 space-y-2 border-b border-[#1e4976]">
          <header className="hidden md:block"><h1 className="text-2xl font-bold tracking-wide text-teal-300">MARISCOPE</h1><p className="text-sm text-sky-200">Ghana maritime observation: recent activity, not live tracking.</p></header>
          {STATIC && <p className="text-xs text-amber-300">Saved snapshot generated {fmtDate(generated) || 'recently'}. The period is fixed; run the API locally for other dates.</p>}
          {meta.status === 'error' && <p role="alert" className="text-sm text-amber-200">Cannot reach the API ({meta.error}). Start it, then <button className="underline" onClick={meta.retry}>retry</button>.</p>}
          {!desktop && <button onClick={() => setFiltersOpen(o => !o)} aria-expanded={filtersOpen} className="w-full flex justify-between items-center text-sm rounded border border-[#6b9bd1] px-2 py-1 text-slate-100"><span>{range ? fmtRange(start, end) : '…'} · {gearLabel}</span><span aria-hidden>{filtersOpen ? '▴' : '▾'}</span></button>}
          {showFilters && <section aria-label="Filters" className="grid grid-cols-2 gap-x-2 gap-y-1.5 text-sm">
            {!STATIC && <>
              <label className="text-sky-200">From<input type="date" value={draft?.start ?? ''} max={draft?.end} onChange={e => setDraft(d => d && { ...d, start: e.target.value })} className={input} /></label>
              <label className="text-sky-200">To<input type="date" value={draft?.end ?? ''} min={draft?.start} max={latestStr} onChange={e => setDraft(d => d && { ...d, end: e.target.value })} className={input} /></label>
              {presets.data && <div className="col-span-2 flex gap-1 items-center" role="group" aria-label="Quick ranges (precomputed, load fast)"><span className={note + ' mr-1'}>Quick:</span>{presets.data.ranges.slice().sort((a, b) => a.days - b.days).map(p => <button key={p.days} onClick={() => { setDraft({ start: p.start, end: p.end }); setRange({ start: p.start, end: p.end }) }} aria-pressed={start === p.start && end === p.end} className={chip(start === p.start && end === p.end)}>{p.days} days</button>)}</div>}
            </>}
            <p className="col-span-2 text-sm text-slate-100"><span className="text-sky-200">Period:</span> {range ? `${fmtDate(start)} to ${fmtDate(end)}` : '…'}{periodDays ? ` (${periodDays} days)` : ''}</p>
            <label className="col-span-2 text-sky-200">Gear<select value={gear} onChange={e => setGear(e.target.value)} className={input}><option value="all">All gear</option>{gears.map(g => <option key={g} value={g}>{gearName(g)}</option>)}</select></label>
          </section>}
        </div>

        <div role="tablist" aria-label="Sections" onKeyDown={onTabKey} className="flex-none flex overflow-x-auto border-b border-[#1e4976] bg-[#0b1f3a]">
          {TABS.map(([id, label]) => <button key={id} role="tab" id={'tab-' + id} aria-selected={tab === id} aria-controls="tabpanel" tabIndex={tab === id ? 0 : -1} onClick={() => setTab(id)}
            className={`px-2 md:px-3 py-2 text-sm whitespace-nowrap border-b-2 ${tab === id ? 'border-teal-300 text-teal-300 font-semibold' : 'border-transparent text-slate-200 hover:text-white'}`}>{label}</button>)}
        </div>

        <div id="tabpanel" role="tabpanel" aria-labelledby={'tab-' + tab} className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3">
          {(effort.status === 'error' || vesselsApi.status === 'error') && <p role="alert" className="text-xs text-amber-200">Fishing data could not load. <button className="underline" onClick={() => { effort.retry(); vesselsApi.retry(); portsApi.retry() }}>Retry</button></p>}

          {tab === 'overview' && <>
            {noResults && <p role="alert" className="text-sm text-amber-200">No results for this gear and period. Try another gear or dates.</p>}
            <p className="text-sm text-slate-100 min-h-10" aria-live="polite">{headline || (effort.status === 'loading' ? 'Loading the observation…' : '')}</p>
            <section aria-label="Summary" className="grid grid-cols-2 gap-2">
              <Tile loading={effort.status === 'loading' || !range} label="Apparent fishing hours" value={totalHours.toLocaleString()} sub="algorithm estimate" />
              <Tile loading={vesselsApi.status === 'loading' || !range} label="Vessels with fishing events" value={String(shownVessels.length)} sub="AIS-equipped vessels only" />
              <Tile loading={flagsApi.status === 'loading' || !range} label="Watch flags" value={String(flags.length)} sub={det ? `indicators to review · ${det.unmatched_total} radar detections without AIS match` : 'indicators to review'} />
              <Tile loading={!latestStr} label="Data covers up to" value={fmtDate(latestStr) || '–'} sub={`latest vessel event ${lastEvent ? fmtDate(lastEvent) : '–'} · about 72 h lag`} />
            </section>
            <p className={note}>The map shows fishing effort (dots, coloured by gear) and the last fishing-event position of each vessel (triangles). Use the tabs for detail.</p>
          </>}

          {tab === 'fishing' && <>
            <Panel title="Apparent fishing hours per month" api={monthlyApi} h="h-56" slow="Loading monthly totals…">{() =>
              <div className="h-56 bg-[#10294a] rounded-lg p-2"><ResponsiveContainer><BarChart data={chartData} margin={{ left: 0, right: 4, top: 4 }}><CartesianGrid stroke="#1e4976" strokeDasharray="3 3" />
                <XAxis dataKey="month" {...axis} /><YAxis {...axis} tickFormatter={kfmt} width={44} label={{ value: 'Hours of apparent fishing', angle: -90, position: 'insideLeft', fill: '#cbd5e1', fontSize: 10, dy: 60, dx: 6 }} />
                <Tooltip {...tipStyle} formatter={(v: unknown, n: unknown) => [`${Math.round(Number(v)).toLocaleString()} h`, String(n)]} /><Legend wrapperStyle={{ fontSize: 11 }} formatter={legendText} />
                {chartGears.map(g => <Bar key={g} isAnimationActive={false} dataKey={g} name={gearName(g)} stackId="a" fill={gearColor(g)} />)}</BarChart></ResponsiveContainer></div>}</Panel>
            <section aria-label="Hours by gear"><h2 className="text-sm font-semibold text-sky-200 mb-1">Hours by gear, whole period</h2>
              <ul className="text-sm divide-y divide-[#1e4976]">{hoursByGear.map(([g, h]) => <li key={g} className="py-1 flex items-center gap-2"><span className="w-3 h-3 rounded-sm shrink-0" style={{ background: gearColor(g) }} aria-hidden /><span className="flex-1">{gearName(g)}</span><span className="tabular-nums">{Math.round(h).toLocaleString()} h</span><span className="tabular-nums text-slate-300 w-10 text-right">{totalHours ? Math.round((100 * h) / totalHours) : 0}%</span></li>)}</ul></section>
            <p className={note}>Apparent fishing is inferred by an algorithm from vessel movement. It is an estimate, not confirmed fishing.</p>
          </>}

          {tab === 'vessels' && <>
            <section aria-label="Closest to shore"><h2 className="text-sm font-semibold text-sky-200 mb-1">Closest to shore at the last fishing event</h2>
              {vesselsApi.status === 'loading' ? <div className="h-24 rounded-lg bg-[#10294a] animate-pulse" role="status" aria-label="Loading vessels" /> :
                <ul className="text-sm divide-y divide-[#1e4976]">{nearShore.map(v => <li key={v.id}><button onClick={() => mapRef.current?.showVessel(v)} className="w-full text-left py-1.5 hover:text-teal-300 flex items-center gap-2"><svg width="12" height="12" viewBox="0 0 14 14" aria-hidden><path d="M7 1 13 12H1Z" fill={gearColor(v.gear)} /></svg><span className="flex-1">{v.name}<span className="block text-xs text-slate-300">{v.flag ?? 'flag unknown'} · {gearName(v.gear)}</span></span><span className="tabular-nums text-slate-200">{v.shore_km} km</span></button></li>)}
                  {!nearShore.length && <li className={note + ' py-2'}>No vessels for this selection.</li>}</ul>}</section>
            <p className={note}>Click a triangle on the map, or a name above, for its details. Each position is the vessel’s last fishing event in the period, not a live position. Squares are ports.</p>
          </>}

          {tab === 'habitat' && <>
            <p className="text-sm text-slate-100">Habitat conditions in open water. They are <b>not</b> fish locations.</p>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Habitat map layer">{(['sst', 'chl'] as const).map(l => <button key={l} onClick={() => setHabVar(l)} aria-pressed={habVar === l} className={chip(habVar === l)}>{l === 'sst' ? 'Sea temperature' : 'Chlorophyll'}</button>)}
              <button onClick={() => setSmooth(s => !s)} aria-pressed={smooth} className={chip(smooth) + ' ml-auto'} title="Display only: blends each block with its neighbours. The data and the chart do not change.">Smooth look</button></div>
            <Panel title="Where fishing effort sits compared with the sea" api={habApi} h="h-44" slow="Fetching NOAA habitat data. First time for a new range can take up to a minute.">{h => <>
              <div className="h-48 bg-[#10294a] rounded-lg p-2"><ResponsiveContainer><BarChart data={h.comparison[habVar]} margin={{ left: 0, right: 4, top: 4, bottom: 14 }}><CartesianGrid stroke="#1e4976" strokeDasharray="3 3" />
                <XAxis dataKey="bin" {...axis} fontSize={10} label={{ value: `${RAMPS[habVar].label} (${RAMPS[habVar].unit})`, position: 'insideBottom', offset: -10, fill: '#cbd5e1', fontSize: 10 }} />
                <YAxis {...axis} fontSize={10} unit="%" width={40} /><Tooltip {...tipStyle} formatter={(v: unknown, n: unknown) => [`${v}%`, String(n)]} /><Legend verticalAlign="top" wrapperStyle={{ fontSize: 11 }} formatter={legendText} />
                <Bar isAnimationActive={false} dataKey="area_pct" name="Share of sea area" fill={HAB_COLORS.area} /><Bar isAnimationActive={false} dataKey="effort_pct" name="Share of fishing effort" fill={HAB_COLORS.effort} /></BarChart></ResponsiveContainer></div>
              <p className={note + ' mt-1'}>Temperature {fmtRange(h.sst.period[0], h.sst.period[1])}; chlorophyll {fmtRange(h.chl.period[0], h.chl.period[1])} (clouds leave gaps). An association only, not a cause. Sources: NOAA CoastWatch ERDDAP (NASA JPL MUR SST; NOAA VIIRS chlorophyll).</p></>}</Panel>
          </>}

          {tab === 'flags' && <>
            <Panel title={<>Watch flags{flagsApi.status === 'ok' && <span className="font-normal text-slate-300"> ({shownFlags.length})</span>}</>} api={flagsApi} h="h-40" slow="Building flags from GFW events. First time for a new range can take up to a minute.">{() => <>
              <div className="flex flex-wrap gap-1 mb-1.5" role="group" aria-label="Flag type">{['all', ...flagKinds].map(k => <button key={k} onClick={() => setFlagKind(k)} aria-pressed={flagKind === k} className={chip(flagKind === k) + ' inline-flex items-center gap-1'}>{k !== 'all' && k !== 'port' && <span aria-hidden className="w-2 h-2 rotate-45 inline-block" style={{ background: FLAG_COLOR }} />}{k === 'all' ? 'All types' : flagKindName(k)}</button>)}</div>
              <ul className="max-h-52 overflow-y-auto text-sm divide-y divide-[#1e4976]">{shownFlags.map((f, i) => <li key={f.id + i}><button onClick={() => mapRef.current?.showFlag(f)} className="w-full text-left py-1.5 hover:text-teal-300"><span className="text-violet-300">{flagKindName(f.kind)}</span>{f.vessel ? ` · ${f.vessel}` : ''}<div className="text-xs text-slate-300">{fmtDate(f.when)} · {f.detail}</div></button></li>)}</ul>
              <p className={note + ' mt-1'}>Click an item to find it on the map. Port activity is listed but not drawn.</p></>}</Panel>
            <Panel title="Radar detections to review" api={detApi} slow="Loading radar detections…" h="h-20">{d => <>
              <div className="flex items-center gap-3 text-sm"><span className="w-4 h-4 rounded-full border-2 shrink-0" style={{ borderColor: RADAR_COLOR }} aria-hidden /><span><b className="text-lg">{d.unmatched_total}</b> detections with no AIS match ({d.unmatched.filter(x => x.near_offshore).length} places near offshore oil and gas sites); {d.matched_total} matched.</span></div>
              <label className="text-xs text-sky-200 flex gap-1.5 items-center mt-1"><input type="checkbox" checked={showDet} onChange={e => setShowDet(e.target.checked)} /> Show radar rings on the map</label>
              <p className={note}>Source: GFW SAR presence (Sentinel-1). Unmatched has many ordinary causes (AIS off, platforms, weak signal).</p></>}</Panel>
          </>}

          {tab === 'reports' && <Panel title="This period compared with the one before" api={sumApi} h="h-40" slow="Comparing with the previous period. First time for a new range can take up to a minute.">{s => <>
            <div className="overflow-x-auto"><table className="w-full text-xs table-fixed"><colgroup><col className="w-[40%]" /><col className="w-[20%]" /><col className="w-[20%]" /><col className="w-[20%]" /></colgroup>
              <thead><tr className="text-slate-200 text-left align-bottom"><th scope="col" className="pb-1 pr-2 font-semibold">Metric</th>
                <th scope="col" className="pb-1 px-1 text-right font-semibold">Now<span className="block font-normal text-slate-300">{fmtRange(start, end)}</span></th>
                <th scope="col" className="pb-1 px-1 text-right font-semibold">Before<span className="block font-normal text-slate-300">{fmtRange(s.previous.period[0], s.previous.period[1])}</span></th>
                <th scope="col" className="pb-1 pl-1 text-right font-semibold">Change</th></tr></thead>
              <tbody>{s.rows.map(r => <tr key={r.metric} className="border-t border-[#1e4976] align-top"><td className="py-1.5 pr-2">{r.metric}</td><td className="py-1.5 px-1 text-right tabular-nums">{r.current.toLocaleString()}</td><td className="py-1.5 px-1 text-right tabular-nums">{r.previous.toLocaleString()}</td><td className="py-1.5 pl-1 text-right tabular-nums text-slate-100">{r.change}</td></tr>)}</tbody></table></div>
            <p className={note + ' mt-2'}>Large swings can reflect the season or changes in satellite and AIS coverage, not only a real change in activity. Read them as prompts to look closer.</p>
            <div className="flex gap-2 mt-2"><a className="px-3 py-1.5 rounded bg-teal-500 text-[#0b1f3a] text-sm font-medium" href={reportUrl('csv', start, end)}>Download CSV</a><a className="px-3 py-1.5 rounded bg-teal-500 text-[#0b1f3a] text-sm font-medium" href={reportUrl('pdf', start, end)}>Download PDF</a></div></>}</Panel>}

          <footer className="text-xs text-slate-300 space-y-1 pt-3 border-t border-[#1e4976]">
            <p>Powered by <a className="underline text-sky-300" href="https://globalfishingwatch.org" target="_blank" rel="noreferrer">Global Fishing Watch</a>. EEZ: Marine Regions (CC BY). Habitat: NOAA CoastWatch. Basemap: OpenFreeMap and OpenStreetMap contributors.</p>
            <p>Educational, non-commercial. Limits and caveats: open “Limits” on the map.</p>
          </footer>
        </div>
      </aside>
    </div>)
}
