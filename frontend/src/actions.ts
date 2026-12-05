/** Workflows shared by the tabs and the Assistant chat. All state lives in the store. */
import { api } from './api'
import { roundScore } from './interviewScore'
import { candidateName, candidateStatus, emptyJdForm, rankedCandidates, uid, useStore } from './store'
import { ROUNDS, type Criterion, type JDForm, type ParsedFile, type Question, type Round, type RoundGrade } from './types'

const get = () => useStore.getState()

async function withBusy<T>(label: string, fn: () => Promise<T>): Promise<T> {
  get().set({ busy: { label, startedAt: Date.now() } })
  try {
    return await fn()
  } finally {
    get().set({ busy: null })
  }
}
const setBusyLabel = (label: string) => {
  const b = get().busy
  if (b) get().set({ busy: { ...b, label } })
}

/**
 * Scale weights to 100 for the Job tab's "Make total 100%" button. Same rule as backend
 * `scoring.normalize_weights` (which re-applies it on every screen): duplicate names merged
 * (first wins), blank names dropped, equal weights if all are zero. Keep the two in step.
 */
export function normalizeWeights(criteria: Criterion[]): Criterion[] {
  const key = (n: string) => n.toLowerCase().split(/\s+/).filter(Boolean).join(' ')
  const seen = new Set<string>()
  const unique = criteria.filter((c) => {
    const k = key(c.name)
    if (!k || seen.has(k)) return false
    seen.add(k)
    return true
  })
  if (!unique.length) return unique
  const total = unique.reduce((s, c) => s + (Number(c.weight) || 0), 0)
  if (total <= 0) return unique.map((c) => ({ ...c, weight: +(100 / unique.length).toFixed(2) }))
  return unique.map((c) => ({ ...c, weight: +((Number(c.weight) || 0) * 100 / total).toFixed(2) }))
}

/**
 * A different job description makes everything derived from the old one stale:
 * screening results, the comparison, interview questions and interview grades.
 * Candidates (their resumes) are kept so they can be re-screened against the new JD.
 */
export function resetForNewJd() {
  const s = get()
  s.set({
    candidates: s.candidates.map((c) => ({ ...c, result: undefined, screenError: undefined })),
    comparison: null,
    questions: {},
    grades: {},
  })
}

export async function loadJdFile(file: File): Promise<string> {
  const [p] = await withBusy('Reading job description…', () => api.parse([file]))
  if (p.error) throw new Error(`${p.filename}: ${p.error}`)
  get().set({ jdText: p.text })
  return p.text
}

export async function analyzeJd() {
  const { jdText } = get()
  if (jdText.trim().length < 50) throw new Error('Paste or upload a job description first (at least 50 characters).')
  const { criteria } = await withBusy('Analysing job description…', () => api.analyzeJd(jdText))
  get().set({ criteria, comparison: null })
  if (!get().jobTitle) {
    const firstLine = jdText.split('\n').find((l) => l.trim())?.replace(/^#+\s*/, '').trim() ?? ''
    if (firstLine.length <= 80) get().set({ jobTitle: firstLine })
  }
  return criteria
}

/** Inputs that decide the JD: same key = same JD (the backend runs at temperature 0, fixed seed). */
export function jdInputsKey(f: JDForm) {
  const norm = (s: string) => s.trim().replace(/\s+/g, ' ')
  return JSON.stringify({
    title: norm(f.title), level: norm(f.level), location: norm(f.location), employment_type: norm(f.employment_type),
    key_skills: f.key_skills.split(',').map(norm).filter(Boolean), notes: f.notes.trim(),
  })
}

/** True when the current JD isn't exactly what was last generated (edited, or came from the Assistant). */
export function jdIsDirty(s: { jdText: string; jdGenerated: { jd_markdown: string } | null }) {
  return !!s.jdText.trim() && s.jdText !== s.jdGenerated?.jd_markdown
}

/** Where the current job description came from, in the same words everywhere. A JD with no
 * generated record can only have come from the Assistant (Job setup's editor needs a JD first). */
export function jdSource(s: { jdText: string; jdGenerated: { jd_markdown: string } | null }) {
  if (!s.jdText.trim()) return null
  if (!s.jdGenerated) return 'added in the Assistant'
  return jdIsDirty(s) ? 'generated in Job setup, then edited' : 'generated in Job setup'
}

/**
 * Generates the JD from the role details on the Job page. Identical inputs reuse the last
 * result instead of calling the model again. A JD with different text makes criteria,
 * screening results, comparison and interviews stale, so those are cleared (resumes kept).
 */
export async function generateJd() {
  const { jdInputs, jdGenerated, jdText } = get()
  if (jdInputs.title.trim().length < 2) throw new Error('Enter a job title first.')
  const key = jdInputsKey(jdInputs)
  let generated = jdGenerated
  if (jdGenerated?.key !== key) {
    const { success: _s, ...out } = await withBusy('Writing job description…', () => api.generateJd(jdInputs))
    generated = { ...out, key }
  }
  if (generated!.jd_markdown !== jdText) {
    resetForNewJd()
    get().set({ criteria: [] })
  }
  get().set({ jdGenerated: generated, jdText: generated!.jd_markdown, jobTitle: jdInputs.title.trim() })
  return generated!
}

/** Back to an empty Job page: inputs, JD, criteria and everything derived from them. Resumes stay. */
export function resetJob() {
  resetForNewJd()
  get().set({ jdInputs: emptyJdForm(), jdGenerated: null, jdText: '', jobTitle: '', criteria: [] })
}

export async function downloadJdDocx() {
  const { jdText, jobTitle } = get()
  const blob = await withBusy('Building Word document…', () => api.jdDocx(jdText, jobTitle))
  saveBlob(blob, `${(jobTitle || 'job_description').replace(/[^\w-]+/g, '_').slice(0, 60)}.docx`)
}

function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}

