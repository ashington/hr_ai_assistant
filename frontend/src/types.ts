export type CriterionType = 'must' | 'nice'
export type Recommendation = 'Strong fit' | 'Possible fit' | 'Not a fit'
export type Round = 'R1' | 'R2' | 'R3'
/** Interview question score: 1 Poor … 5 Excellent (labels in interviewScore.ts) */
export type Score = 1 | 2 | 3 | 4 | 5
export type Decision = 'Proceed' | 'Reject'

export const ROUNDS: Round[] = ['R1', 'R2', 'R3']
export const ROUND_LABEL: Record<Round, string> = {
  R1: 'R1 · Technical',
  R2: 'R2 · Behavioural & case study',
  R3: 'R3 · HR',
}

export interface Criterion { name: string; type: CriterionType; weight: number }

export interface ParsedFile { filename: string; text: string; char_count: number; error: string | null }

export interface CandidateProfile {
  name: string
  email: string | null
  phone: string | null
  location: string | null
  total_experience_years: number | null
  current_title: string | null
  skills: string[]
  education: string[]
  certifications: string[]
}

export interface CriterionScore { criterion: string; type: CriterionType; weight: number; score: number; evidence: string }

export interface ScreenResult {
  candidate_id: string
  filename: string
  profile: CandidateProfile
  criterion_scores: CriterionScore[]
  strengths: string[]
  gaps: string[]
  red_flags: string[]
  summary: string
  recommendation: Recommendation
  match_pct: number
  must_have_gaps: string[]
  recommendation_capped: boolean
  recommendation_reason?: string  // missing on results saved before labels were computed in Python
}

export interface RankedCandidate {
  /** internal key for finding the record: never display it */
  candidate_id: string
  /** display name from the candidate record (made unique if two share a name) */
  name: string
  rank: number
  match_pct: number
  recommendation: Recommendation
  /** short reasons, most important first (must-haves first); either list may be empty.
   * Missing on comparisons saved before reasons were split into fit / not fit. */
  fit_reasons?: string[]
  unfit_reasons?: string[]
  reasons_source?: 'ai' | 'screening'
}

export interface CompareResponse { ranking: RankedCandidate[]; summary: string; notice?: string | null }

export interface Question {
  question: string
  category: string
  /** JD criterion this question counts towards; null/missing = not mapped (flagged, not counted) */
  criterion?: string | null
  expected_answer: string
  what_good_looks_like: string
  red_flags: string[]
}

export interface QuestionGrade { score: Score | null; comment: string }

/** The round's weighted score isn't stored: it's always recalculated (interviewScore.roundScore). */
export interface RoundGrade {
  decision: Decision | null
  comments: string
  /** keyed by question text, so regenerating questions doesn't misalign grades (old ones still export: see actions.gradedQuestionTexts) */
  questions: Record<string, QuestionGrade>
}

export interface Candidate {
  id: string
  filename: string
  text: string
  result?: ScreenResult
  screenError?: string
}

export interface JDForm {
  title: string
  level: string
  location: string
  employment_type: string
  key_skills: string
  notes: string
}

/** Structured JD as validated by the backend (schemas.JDContent). */
export interface JDContent {
  job_title: string
  about_the_role: string
  responsibilities: string[]
  must_have: string[]
  nice_to_have: string[]
  what_we_offer: string[]
}

export interface JDGenerateResponse {
  success: boolean
  job_description: JDContent
  /** canonical JD text: preview, copy, PDF and DOCX all use it */
  jd_markdown: string
  prompt_version: string
  model: string
}

/** The last generated JD, kept so identical inputs reuse it and edits can be detected. */
export interface GeneratedJd extends Omit<JDGenerateResponse, 'success'> {
  /** the role inputs it was generated from (see actions.jdInputsKey) */
  key: string
}

export interface ChatMessage {
  id: string
  role: 'user' | 'assistant'
  text: string
  actions?: boolean
}
