import { useEffect, useState } from 'react'
import { TYPE_LABEL } from '../criteria'
import { generateQuestions, printView } from '../actions'
import { Button, Card, ErrorText, LinkButton, PageHeader, Pill, RecBadge, StatusBadge, SuccessText, useAction } from '../components/ui'
import { isScore, questionCriterion, roundScore, SCORE_LABEL, SCORES } from '../interviewScore'
import { candidateName, candidateStatus, emptyGrade, useStore } from '../store'
import { ROUND_LABEL, ROUNDS, type Candidate, type Question, type Round, type Score } from '../types'

/** 1-5 buttons; clicking the selected score again clears it. */
export function ScoreButtons({ value, onChange }: { value: Score | null; onChange: (s: Score | null) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-1" role="radiogroup" aria-label="Score">
      {SCORES.map((n) => (
        <button key={n} role="radio" aria-checked={value === n} title={`${n} – ${SCORE_LABEL[n]}`} onClick={() => onChange(value === n ? null : n)}
          className={`h-9 w-9 rounded-lg border text-sm font-semibold ${value === n ? 'border-indigo-600 bg-indigo-600 text-white' : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-50'}`}>
          {n}
        </button>
      ))}
      <span className="ml-2 text-xs text-slate-500 sm:w-36">{value ? SCORE_LABEL[value] : 'Not rated'}</span>
    </div>
  )
}

/** What each round is for, matching what the question generator is asked to cover (backend prompts.INTERVIEW). */
const ROUND_INFO: Record<Round, { name: string; short: string; purpose: string }> = {
  R1: { name: 'Technical', short: 'Hard skills and domain knowledge',
    purpose: 'Tests the hard skills and domain knowledge the job needs, from fundamentals to advanced, with practical scenarios.' },
  R2: { name: 'Behavioural & case study', short: 'Past behaviour and realistic scenarios',
    purpose: 'Mostly behavioural questions (expect STAR answers: Situation, Task, Action, Result), plus short case studies from the day-to-day work.' },
  R3: { name: 'HR', short: 'Motivation, fit and practicalities',
    purpose: 'Covers motivation, culture and values fit, career goals, work arrangement, notice period and compensation expectations.' },
}

