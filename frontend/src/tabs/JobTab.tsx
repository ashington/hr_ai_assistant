import { useEffect, useState } from 'react'
import { analyzeJd, downloadJdDocx, generateJd, jdInputsKey, jdIsDirty, normalizeWeights, printView, resetJob } from '../actions'
import { JdDocument } from '../components/JdDocument'
import { JobStatus } from '../components/JobStatus'
import { Button, Card, ErrorText, PageHeader, Pill, SuccessText, useAction } from '../components/ui'
import { useStore } from '../store'
import { checkCriteria, fmt, TYPE_LABEL } from '../criteria'
import type { Criterion, JDForm } from '../types'

const input = 'w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500'
const SENIORITY = ['Intern', 'Junior', 'Mid-level', 'Senior', 'Lead', 'Principal', 'Manager', 'Director']
const EMPLOYMENT = ['Full-time', 'Part-time', 'Contract', 'Internship', 'Temporary']

type Step = 1 | 2 | 3

/** The step to do next: role details until there's a JD, then criteria; null once the job is ready. */
function nextStep(s: { jdText: string; criteria: unknown[] }): Step | null {
  if (!s.jdText.trim()) return 1
  if (!s.criteria.length) return 3
  return null
}

export function JobTab() {
  return (
    <div className="space-y-5">
      <PageHeader title="Job setup" subtitle="Set up the job in three steps: role details, job description, screening criteria. The Assistant, Candidates, Compare & rank and Interviews all use this job." />
      <JobStatus />
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <RoleDetails />
        <JdPreview />
      </div>
      <CriteriaEditor />
    </div>
  )
}

/** Section title with its step number: a check when done, highlighted when it's the next step. */
function StepTitle({ n, title, hint, done, next }: { n: Step; title: string; hint: string; done: boolean; next: boolean }) {
  return (
    <span className="flex items-start gap-3">
      <span aria-hidden className={`grid h-7 w-7 shrink-0 place-items-center rounded-full text-sm font-semibold ${
        done ? 'bg-emerald-100 text-emerald-700' : next ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-500'}`}>
        {done ? '✓' : n}
      </span>
      <span className="min-w-0">
        <span className="flex flex-wrap items-center gap-2">
          <span className="sr-only">Step {n}: </span>{title}
          {next && <Pill tone="indigo">Next</Pill>}
        </span>
        <span className="block text-xs font-normal text-slate-500">{hint}</span>
      </span>
    </span>
  )
}

/** The next step's card gets an accent border so the order of work is easy to follow. */
const stepCard = (next: boolean) => (next ? 'border-indigo-300 ring-1 ring-indigo-200' : '')

/** Confirms before generated or edited text would be replaced. */
function confirmReplace() {
  return !jdIsDirty(useStore.getState()) || confirm('Replace the current job description? Your edits to it will be lost.')
}

