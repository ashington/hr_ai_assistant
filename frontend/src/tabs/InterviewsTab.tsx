import { TYPE_LABEL } from '../criteria'
import { useState } from 'react'
import { generateQuestions, printView } from '../actions'
import { Button, Card, ErrorText, PageHeader, Pill, useAction } from '../components/ui'
import { isScore, questionCriterion, roundScore, SCORE_LABEL, SCORES } from '../interviewScore'
import { candidateName, candidateStatus, emptyGrade, useStore } from '../store'
import { ROUND_LABEL, ROUNDS, type Question, type Round, type Score } from '../types'

/** 1-5 buttons; clicking the selected score again clears it. */
export function ScoreButtons({ value, onChange }: { value: Score | null; onChange: (s: Score | null) => void }) {
  return (
    <div className="inline-flex items-center gap-1" role="radiogroup" aria-label="Score">
      {SCORES.map((n) => (
        <button key={n} role="radio" aria-checked={value === n} title={`${n} – ${SCORE_LABEL[n]}`} onClick={() => onChange(value === n ? null : n)}
          className={`h-8 w-8 rounded-md border text-sm font-semibold ${value === n ? 'border-indigo-600 bg-indigo-600 text-white' : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-50'}`}>
          {n}
        </button>
      ))}
      <span className="ml-2 w-36 text-xs text-slate-500">{value ? SCORE_LABEL[value] : 'Not rated'}</span>
    </div>
  )
}

export function InterviewsTab() {
  const s = useStore()
  const [round, setRound] = useState<Round>('R1')
  const [count, setCount] = useState(10)
  const [cid, setCid] = useState<string>(() => s.candidates[0]?.id ?? '')
  const { run, error, busy } = useAction()
  const questions = s.questions[round] ?? []
  const candidate = s.candidates.find((c) => c.id === cid) ?? s.candidates[0]
  const grade = candidate ? s.grades[candidate.id]?.[round] ?? emptyGrade() : emptyGrade()
  const rated = questions.filter((q) => isScore(grade.questions[q.question]?.score)).length

  return (
    <div className="space-y-5">
      <PageHeader title="Interview rounds" subtitle="Questions and expected answers built from the JD. Score each answer 1–5; the round score is weighted by the JD criteria." />
      <div className="flex flex-wrap gap-2">
        {ROUNDS.map((r) => (
          <button key={r} onClick={() => setRound(r)}
            className={`rounded-lg border px-4 py-2 text-sm font-medium ${round === r ? 'border-indigo-600 bg-indigo-600 text-white' : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'}`}>
            {ROUND_LABEL[r]} {s.questions[r] ? `(${s.questions[r]!.length})` : ''}
          </button>
        ))}
      </div>

      <Card title={`${ROUND_LABEL[round]}: questions`} actions={
        <div className="flex items-center gap-2">
          <label className="text-sm text-slate-600">How many
            <input type="number" min={1} max={20} value={count} onChange={(e) => setCount(Math.min(20, Math.max(1, Number(e.target.value) || 1)))}
              className="ml-2 w-16 rounded-lg border border-slate-300 px-2 py-1.5 text-sm" />
          </label>
          <Button disabled={busy || !s.jdText} onClick={() => {
            if (questions.length && !confirm('Replace the current questions? Ratings on old questions will no longer show.')) return
            run(() => generateQuestions(round, count))
          }}>{questions.length ? 'Regenerate' : 'Generate'}</Button>
        </div>
      }>
        {!s.jdText && <p className="text-sm text-amber-700">Add a job description first (Job setup or the Assistant).</p>}
        {s.jdText && !questions.length && <p className="text-sm text-slate-400">No questions yet. Choose how many (max 20) and click Generate.</p>}
        <ErrorText error={error} />
      </Card>

      {questions.length > 0 && (
        !s.candidates.length ? <QuestionList questions={questions} /> : (
          <>
            <Card>
              <div className="flex flex-wrap items-center gap-3">
                <label className="text-sm font-medium">Grading candidate
                  <select value={candidate?.id} onChange={(e) => setCid(e.target.value)} className="ml-2 rounded-lg border border-slate-300 px-3 py-1.5 text-sm">
                    {s.candidates.map((c) => <option key={c.id} value={c.id}>{candidateName(c)}</option>)}
                  </select>
                </label>
                {candidate && <Pill>{candidateStatus(candidate, s.grades[candidate.id])}</Pill>}
                <span className="text-sm text-slate-500">{rated}/{questions.length} questions rated</span>
                <div className="ml-auto flex gap-2">
                  <Button variant="secondary" onClick={() => printView({ kind: 'interview', round, candidateId: candidate!.id })}>PDF scorecard</Button>
                </div>
              </div>
            </Card>
            <QuestionList questions={questions} round={round} candidateId={candidate!.id} />
            <RoundVerdict round={round} candidateId={candidate!.id} />
          </>
        )
      )}
    </div>
  )
}

