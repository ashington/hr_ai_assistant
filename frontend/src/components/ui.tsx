import { useRef, useState, type ReactNode } from 'react'
import { errMsg } from '../actions'
import { useStore } from '../store'
import type { Recommendation } from '../types'

type Variant = 'primary' | 'accent' | 'secondary' | 'ghost' | 'danger' | 'destructive'
const VARIANTS: Record<Variant, string> = {
  primary: 'bg-indigo-600 text-white hover:bg-indigo-700 disabled:bg-indigo-300',
  /** the main action when it repeats on every row (lighter than primary) */
  accent: 'bg-white text-indigo-700 border border-indigo-300 hover:bg-indigo-50 disabled:text-slate-400',
  secondary: 'bg-white text-slate-700 border border-slate-300 hover:bg-slate-50 disabled:text-slate-400',
  ghost: 'text-slate-600 hover:bg-slate-100 disabled:text-slate-300',
  danger: 'text-rose-600 hover:bg-rose-50 disabled:text-rose-300',
  /** the confirm button of a delete: solid, so it can't be mistaken for Cancel */
  destructive: 'bg-rose-600 text-white hover:bg-rose-700 disabled:bg-rose-300',
}

const SIZES = { md: 'h-9 px-3.5 text-sm', sm: 'h-8 px-2.5 text-xs' }

/**
 * The one button. Every page uses the same heights (md 36px, sm 32px for compact rows), radius
 * and emphasis: primary for the main action, accent when it repeats per row, secondary for
 * other actions, ghost for minor ones, danger/destructive for removing things.
 * loading: shows a spinner and blocks clicks while this button's own action runs.
 */
export function Button({ variant = 'primary', size = 'md', className = '', loading = false, disabled, children, ...p }: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: keyof typeof SIZES; loading?: boolean }) {
  return (
    <button
      {...p}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={`inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg font-medium whitespace-nowrap transition disabled:cursor-not-allowed ${SIZES[size]} ${VARIANTS[variant]} ${className}`}
    >
      {loading && <span aria-hidden className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />}
      {children}
    </button>
  )
}

/** A text-style action inside sentences and under content ("Show more", "Open in Job setup"). */
export function LinkButton({ className = '', ...p }: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" {...p} className={`font-medium text-indigo-700 underline-offset-2 hover:underline disabled:text-slate-300 ${className}`} />
}

export function Card({ title, actions, children, className = '', id }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; id?: string }) {
  return (
    <section id={id} className={`rounded-xl border border-slate-200 bg-white p-5 shadow-sm ${className}`}>
      {(title || actions) && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          {title && <h2 className="text-base font-semibold text-slate-900">{title}</h2>}
          {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
        </div>
      )}
      {children}
    </section>
  )
}

/** Title and description at the top of every page (same position and spacing on each tab). */
export function PageHeader({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <div className="mb-5">
      <h1 className="text-2xl font-semibold text-slate-900">{title}</h1>
      <p className="mt-1 text-sm text-slate-500">{subtitle}</p>
    </div>
  )
}

const REC_STYLE: Record<Recommendation, string> = {
  'Strong fit': 'bg-emerald-100 text-emerald-800',
  'Possible fit': 'bg-amber-100 text-amber-800',
  'Not a fit': 'bg-rose-100 text-rose-800',
}
export function RecBadge({ rec }: { rec: Recommendation }) {
  return <span className={`rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap ${REC_STYLE[rec]}`}>{rec}</span>
}

/** `wrap`: long text breaks onto more lines instead of overflowing (for user/model text such as skills). */
/**
 * A process status (from store.candidateStatus): square-cornered with a dot, so it never looks
 * like a verdict (Strong / Possible / Not a fit), which is a filled, rounded pill.
 */
export function StatusBadge({ status }: { status: string }) {
  const tone = status === 'Not screened' ? 'border-dashed border-slate-300 text-slate-500 [&>i]:bg-slate-300'
    : status === 'Screening failed' || status.startsWith('Rejected') ? 'border-rose-200 text-rose-700 [&>i]:bg-rose-500'
    : status === 'Offer recommended' ? 'border-emerald-200 text-emerald-700 [&>i]:bg-emerald-500'
    : status.startsWith('Proceed') ? 'border-indigo-200 text-indigo-700 [&>i]:bg-indigo-500'
    : status === 'Interview pending' ? 'border-sky-200 text-sky-700 [&>i]:bg-sky-500'
    : 'border-slate-200 text-slate-600 [&>i]:bg-slate-400'
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border bg-white px-2 py-0.5 text-xs font-medium ${tone}`}>
      <i aria-hidden className="h-1.5 w-1.5 rounded-full" />{status}
    </span>
  )
}

export function Pill({ children, tone = 'slate', wrap = false }: { children: ReactNode; tone?: 'slate' | 'indigo' | 'rose' | 'emerald' | 'amber'; wrap?: boolean }) {
  const tones = {
    slate: 'bg-slate-100 text-slate-700', indigo: 'bg-indigo-100 text-indigo-800', rose: 'bg-rose-100 text-rose-800',
    emerald: 'bg-emerald-100 text-emerald-800', amber: 'bg-amber-100 text-amber-800',
  }
  const text = wrap ? 'max-w-full wrap-anywhere' : 'whitespace-nowrap'
  return <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${text} ${tones[tone]}`}>{children}</span>
}

