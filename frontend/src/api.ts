import type {
  CompareResponse, Criterion, JDForm, JDGenerateResponse, ParsedFile, Question, Round, ScreenResult,
} from './types'

const CODE_KEY = 'hr-access-code'
export const getAccessCode = () => sessionStorage.getItem(CODE_KEY) ?? ''
export const setAccessCode = (c: string) => sessionStorage.setItem(CODE_KEY, c)
export const AUTH_EVENT = 'hr-auth-required'

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

async function request<T>(path: string, init: RequestInit = {}, raw = false): Promise<T> {
  const headers = new Headers(init.headers)
  headers.set('X-Access-Code', getAccessCode())
  if (init.body && !(init.body instanceof FormData)) headers.set('Content-Type', 'application/json')
  let res: Response
  try {
    res = await fetch(path, { ...init, headers })
  } catch {
    throw new ApiError(0, 'Cannot reach the server. Check that the host computer is on and the app is running, then try again.')
  }
  if (res.status === 401) {
    window.dispatchEvent(new Event(AUTH_EVENT))
    throw new ApiError(401, 'Access code required.')
  }
  if (!res.ok) {
    // The server's own messages are written for users; anything else (validation details,
    // stack traces, proxy pages) is replaced with a plain message about what to do.
    let msg = res.status === 413 ? 'That upload is too large. Try a smaller file or fewer files at once.'
      : res.status === 422 ? "Some of the information sent wasn't valid. Check the inputs and try again."
      : res.status >= 500 ? 'The server ran into a problem. Try again in a moment.'
      : "That didn't work. Try again."
    try {
      const j = await res.json()
      if (typeof j.detail === 'string' && res.status !== 422) msg = j.detail
    } catch { /* not JSON */ }
    throw new ApiError(res.status, msg)
  }
  return (raw ? res.blob() : res.json()) as Promise<T>
}

const post = <T>(path: string, body: unknown) => request<T>(path, { method: 'POST', body: JSON.stringify(body) })

export interface Health {
  ok: boolean
  model: string
  access_code_required: boolean
  max_files: number
  max_upload_mb: number
  ollama_up: boolean
  model_available: boolean
}

export const api = {
  health: () => request<Health>('/api/health'),
  checkAuth: () => request<{ ok: boolean }>('/api/auth/check', { method: 'POST' }),
  parse: (files: File[]) => {
    const fd = new FormData()
    files.forEach((f) => fd.append('files', f))
    return request<ParsedFile[]>('/api/parse', { method: 'POST', body: fd })
  },
  generateJd: (f: JDForm) =>
    post<JDGenerateResponse>('/api/jd/generate', {
      ...f,
      key_skills: f.key_skills.split(',').map((s) => s.trim()).filter(Boolean),
    }),
  jdDocx: (markdown: string, title: string) =>
    request<Blob>('/api/jd/docx', { method: 'POST', body: JSON.stringify({ markdown, title }) }, true),
  analyzeJd: (jd_text: string) => post<{ criteria: Criterion[] }>('/api/jd/analyze', { jd_text }),
  screen: (body: { jd_text: string; criteria: Criterion[]; resume_text: string; candidate_id: string; filename: string }) =>
    post<ScreenResult>('/api/screen', body),
  compare: (jd_text: string, results: ScreenResult[]) => post<CompareResponse>('/api/compare', { jd_text, results }),
  interview: (jd_text: string, round: Round, count: number, criteria: Criterion[]) =>
    post<{ round: Round; questions: Question[] }>('/api/interview', { jd_text, round, count, criteria }),
  exportExcel: (body: unknown) =>
    request<Blob>('/api/export/excel', { method: 'POST', body: JSON.stringify(body) }, true),
}