export function InterviewsTab() {
  const s = useStore()
  const [round, setRound] = useState<Round>('R1')
  const [count, setCount] = useState(10)
  const [cid, setCid] = useState<string>(() => s.candidates[0]?.id ?? '')
  const { run, error, busy, pending, done } = useAction()
  const questions = s.questions[round] ?? []
  const candidate = s.candidates.find((c) => c.id === cid) ?? s.candidates[0]
  const grade = candidate ? s.grades[candidate.id]?.[round] ?? emptyGrade() : emptyGrade()
  const rated = questions.filter((q) => isScore(grade.questions[q.question]?.score)).length
  const info = ROUND_INFO[round]
  const generate = () => {
    if (questions.length && !confirm(`Replace the ${questions.length} current ${round} questions? Ratings on the old questions will no longer show.`)) return
    run(() => generateQuestions(round, count), (qs) => `${qs.length} ${round} questions ready.`)
  }

  return (
    <div className="space-y-5">
      <PageHeader title="Interview rounds" subtitle="Questions and expected answers built from the JD. Score each answer 1–5; the round score is weighted by the JD criteria." />

      {/* Round navigation: each round says what it covers and whether it has questions yet. */}
      <div role="tablist" aria-label="Interview round" className="grid gap-2 sm:grid-cols-3">
        {ROUNDS.map((r) => {
          const n = s.questions[r]?.length ?? 0
          const on = round === r
          return (
            <button key={r} role="tab" aria-selected={on} onClick={() => setRound(r)}
              className={`min-w-0 rounded-xl border px-4 py-3 text-left transition ${on ? 'border-indigo-600 bg-indigo-50 ring-1 ring-indigo-600' : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'}`}>
              <div className="flex items-center gap-2">
                <span className={`rounded-md px-1.5 py-0.5 text-xs font-bold ${on ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-600'}`}>{r}</span>
                <span className={`text-sm font-semibold ${on ? 'text-indigo-900' : 'text-slate-900'}`}>{ROUND_INFO[r].name}</span>
              </div>
              <div className="mt-1 text-xs text-slate-500">{ROUND_INFO[r].short}</div>
              <div className={`mt-2 text-xs font-medium ${n ? 'text-slate-700' : 'text-slate-400'}`}>{n ? `${n} question${n > 1 ? 's' : ''}` : 'No questions yet'}</div>
            </button>
          )
        })}
      </div>

      <Card>
        <div role="tabpanel" aria-label={ROUND_LABEL[round]}>
          <h2 className="text-base font-semibold text-slate-900">{ROUND_LABEL[round]}</h2>
          <p className="mt-1 max-w-3xl text-sm text-slate-600">{info.purpose}</p>

          {!s.jdText ? (
            <div className="mt-4 rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-900">
              Questions are written from the job description. Add one in <button className="font-medium underline" onClick={() => s.setTab('job')}>Job setup</button> or the Assistant first.
            </div>
          ) : (
            <div className={`mt-4 flex flex-wrap items-end gap-x-4 gap-y-3 rounded-lg p-4 ${questions.length ? 'border border-slate-200' : 'bg-indigo-50/60'}`}>
              <label className="text-sm font-medium text-slate-700">Number of questions
                <input type="number" min={1} max={20} value={count} onChange={(e) => setCount(Math.min(20, Math.max(1, Number(e.target.value) || 1)))}
                  className="mt-1 block w-24 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm" />
              </label>
              <Button variant={questions.length ? 'secondary' : 'primary'} disabled={busy} loading={pending} onClick={generate}>
                {questions.length ? `Regenerate ${count} questions` : `Generate ${count} ${round} questions`}
              </Button>
              <p className="min-w-0 flex-1 basis-64 text-xs text-slate-500">
                Each question comes with an expected answer, what good looks like and red flags, and is linked to a JD criterion where possible. Up to 20 per round.
                {questions.length > 0 && ' Regenerating replaces the current questions for every candidate.'}
              </p>
            </div>
          )}
          {s.jdText && !questions.length && !busy && (
            <div className="mt-4 rounded-lg border border-dashed border-slate-300 px-4 py-6 text-center text-sm text-slate-500">
              <div className="font-medium text-slate-700">No {round} questions yet</div>
              <div className="mt-1">Generate them above. Then pick a candidate to score their answers question by question.</div>
            </div>
          )}
          <ErrorText error={error} />
          <SuccessText message={done} />
        </div>
      </Card>

      {questions.length > 0 && (
        !s.candidates.length ? (
          <>
            <p className="rounded-lg bg-slate-100 px-4 py-3 text-sm text-slate-600">
              To score answers, add resumes in <button className="font-medium underline" onClick={() => s.setTab('candidates')}>Candidates</button>. The questions below can be used as they are.
            </p>
            <QuestionList questions={questions} round={round} />
          </>
        ) : (
          <>
            <CandidateContext candidate={candidate!} round={round} rated={rated} total={questions.length} onSwitch={setCid} />
            <QuestionList questions={questions} round={round} candidateId={candidate!.id} />
            <RoundVerdict round={round} candidateId={candidate!.id} />
          </>
        )
      )}
    </div>
  )
}

/**
 * Who is being interviewed, in which round: stays at the top while scrolling through the questions.
 * Switching candidates is a separate control, and the bar briefly highlights and announces the
 * change so ratings aren't entered for the wrong person.
 */
