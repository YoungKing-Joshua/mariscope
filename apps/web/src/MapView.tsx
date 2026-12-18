import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'
import * as maplibregl from 'maplibre-gl'
// Bundle the worker with its shared chunk so it also loads in production builds.
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import { BASE } from './api'
import { CAVEAT, FLAG_COLOR, GEAR_COLOR, GEAR_OTHER, RADAR_COLOR, RAMPS, esc, fmtDate, fmtDateTime, flagKindName, gearColor, gearName, type Cell, type Det, type Flag, type Hab, type Port, type Vessel } from './lib'
maplibregl.setWorkerUrl(workerUrl)

// OpenFreeMap "dark" basemap: makes the effort colours stand out. Attribution comes with the style.
const STYLE = 'https://tiles.openfreemap.org/styles/dark'
const FONT = ['Noto Sans Regular']
const NAVY = '#0b1f3a'

export type Layers = { effort: boolean; vessels: boolean; ports: boolean; habitat: boolean; flags: boolean; det: boolean }
export type MapHandle = { flyTo: (lon: number, lat: number, zoom: number) => void; showVessel: (v: Vessel) => void; showFlag: (f: Flag) => void }
type Props = {
  layers: Layers; cells: Cell[]; vessels: Vessel[]; ports: Port[]; flags: Flag[]; det: Det[]; mpa: { lat: number[]; lon: number[] } | null
  hab: Hab | null; habVar: 'sst' | 'chl'; smooth: boolean; gears: string[]; loading: boolean; fitKey: string; fitPoints: [number, number][]
}

const gearMatch = (): any => ['match', ['to-string', ['get', 'gear']], ...Object.entries(GEAR_COLOR).flat(), GEAR_OTHER]
const fc = (features: any[]) => ({ type: 'FeatureCollection' as const, features })
const pt = (lon: number, lat: number, properties: any = {}) => ({ type: 'Feature' as const, properties, geometry: { type: 'Point' as const, coordinates: [lon, lat] } })

const DPR = Math.max(2, Math.ceil(window.devicePixelRatio || 1))
const ICON_BOX = 24 // icon box in CSS px; drawn at BASE x DPR device pixels so it is never scaled up
const OUTLINE = '#f8fafc'
/** A filled shape with a light outline, rasterised at the device pixel ratio (crisp), not an upscaled sprite. */
function icon(shape: 'triangle' | 'diamond' | 'square', fill: string, line = OUTLINE) {
  const c = document.createElement('canvas'); c.width = c.height = ICON_BOX * DPR
  const x = c.getContext('2d')!; x.scale(DPR, DPR); x.lineJoin = 'round'; x.lineWidth = 2.2; x.fillStyle = fill; x.strokeStyle = line; x.beginPath()
  if (shape === 'triangle') { x.moveTo(12, 2.5); x.lineTo(21.5, 20.5); x.lineTo(2.5, 20.5) }
  else if (shape === 'diamond') { x.moveTo(12, 1.8); x.lineTo(22.2, 12); x.lineTo(12, 22.2); x.lineTo(1.8, 12) }
  else x.rect(4.5, 4.5, 15, 15)
  x.closePath(); x.fill(); x.stroke(); return x.getImageData(0, 0, c.width, c.height)
}
/** Optional display smoothing: each cell takes the mean of its neighbours (same data, softer look). */
function smoothValues(cells: { lat: number; lon: number }[], vals: (number | null)[], deg: number, r = 3): (number | null)[] {
  const ij = cells.map(c => [Math.floor(c.lat / deg), Math.floor(c.lon / deg)]), grid = new Map<string, number>()
  ij.forEach(([i, j], k) => { if (vals[k] != null) grid.set(i + ',' + j, vals[k]!) })
  return ij.map(([i, j], k) => { if (vals[k] == null) return null; let s = 0, n = 0; for (let di = -r; di <= r; di++) for (let dj = -r; dj <= r; dj++) { const v = grid.get(i + di + ',' + (j + dj)); if (v != null) { s += v; n++ } } return n ? s / n : vals[k] })
}
const GEAR_KEYS = Object.keys(GEAR_COLOR)
const size = (a: number, b: number): any => ['interpolate', ['linear'], ['zoom'], 5, a, 9, b]
const triName = (): any => ['match', ['to-string', ['get', 'gear']], ...GEAR_KEYS.flatMap(k => [k, 'tri-' + k]), 'tri-other']

