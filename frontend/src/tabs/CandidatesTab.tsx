import { TYPE_LABEL } from '../criteria'
import { useState } from 'react'
import { addResumes, printView, screenCandidates } from '../actions'
import { Button, Card, Empty, ErrorText, FileDrop, LinkButton, List, PageHeader, PCT_COLOR, Pill, RecBadge, ScoreBar, StatusBadge, SuccessText, useAction } from '../components/ui'
import { candidateName, candidateStatus, rankedCandidates, useStore } from '../store'
import type { Candidate, ParsedFile } from '../types'

/** "3 candidates screened", or how many failed (their cards say why). */
function screenedMessage(n: number) {
  const failed = useStore.getState().candidates.filter((c) => c.screenError).length
  if (!n) return 'Nothing new to screen.'
  return failed ? `${n - failed} of ${n} screened. ${failed} failed; see the cards below.` : `${n} candidate${n > 1 ? 's' : ''} screened.`
}

export function CandidatesTab() {
  const s = useStore()
  const { run, error, busy, pending, done } = useAction()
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
            <Button disabled={busy || !ready || !unscreened} loading={pending} onClick={() => run(() => screenCandidates(), screenedMessage)}>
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
        <SuccessText message={done} />
      </Card>
      {!ordered.length
        ? <Empty title="No candidates yet">Add resumes above (PDF or Word). Then screen them to get a match score, verdict and report for each.</Empty>
        : ordered.map((c) => <CandidateCard key={c.id} c={c} />)}
    </div>
  )
}

/**
 * One candidate. Same layout for every card: the match % on the left as the main scanning point;
 * rank, name and verdict together; a quieter line of supporting details (role, experience,
 * location, status); missing must-haves when there are any; actions on the right with
 * View report (or Screen, before screening) as the main one.
 */