function CandidateContext({ candidate, round, rated, total, onSwitch }: {
  candidate: Candidate; round: Round; rated: number; total: number; onSwitch: (id: string) => void
}) {
  const { candidates, grades } = useStore()
  const [changed, setChanged] = useState(false)
  const name = candidateName(candidate)
  const r = candidate.result
  useEffect(() => {
    if (!changed) return
    const t = setTimeout(() => setChanged(false), 2500)
    return () => clearTimeout(t)
  }, [changed])
  const details = [r?.profile.current_title, r?.profile.total_experience_years != null && `${r.profile.total_experience_years} yrs experience`].filter(Boolean) as string[]
  return (
    <div className={`sticky top-0 z-10 -mx-1 rounded-xl border bg-white/95 px-3 py-2 sm:px-4 sm:py-3 shadow-sm backdrop-blur transition-colors duration-500 ${changed ? 'border-indigo-400 ring-2 ring-indigo-200' : 'border-slate-200'}`}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1 sm:basis-64">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h2 className="min-w-0 text-base font-semibold text-slate-900 wrap-anywhere sm:text-lg">{name}</h2>
            <span className="rounded-md bg-indigo-600 px-2 py-0.5 text-xs font-semibold text-white">{ROUND_LABEL[round]}</span>
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
            {details.map((d) => <span key={d} className="hidden sm:inline">{d}</span>)}
            {r && <span className="inline-flex items-center gap-1.5"><span className="tabular-nums">{Math.round(r.match_pct)}% match</span><RecBadge rec={r.recommendation} /></span>}
            <StatusBadge status={candidateStatus(candidate, grades[candidate.id])} />
            <span className={`font-medium tabular-nums ${rated === total ? 'text-emerald-700' : 'text-slate-600'}`}>{rated}/{total} rated</span>
          </div>
        </div>
        <div className="flex w-full items-center gap-2 sm:w-auto">
          <label className="flex min-w-0 flex-1 items-center text-xs font-medium text-slate-500 sm:flex-none">
            <span className="sr-only sm:not-sr-only sm:mr-2">Switch candidate</span>
            <select value={candidate.id} onChange={(e) => { onSwitch(e.target.value); setChanged(true) }} aria-label="Switch candidate"
              className="h-8 min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2 text-sm text-slate-800 sm:h-9 sm:max-w-48">
              {candidates.map((c) => <option key={c.id} value={c.id}>{candidateName(c)}</option>)}
            </select>
          </label>
          <Button variant="secondary" className="max-sm:h-8 max-sm:px-2.5 max-sm:text-xs" onClick={() => printView({ kind: 'interview', round, candidateId: candidate.id })}>PDF scorecard</Button>
        </div>
      </div>
      <p aria-live="polite" className={`text-xs font-medium text-indigo-700 ${changed ? 'mt-2' : 'sr-only'}`}>
        {changed && `Now scoring ${name}. The ratings and notes below are ${name}'s.`}
      </p>
    </div>
  )
}

/**
 * The round's questions, numbered in the order they were generated (the numbers never change
 * while the questions stay). A strip of numbers jumps between questions; one question is open at a
 * time, with the question, the interviewer's guidance and (when a candidate is chosen) the
 * assessment as separate blocks.
 */
function QuestionList({ questions, round, candidateId }: { questions: Question[]; round: Round; candidateId?: string }) {
  const { grades } = useStore()
  const [open, setOpen] = useState<number | null>(0)
  const scoreOf = (q: Question) => {
    const v = candidateId ? grades[candidateId]?.[round]?.questions[q.question]?.score : undefined
    return isScore(v) ? v : null
  }
  const go = (i: number) => {
    setOpen(i)
    requestAnimationFrame(() => document.getElementById(`q-${round}-${i}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
  }
  return (
    <div className="space-y-3">
      <nav aria-label={`${round} questions`} className="flex flex-wrap items-center gap-1.5">
        <span className="mr-1 text-xs font-medium text-slate-500">{round} questions</span>
        {questions.map((q, i) => {
          const sc = scoreOf(q)
          return (
            <button key={i} onClick={() => go(i)} aria-current={open === i} title={`Q${i + 1}${sc ? `: rated ${sc}/5` : candidateId ? ': not rated' : ''}`}
              className={`h-7 min-w-7 rounded-md border px-1.5 text-xs font-semibold tabular-nums ${open === i ? 'border-indigo-600 bg-indigo-600 text-white'
                : sc ? 'border-emerald-300 bg-emerald-50 text-emerald-800' : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-50'}`}>
              {i + 1}
            </button>
          )
        })}
        {candidateId && <span className="ml-1 text-xs text-slate-400"><span className="mr-1 inline-block h-2 w-2 rounded-sm border border-emerald-300 bg-emerald-50 align-middle" />rated</span>}
      </nav>
      {questions.map((q, i) => (
        <QuestionItem key={i} q={q} n={i + 1} round={round} candidateId={candidateId} open={open === i}
          onToggle={() => setOpen(open === i ? null : i)}
          onPrev={i > 0 ? () => go(i - 1) : undefined} onNext={i < questions.length - 1 ? () => go(i + 1) : undefined} />
      ))}
    </div>
  )
}

