import { useState } from 'react'
import { addResumes, printView, screenCandidates } from '../actions'
import { Button, Card, Empty, ErrorText, FileDrop, List, MatchCircle, PageHeader, Pill, RecBadge, ScoreBar, useAction } from '../components/ui'
import { candidateName, candidateStatus, rankedCandidates, useStore } from '../store'
import type { Candidate, ParsedFile } from '../types'

export function CandidatesTab() {
  const s = useStore()
  const { run, error, busy } = useAction()
  const [rejected, setRejected] = useState<ParsedFile[]>([])
  const ready = !!s.jdText && s.criteria.length > 0
  const unscreened = s.candidates.filter((c) => !c.result).length
  const ordered = [...rankedCandidates(s), ...s.candidates.filter((c) => !c.result)]

  return (
    <div className="space-y-5">
      <PageHeader title="Candidates" subtitle={`Upload up to ${s.maxCandidates} resumes, screen them against the job, and download a report for each.`} />
      {!ready && (
        <div className="rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Set up the job first: add a JD and criteria in the <button className="font-medium underline" onClick={() => s.setTab('job')}>Job tab</button>.
        </div>
      )}
      <Card>
        <div className="grid gap-4 md:grid-cols-[1fr_auto] md:items-center">
          <FileDrop
            label={`Add resumes (${s.candidates.length}/${s.maxCandidates})`}
            disabled={busy || s.candidates.length >= s.maxCandidates}
            onFiles={(files) => run(async () => setRejected((await addResumes(files)).filter((p) => p.error)))}
          />
          <div className="flex flex-col gap-2">
            <Button disabled={busy || !ready || !unscreened} onClick={() => run(() => screenCandidates())}>
              Screen {unscreened || ''} candidate{unscreened === 1 ? '' : 's'}
            </Button>
            <p className="text-xs text-slate-500">Roughly 15–40 s per resume.</p>
          </div>
        </div>
        {rejected.length > 0 && (
          <div className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-800">
            <div className="font-medium">Some files were not added:</div>
            <ul className="list-disc pl-5">{rejected.map((r) => <li key={r.filename}><b>{r.filename}</b>: {r.error}</li>)}</ul>
          </div>
        )}
        <ErrorText error={error} />
      </Card>
      {!ordered.length ? <Empty>No candidates yet. Upload resumes above.</Empty> : ordered.map((c) => <CandidateCard key={c.id} c={c} />)}
    </div>
  )
}

function CandidateCard({ c }: { c: Candidate & { rank?: number } }) {
  const { removeCandidate, grades, busy } = useStore()
  const [open, setOpen] = useState(false)
  const { run, error } = useAction()
  const r = c.result
  return (
    <section className="rounded-xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-wrap items-center gap-4 p-4">
        {r ? <MatchCircle pct={r.match_pct} /> : <div className="w-14 text-center text-xl text-slate-300">—</div>}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            {c.rank && <Pill tone="indigo">#{c.rank}</Pill>}
            <span className="font-semibold text-slate-900">{candidateName(c)}</span>
            {r && <RecBadge rec={r.recommendation} />}
            {r?.must_have_gaps.length ? <Pill tone="rose">Missing must-have: {r.must_have_gaps.join(', ')}</Pill> : null}
          </div>
          <div className="mt-0.5 truncate text-xs text-slate-500">
            {r ? [r.profile.current_title, r.profile.total_experience_years != null && `${r.profile.total_experience_years} yrs`, r.profile.location].filter(Boolean).join(' · ') : c.filename}
            {' · '}{candidateStatus(c, grades[c.id])}
          </div>
          {c.screenError && <div className="mt-1 text-xs text-rose-600">Screening failed: {c.screenError}</div>}
        </div>
        <div className="flex gap-1">
          {r && <Button variant="secondary" onClick={() => setOpen(!open)}>{open ? 'Hide' : 'View report'}</Button>}
          {r && <Button variant="ghost" onClick={() => printView({ kind: 'candidate', id: c.id })}>PDF</Button>}
          <Button variant="ghost" disabled={!!busy} onClick={() => run(() => screenCandidates([c.id]))}>{r ? 'Re-screen' : 'Screen'}</Button>
          <Button variant="danger" disabled={!!busy} onClick={() => removeCandidate(c.id)}>Remove</Button>
        </div>
      </div>
      {error && <div className="px-4 pb-3"><ErrorText error={error} /></div>}
      {open && r && <div className="border-t border-slate-100 p-5"><CandidateReport c={c} /></div>}
    </section>
  )
}

export function CandidateReport({ c }: { c: Candidate }) {
  const r = c.result!
  const p = r.profile
  return (
    <div className="space-y-5">
      <div className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
        {[['Email', p.email], ['Phone', p.phone], ['Location', p.location], ['Experience', p.total_experience_years != null ? `${p.total_experience_years} years` : null],
          ['Current title', p.current_title], ['Education', p.education.join('; ')], ['Certifications', p.certifications.join('; ')], ['File', c.filename]]
          .filter(([, v]) => v).map(([k, v]) => <div key={k}><span className="text-slate-500">{k}:</span> {v}</div>)}
      </div>
      {p.skills.length > 0 && <div className="flex flex-wrap gap-1.5">{p.skills.map((s) => <Pill key={s}>{s}</Pill>)}</div>}
      <div>
        <h3 className="mb-1 text-sm font-semibold">Summary</h3>
        <p className="text-sm text-slate-700">{r.summary}</p>
        {r.recommendation_reason
          ? <p className={`mt-1 text-xs ${r.recommendation_capped ? 'text-amber-700' : 'text-slate-500'}`}>{r.recommendation_reason}</p>
          : r.recommendation_capped && <p className="mt-1 text-xs text-amber-700">Recommendation lowered from “Strong fit” because a must-have criterion is missing.</p>}
      </div>
      <div className="avoid-break">
        <h3 className="mb-2 text-sm font-semibold">Criteria scores</h3>
        <table className="w-full text-sm">
          <tbody>
            {r.criterion_scores.map((s) => (
              <tr key={s.criterion} className="border-t border-slate-100 align-top">
                <td className="py-2 pr-3 w-[30%]">
                  <div className="font-medium">{s.criterion}</div>
                  <div className="text-xs text-slate-500">{s.type === 'must' ? 'Must-have' : 'Nice-to-have'} · {s.weight}%</div>
                </td>
                <td className="py-2 pr-3 w-32"><ScoreBar score={s.score} /></td>
                <td className="py-2 text-xs italic text-slate-600">{s.evidence}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="grid gap-5 sm:grid-cols-3">
        <div><h3 className="mb-1 text-sm font-semibold text-emerald-700">Strengths</h3><List items={r.strengths} /></div>
        <div><h3 className="mb-1 text-sm font-semibold text-amber-700">Gaps</h3><List items={r.gaps} /></div>
        <div><h3 className="mb-1 text-sm font-semibold text-rose-700">Red flags</h3><List items={r.red_flags} /></div>
      </div>
    </div>
  )
}