function CandidateCard({ c }: { c: Candidate & { rank?: number } }) {
  const { removeCandidate, grades, busy } = useStore()
  const [open, setOpen] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const { run, error } = useAction()
  const r = c.result
  const name = candidateName(c)
  // Supporting details, then status; the file name only when it isn't already the name shown.
  const details = (r
    ? [r.profile.current_title, r.profile.total_experience_years != null && `${r.profile.total_experience_years} yrs experience`, r.profile.location]
    : [name !== c.filename && c.filename]).filter(Boolean) as string[]
  const status = candidateStatus(c, grades[c.id])
  return (
    <section className="min-w-0 rounded-xl border border-slate-200 bg-white shadow-sm">
      {/* Score | identity + details | actions. Actions move to their own row when space runs out. */}
      <div className="flex flex-wrap items-start gap-x-5 gap-y-3 px-5 py-4">
        <div className="w-16 shrink-0 text-center">
          {r
            ? <div className={`text-3xl font-bold leading-none tabular-nums ${PCT_COLOR[r.recommendation]}`}>{Math.round(r.match_pct)}%</div>
            : <div className="text-3xl font-bold leading-none text-slate-300">—</div>}
          <div className="mt-1 text-[11px] font-medium uppercase tracking-wide text-slate-400">match</div>
        </div>

        <div className="min-w-0 flex-1 basis-40">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            {c.rank && <span className="text-sm font-semibold tabular-nums text-slate-400">#{c.rank}</span>}
            <h3 className="min-w-0 text-base font-semibold text-slate-900 wrap-anywhere">{name}</h3>
            {r && <RecBadge rec={r.recommendation} />}
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-slate-500">
            {details.map((d, i) => (
              <span key={i} className="wrap-break-word">{i > 0 && <span aria-hidden className="mr-1.5 text-slate-300">·</span>}{d}</span>
            ))}
            <span className={details.length ? 'ml-1' : ''}><StatusBadge status={status} /></span>
          </div>
          {r && r.must_have_gaps.length > 0 && <MustHaveGaps gaps={r.must_have_gaps} scores={r.criterion_scores} />}
          {c.screenError && <div className="mt-2 text-xs text-rose-600 wrap-break-word">Screening failed: {c.screenError}</div>}
        </div>

        {/* Main action first, then secondary ones; Remove sits apart behind a divider and asks first. */}
        <div className="flex max-w-full flex-wrap items-center gap-1.5">
          {r
            ? <Button onClick={() => setOpen(!open)} aria-expanded={open}>{open ? 'Hide report' : 'View report'}</Button>
            : <Button disabled={!!busy} onClick={() => run(() => screenCandidates([c.id]))}>Screen</Button>}
          {r && <Button variant="secondary" onClick={() => printView({ kind: 'candidate', id: c.id })} title="Open the report as a printable PDF">PDF</Button>}
          {r && <Button variant="secondary" disabled={!!busy} onClick={() => run(() => screenCandidates([c.id]))} title="Screen this resume again against the current job">Re-screen</Button>}
          <span aria-hidden className="mx-1 h-6 w-px bg-slate-200" />
          <Button variant="danger" disabled={!!busy || confirming} onClick={() => setConfirming(true)} aria-label={`Remove ${name}`}>Remove</Button>
        </div>
      </div>
      {confirming && (
        <div role="alertdialog" aria-label={`Remove ${name}?`} className="mx-5 mb-4 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3">
          <p className="min-w-0 flex-1 basis-64 text-sm text-rose-900">
            <span className="font-semibold">Remove {name}?</span>{' '}
            This deletes the resume{r ? ', its screening result' : ''} and any interview ratings for this candidate, and clears the comparison. It can't be undone.
          </p>
          <div className="flex gap-2">
            <Button variant="secondary" autoFocus onClick={() => setConfirming(false)}>Cancel</Button>
            <Button variant="destructive" onClick={() => removeCandidate(c.id)}>Remove candidate</Button>
          </div>
        </div>
      )}
      {error && <div className="px-5 pb-3"><ErrorText error={error} /></div>}
      {open && r && <div className="border-t border-slate-100 p-5"><CandidateReport c={c} /></div>}
    </section>
  )
}

const GAPS_SHOWN = 3

/**
 * Must-haves the screening scored 3/10 or less (the result's must_have_gaps; nothing is inferred
 * here). Each chip shows its score, so "weak evidence" isn't read as "definitely absent". Up to
 * three show as chips; more collapse to two chips and a "+N more" that opens the full list.
 */
function MustHaveGaps({ gaps, scores }: { gaps: string[]; scores: { criterion: string; score: number }[] }) {
  const [all, setAll] = useState(false)
  const shown = all || gaps.length <= GAPS_SHOWN ? gaps : gaps.slice(0, GAPS_SHOWN - 1)
  const hidden = gaps.length - shown.length
  const scoreOf = (g: string) => scores.find((s) => s.criterion.trim().toLowerCase() === g.trim().toLowerCase())?.score
  return (
    <div className="mt-2 flex min-w-0 flex-wrap items-center gap-1.5" role="group" aria-label={`Missing must-haves: ${gaps.join(', ')}`}>
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-rose-700" title="Must-have criteria scored 3/10 or less in screening">
        <span aria-hidden>⚠</span> Missing must-have{gaps.length > 1 ? `s (${gaps.length})` : ''}
      </span>
      {shown.map((g) => {
        const sc = scoreOf(g)
        return (
          <Pill key={g} tone="rose" wrap>
            {g}{sc != null && <span className="ml-1 font-normal tabular-nums text-rose-600">· {sc}/10</span>}
          </Pill>
        )
      })}
      {hidden > 0 && (
        <button type="button" onClick={() => setAll(true)} title={gaps.slice(shown.length).join(', ')} aria-expanded={false}
          className="rounded-full border border-rose-200 px-2 py-0.5 text-xs font-medium text-rose-700 hover:bg-rose-50">+{hidden} more</button>
      )}
      {all && gaps.length > GAPS_SHOWN && (
        <LinkButton onClick={() => setAll(false)} aria-expanded className="text-xs">Show fewer</LinkButton>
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
      <div>
        <h3 className="mb-2 text-sm font-semibold break-after-avoid">Criteria scores</h3>
        {/* Grid rather than a table: three columns on wider screens, stacked on phones, long text wraps. */}
        <div className="text-sm">
          {r.criterion_scores.map((s) => (
            <div key={s.criterion} className="avoid-break grid gap-x-3 gap-y-1 border-t border-slate-100 py-2 sm:grid-cols-[minmax(0,30%)_8rem_minmax(0,1fr)] print:grid-cols-[30%_7rem_1fr]">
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
      <div className="avoid-break grid gap-5 sm:grid-cols-3 print:grid-cols-3 [&>div]:min-w-0">
        <div><h3 className="mb-1 text-sm font-semibold text-emerald-700">Strengths</h3><List items={r.strengths} /></div>
        <div><h3 className="mb-1 text-sm font-semibold text-amber-700">Gaps</h3><List items={r.gaps} /></div>
        <div><h3 className="mb-1 text-sm font-semibold text-rose-700">Red flags</h3><List items={r.red_flags} /></div>
      </div>
    </div>
  )
}