function QuestionItem({ q, n, round, candidateId, open, onToggle, onPrev, onNext }: {
  q: Question; n: number; round: Round; candidateId?: string; open: boolean
  onToggle: () => void; onPrev?: () => void; onNext?: () => void
}) {
  const { grades, criteria, setQuestionGrade, setQuestionCriterion } = useStore()
  const g = candidateId ? grades[candidateId]?.[round]?.questions[q.question] : undefined
  const crit = questionCriterion(q, criteria)
  const score = isScore(g?.score) ? g.score : null
  return (
    <section id={`q-${round}-${n - 1}`} className={`scroll-mt-32 rounded-xl border bg-white shadow-sm ${open ? 'border-indigo-200' : 'border-slate-200'}`}>
      <button className="flex w-full items-start gap-3 px-5 py-4 text-left" onClick={onToggle} aria-expanded={open}>
        <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold tabular-nums ${open ? 'bg-indigo-600 text-white' : 'bg-indigo-50 text-indigo-700'}`}>{n}</span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium text-slate-900 wrap-break-word">{q.question}</span>
          <span className="mt-1.5 flex flex-wrap gap-1.5">
            <Pill>{q.category}</Pill>
            {crit ? <Pill wrap>{crit.name}</Pill> : <Pill tone="amber">Not mapped to a JD criterion</Pill>}
          </span>
        </span>
        {candidateId && (score ? <Pill tone={score <= 2 ? 'rose' : 'emerald'}>{score}/5</Pill> : <span className="shrink-0 text-xs text-slate-400">Not rated</span>)}
        <span aria-hidden className={`shrink-0 text-slate-400 transition ${open ? 'rotate-180' : ''}`}>▾</span>
      </button>
      {open && (
        <div className="space-y-4 border-t border-slate-100 px-5 pb-5 pt-4 text-sm">
          {/* Guidance for the interviewer */}
          <div className="rounded-lg bg-slate-50 p-4">
            <div className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-500">Interviewer guidance</div>
            <div className="grid gap-4 md:grid-cols-2 [&>div]:min-w-0">
              <div className="md:col-span-2"><div className="font-semibold text-slate-700">Expected answer</div><LongText text={q.expected_answer} /></div>
              <div><div className="font-semibold text-emerald-700">What good looks like</div><LongText text={q.what_good_looks_like} /></div>
              <div><div className="font-semibold text-rose-700">Red flags</div>
                {q.red_flags.length ? <ul className="list-disc pl-5 text-slate-700">{q.red_flags.map((r, k) => <li key={k} className="wrap-break-word">{r}</li>)}</ul> : <p className="text-slate-400">None listed</p>}
              </div>
            </div>
            <label className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-200 pt-3 text-slate-700">
              <span className="font-semibold">JD criterion</span>
              <select value={crit?.name ?? ''} onChange={(e) => setQuestionCriterion(round, q.question, e.target.value || null)}
                className={`min-w-0 max-w-full rounded-lg border px-2 py-1 text-sm ${crit ? 'border-slate-300 bg-white' : 'border-amber-400 bg-amber-50'}`}>
                <option value="">Not mapped (not counted in the round score)</option>
                {criteria.map((c) => <option key={c.name} value={c.name}>{c.name} ({TYPE_LABEL[c.type]}, {Math.round(c.weight)}%)</option>)}
              </select>
              <span className="text-xs text-slate-500">applies to every candidate</span>
            </label>
          </div>
          {/* The interviewer's assessment of this candidate's answer */}
          {candidateId && (
            <div className="rounded-lg border border-indigo-100 p-4">
              <div className="mb-3 text-xs font-semibold uppercase tracking-wide text-indigo-700">Your assessment</div>
              <div className="flex flex-wrap items-center gap-3">
                <ScoreButtons value={score} onChange={(s) => setQuestionGrade(candidateId, round, q.question, { score: s })} />
                <input value={g?.comment ?? ''} onChange={(e) => setQuestionGrade(candidateId, round, q.question, { comment: e.target.value })}
                  aria-label={`Notes on question ${n}`} placeholder="Notes on the answer…" className="min-w-0 flex-1 basis-60 rounded-lg border border-slate-300 px-3 py-1.5 text-sm" />
              </div>
            </div>
          )}
          <div className="flex items-center justify-between gap-2">
            <Button variant="ghost" disabled={!onPrev} onClick={onPrev}>← Previous</Button>
            <span className="hidden text-xs text-slate-400 sm:inline">Question {n}</span>
            <Button variant="ghost" disabled={!onNext} onClick={onNext}>Next question →</Button>
          </div>
        </div>
      )}
    </section>
  )
}

/** Shows long text in full on request; short text as is. */
function LongText({ text }: { text: string }) {
  const [full, setFull] = useState(false)
  const long = text.length > 320
  return (
    <div>
      <p className={`whitespace-pre-line text-slate-700 wrap-break-word ${long && !full ? 'line-clamp-4' : ''}`}>{text}</p>
      {long && <LinkButton onClick={() => setFull(!full)} aria-expanded={full} className="mt-1 text-xs">{full ? 'Show less' : 'Show full answer'}</LinkButton>}
    </div>
  )
}

/**
 * The round result. Shows how it is built from the question scores (same numbers as
 * interviewScore.roundScore, which the Excel export uses too): per JD criterion, the questions that
 * count towards it and their scores, the criterion average and weight, then the weighted score.
 */
function RoundVerdict({ round, candidateId }: { round: Round; candidateId: string }) {
  const { grades, questions, criteria, setGrade } = useStore()
  const g = grades[candidateId]?.[round] ?? emptyGrade()
  const qs = questions[round] ?? []
  const sc = roundScore(qs, g, criteria)
  const scoreOf = (q: Question) => { const v = g.questions[q.question]?.score; return isScore(v) ? v : null }
  const unrated = qs.map((q, i) => (scoreOf(q) ? null : i + 1)).filter((n): n is number => n != null)
  const state = sc.rated === 0 ? { label: 'Not started', tone: 'slate' as const }
    : sc.complete ? { label: 'Complete', tone: 'emerald' as const } : { label: 'In progress', tone: 'amber' as const }
  const pct = sc.total ? (sc.rated / sc.total) * 100 : 0
  return (
    <Card title={`${round} round result`} actions={<Pill tone={state.tone}>{state.label}</Pill>}>
      <div className="grid gap-6 md:grid-cols-[minmax(0,16rem)_minmax(0,1fr)]">
        <div className="space-y-4">
          <div>
            <div className="mb-1 text-xs font-medium uppercase tracking-wide text-slate-500">Weighted round score</div>
            {sc.weighted == null
              ? <div className="text-lg font-semibold text-slate-400">Not yet rated</div>
              : <div className="text-3xl font-semibold tabular-nums text-slate-900">{sc.weighted.toFixed(2)} <span className="text-base font-normal text-slate-500">/ 5</span></div>}
            {sc.weighted != null && !sc.complete && <div className="mt-0.5 text-xs font-medium text-amber-700">Provisional until every question is rated</div>}
          </div>
          <div>
            <div className="flex justify-between text-xs text-slate-600"><span>Questions rated</span><span className="font-medium tabular-nums">{sc.rated}/{sc.total}</span></div>
            <div className="mt-1 h-2 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuenow={sc.rated} aria-valuemin={0} aria-valuemax={sc.total} aria-label="Questions rated">
              <div className={`h-full rounded-full ${sc.complete ? 'bg-emerald-500' : 'bg-amber-400'}`} style={{ width: `${pct}%` }} />
            </div>
            {unrated.length > 0 && <div className="mt-1.5 text-xs text-amber-700">Not rated yet: {unrated.map((n) => `Q${n}`).join(', ')}</div>}
          </div>
          <div>
            <div className="mb-1 text-xs font-medium uppercase tracking-wide text-slate-500">Decision</div>
            <div className="inline-flex gap-1">
              {(['Proceed', 'Reject'] as const).map((d) => (
                <button key={d} aria-pressed={g.decision === d} onClick={() => setGrade(candidateId, round, { decision: g.decision === d ? null : d })}
                  className={`h-9 rounded-lg border px-3.5 text-sm font-medium ${g.decision === d ? (d === 'Proceed' ? 'border-emerald-600 bg-emerald-600 text-white' : 'border-rose-600 bg-rose-600 text-white') : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-50'}`}>
                  {d}
                </button>
              ))}
            </div>
            {!g.decision && <div className="mt-1 text-xs text-slate-400">No decision yet</div>}
          </div>
        </div>

        <div className="min-w-0">
          <div className="mb-2 text-xs font-medium uppercase tracking-wide text-slate-500">How the score is built</div>
          {sc.criteria.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="text-left text-xs text-slate-500">
                  <th className="pb-1.5 pr-3 font-medium">JD criterion</th><th className="pb-1.5 pr-3 font-medium">Question scores</th>
                  <th className="pb-1.5 pr-3 text-right font-medium">Average</th><th className="pb-1.5 text-right font-medium">Weight</th>
                </tr></thead>
                <tbody>
                  {sc.criteria.map((a) => (
                    <tr key={a.criterion} className="border-t border-slate-100 align-top">
                      <td className="py-1.5 pr-3 wrap-break-word">{a.criterion}</td>
                      <td className="py-1.5 pr-3">
                        <span className="flex flex-wrap gap-1">
                          {qs.map((q, i) => sc.criterionOf.get(q.question) === a.criterion && (
                            <span key={i} className={`rounded px-1.5 py-0.5 text-xs tabular-nums ${scoreOf(q) ? 'bg-slate-100 text-slate-700' : 'border border-dashed border-slate-300 text-slate-400'}`}>
                              Q{i + 1}: {scoreOf(q) ?? '–'}
                            </span>
                          ))}
                        </span>
                      </td>
                      <td className="py-1.5 pr-3 text-right font-medium tabular-nums">{a.average.toFixed(2)}</td>
                      <td className="py-1.5 text-right tabular-nums">{Math.round(a.weight)}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <p className="text-sm text-slate-400">Rate questions to see the breakdown by JD criterion.</p>}
          <p className="mt-3 text-xs text-slate-500">
            Each criterion's average of its rated questions is weighted by the criterion's JD weight. Unrated questions are left out until rated.
          </p>
          {sc.unmapped > 0 && (
            <p className="mt-1 text-xs text-amber-700">
              {sc.unmapped} question{sc.unmapped > 1 ? 's are' : ' is'} not mapped to a JD criterion and {sc.unmapped > 1 ? 'are' : 'is'} not counted. Pick a criterion on the question to include it.
            </p>
          )}
        </div>
      </div>
      <label className="mt-5 block border-t border-slate-100 pt-4">
        <span className="text-sm font-semibold text-slate-700">Round notes</span>
        <textarea value={g.comments} onChange={(e) => setGrade(candidateId, round, { comments: e.target.value })} rows={3}
          placeholder="Overall impression, follow-ups, concerns…" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
      </label>
    </Card>
  )
}