/** Parses resumes and adds readable ones as candidates. Returns all parse results. */
export async function addResumes(files: File[]): Promise<ParsedFile[]> {
  const max = get().maxCandidates
  const room = max - get().candidates.length
  if (room <= 0) throw new Error(`You already have ${max} candidates. Remove some first.`)
  const accepted = files.slice(0, room)
  const parsed = await withBusy(`Reading ${accepted.length} resume(s)…`, () => api.parse(accepted))
  const existing = new Set(get().candidates.map((c) => c.filename))
  const added = parsed
    .filter((p) => !p.error && !existing.has(p.filename))
    .map((p) => ({ id: uid(), filename: p.filename, text: p.text }))
  get().set({ candidates: [...get().candidates, ...added] })
  const skipped: ParsedFile[] = files.slice(room).map((f) => ({
    filename: f.name, text: '', char_count: 0, error: `Limit of ${max} candidates reached.`,
  }))
  const dupes: ParsedFile[] = parsed
    .filter((p) => !p.error && existing.has(p.filename))
    .map((p) => ({ ...p, error: 'Already uploaded.' }))
  return [...parsed.filter((p) => p.error || !existing.has(p.filename)), ...dupes, ...skipped]
}

/** Screens candidates one at a time (so results appear as they finish). */
export async function screenCandidates(ids?: string[], onProgress?: (done: number, total: number, name: string) => void) {
  const { jdText, criteria } = get()
  if (!jdText || !criteria.length) throw new Error('Set up the job description and criteria first (Job tab).')
  const targets = get().candidates.filter((c) => (ids ? ids.includes(c.id) : !c.result))
  if (!targets.length) return 0
  await withBusy(`Screening 1 of ${targets.length}…`, async () => {
    for (const [i, c] of targets.entries()) {
      setBusyLabel(`Screening ${i + 1} of ${targets.length}: ${c.filename}`)
      try {
        const result = await api.screen({
          jd_text: jdText, criteria, resume_text: c.text, candidate_id: c.id, filename: c.filename,
        })
        get().updateCandidate(c.id, { result, screenError: undefined })
      } catch (e) {
        if ((e as { status?: number }).status === 401) throw e
        get().updateCandidate(c.id, { screenError: (e as Error).message })
      }
      onProgress?.(i + 1, targets.length, c.filename)
    }
  })
  get().set({ comparison: null })
  return targets.length
}

export async function compareCandidates(ids: string[]) {
  const results = get().candidates.filter((c) => ids.includes(c.id) && c.result).map((c) => c.result!)
  if (results.length < 2) throw new Error('Select at least 2 screened candidates.')
  const comparison = await withBusy(`Comparing ${results.length} candidates…`, () => api.compare(get().jdText, results))
  get().set({ comparison })
  return comparison
}

