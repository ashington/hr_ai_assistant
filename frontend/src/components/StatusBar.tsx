import { useEffect, useState } from 'react'
import { api, type Health } from '../api'
import { useStore } from '../store'

export function useHealth() {
  const [health, setHealth] = useState<Health | null>(null)
  const [down, setDown] = useState(false)
  useEffect(() => {
    let alive = true
    const check = () =>
      api.health().then((h) => { if (alive) { setHealth(h); setDown(false) } }).catch(() => alive && setDown(true))
    check()
    const t = setInterval(check, 30_000)
    return () => { alive = false; clearInterval(t) }
  }, [])
  return { health, down }
}

export function HealthBanner() {
  const { health, down } = useHealth()
  let msg: string | null = null
  if (down) msg = 'Cannot reach the server. The host computer may be off or offline.'
  else if (health && !health.ollama_up) msg = 'The AI engine (Ollama) is not running on the host computer. AI features will fail until it is started.'
  else if (health && !health.model_available) msg = `The AI model "${health.model}" is not installed. Run: ollama pull ${health.model}`
  if (!msg) return null
  return <div className="bg-amber-100 px-4 py-2 text-center text-sm text-amber-900">{msg}</div>
}

export function BusyBar() {
  const busy = useStore((s) => s.busy)
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!busy) return
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [busy])
  if (!busy) return null
  const secs = Math.max(0, Math.round((now - busy.startedAt) / 1000))
  return (
    <div className="sticky top-0 z-20 flex items-center gap-3 border-b border-indigo-200 bg-indigo-50 px-6 py-2 text-sm text-indigo-900">
      <span className="h-3 w-3 animate-spin rounded-full border-2 border-indigo-600 border-t-transparent" />
      <span className="truncate">{busy.label}</span>
      <span className="ml-auto tabular-nums text-indigo-700">{secs}s</span>
    </div>
  )
}
