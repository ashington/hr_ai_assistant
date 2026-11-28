import { useState } from 'react'
import { generateQuestions, printView } from '../actions'
import { Button, Card, ErrorText, PageHeader, Pill, useAction } from '../components/ui'
import { candidateName, candidateStatus, emptyGrade, useStore } from '../store'
import { RATINGS, ROUND_LABEL, ROUNDS, type Question, type Rating, type Round } from '../types'

const RATING_STYLE: Record<Rating, string> = {
  Strong: 'border-emerald-500 bg-emerald-500 text-white',
  Hire: 'border-sky-500 bg-sky-500 text-white',
  'No hire': 'border-rose-500 bg-rose-500 text-white',
}

export function RatingButtons({ value, onChange }: { value: Rating | null; onChange: (r: Rating | null) => void }) {
  return (
    <div className="inline-flex gap-1">
      {RATINGS.map((r) => (
        <button key={r} onClick={() => onChange(value === r ? null : r)}
          className={`rounded-md border px-2.5 py-1 text-xs font-medium ${value === r ? RATING_STYLE[r] : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-50'}`}>
          {r}
        </button>
      ))}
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
  const rated = questions.filter((q) => grade.questions[q.question]?.rating).length

  return (
    <div className="space-y-5">
      <PageHeader title="Interview rounds" subtitle="Questions and expected answers built from the JD, plus a grading checklist for each candidate." />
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
        {!s.jdText && <p className="text-sm text-amber-700">Add a job description first (Job tab).</p>}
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
  const { grades, setQuestionGrade } = useStore()
  const [open, setOpen] = useState<number | null>(0)
  return (
    <div className="space-y-3">
      {questions.map((q, i) => {
        const g = round && candidateId ? grades[candidateId]?.[round]?.questions[q.question] : undefined
        return (
          <section key={i} className="rounded-xl border border-slate-200 bg-white shadow-sm">
            <button className="flex w-full items-start gap-3 p-4 text-left" onClick={() => setOpen(open === i ? null : i)}>
              <span className="mt-0.5 text-sm font-semibold text-indigo-600">Q{i + 1}</span>
              <span className="flex-1 text-sm font-medium text-slate-900">{q.question}</span>
              <Pill>{q.category}</Pill>
              {g?.rating && <Pill tone={g.rating === 'No hire' ? 'rose' : 'emerald'}>{g.rating}</Pill>}
            </button>
            {open === i && (
              <div className="space-y-3 border-t border-slate-100 px-4 pb-4 pt-3 text-sm">
                <div><div className="font-semibold text-slate-700">Expected answer</div><p className="text-slate-700">{q.expected_answer}</p></div>
                <div><div className="font-semibold text-emerald-700">What good looks like</div><p className="text-slate-700">{q.what_good_looks_like}</p></div>
                <div><div className="font-semibold text-rose-700">Red flags</div><ul className="list-disc pl-5 text-slate-700">{q.red_flags.map((r, k) => <li key={k}>{r}</li>)}</ul></div>
                {round && candidateId && (
                  <div className="flex flex-wrap items-center gap-3 rounded-lg bg-slate-50 p-3">
                    <RatingButtons value={g?.rating ?? null} onChange={(rating) => setQuestionGrade(candidateId, round, q.question, { rating })} />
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
  const { grades, setGrade } = useStore()
  const g = grades[candidateId]?.[round] ?? emptyGrade()
  return (
    <Card title={`${round} final recommendation`}>
      <div className="flex flex-wrap items-center gap-6">
        <div><div className="mb-1 text-xs font-medium uppercase text-slate-500">Overall rating</div>
          <RatingButtons value={g.overall_rating} onChange={(overall_rating) => setGrade(candidateId, round, { overall_rating })} /></div>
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
      <textarea value={g.comments} onChange={(e) => setGrade(candidateId, round, { comments: e.target.value })} rows={3}
        placeholder="Overall comments for this round…" className="mt-4 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
    </Card>
  )
}