function QuestionList({ questions, round, candidateId }: { questions: Question[]; round?: Round; candidateId?: string }) {
  const { grades, criteria, setQuestionGrade, setQuestionCriterion } = useStore()
  const [open, setOpen] = useState<number | null>(0)
  return (
    <div className="space-y-3">
      {questions.map((q, i) => {
        const g = round && candidateId ? grades[candidateId]?.[round]?.questions[q.question] : undefined
        const crit = questionCriterion(q, criteria)
        const score = isScore(g?.score) ? g.score : null
        return (
          <section key={i} className="rounded-xl border border-slate-200 bg-white shadow-sm">
            <button className="flex w-full items-start gap-3 px-5 py-4 text-left" onClick={() => setOpen(open === i ? null : i)}>
              <span className="mt-0.5 text-sm font-semibold text-indigo-600">Q{i + 1}</span>
              <span className="flex-1 text-sm font-medium text-slate-900">{q.question}</span>
              <Pill>{q.category}</Pill>
              {crit ? <Pill>{crit.name}</Pill> : <Pill tone="amber">Not mapped to a JD criterion</Pill>}
              {score && <Pill tone={score <= 2 ? 'rose' : 'emerald'}>{score}/5</Pill>}
            </button>
            {open === i && (
              <div className="space-y-3 border-t border-slate-100 px-5 pb-5 pt-3 text-sm">
                <div><div className="font-semibold text-slate-700">Expected answer</div><p className="text-slate-700">{q.expected_answer}</p></div>
                <div><div className="font-semibold text-emerald-700">What good looks like</div><p className="text-slate-700">{q.what_good_looks_like}</p></div>
                <div><div className="font-semibold text-rose-700">Red flags</div><ul className="list-disc pl-5 text-slate-700">{q.red_flags.map((r, k) => <li key={k}>{r}</li>)}</ul></div>
                {round && (
                  <label className="flex flex-wrap items-center gap-2 text-slate-700">
                    <span className="font-semibold">JD criterion</span>
                    <select value={crit?.name ?? ''} onChange={(e) => setQuestionCriterion(round, q.question, e.target.value || null)}
                      className={`rounded-lg border px-2 py-1 text-sm ${crit ? 'border-slate-300' : 'border-amber-400 bg-amber-50'}`}>
                      <option value="">Not mapped (not counted in the round score)</option>
                      {criteria.map((c) => <option key={c.name} value={c.name}>{c.name} ({TYPE_LABEL[c.type]}, {Math.round(c.weight)}%)</option>)}
                    </select>
                    <span className="text-xs text-slate-500">applies to every candidate</span>
                  </label>
                )}
                {round && candidateId && (
                  <div className="flex flex-wrap items-center gap-3 rounded-lg bg-slate-50 p-3">
                    <ScoreButtons value={score} onChange={(s) => setQuestionGrade(candidateId, round, q.question, { score: s })} />
                    <input value={g?.comment ?? ''} onChange={(e) => setQuestionGrade(candidateId, round, q.question, { comment: e.target.value })}
                      placeholder="Your notes on the answer…" className="min-w-60 flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-sm" />
                  </div>
                )}
              </div>
            )}
          </section>
        )
      })}
    </div>
  )
}

function RoundVerdict({ round, candidateId }: { round: Round; candidateId: string }) {
  const { grades, questions, criteria, setGrade } = useStore()
  const g = grades[candidateId]?.[round] ?? emptyGrade()
  const sc = roundScore(questions[round] ?? [], g, criteria)
  return (
    <Card title={`${round} final recommendation`}>
      <div className="flex flex-wrap items-start gap-8">
        <div><div className="mb-1 text-xs font-medium uppercase text-slate-500">Weighted score</div>
          {sc.weighted == null
            ? <div className="text-lg font-semibold text-slate-400">Not yet rated</div>
            : <div className="text-2xl font-semibold tabular-nums">{sc.weighted.toFixed(2)} <span className="text-base font-normal text-slate-500">/ 5</span></div>}
          {sc.weighted != null && !sc.complete && (
            <div className="text-xs text-amber-700">Provisional: {sc.rated}/{sc.total} questions rated</div>
          )}
        </div>
        <div><div className="mb-1 text-xs font-medium uppercase text-slate-500">Decision</div>
          <div className="inline-flex gap-1">
            {(['Proceed', 'Reject'] as const).map((d) => (
              <button key={d} onClick={() => setGrade(candidateId, round, { decision: g.decision === d ? null : d })}
                className={`rounded-md border px-3 py-1 text-xs font-medium ${g.decision === d ? (d === 'Proceed' ? 'border-emerald-600 bg-emerald-600 text-white' : 'border-rose-600 bg-rose-600 text-white') : 'border-slate-300 bg-white text-slate-600'}`}>
                {d}
              </button>
            ))}
          </div></div>
      </div>
      {sc.unmapped > 0 && (
        <p className="mt-3 text-xs text-amber-700">
          {sc.unmapped} question{sc.unmapped > 1 ? 's are' : ' is'} not mapped to a JD criterion and {sc.unmapped > 1 ? 'are' : 'is'} not counted. Pick a criterion on the question to include it.
        </p>
      )}
      {sc.criteria.length > 0 && (
        <table className="mt-4 w-full max-w-xl text-sm">
          <thead><tr className="text-left text-xs uppercase text-slate-500">
            <th className="pb-1 font-medium">JD criterion</th><th className="pb-1 text-right font-medium">Weight</th>
            <th className="pb-1 text-right font-medium">Rated</th><th className="pb-1 text-right font-medium">Average</th>
          </tr></thead>
          <tbody>
            {sc.criteria.map((a) => (
              <tr key={a.criterion} className="border-t border-slate-100">
                <td className="py-1">{a.criterion}</td>
                <td className="py-1 text-right tabular-nums">{Math.round(a.weight)}%</td>
                <td className="py-1 text-right tabular-nums">{a.rated}</td>
                <td className="py-1 text-right tabular-nums">{a.average.toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <textarea value={g.comments} onChange={(e) => setGrade(candidateId, round, { comments: e.target.value })} rows={3}
        placeholder="Overall comments for this round…" className="mt-4 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
    </Card>
  )
}
