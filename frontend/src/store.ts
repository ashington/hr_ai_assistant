import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import type {
  Candidate, ChatMessage, CompareResponse, Criterion, Question, Round, RoundGrade,
} from './types'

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
  jdText: string
  criteria: Criterion[]
  candidates: Candidate[]
  comparison: CompareResponse | null
  questions: Partial<Record<Round, Question[]>>
  grades: Record<string, Partial<Record<Round, RoundGrade>>>
  chat: ChatMessage[]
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
  setQuestionGrade: (candidateId: string, round: Round, question: string, p: { rating?: RoundGrade['overall_rating']; comment?: string }) => void
  addChat: (m: Omit<ChatMessage, 'id'>) => string
  updateChat: (id: string, p: Partial<ChatMessage>) => void
  clearSession: () => void
}

export const emptyGrade = (): RoundGrade => ({ overall_rating: null, decision: null, comments: '', questions: {} })

const initial: SessionState = {
  tab: 'assistant',
  jobTitle: '',
  jdText: '',
  criteria: [],
  candidates: [],
  comparison: null,
  questions: {},
  grades: {},
  chat: [],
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
          const q = prev.questions[question] ?? { rating: null, comment: '' }
          const next = { ...prev, questions: { ...prev.questions, [question]: { ...q, ...p } } }
          return { grades: { ...s.grades, [cid]: { ...s.grades[cid], [round]: next } } }
        }),
      addChat: (m) => {
        const id = uid()
        set((s) => ({ chat: [...s.chat, { ...m, id }] }))
        return id
      },
      updateChat: (id, p) => set((s) => ({ chat: s.chat.map((m) => (m.id === id ? { ...m, ...p } : m)) })),
      clearSession: () => set({ ...initial }),
    }),
    {
      name: 'hr-session',
      // sessionStorage: survives a refresh, cleared when the tab is closed. Nothing goes to the server.
      storage: createJSONStorage(() => sessionStorage),
      partialize: ({ busy: _b, print: _p, ...rest }) => rest,
    },
  ),
)

/** Screened candidates, best first: comparison order if available, else by match %. */
export function rankedCandidates(s: Pick<SessionState, 'candidates' | 'comparison'>): (Candidate & { rank?: number })[] {
  const screened = s.candidates.filter((c) => c.result)
  const rankOf = new Map(s.comparison?.ranking.map((r) => [r.candidate_id, r.rank]))
  const sorted = [...screened].sort((a, b) => {
    const ra = rankOf.get(a.id), rb = rankOf.get(b.id)
    if (ra !== undefined && rb !== undefined) return ra - rb
    return (b.result!.match_pct - a.result!.match_pct) || (a.result!.must_have_gaps.length - b.result!.must_have_gaps.length)
  })
  return sorted.map((c, i) => ({ ...c, rank: i + 1 }))
}

export function candidateName(c: Candidate) {
  return c.result?.profile.name || c.filename
}

export function candidateStatus(c: Candidate, grades?: Partial<Record<Round, RoundGrade>>): string {
  if (!c.result) return c.screenError ? 'Screening failed' : 'Not screened'
  for (const r of ['R1', 'R2', 'R3'] as Round[]) {
    if (grades?.[r]?.decision === 'Reject') return `Rejected after ${r}`
  }
  if (grades?.R3?.decision === 'Proceed') return 'Offer recommended'
  if (grades?.R2?.decision === 'Proceed') return 'Proceed to R3'
  if (grades?.R1?.decision === 'Proceed') return 'Proceed to R2'
  if (c.result.recommendation === 'Not a fit') return 'Screened: not a fit'
  return 'Screened: interview pending'
}