function RoleDetails() {
  const { jdInputs, jdGenerated, jdText, set } = useStore()
  const { run, error, busy, pending } = useAction()
  const [titleError, setTitleError] = useState(false)
  const f = (k: keyof JDForm) => ({
    value: jdInputs[k],
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
      if (k === 'title') setTitleError(false)
      set({ jdInputs: { ...jdInputs, [k]: e.target.value } })
    },
  })
  const changed = !!jdGenerated && jdGenerated.key !== jdInputsKey(jdInputs)
  const next = !jdText.trim()
  const generate = () => {
    if (jdInputs.title.trim().length < 2) return setTitleError(true)
    if (confirmReplace()) run(generateJd)
  }
  return (
    <Card className={`lg:sticky lg:top-6 ${stepCard(next)}`} title={<StepTitle n={1} title="Role details" hint="Only the facts you enter here are used." done={!!jdText.trim()} next={next} />}>
      {jdText.trim() && !jdGenerated && (
        <p className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">
          The current job description was added in the Assistant, so it wasn't generated from these details. Generating replaces it.
        </p>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm sm:col-span-2">Job title <span className="text-rose-600">*</span>
          <input className={`${input} ${titleError ? 'border-rose-500' : ''}`} aria-invalid={titleError} required {...f('title')} placeholder="e.g. Data Scientist" />
          {titleError && <span className="text-xs text-rose-600">Enter a job title (at least 2 characters).</span>}
        </label>
        <label className="text-sm">Seniority
          <input className={input} list="jd-seniority" {...f('level')} placeholder="e.g. Mid-level" />
          <datalist id="jd-seniority">{SENIORITY.map((v) => <option key={v} value={v} />)}</datalist>
        </label>
        <label className="text-sm">Location<input className={input} {...f('location')} placeholder="e.g. Bangalore / hybrid" /></label>
        <label className="text-sm">Employment type
          <select className={input} {...f('employment_type')}>
            <option value="">Not specified</option>
            {EMPLOYMENT.map((v) => <option key={v}>{v}</option>)}
          </select>
        </label>
        <label className="text-sm">Key skills<input className={input} {...f('key_skills')} placeholder="Python, SQL, ML (comma separated)" /></label>
        <label className="text-sm sm:col-span-2">Anything else?
          <textarea className={input} rows={5} {...f('notes')}
            placeholder="Team and department, product or project, specific responsibilities, required qualifications, benefits, other must-haves…" />
        </label>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Button disabled={busy} onClick={generate} loading={pending}>
          {busy && <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/40 border-t-white" aria-hidden />}
          {busy ? 'Generating…' : 'Generate job description'}
        </Button>
        {changed && <span className="text-xs text-amber-700">Role details changed since the JD was generated.</span>}
      </div>
      <p className="mt-2 text-xs text-slate-500">Only facts you give are used: benefits, salary and qualifications you leave out won't be made up.</p>
      <ErrorText error={error} />
    </Card>
  )
}

function JdPreview() {
  const s = useStore()
  const { jdText, jdGenerated, set } = s
  const { run, error, busy } = useAction()
  const [editing, setEditing] = useState(false)
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const t = setTimeout(() => setCopied(false), 2000)
    return () => clearTimeout(t)
  }, [copied])
  const has = !!jdText.trim()
  const dirty = jdIsDirty(s)
  const copy = () => run(async () => {
    await navigator.clipboard.writeText(jdText)
    setCopied(true)
  })
  const reset = () => {
    if (confirm('Reset Job setup? This clears the role details, the job description, its screening criteria, screening results, comparison and interview questions and grades. Uploaded resumes are kept.')) {
      setEditing(false)
      resetJob()
    }
  }
  return (
    <Card
      title={
        <span className="flex flex-wrap items-start gap-2">
          <StepTitle n={2} title="Job description" hint="Review it, edit if needed, then copy or download it." done={has} next={false} />
          {dirty && has && <Pill tone="amber">{jdGenerated ? 'Edited' : 'Added in the Assistant'}</Pill>}
        </span>
      }
      actions={has && (
        // One toolbar for everything you can do with this document.
        <div role="toolbar" aria-label="Job description actions" className="inline-flex divide-x divide-slate-200 overflow-hidden rounded-lg border border-slate-300 bg-white text-sm font-medium text-slate-700 shadow-sm">
          {[
            { id: 'edit', label: editing ? 'Done editing' : '✎ Edit', onClick: () => setEditing(!editing), pressed: editing },
            { id: 'copy', label: copied ? 'Copied ✓' : 'Copy JD', onClick: copy },
            { id: 'docx', label: 'DOCX', onClick: () => run(downloadJdDocx), disabled: busy, title: 'Download as a Word document' },
            { id: 'pdf', label: 'PDF', onClick: () => printView({ kind: 'jd' }), title: 'Opens the print dialog: choose “Save as PDF”' },
          ].map((b) => (
            <button key={b.id} type="button" onClick={b.onClick} disabled={b.disabled} title={b.title}
              aria-pressed={b.pressed} className={`px-3 py-1.5 hover:bg-slate-50 disabled:text-slate-300 ${b.pressed ? 'bg-indigo-50 text-indigo-700' : ''}`}>
              {b.label}
            </button>
          ))}
        </div>
      )}
    >
      <span className="sr-only" role="status">{copied ? 'Job description copied to the clipboard' : ''}</span>
      {!has ? (
        <div className="py-16 text-center text-sm text-slate-400">
          <p>Fill in the role details and click <b>Generate job description</b>. The JD appears here.</p>
          <p className="mt-2">Already have a JD? Attach it in the <button type="button" className="font-medium text-indigo-600 hover:underline" onClick={() => set({ tab: 'assistant' })}>Assistant</button>; it shows up here to review and edit.</p>
        </div>
      ) : (
        <>
          {editing && (
            <label className="mb-4 block text-xs font-medium text-slate-500">Markdown (the preview below updates as you type)
              <textarea value={jdText} onChange={(e) => set({ jdText: e.target.value })} rows={14}
                className={`${input} mt-1 font-mono text-xs leading-relaxed`} />
            </label>
          )}
          {/* Shown as a page, full length (the page scrolls, not a box inside it), as it will look when shared. */}
          <div className="rounded-lg bg-slate-100 p-2 sm:p-6">
            <div className="mx-auto max-w-3xl rounded-md border border-slate-200 bg-white px-5 py-7 shadow-sm sm:px-12 sm:py-10">
              <JdDocument markdown={jdText} />
            </div>
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <Button variant="secondary" disabled={busy || !s.jdInputs.title.trim()} onClick={() => confirmReplace() && run(generateJd)}
              title="Generate again from the role details. The same details give the same JD.">Regenerate</Button>
            <Button variant="danger" disabled={busy} onClick={reset}>Reset</Button>
            {jdGenerated && <span className="text-xs text-slate-400">{jdGenerated.model} · prompt {jdGenerated.prompt_version}</span>}
            {nextStep(s) === 3 && (
              <Button className="ml-auto" onClick={() => document.getElementById('screening-criteria')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>
                Next: screening criteria ↓
              </Button>
            )}
          </div>
        </>
      )}
      <ErrorText error={error} />
    </Card>
  )
}

function CriteriaEditor() {
  const { criteria, jdText, set } = useStore()
  const { run, error, busy, pending, done: extracted } = useAction()
  const check = checkCriteria(criteria)
  const update = (i: number, p: Partial<Criterion>) => set({ criteria: criteria.map((c, k) => (k === i ? { ...c, ...p } : c)), comparison: null })
  const remove = (i: number) => set({ criteria: criteria.filter((_, k) => k !== i), comparison: null })
  const add = () => set({ criteria: [...criteria, { name: '', type: 'nice', weight: 10 }] })
  const next = nextStep({ jdText, criteria }) === 3
  const done = criteria.length > 0
  return (
    <Card
      id="screening-criteria"
      className={`scroll-mt-6 ${stepCard(next)}`}
      title={<StepTitle n={3} title="Screening criteria" hint="What every resume is scored against. Must-haves count most." done={done} next={next} />}
      actions={
        <>
          {/* Extracting is the main action until there are criteria; after that, reviewing them is. */}
          <Button variant={done ? 'secondary' : 'primary'} disabled={busy || jdText.trim().length < 50}
            onClick={() => (!criteria.length || confirm('Replace the current criteria with ones extracted from the JD?')) && run(analyzeJd, (c) => `${c.length} criteria suggested. Review the names and weights below.`)}
            loading={pending} title="AI suggests 5-10 criteria and weights from the job description">{done ? 'Re-extract from JD' : 'Extract from this JD'}</Button>
          {!done && <Button variant="ghost" onClick={add}>+ Add criterion</Button>}
        </>
      }
    >
      {!criteria.length ? (
        <p className="text-sm text-slate-500">
          {jdText.trim() ? <>Click <b>Extract from this JD</b> to get suggested criteria and weights, or add your own.</> : 'Available once there is a job description (step 2).'} Screening needs criteria.
        </p>
      ) : (
        <>
          <WeightSummary check={check} onFix={() => set({ criteria: normalizeWeights(criteria), comparison: null })} />

          <div className="mt-4 hidden grid-cols-[1.5rem_minmax(0,1fr)_14rem_7rem_2.25rem] gap-3 px-1 text-xs font-medium uppercase tracking-wide text-slate-500 md:grid">
            <span>#</span><span>Criterion</span><span>Type</span><span>Weight</span><span />
          </div>
          <ol className="mt-1 divide-y divide-slate-100">
            {criteria.map((c, i) => {
              const r = check.rows[i]
              const share = check.total > 0 && !r.error ? Number(c.weight) / check.total : 0
              return (
                <li key={i} className={`grid grid-cols-[1.5rem_minmax(0,1fr)_2.25rem] items-center gap-x-3 gap-y-2 border-l-4 py-2.5 pl-2 md:grid-cols-[1.5rem_minmax(0,1fr)_14rem_7rem_2.25rem] ${
                  c.type === 'must' ? 'border-l-indigo-500' : 'border-l-slate-200'}`}>
                  <span className="text-sm tabular-nums text-slate-400">{i + 1}</span>
                  <div className="min-w-0">
                    <input aria-label={`Criterion ${i + 1} name`} placeholder="e.g. Python" value={c.name} onChange={(e) => update(i, { name: e.target.value })}
                      aria-invalid={!!r.error} className={`${input} font-medium text-slate-900 ${r.error ? 'border-rose-400 bg-rose-50/40' : ''}`} />
                  </div>
                  <Button variant="ghost" className="md:order-1" onClick={() => remove(i)} aria-label={`Remove criterion ${i + 1}`} title="Remove">✕</Button>
                  {/* Type and weight drop to their own line on narrow screens. */}
                  <div className="col-span-3 col-start-1 flex items-center gap-3 pl-9 md:col-span-1 md:col-start-auto md:pl-0">
                    <TypeToggle value={c.type} onChange={(type) => update(i, { type })} label={`Criterion ${i + 1} type`} />
                  </div>
                  <div className="col-span-3 col-start-1 pl-9 md:col-span-1 md:col-start-auto md:pl-0">
                    <label className="relative block max-w-32 md:max-w-none">
                      <span className="sr-only">Criterion {i + 1} weight</span>
                      <input type="number" min={0} step="any" inputMode="decimal" value={c.weight}
                        onChange={(e) => update(i, { weight: Number(e.target.value) })}
                        className={`${input} pr-7 text-right tabular-nums ${r.error && /weight/i.test(r.error) ? 'border-rose-400' : ''}`} />
                      <span className="pointer-events-none absolute inset-y-0 right-2.5 grid place-items-center text-sm text-slate-400">%</span>
                    </label>
                    <div className="mt-1 h-1 max-w-32 overflow-hidden rounded-full bg-slate-100 md:max-w-none" title={`${fmt(share * 100)}% of the total`}>
                      <div className={`h-full ${c.type === 'must' ? 'bg-indigo-500' : 'bg-slate-400'}`} style={{ width: `${Math.min(100, share * 100)}%` }} />
                    </div>
                  </div>
                  {(r.error || r.warning) && (
                    <p className={`col-span-3 col-start-2 text-xs md:order-2 md:col-span-3 md:col-start-2 ${r.error ? 'text-rose-700' : 'text-amber-700'}`}>
                      {r.error ? '⚠ ' : ''}{r.error ?? r.warning}
                    </p>
                  )}
                </li>
              )
            })}
          </ol>
          <button type="button" onClick={add}
            className="mt-3 w-full rounded-lg border border-dashed border-slate-300 py-2 text-sm font-medium text-slate-600 hover:border-indigo-400 hover:text-indigo-700">
            + Add criterion
          </button>

          <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-slate-100 pt-4">
            {check.errorCount
              ? <span className="text-sm text-rose-700">Fix the {check.errorCount === 1 ? 'criterion' : `${check.errorCount} criteria`} marked above before screening.</span>
              : <span className="text-sm text-slate-600">The job is ready. Next, add resumes and screen them.</span>}
            <Button className="ml-auto" variant={check.errorCount ? 'secondary' : 'primary'} onClick={() => set({ tab: 'candidates' })}>Go to Candidates →</Button>
          </div>
        </>
      )}
      <ErrorText error={error} />
      <SuccessText message={extracted} />
    </Card>
  )
}

/** Total weight, kept next to the criteria: green at 100%, amber with what screening will do otherwise. */
function WeightSummary({ check, onFix }: { check: ReturnType<typeof checkCriteria>; onFix: () => void }) {
  const pct = Math.min(100, check.total)
  return (
    <div className={`rounded-lg border px-4 py-3 ${check.totalOk ? 'border-emerald-200 bg-emerald-50' : 'border-amber-200 bg-amber-50'}`} role="status" aria-live="polite">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <span className={`text-sm font-semibold tabular-nums ${check.totalOk ? 'text-emerald-800' : 'text-amber-900'}`}>
          Total weight: {fmt(check.total)}% {check.totalOk ? '✓' : `(${check.total < 100 ? `${fmt(100 - check.total)}% short` : `${fmt(check.total - 100)}% over`})`}
        </span>
        <span className="text-sm text-slate-600">
          <span className="font-medium text-indigo-700">{check.counts.must} {TYPE_LABEL.must}</span> · {check.counts.nice} {TYPE_LABEL.nice}
        </span>
        {!check.totalOk && check.total > 0 && (
          <Button variant="secondary" className="ml-auto" onClick={onFix} title="Scale the weights so they add up to 100% (also removes unnamed and repeated criteria)">Make total 100%</Button>
        )}
      </div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/80">
        <div className={`h-full rounded-full ${check.totalOk ? 'bg-emerald-500' : 'bg-amber-500'}`} style={{ width: `${pct}%` }} />
      </div>
      {check.totalNote && <p className="mt-2 text-xs text-amber-900">{check.totalNote}</p>}
      {check.noMustHave && <p className="mt-1 text-xs text-slate-600">No {TYPE_LABEL.must} criteria: candidates won't be flagged for missing essentials.</p>}
    </div>
  )
}

/** Must-have / Nice-to-have as a two-button switch, coloured so the two read differently at a glance. */
function TypeToggle({ value, onChange, label }: { value: Criterion['type']; onChange: (t: Criterion['type']) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex overflow-hidden rounded-lg border border-slate-300 text-xs font-medium">
      {(['must', 'nice'] as const).map((t) => (
        <button key={t} type="button" role="radio" aria-checked={value === t} onClick={() => onChange(t)}
          className={`px-3 py-2 ${value === t ? (t === 'must' ? 'bg-indigo-600 text-white' : 'bg-slate-600 text-white') : 'bg-white text-slate-600 hover:bg-slate-50'}`}>
          {TYPE_LABEL[t]}
        </button>
      ))}
    </div>
  )
}
