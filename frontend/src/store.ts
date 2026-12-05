import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import type {
  Candidate, ChatMessage, CompareResponse, Criterion, GeneratedJd, JDForm, Question, Round, RoundGrade, Score,
} from './types'
import { ROUNDS } from './types'

export type Tab = 'assistant' | 'job' | 'candidates' | 'compare' | 'interviews' | 'export'

export type PrintTarget =
  | { kind: 'candidate'; id: string }
  | { kind: 'compare' }
  | { kind: 'interview'; round: Round; candidateId: string }
  | { kind: 'jd' }

export interface Busy { label: string; startedAt: number }

interface SessionState {
  tab: Tab
  jobTitle: string
  /** The current JD (Markdown): generated, then possibly edited. Everything uses this one text. */
  jdText: string
  /** Role details typed on the Job page. */
  jdInputs: JDForm
  /** Last JD the model generated; jdText differing from its markdown means the user edited it. */
  jdGenerated: GeneratedJd | null
  criteria: Criterion[]
  candidates: Candidate[]
  comparison: CompareResponse | null
  questions: Partial<Record<Round, Question[]>>
  grades: Record<string, Partial<Record<Round, RoundGrade>>>
  chat: ChatMessage[]
  /** from the server's HR_MAX_FILES (via /api/health) */
  maxCandidates: number
  /** from the server's HR_MAX_UPLOAD_MB (via /api/health) */
  maxUploadMb: number
  // transient (not persisted)
  busy: Busy | null
  print: PrintTarget | null
}

interface Actions {
  set: (p: Partial<SessionState>) => void
  setTab: (t: Tab) => void
  updateCandidate: (id: string, p: Partial<Candidate>) => void
  removeCandidate: (id: string) => void
  setGrade: (candidateId: string, round: Round, p: Partial<RoundGrade>) => void
  setQuestionGrade: (candidateId: string, round: Round, question: string, p: { score?: Score | null; comment?: string }) => void
  /** Maps a question to a JD criterion for this round (shared by all candidates). */
  setQuestionCriterion: (round: Round, question: string, criterion: string | null) => void
  addChat: (m: Omit<ChatMessage, 'id'>) => string
  updateChat: (id: string, p: Partial<ChatMessage>) => void
  clearSession: () => void
}

export const emptyJdForm = (): JDForm => ({ title: '', level: '', location: '', employment_type: 'Full-time', key_skills: '', notes: '' })

export const emptyGrade = (): RoundGrade => ({ decision: null, comments: '', questions: {} })

const initial: SessionState = {
  tab: 'assistant',
  jobTitle: '',
  jdText: '',
  jdInputs: emptyJdForm(),
  jdGenerated: null,
  criteria: [],
  candidates: [],
  comparison: null,
  questions: {},
  grades: {},
  chat: [],
  maxCandidates: 10,
  maxUploadMb: 5,
  busy: null,
  print: null,
}

export const uid = () => Math.random().toString(36).slice(2, 10)

export const useStore = create<SessionState & Actions>()(
  persist(
    (set) => ({
      ...initial,
      set: (p) => set(p),
      setTab: (tab) => set({ tab }),
      updateCandidate: (id, p) =>
        set((s) => ({ candidates: s.candidates.map((c) => (c.id === id ? { ...c, ...p } : c)) })),
      removeCandidate: (id) =>
        set((s) => {
          const grades = { ...s.grades }
          delete grades[id]
          return { candidates: s.candidates.filter((c) => c.id !== id), grades, comparison: null }
        }),
      setGrade: (cid, round, p) =>
        set((s) => {
          const prev = s.grades[cid]?.[round] ?? emptyGrade()
          return { grades: { ...s.grades, [cid]: { ...s.grades[cid], [round]: { ...prev, ...p } } } }
        }),
      setQuestionGrade: (cid, round, question, p) =>
        set((s) => {
          const prev = s.grades[cid]?.[round] ?? emptyGrade()
          const q = prev.questions[question] ?? { score: null, comment: '' }
          const next = { ...prev, questions: { ...prev.questions, [question]: { ...q, ...p } } }
          return { grades: { ...s.grades, [cid]: { ...s.grades[cid], [round]: next } } }
        }),
      setQuestionCriterion: (round, question, criterion) =>
        set((s) => ({
          questions: { ...s.questions, [round]: (s.questions[round] ?? []).map((q) => (q.question === question ? { ...q, criterion } : q)) },
        })),
      addChat: (m) => {
        const id = uid()
        set((s) => ({ chat: [...s.chat, { ...m, id }] }))
        return id
      },
      updateChat: (id, p) => set((s) => ({ chat: s.chat.map((m) => (m.id === id ? { ...m, ...p } : m)) })),
      clearSession: () => set((s) => ({ ...initial, maxCandidates: s.maxCandidates, maxUploadMb: s.maxUploadMb })),
    }),
    {
      name: 'hr-session',
      // sessionStorage: survives a refresh, cleared when the tab is closed. Nothing goes to the server.
      storage: createJSONStorage(() => sessionStorage),
      partialize: ({ busy: _b, print: _p, ...rest }) => rest,
      // v1: Strong/Hire/No hire ratings became 1-5 scores. Old ratings can't be converted
      // meaningfully, so they are cleared; notes, comments and decisions are kept.
      version: 1,
      migrate: (state, version) => {
        const s = state as SessionState
        if (version < 1) {
          for (const rounds of Object.values(s.grades ?? {})) {
            for (const g of Object.values(rounds) as (RoundGrade & { overall_rating?: unknown })[]) {
              delete g.overall_rating
              for (const [text, q] of Object.entries(g.questions)) g.questions[text] = { score: null, comment: q.comment ?? '' }
            }
          }
        }
        return s
      },
    },
  ),
)

/**
 * Screened candidates, best first. Uses the same rule as backend `scoring.rank_results`
 * (match % desc, then fewer must-have gaps, then name), so the order is the same whether
 * or not a candidate was part of a comparison. Keep the two in step.
 */
export function rankedCandidates(s: Pick<SessionState, 'candidates'>): (Candidate & { rank?: number })[] {
  const screened = s.candidates.filter((c) => c.result)
  const sorted = [...screened].sort((a, b) => {
    const ra = a.result!, rb = b.result!
    return (rb.match_pct - ra.match_pct)
      || (ra.must_have_gaps.length - rb.must_have_gaps.length)
      || ra.profile.name.toLowerCase().localeCompare(rb.profile.name.toLowerCase())
  })
  return sorted.map((c, i) => ({ ...c, rank: i + 1 }))
}

export function candidateName(c: Candidate) {
  return c.result?.profile.name || c.filename
}

export function candidateStatus(c: Candidate, grades?: Partial<Record<Round, RoundGrade>>): string {
  if (!c.result) return c.screenError ? 'Screening failed' : 'Not screened'
  for (const r of ROUNDS) {
    if (grades?.[r]?.decision === 'Reject') return `Rejected after ${r}`
  }
  if (grades?.R3?.decision === 'Proceed') return 'Offer recommended'
  if (grades?.R2?.decision === 'Proceed') return 'Proceed to R3'
  if (grades?.R1?.decision === 'Proceed') return 'Proceed to R2'
  // The verdict is shown on its own, so the process status doesn't repeat it.
  if (c.result.recommendation === 'Not a fit') return 'Screened'
  return 'Interview pending'
}