export async function generateQuestions(round: Round, count: number) {
  const { jdText, criteria } = get()
  if (jdText.trim().length < 50) throw new Error('Add a job description first (Job tab).')
  const out = await withBusy(`Writing ${count} ${round} questions…`, () => api.interview(jdText, round, count, criteria))
  get().set({ questions: { ...get().questions, [round]: out.questions } })
  return out.questions
}

export function exportRows() {
  const s = get()
  const ranked = rankedCandidates(s)
  const rankOf = new Map(ranked.map((c) => [c.id, c.rank]))
  const ordered = [...ranked, ...s.candidates.filter((c) => !c.result)]
  return ordered.map((c) => ({ candidate: c, rank: rankOf.get(c.id), status: candidateStatus(c, s.grades[c.id]) }))
}

/**
 * Question texts to export for one round: the current questions, then any graded question
 * that is no longer in the list (the round was regenerated after grading). Grades are keyed
 * by question text, so without this they would silently drop out of the interview notes.
 */
function gradedQuestionTexts(current: Question[], grade: RoundGrade): string[] {
  const texts = current.map((q) => q.question)
  const inList = new Set(texts)
  const orphans = Object.entries(grade.questions)
    .filter(([text, q]) => !inList.has(text) && (q.score || q.comment))
    .map(([text]) => text)
  return [...texts, ...orphans]
}

export async function downloadExcel() {
  const s = get()
  const rows = exportRows()
  if (!rows.length) throw new Error('No candidates to export yet.')
  const body = {
    job_title: s.jobTitle,
    candidates: rows.map(({ candidate: c, rank, status }) => ({
      candidate_id: c.id,
      filename: c.filename,
      rank: rank ?? null,
      status,
      result: c.result ?? null,
      rounds: Object.fromEntries(
        ROUNDS
          .filter((r) => s.grades[c.id]?.[r])
          .map((r) => {
            const g = s.grades[c.id]![r]!
            const qs = s.questions[r] ?? []
            const score = roundScore(qs, g, s.criteria)  // the same numbers the Interviews tab shows
            const criterionOf = new Map(qs.map((q) => [q.question, score.criterionOf.get(q.question) ?? null]))
            return [r, {
              weighted_score: score.weighted, complete: score.complete, decision: g.decision, comments: g.comments,
              criteria: score.criteria,
              questions: gradedQuestionTexts(qs, g).map((text) => ({
                question: text, criterion: criterionOf.get(text) ?? null,
                score: g.questions[text]?.score ?? null, comment: g.questions[text]?.comment ?? '',
              })),
            }]
          }),
      ),
    })),
  }
  const blob = await withBusy('Building Excel report…', () => api.exportExcel(body))
  const safe = (s.jobTitle || 'candidates').replace(/[^\w-]+/g, '_').slice(0, 40)
  const filename = `${safe}_report_${new Date().toISOString().slice(0, 10)}.xlsx`
  saveBlob(blob, filename)
  return filename
}

export function rowsAsTsv() {
  const header = ['Rank', 'Name', 'Email', 'Match %', 'Recommendation', ...ROUNDS, 'Status']
  const lines = exportRows().map(({ candidate: c, rank, status }) => {
    const round = (r: Round) => roundSummary(c.id, r).join(' / ')
    return [rank ?? '', candidateName(c), c.result?.profile.email ?? '', c.result?.match_pct ?? '', c.result?.recommendation ?? '',
      ...ROUNDS.map(round), status].join('\t')
  })
  return [header.join('\t'), ...lines].join('\n')
}

/** "4.23/5" (or "4.23/5 provisional") and the decision, for one candidate's round; empty parts omitted. */
export function roundSummary(candidateId: string, round: Round): string[] {
  const s = get()
  const g = s.grades[candidateId]?.[round]
  if (!g) return []
  const { weighted, complete } = roundScore(s.questions[round] ?? [], g, s.criteria)
  const score = weighted == null ? '' : `${weighted.toFixed(2)}/5${complete ? '' : ' provisional'}`
  return [score, g.decision ?? ''].filter(Boolean)
}

export function printView(target: NonNullable<ReturnType<typeof get>['print']>) {
  get().set({ print: target })
  const clear = () => {
    get().set({ print: null })
    window.removeEventListener('afterprint', clear)
  }
  window.addEventListener('afterprint', clear)
  setTimeout(() => window.print(), 100)
}

export const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e))