export function scoreColor(score: number) {
  return score >= 7 ? 'bg-emerald-500' : score >= 4 ? 'bg-amber-400' : 'bg-rose-400'
}
export function ScoreBar({ score }: { score: number }) {
  return (
    <div className="flex items-center gap-2">
      <div className="h-2 w-20 rounded-full bg-slate-100">
        <div className={`h-2 rounded-full ${scoreColor(score)}`} style={{ width: `${score * 10}%` }} />
      </div>
      <span className="w-8 text-xs tabular-nums text-slate-600">{score}/10</span>
    </div>
  )
}

/** Match % in the colour of its verdict, so number and badge always agree. */
export const PCT_COLOR: Record<Recommendation, string> = { 'Strong fit': 'text-emerald-600', 'Possible fit': 'text-amber-600', 'Not a fit': 'text-rose-600' }

export function MatchCircle({ pct, rec }: { pct: number; rec: Recommendation }) {
  return <div className={`text-2xl font-bold tabular-nums ${PCT_COLOR[rec]}`}>{Math.round(pct)}%</div>
}

export function ErrorText({ error }: { error: string | null }) {
  if (!error) return null
  return <p className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>
}

/** An empty state: what's missing, the next step, and optionally a button that goes there. */
export function Empty({ title, children, action }: { title?: string; children: ReactNode; action?: ReactNode }) {
  return (
    <div className="rounded-xl border border-dashed border-slate-300 bg-white px-6 py-10 text-center">
      {title && <div className="text-sm font-semibold text-slate-800">{title}</div>}
      <div className={`mx-auto max-w-md text-sm text-slate-500 ${title ? 'mt-1' : ''}`}>{children}</div>
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  )
}

/** A short confirmation after an action, e.g. "5 candidates screened". */
export function SuccessText({ message }: { message: string | null }) {
  if (!message) return null
  return <p role="status" className="mt-3 text-sm font-medium text-emerald-700">✓ {message}</p>
}

/** Runs an async action and keeps its error message. */
export function useAction() {
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const busy = useStore((s) => s.busy)
  /** success: a short message shown when fn finishes without an error (a function gets fn's result) */
  const run = async <T,>(fn: () => Promise<T>, success?: string | ((r: T) => string)) => {
    setError(null)
    setDone(null)
    setPending(true)
    try {
      const r = await fn()
      if (success) setDone(typeof success === 'string' ? success : success(r))
    } catch (e) {
      setError(errMsg(e))
    } finally {
      setPending(false)
    }
  }
  return { run, error, setError, done, busy: !!busy, pending }
}

export function FileDrop({ onFiles, multiple = true, label, disabled }: { onFiles: (f: File[]) => void; multiple?: boolean; label: string; disabled?: boolean }) {
  const input = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  const accept = (list: FileList | null) => {
    if (!list?.length || disabled) return
    onFiles(Array.from(list).slice(0, multiple ? undefined : 1))
  }
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => !disabled && input.current?.click()}
      onKeyDown={(e) => e.key === 'Enter' && input.current?.click()}
      onDragOver={(e) => { e.preventDefault(); setOver(true) }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); accept(e.dataTransfer.files) }}
      className={`cursor-pointer rounded-xl border-2 border-dashed p-6 text-center text-sm transition ${
        over ? 'border-indigo-500 bg-indigo-50' : 'border-slate-300 bg-slate-50 hover:border-indigo-400'
      } ${disabled ? 'cursor-not-allowed opacity-50' : ''}`}
    >
      <div className="font-medium text-slate-700">{label}</div>
      <div className="mt-1 text-xs text-slate-500">PDF or Word (.docx) · drag & drop or click</div>
      <input
        ref={input}
        type="file"
        hidden
        multiple={multiple}
        accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        onChange={(e) => { accept(e.target.files); e.target.value = '' }}
      />
    </div>
  )
}

export function List({ items, empty = 'None' }: { items: string[]; empty?: string }) {
  if (!items.length) return <p className="text-sm text-slate-400">{empty}</p>
  return (
    <ul className="list-disc space-y-1 pl-5 text-sm text-slate-700 wrap-break-word">
      {items.map((i, k) => <li key={k}>{i}</li>)}
    </ul>
  )
}
