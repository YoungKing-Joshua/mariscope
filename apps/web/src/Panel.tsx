import type { ReactNode } from 'react'
import { useElapsed, type Api } from './api'

export function Tile({ label, value, sub, loading }: { label: string; value: string; sub?: string; loading?: boolean }) {
  return (
    <div className="rounded-lg bg-[#10294a] border border-[#1e4976] p-3" aria-busy={loading}>
      <div className="text-xs text-sky-300">{label}</div>
      {loading ? <div className="h-8 w-16 mt-0.5 rounded bg-[#1e4976] animate-pulse" aria-label="loading" /> : <div className="text-2xl font-semibold text-teal-300">{value}</div>}
      {sub && <div className="text-[11px] text-slate-300">{sub}</div>}
    </div>)
}

/** One independent panel: heading, then a skeleton while loading, a retry box on error, content when ready. */
export function Panel<T>({ title, api, slow, h = 'h-24', children }: { title: ReactNode; api: Api<T>; slow?: string; h?: string; children: (d: T) => ReactNode }) {
  const s = useElapsed(api.status === 'loading')
  return (
    <section aria-label={typeof title === 'string' ? title : undefined} aria-busy={api.status === 'loading'}>
      <h2 className="text-sm font-semibold text-sky-200 mb-1">{title}</h2>
      {api.status === 'loading' && (
        <div role="status" className={`${h} rounded-lg bg-[#10294a] border border-[#1e4976] p-3 flex flex-col justify-center`}>
          <div className="h-2 rounded bg-[#1e4976] animate-pulse w-2/3 mb-2" /><div className="h-2 rounded bg-[#1e4976] animate-pulse w-1/2" />
          <p className="text-xs text-teal-300 mt-2">{slow ?? 'Loading…'}{s >= 3 ? ` (${s} s)` : ''}</p>
        </div>)}
      {api.status === 'error' && (
        <div role="alert" className="rounded-lg border border-amber-500/60 bg-[#10294a] p-3 text-xs text-amber-200">
          This panel could not load ({api.error}). The rest of the app still works.
          <button onClick={api.retry} className="ml-2 underline font-medium">Retry</button>
        </div>)}
      {api.status === 'ok' && api.data && children(api.data)}
    </section>)
}
