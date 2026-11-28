/** Workflows shared by the tabs and the Assistant chat. All state lives in the store. */
import { api } from './api'
import { candidateName, candidateStatus, rankedCandidates, uid, useStore } from './store'
import type { Criterion, JDForm, ParsedFile, Round } from './types'

export const MAX_CANDIDATES = 10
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

export function normalizeWeights(criteria: Criterion[]): Criterion[] {
  const total = criteria.reduce((s, c) => s + (Number(c.weight) || 0), 0)
  if (!criteria.length) return criteria
  if (total <= 0) return criteria.map((c) => ({ ...c, weight: +(100 / criteria.length).toFixed(2) }))
  return criteria.map((c) => ({ ...c, weight: +((Number(c.weight) || 0) * 100 / total).toFixed(2) }))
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

export async function generateJd(form: JDForm) {
  const out = await withBusy('Writing job description…', () => api.generateJd(form))
  get().set({ jdText: out.jd_markdown, criteria: out.criteria, jobTitle: form.title, comparison: null })
  return out
}

/** Parses resumes and adds readable ones as candidates. Returns all parse results. */
export async function addResumes(files: File[]): Promise<ParsedFile[]> {
  const room = MAX_CANDIDATES - get().candidates.length
  if (room <= 0) throw new Error(`You already have ${MAX_CANDIDATES} candidates. Remove some first.`)
  const accepted = files.slice(0, room)
  const parsed = await withBusy(`Reading ${accepted.length} resume(s)…`, () => api.parse(accepted))
  const existing = new Set(get().candidates.map((c) => c.filename))
  const added = parsed
    .filter((p) => !p.error && !existing.has(p.filename))
    .map((p) => ({ id: uid(), filename: p.filename, text: p.text }))
  get().set({ candidates: [...get().candidates, ...added] })
  const skipped: ParsedFile[] = files.slice(room).map((f) => ({
    filename: f.name, text: '', char_count: 0, error: `Limit of ${MAX_CANDIDATES} candidates reached.`,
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
  const { jdText } = get()
  if (jdText.trim().length < 50) throw new Error('Add a job description first (Job tab).')
  const out = await withBusy(`Writing ${count} ${round} questions…`, () => api.interview(jdText, round, count))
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
        (['R1', 'R2', 'R3'] as Round[])
          .filter((r) => s.grades[c.id]?.[r])
          .map((r) => {
            const g = s.grades[c.id]![r]!
            return [r, {
              overall_rating: g.overall_rating, decision: g.decision, comments: g.comments,
              questions: (s.questions[r] ?? []).map((q) => ({
                question: q.question, rating: g.questions[q.question]?.rating ?? null, comment: g.questions[q.question]?.comment ?? '',
              })),
            }]
          }),
      ),
    })),
  }
  const blob = await withBusy('Building Excel report…', () => api.exportExcel(body))
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  const safe = (s.jobTitle || 'candidates').replace(/[^\w-]+/g, '_').slice(0, 40)
  a.href = url
  a.download = `${safe}_report_${new Date().toISOString().slice(0, 10)}.xlsx`
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}

export function rowsAsTsv() {
  const s = get()
  const header = ['Rank', 'Name', 'Email', 'Match %', 'Recommendation', 'R1', 'R2', 'R3', 'Status']
  const lines = exportRows().map(({ candidate: c, rank, status }) => {
    const g = s.grades[c.id]
    const round = (r: Round) => [g?.[r]?.overall_rating, g?.[r]?.decision].filter(Boolean).join(' / ')
    return [rank ?? '', candidateName(c), c.result?.profile.email ?? '', c.result?.match_pct ?? '', c.result?.recommendation ?? '',
      round('R1'), round('R2'), round('R3'), status].join('\t')
  })
  return [header.join('\t'), ...lines].join('\n')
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
