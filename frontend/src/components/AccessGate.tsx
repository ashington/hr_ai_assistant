import { useEffect, useState, type ReactNode } from 'react'
import { api, AUTH_EVENT, getAccessCode, setAccessCode } from '../api'
import { useStore } from '../store'
import { Button, ErrorText } from './ui'

export function AccessGate({ children }: { children: ReactNode }) {
  const [state, setState] = useState<'checking' | 'locked' | 'open'>('checking')
  const [code, setCode] = useState('')
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const verify = async () => {
      try {
        const h = await api.health()
        useStore.getState().set({ maxCandidates: h.max_files, maxUploadMb: h.max_upload_mb })
        if (!h.access_code_required) return setState('open')
        if (getAccessCode()) {
          await api.checkAuth()
          return setState('open')
        }
      } catch { /* fall through to locked */ }
      setState('locked')
    }
    verify()
    const lock = () => setState('locked')
    window.addEventListener(AUTH_EVENT, lock)
    return () => window.removeEventListener(AUTH_EVENT, lock)
  }, [])

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    setAccessCode(code.trim())
    try {
      await api.checkAuth()
      setState('open')
    } catch (err) {
      setError((err as Error).message === 'Access code required.' ? 'That access code is not correct.' : (err as Error).message)
    }
  }

  if (state === 'open') return <>{children}</>
  if (state === 'checking') return <div className="grid h-screen place-items-center text-slate-500">Loading…</div>
  return (
    <div className="grid h-screen place-items-center bg-slate-100 p-4">
      <form onSubmit={submit} className="w-full max-w-sm rounded-2xl bg-white p-8 shadow">
        <div className="mb-1 text-xl font-semibold">HR AI Assistant</div>
        <p className="mb-5 text-sm text-slate-500">Enter the access code you were given.</p>
        <input
          autoFocus
          type="password"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          className="mb-4 w-full rounded-lg border border-slate-300 px-3 py-2 outline-none focus:border-indigo-500"
          placeholder="Access code"
        />
        <Button className="w-full" disabled={!code.trim()}>Continue</Button>
        <ErrorText error={error} />
      </form>
    </div>
  )
}
