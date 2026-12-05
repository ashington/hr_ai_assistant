import { useEffect, useState } from 'react'
import { analyzeJd, downloadJdDocx, generateJd, jdInputsKey, jdIsDirty, normalizeWeights, printView, resetJob } from '../actions'
import { JdDocument } from '../components/JdDocument'
import { JobStatus } from '../components/JobStatus'
import { Button, Card, ErrorText, PageHeader, Pill, useAction } from '../components/ui'
import { useStore } from '../store'
import type { Criterion, JDForm } from '../types'

const input = 'w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500'
const SENIORITY = ['Intern', 'Junior', 'Mid-level', 'Senior', 'Lead', 'Principal', 'Manager', 'Director']
const EMPLOYMENT = ['Full-time', 'Part-time', 'Contract', 'Internship', 'Temporary']

export function JobTab() {
  return (
    <div className="space-y-5">
      <PageHeader title="Job setup" subtitle="The structured workspace for the job: enter role details, generate and edit the job description, and set the screening criteria. The Assistant, Candidates, Compare & rank and Interviews all use this job." />
      <JobStatus />
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <RoleDetails />
        <JdPreview />
      </div>
      <CriteriaEditor />
    </div>
  )
}

/** Confirms before generated or edited text would be replaced. */
function confirmReplace() {
  return !jdIsDirty(useStore.getState()) || confirm('Replace the current job description? Your edits to it will be lost.')
}

function RoleDetails() {
  const { jdInputs, jdGenerated, jdText, set } = useStore()
  const { run, error, busy } = useAction()
  const [titleError, setTitleError] = useState(false)
  const f = (k: keyof JDForm) => ({
    value: jdInputs[k],
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
      if (k === 'title') setTitleError(false)
      set({ jdInputs: { ...jdInputs, [k]: e.target.value } })
    },
  })
  const changed = !!jdGenerated && jdGenerated.key !== jdInputsKey(jdInputs)
  const generate = () => {
    if (jdInputs.title.trim().length < 2) return setTitleError(true)
    if (confirmReplace()) run(generateJd)
  }
  return (
    <Card title="Role details">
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
        <Button disabled={busy} onClick={generate} aria-busy={busy}>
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
      title={<span className="flex items-center gap-2">Preview {dirty && has && <Pill tone="amber">{jdGenerated ? 'Edited' : 'Added in the Assistant'}</Pill>}</span>}
      actions={
        <>
          <Button variant="secondary" disabled={!has} onClick={() => setEditing(!editing)} aria-pressed={editing}>{editing ? 'Done editing' : 'Edit'}</Button>
          <Button variant="secondary" disabled={!has} onClick={copy}>{copied ? 'Copied ✓' : 'Copy JD'}</Button>
          <Button variant="secondary" disabled={!has || busy} onClick={() => run(downloadJdDocx)}>DOCX</Button>
          <Button variant="secondary" disabled={!has} onClick={() => printView({ kind: 'jd' })} title="Opens the print dialog: choose “Save as PDF”">PDF</Button>
        </>
      }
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
          <div className="max-h-[70vh] overflow-auto rounded-lg border border-slate-200 bg-white px-6 py-5 sm:px-8">
            <JdDocument markdown={jdText} />
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <Button variant="secondary" disabled={busy || !s.jdInputs.title.trim()} onClick={() => confirmReplace() && run(generateJd)}
              title="Generate again from the role details. The same details give the same JD.">Regenerate</Button>
            <Button variant="danger" disabled={busy} onClick={reset}>Reset</Button>
            {jdGenerated && <span className="ml-auto text-xs text-slate-400">{jdGenerated.model} · prompt {jdGenerated.prompt_version}</span>}
          </div>
        </>
      )}
      <ErrorText error={error} />
    </Card>
  )
}

function CriteriaEditor() {
  const { criteria, jdText, set } = useStore()
  const { run, error, busy } = useAction()
  const total = criteria.reduce((s, c) => s + (Number(c.weight) || 0), 0)
  const ok = Math.abs(total - 100) < 0.5
  const update = (i: number, p: Partial<Criterion>) => set({ criteria: criteria.map((c, k) => (k === i ? { ...c, ...p } : c)), comparison: null })
  return (
    <Card
      title="Screening criteria"
      actions={
        <>
          <Button disabled={busy || jdText.trim().length < 50} onClick={() => (!criteria.length || confirm('Replace the current criteria with ones extracted from the JD?')) && run(analyzeJd)}
            title="AI suggests 5-10 criteria and weights from the job description">Extract from this JD</Button>
          <Button variant="secondary" onClick={() => set({ criteria: [...criteria, { name: '', type: 'nice', weight: 10 }] })}>+ Add</Button>
          <Button variant="secondary" disabled={!criteria.length || ok} onClick={() => set({ criteria: normalizeWeights(criteria) })}>Make total 100%</Button>
        </>
      }
    >
      {!criteria.length ? (
        <p className="text-sm text-slate-400">No criteria yet. Generate a JD, then click <b>Extract from this JD</b>, or add your own. Screening needs criteria.</p>
      ) : (
        <>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs uppercase tracking-wide text-slate-500">
                <th className="pb-2">Criterion</th><th className="pb-2 w-36">Type</th><th className="pb-2 w-28">Weight %</th><th className="w-10" />
              </tr>
            </thead>
            <tbody>
              {criteria.map((c, i) => (
                <tr key={i} className="border-t border-slate-100">
                  <td className="py-1.5 pr-2"><input className={input} value={c.name} onChange={(e) => update(i, { name: e.target.value })} /></td>
                  <td className="py-1.5 pr-2">
                    <select className={input} value={c.type} onChange={(e) => update(i, { type: e.target.value as Criterion['type'] })}>
                      <option value="must">Must-have</option><option value="nice">Nice-to-have</option>
                    </select>
                  </td>
                  <td className="py-1.5 pr-2">
                    <input type="number" min={0} className={input} value={c.weight} onChange={(e) => update(i, { weight: Number(e.target.value) })} />
                  </td>
                  <td><Button variant="danger" onClick={() => set({ criteria: criteria.filter((_, k) => k !== i) })} aria-label="Remove">✕</Button></td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className={`mt-3 text-sm font-medium ${ok ? 'text-emerald-700' : 'text-amber-700'}`}>
            Total: {total.toFixed(1)}% {ok ? '✓' : '(weights are scaled to 100% when screening)'}
          </p>
        </>
      )}
      <ErrorText error={error} />
    </Card>
  )
}