export const MapView = forwardRef<MapHandle, Props>(function MapView(p, ref) {
  const el = useRef<HTMLDivElement>(null), map = useRef<maplibregl.Map | null>(null), loaded = useRef(false)
  const [tick, setTick] = useState(0)
  const [legendOpen, setLegendOpen] = useState(() => window.matchMedia('(min-width: 768px)').matches)
  const [infoOpen, setInfoOpen] = useState(false)
  const popup = useRef<maplibregl.Popup | null>(null)

  const openPopup = (lon: number, lat: number, html: string) => {
    popup.current?.remove()
    popup.current = new maplibregl.Popup({ offset: 12, maxWidth: '300px' }).setLngLat([lon, lat]).setHTML(html).addTo(map.current!)
  }
  const vesselHtml = (v: Vessel, full: boolean) => `<div class="mp"><b>${esc(v.name)}</b>
    <div>Flag: ${esc(v.flag ?? 'unknown')} · <span class="sw" style="background:${gearColor(v.gear)}"></span>${esc(gearName(v.gear))}</div>
    <div>${v.shore_km ?? '?'} km from shore at its last fishing event</div><div>Last fishing event: ${esc(fmtDateTime(v.last))}</div>
    ${full ? `<div>${v.events} fishing events (~${Math.round(v.hours)} h) in this period${v.ssvid ? ` · MMSI ${esc(v.ssvid)}` : ''}</div>
    <div class="photo" role="img" aria-label="No photo available">No photo<br/>in public data</div>
    <i>Last fishing-event position, not live. Details come from AIS and GFW estimates and may be wrong or incomplete.</i>` : ''}</div>`
  const flagHtml = (f: Flag) => `<div class="mp"><b>${esc(f.title)}</b><div class="tag"><span class="dia"></span>${esc(flagKindName(f.kind))}</div>
    ${f.vessel ? `<div>${esc(f.vessel)}</div>` : ''}<div>${esc(fmtDate(f.when))}</div><div>${esc(f.detail)}</div><i>Indicator to review, not an accusation.</i></div>`

  useImperativeHandle(ref, () => ({
    flyTo: (lon, lat, zoom) => map.current?.flyTo({ center: [lon, lat], zoom }),
    showVessel: v => { map.current?.flyTo({ center: [v.lon, v.lat], zoom: 9 }); openPopup(v.lon, v.lat, vesselHtml(v, true)) },
    showFlag: f => { map.current?.flyTo({ center: [f.lon, f.lat], zoom: 8 }); openPopup(f.lon, f.lat, flagHtml(f)) },
  }))

  useEffect(() => {
    const m = new maplibregl.Map({ container: el.current!, style: STYLE, bounds: [[-3.8, 1.6], [1.8, 6.4]], fitBoundsOptions: { padding: 20 }, attributionControl: { compact: true } })
    map.current = m; m.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right')
    m.on('load', () => {
      // The stock dark style has land darker than sea; flip it so the coast reads (deep navy sea, lighter slate land).
      const tint: [string, string, string][] = [['background', 'background-color', '#2b3645'], ['water', 'fill-color', '#08172b'], ['landcover_wood', 'fill-color', '#303c4b'], ['landuse_park', 'fill-color', '#303c4b'], ['landuse_residential', 'fill-color', '#263140'], ['waterway', 'line-color', '#08172b']]
      for (const [id, prop, col] of tint) if (m.getLayer(id)) m.setPaintProperty(id, prop as any, col)
      const img = (n: string, d: ImageData) => m.addImage(n, d, { pixelRatio: DPR })
      for (const k of GEAR_KEYS) img('tri-' + k, icon('triangle', GEAR_COLOR[k]))
      img('tri-other', icon('triangle', GEAR_OTHER)); img('dia', icon('diamond', FLAG_COLOR)); img('sq', icon('square', NAVY))
      m.addSource('eez', { type: 'geojson', data: `${BASE}data/ghana_eez.geojson` })
      m.addLayer({ id: 'eez-fill', type: 'fill', source: 'eez', paint: { 'fill-color': '#38bdf8', 'fill-opacity': 0.04 } })
      m.addLayer({ id: 'eez-line', type: 'line', source: 'eez', paint: { 'line-color': '#7dd3fc', 'line-width': 1.4, 'line-dasharray': [3, 2] } })
      for (const s of ['habitat', 'effort', 'ports', 'vessels', 'mpa']) m.addSource(s, { type: 'geojson', data: fc([]) })
      m.addSource('flags', { type: 'geojson', data: fc([]), cluster: true, clusterRadius: 38, clusterMaxZoom: 8 })
      m.addSource('det', { type: 'geojson', data: fc([]), cluster: true, clusterRadius: 38, clusterMaxZoom: 8 })
      m.addLayer({ id: 'habitat', type: 'fill', source: 'habitat', paint: { 'fill-color': '#1e3a8a', 'fill-opacity': 0.8, 'fill-antialias': false } })
      m.addLayer({ id: 'effort', type: 'circle', source: 'effort', paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 5, 2, 7, 3, 9, 6, 11, 12], 'circle-blur': 0, 'circle-color': gearMatch(), 'circle-opacity': ['interpolate', ['linear'], ['get', 'hours'], 0, 0.65, 40, 1] } })
      m.addLayer({ id: 'mpa-line', type: 'line', source: 'mpa', paint: { 'line-color': FLAG_COLOR, 'line-width': 2, 'line-dasharray': [1, 2] } })
      m.addLayer({ id: 'ports', type: 'symbol', source: 'ports', layout: { 'icon-image': 'sq', 'icon-size': size(0.62, 0.8), 'icon-allow-overlap': true, 'text-field': ['get', 'name'], 'text-size': 11, 'text-offset': [0, 1.1], 'text-font': FONT, 'text-optional': true  }, paint: { 'text-color': '#e2e8f0', 'text-halo-color': NAVY, 'text-halo-width': 1.5 } })
      m.addLayer({ id: 'vessels', type: 'symbol', source: 'vessels', layout: { 'icon-image': triName(), 'icon-size': size(0.72, 1), 'icon-allow-overlap': true } })
      // radar: hollow rings, neutral colour; clusters are bigger rings with a count
      m.addLayer({ id: 'det-cluster', type: 'circle', source: 'det', filter: ['has', 'point_count'], paint: { 'circle-color': 'rgba(11,31,58,0.55)', 'circle-stroke-color': RADAR_COLOR, 'circle-stroke-width': 2.5, 'circle-blur': 0, 'circle-radius': ['step', ['get', 'point_count'], 12, 10, 16, 40, 21] } })
      m.addLayer({ id: 'det-cluster-n', type: 'symbol', source: 'det', filter: ['has', 'point_count'], layout: { 'text-field': ['get', 'point_count_abbreviated'], 'text-size': 11, 'text-font': FONT, 'text-allow-overlap': true }, paint: { 'text-color': '#f8fafc' } })
      m.addLayer({ id: 'det-point', type: 'circle', source: 'det', filter: ['!', ['has', 'point_count']], paint: { 'circle-radius': size(4, 6.5), 'circle-blur': 0, 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': RADAR_COLOR, 'circle-stroke-width': 2.4, 'circle-stroke-opacity': 0.85 } })
      // watch flags: diamonds; clusters are violet discs with a count
      m.addLayer({ id: 'flag-cluster', type: 'circle', source: 'flags', filter: ['has', 'point_count'], paint: { 'circle-color': FLAG_COLOR, 'circle-stroke-color': NAVY, 'circle-stroke-width': 2, 'circle-radius': ['step', ['get', 'point_count'], 12, 10, 16, 40, 21] } })
      m.addLayer({ id: 'flag-cluster-n', type: 'symbol', source: 'flags', filter: ['has', 'point_count'], layout: { 'text-field': ['get', 'point_count_abbreviated'], 'text-size': 11, 'text-font': FONT, 'text-allow-overlap': true }, paint: { 'text-color': NAVY } })
      m.addLayer({ id: 'flag-point', type: 'symbol', source: 'flags', filter: ['!', ['has', 'point_count']], layout: { 'icon-image': 'dia', 'icon-size': size(0.76, 1), 'icon-allow-overlap': true } })

      const hover = new maplibregl.Popup({ closeButton: false, closeOnClick: false, offset: 12 })
      const feat = (e: any) => e.features![0].properties as any
      m.on('mousemove', 'vessels', e => {
        m.getCanvas().style.cursor = 'pointer'
        hover.setLngLat((e.features![0].geometry as any).coordinates).setHTML(vesselHtml(feat(e), false)).addTo(m)
      })
      m.on('mouseleave', 'vessels', () => { m.getCanvas().style.cursor = ''; hover.remove() })
      m.on('click', 'vessels', e => { hover.remove(); const v = feat(e) as Vessel; openPopup((e.features![0].geometry as any).coordinates[0], (e.features![0].geometry as any).coordinates[1], vesselHtml(v, true)) })
      m.on('click', 'flag-point', e => { const f = feat(e) as Flag; openPopup(f.lon, f.lat, flagHtml(f)) })
      for (const [layer, src] of [['flag-cluster', 'flags'], ['det-cluster', 'det']] as const) {
        m.on('click', layer, async e => {
          const f = e.features![0]; const z = await (m.getSource(src) as maplibregl.GeoJSONSource).getClusterExpansionZoom(f.properties!.cluster_id)
          m.easeTo({ center: (f.geometry as any).coordinates, zoom: z + 0.5 })
        })
      }
      for (const l of ['flag-point', 'flag-cluster', 'det-cluster']) { m.on('mouseenter', l, () => (m.getCanvas().style.cursor = 'pointer')); m.on('mouseleave', l, () => (m.getCanvas().style.cursor = '')) }
      loaded.current = true; setTick(t => t + 1)
    })
    return () => m.remove()
  }, [])

  // data -> sources (independent of which tab is open)
  useEffect(() => {
    const m = map.current; if (!loaded.current || !m) return
    const set = (id: string, features: any[]) => (m.getSource(id) as maplibregl.GeoJSONSource).setData(fc(features))
    set('effort', p.cells.map(c => pt(c.lon, c.lat, { hours: c.hours, gear: c.gear })))
    set('ports', p.ports.filter(x => x.kind === 'port').map(x => pt(x.lon, x.lat, { name: x.name })))
    set('vessels', p.vessels.map(v => pt(v.lon, v.lat, v)))
    set('flags', p.flags.filter(f => f.kind !== 'port').map(f => pt(f.lon, f.lat, f)))
    set('det', p.det.map(d => pt(d.lon, d.lat)))
    if (p.mpa) { const [[a, b], [c, d]] = [p.mpa.lat, p.mpa.lon]; set('mpa', [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [[c, a], [d, a], [d, b], [c, b], [c, a]] } }]) }
  }, [p.cells, p.ports, p.vessels, p.flags, p.det, p.mpa, tick])

  // habitat polygons and colour ramp
  useEffect(() => {
    const m = map.current; if (!loaded.current || !m) return
    const h = p.hab ? p.hab.cell_deg / 2 : 0
    const raw = p.hab ? p.hab.cells.map(c => c[p.habVar]) : [], vals = p.hab && p.smooth ? smoothValues(p.hab.cells, raw, p.hab.cell_deg) : raw
    const feats = p.hab ? p.hab.cells.map((c, k) => [c, vals[k]] as const).filter(([, v]) => v != null).map(([c, v]) => ({ type: 'Feature', properties: { v }, geometry: { type: 'Polygon', coordinates: [[[c.lon - h, c.lat - h], [c.lon + h, c.lat - h], [c.lon + h, c.lat + h], [c.lon - h, c.lat + h], [c.lon - h, c.lat - h]]] } })) : []
    ;(m.getSource('habitat') as maplibregl.GeoJSONSource).setData(fc(feats))
    m.setPaintProperty('habitat', 'fill-color', ['interpolate', ['linear'], ['get', 'v'], ...RAMPS[p.habVar].stops.flat()])
  }, [p.hab, p.habVar, p.smooth, tick])

  // fit the map to the current results when the gear or date filter changes
  const fitted = useRef('')
  useEffect(() => {
    const m = map.current; if (!loaded.current || !m || !p.fitKey || fitted.current === p.fitKey) return
    fitted.current = p.fitKey
    if (!p.fitPoints.length) return
    const b = new maplibregl.LngLatBounds(); p.fitPoints.forEach(q => b.extend(q))
    m.fitBounds(b, { padding: 50, maxZoom: 9, duration: 800 })
  }, [p.fitKey, p.fitPoints, tick])

  // which layers belong to the open tab
  useEffect(() => {
    const m = map.current; if (!loaded.current || !m) return
    const L = p.layers, vis = (ids: string[], on: boolean) => ids.forEach(i => m.setLayoutProperty(i, 'visibility', on ? 'visible' : 'none'))
    vis(['effort'], L.effort); vis(['vessels'], L.vessels); vis(['ports'], L.ports); vis(['habitat'], L.habitat)
    vis(['flag-cluster', 'flag-cluster-n', 'flag-point', 'mpa-line'], L.flags); vis(['det-cluster', 'det-cluster-n', 'det-point'], L.det)
    popup.current?.remove()
  }, [p.layers, tick])

  const L = p.layers, ramp = RAMPS[p.habVar]
  const grad = `linear-gradient(to right, ${ramp.stops.map(([, c]) => c).join(', ')})`
  const Sym = ({ children, label }: { children: React.ReactNode; label: string }) => <li className="flex items-center gap-2"><span className="w-4 flex justify-center shrink-0" aria-hidden>{children}</span><span>{label}</span></li>
  const tri = (c: string) => <svg width="16" height="16" viewBox="0 0 14 14"><path d="M7 1.5 12.5 12H1.5Z" fill={c} stroke={OUTLINE} strokeWidth="1.2" strokeLinejoin="round" /></svg>
  const showGears = (L.effort || L.vessels)
  return (
    <div className="absolute inset-0">
      <div ref={el} className="w-full h-full" role="img" aria-label="Map of Ghana's EEZ. The same information is in the lists beside it." />
      <div className="absolute top-2 left-2 max-w-[calc(100%-4rem)] flex flex-col items-start gap-1.5">
        <div className="flex gap-1.5">
          <button onClick={() => setLegendOpen(o => !o)} aria-expanded={legendOpen} aria-controls="legend" className="px-2.5 py-1 rounded-md bg-[#0b1f3a]/95 border border-[#6b9bd1] text-xs text-slate-100">Legend {legendOpen ? '▴' : '▾'}</button>
          <button onClick={() => setInfoOpen(o => !o)} aria-expanded={infoOpen} aria-controls="caveat" aria-label="Limits and caveats" className="px-2.5 py-1 rounded-md bg-[#0b1f3a]/95 border border-[#6b9bd1] text-xs text-slate-100 flex items-center gap-1"><span aria-hidden className="inline-flex w-4 h-4 rounded-full border border-slate-200 text-[10px] font-bold items-center justify-center">i</span>Limits</button>
          {p.loading && <span role="status" className="px-2 py-1 rounded-md bg-[#0b1f3a]/95 text-xs text-teal-300">Loading…</span>}
        </div>
        {infoOpen && <div id="caveat" role="region" aria-label="Limits and caveats" className="w-72 max-w-full rounded-md bg-[#0b1f3a]/97 border border-[#6b9bd1] p-3 text-xs text-slate-100 shadow-lg">
          <div className="flex justify-between items-start mb-1"><b className="text-sky-200">Read this first</b><button onClick={() => setInfoOpen(false)} aria-label="Close limits" className="text-slate-200 leading-none px-1">✕</button></div>
          <ul className="list-disc pl-4 space-y-1">{CAVEAT.map(c => <li key={c}>{c}</li>)}</ul></div>}
        {legendOpen && <div id="legend" className="rounded-md bg-[#0b1f3a]/95 border border-[#1e4976] p-2.5 text-xs text-slate-100 space-y-1">
          <ul className="space-y-1">
            {L.effort && <Sym label="Fishing effort (dot, coloured by gear)"><span className="w-2.5 h-2.5 rounded-full bg-teal-400 inline-block" /></Sym>}
            {L.vessels && <Sym label="Vessel, last fishing event (triangle)">{tri('#cbd5e1')}</Sym>}
            {L.ports && <Sym label="Port (square)"><span className="w-3 h-3 inline-block" style={{ background: NAVY, border: `2px solid ${OUTLINE}` }} /></Sym>}
            {L.flags && <Sym label="Watch flag, an indicator to review (diamond)"><span className="w-2.5 h-2.5 inline-block rotate-45" style={{ background: FLAG_COLOR, border: `1.5px solid ${OUTLINE}` }} /></Sym>}
            {L.flags && <Sym label="Approximate MPA extent (dashed box)"><span className="w-4 border-t-2 border-dotted" style={{ borderColor: FLAG_COLOR }} /></Sym>}
            {L.det && <Sym label="Radar detection with no AIS match (ring)"><span className="w-3 h-3 rounded-full inline-block border-2" style={{ borderColor: RADAR_COLOR }} /></Sym>}
            {(L.flags || L.det) && <Sym label="Number = grouped markers; click to zoom in"><span className="w-4 h-4 rounded-full inline-flex items-center justify-center text-[9px] font-bold" style={{ background: FLAG_COLOR, color: NAVY }}>9</span></Sym>}
            <Sym label="Ghana EEZ (dashed line)"><span className="w-4 border-t-2 border-dashed border-sky-300" /></Sym>
          </ul>
          {showGears && p.gears.length > 0 && <div className="pt-1 border-t border-[#1e4976]"><div className="text-sky-200 mb-0.5">Gear</div>
            <ul className="grid grid-cols-1 gap-0.5">{p.gears.map(g => <li key={g} className="flex items-center gap-2"><span className="w-3 h-3 rounded-sm inline-block shrink-0" style={{ background: gearColor(g) }} />{gearName(g)}</li>)}</ul></div>}
        </div>}
      </div>
      {L.habitat && <div className="absolute bottom-7 left-2 w-60 max-w-[60%] rounded-md bg-[#0b1f3a]/95 border border-[#1e4976] p-2 text-xs text-slate-100" role="group" aria-label={`${ramp.label} colour bar`}>
        <div className="mb-1">{ramp.label} ({ramp.unit})</div>
        <div className="h-3 rounded" style={{ background: grad }} aria-hidden />
        <div className="flex justify-between mt-0.5 text-[11px]">{ramp.ticks.map(t => <span key={t}>{t}</span>)}</div>
        <div className="text-[11px] text-slate-300 mt-0.5">Open water inside the EEZ only; {ramp.low}.</div></div>}
    </div>)
})
