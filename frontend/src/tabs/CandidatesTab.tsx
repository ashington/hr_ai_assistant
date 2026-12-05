import { TYPE_LABEL } from '../criteria'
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
          Set up the job first: add a job description and screening criteria in <button className="font-medium underline" onClick={() => s.setTab('job')}>Job setup</button>, or send them in the Assistant.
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
    <section className="min-w-0 rounded-xl border border-slate-200 bg-white shadow-sm">
      {/* Left: score + details (text wraps). Right: actions, which move to their own row when space runs out. */}
      <div className="flex flex-wrap items-start gap-x-4 gap-y-3 px-5 py-4">
        <div className="w-14 shrink-0 pt-0.5 text-center">
          {r ? <MatchCircle pct={r.match_pct} /> : <div className="text-xl text-slate-300">—</div>}
        </div>
        <div className="min-w-0 flex-1 basis-48">
          <div className="flex flex-wrap items-center gap-2">
            {c.rank && <Pill tone="indigo">#{c.rank}</Pill>}
            <span className="min-w-0 font-semibold text-slate-900 wrap-anywhere">{candidateName(c)}</span>
            {r && <RecBadge rec={r.recommendation} />}
          </div>
          <div className="mt-0.5 text-xs text-slate-500 wrap-break-word">
            {r ? [r.profile.current_title, r.profile.total_experience_years != null && `${r.profile.total_experience_years} yrs`, r.profile.location].filter(Boolean).join(' · ') : c.filename}
            {' · '}{candidateStatus(c, grades[c.id])}
          </div>
          {r && r.must_have_gaps.length > 0 && <MustHaveGaps gaps={r.must_have_gaps} />}
          {c.screenError && <div className="mt-1 text-xs text-rose-600 wrap-break-word">Screening failed: {c.screenError}</div>}
        </div>
        <div className="flex max-w-full flex-wrap gap-1">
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

const GAPS_SHOWN = 3

/** Missing must-haves as wrapping chips on their own row; long lists collapse behind "+N more". */
function MustHaveGaps({ gaps }: { gaps: string[] }) {
  const [all, setAll] = useState(false)
  const shown = all || gaps.length <= GAPS_SHOWN ? gaps : gaps.slice(0, GAPS_SHOWN - 1)
  const hidden = gaps.length - shown.length
  return (
    <div className="mt-2 flex min-w-0 flex-wrap items-center gap-1.5">
      <span className="text-xs font-medium text-rose-700">Missing must-have{gaps.length > 1 ? 's' : ''}:</span>
      {shown.map((g) => <Pill key={g} tone="rose" wrap>{g}</Pill>)}
      {hidden > 0 && (
        <button onClick={() => setAll(true)} title={gaps.slice(shown.length).join(', ')} aria-expanded={false}
          className="rounded-full border border-rose-200 px-2 py-0.5 text-xs font-medium text-rose-700 hover:bg-rose-50">+{hidden} more</button>
      )}
      {all && gaps.length > GAPS_SHOWN && (
        <button onClick={() => setAll(false)} aria-expanded className="text-xs font-medium text-slate-500 underline hover:text-slate-700">Show less</button>
      )}
    </div>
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
          .filter(([, v]) => v).map(([k, v]) => <div key={k} className="min-w-0 wrap-anywhere"><span className="text-slate-500">{k}:</span> {v}</div>)}
      </div>
      {p.skills.length > 0 && <div className="flex flex-wrap gap-1.5">{p.skills.map((s) => <Pill key={s} wrap>{s}</Pill>)}</div>}
      <div>
        <h3 className="mb-1 text-sm font-semibold">Summary</h3>
        <p className="text-sm text-slate-700 wrap-break-word">{r.summary}</p>
        {r.recommendation_reason
          ? <p className={`mt-1 text-xs wrap-break-word ${r.recommendation_capped ? 'text-amber-700' : 'text-slate-500'}`}>{r.recommendation_reason}</p>
          : r.recommendation_capped && <p className="mt-1 text-xs text-amber-700">Recommendation lowered from “Strong fit” because a must-have criterion is missing.</p>}
      </div>
      <div className="avoid-break">
        <h3 className="mb-2 text-sm font-semibold">Criteria scores</h3>
        {/* Grid rather than a table: three columns on wider screens, stacked on phones, long text wraps. */}
        <div className="text-sm">
          {r.criterion_scores.map((s) => (
            <div key={s.criterion} className="grid gap-x-3 gap-y-1 border-t border-slate-100 py-2 sm:grid-cols-[minmax(0,30%)_8rem_minmax(0,1fr)]">
              <div className="min-w-0">
                <div className="font-medium wrap-anywhere">{s.criterion}</div>
                <div className="text-xs text-slate-500">{TYPE_LABEL[s.type]} · {s.weight}%</div>
              </div>
              <div><ScoreBar score={s.score} /></div>
              <div className="min-w-0 text-xs italic text-slate-600 wrap-break-word">{s.evidence}</div>
            </div>
          ))}
        </div>
      </div>
      <div className="grid gap-5 sm:grid-cols-3 [&>div]:min-w-0">
        <div><h3 className="mb-1 text-sm font-semibold text-emerald-700">Strengths</h3><List items={r.strengths} /></div>
        <div><h3 className="mb-1 text-sm font-semibold text-amber-700">Gaps</h3><List items={r.gaps} /></div>
        <div><h3 className="mb-1 text-sm font-semibold text-rose-700">Red flags</h3><List items={r.red_flags} /></div>
      </div>
    </div>
  )
}
