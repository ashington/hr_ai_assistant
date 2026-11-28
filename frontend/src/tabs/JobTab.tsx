import { useState } from 'react'
import Markdown from 'react-markdown'
import { analyzeJd, generateJd, loadJdFile, normalizeWeights, printView } from '../actions'
import { Button, Card, ErrorText, FileDrop, PageHeader, useAction } from '../components/ui'
import { useStore } from '../store'
import type { Criterion, JDForm } from '../types'

const input = 'w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500'

export function JobTab() {
  const [mode, setMode] = useState<'paste' | 'generate'>('paste')
  return (
    <div className="space-y-5">
      <PageHeader title="Job description" subtitle="Write a JD with AI or bring your own, then review the screening criteria and weights." />
      <div className="inline-flex rounded-lg border border-slate-200 bg-white p-1">
        {(['paste', 'generate'] as const).map((m) => (
          <button
            key={m}
            onClick={() => setMode(m)}
            className={`rounded-md px-4 py-1.5 text-sm font-medium ${mode === m ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:bg-slate-100'}`}
          >
            {m === 'paste' ? 'Paste / upload a JD' : 'Generate a JD with AI'}
          </button>
        ))}
      </div>
      {mode === 'paste' ? <PasteJD /> : <GenerateJD />}
      <CriteriaEditor />
    </div>
  )
}

function PasteJD() {
  const { jdText, set } = useStore()
  const { run, error, busy } = useAction()
  return (
    <Card title="Your job description">
      <div className="grid gap-4 lg:grid-cols-[1fr_260px]">
        <textarea
          value={jdText}
          onChange={(e) => set({ jdText: e.target.value })}
          rows={14}
          placeholder="Paste the job description here. If it states weights (e.g. 'Leadership - 30%'), they will be used."
          className={`${input} font-mono text-xs leading-relaxed`}
        />
        <div className="space-y-3">
          <FileDrop multiple={false} label="Upload JD file" disabled={busy} onFiles={(f) => run(() => loadJdFile(f[0]))} />
          <Button className="w-full" disabled={busy || jdText.trim().length < 50} onClick={() => run(analyzeJd)}>
            Extract criteria & weights
          </Button>
          <p className="text-xs text-slate-500">AI suggests weights unless your JD states them. You can edit them below.</p>
        </div>
      </div>
      <ErrorText error={error} />
    </Card>
  )
}

function GenerateJD() {
  const { jdText, jobTitle } = useStore()
  const [form, setForm] = useState<JDForm>({ title: jobTitle, level: '', location: '', employment_type: 'Full-time', key_skills: '', notes: '' })
  const { run, error, busy } = useAction()
  const f = (k: keyof JDForm) => ({ value: form[k], onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm({ ...form, [k]: e.target.value }) })
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Card title="Role details">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="sm:col-span-2 text-sm">Job title *<input className={input} {...f('title')} placeholder="e.g. Senior Data Analyst" /></label>
          <label className="text-sm">Seniority<input className={input} {...f('level')} placeholder="e.g. Senior, 5-8 yrs" /></label>
          <label className="text-sm">Location<input className={input} {...f('location')} placeholder="e.g. Bangalore / hybrid" /></label>
          <label className="text-sm">Employment type<input className={input} {...f('employment_type')} /></label>
          <label className="text-sm">Key skills (comma separated)<input className={input} {...f('key_skills')} placeholder="SQL, Power BI, stakeholder mgmt" /></label>
          <label className="sm:col-span-2 text-sm">Anything else?<textarea className={input} rows={4} {...f('notes')} placeholder="Team, product, must-haves, benefits…" /></label>
        </div>
        <Button className="mt-4" disabled={busy || form.title.trim().length < 2} onClick={() => run(() => generateJd(form))}>
          Generate job description
        </Button>
        <ErrorText error={error} />
      </Card>
      <Card
        title="Preview"
        actions={jdText && (
          <>
            <Button variant="secondary" onClick={() => navigator.clipboard.writeText(jdText)}>Copy</Button>
            <Button variant="secondary" onClick={() => printView({ kind: 'jd' })}>PDF</Button>
          </>
        )}
      >
        {jdText ? (
          <div className="prose-sm max-h-[480px] overflow-auto text-sm [&_h2]:mt-4 [&_h2]:font-semibold [&_li]:ml-5 [&_li]:list-disc">
            <Markdown>{jdText}</Markdown>
          </div>
        ) : (
          <p className="text-sm text-slate-400">The generated JD will appear here. You can edit it in “Paste / upload a JD”.</p>
        )}
      </Card>
    </div>
  )
}

function CriteriaEditor() {
  const { criteria, set } = useStore()
  const total = criteria.reduce((s, c) => s + (Number(c.weight) || 0), 0)
  const ok = Math.abs(total - 100) < 0.5
  const update = (i: number, p: Partial<Criterion>) => set({ criteria: criteria.map((c, k) => (k === i ? { ...c, ...p } : c)), comparison: null })
  return (
    <Card
      title="Screening criteria"
      actions={
        <>
          <Button variant="secondary" onClick={() => set({ criteria: [...criteria, { name: '', type: 'nice', weight: 10 }] })}>+ Add</Button>
          <Button variant="secondary" disabled={!criteria.length || ok} onClick={() => set({ criteria: normalizeWeights(criteria) })}>Make total 100%</Button>
        </>
      }
    >
      {!criteria.length ? (
        <p className="text-sm text-slate-400">No criteria yet. Extract them from a JD above, or add your own.</p>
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
    </Card>
  )
}
