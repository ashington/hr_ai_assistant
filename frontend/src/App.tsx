import { AccessGate } from './components/AccessGate'
import { PrintRoot } from './components/PrintRoot'
import { BusyBar, HealthBanner } from './components/StatusBar'
import { type Tab, useStore } from './store'
import { AssistantTab } from './tabs/AssistantTab'
import { CandidatesTab } from './tabs/CandidatesTab'
import { CompareTab } from './tabs/CompareTab'
import { ExportTab } from './tabs/ExportTab'
import { InterviewsTab } from './tabs/InterviewsTab'
import { JobTab } from './tabs/JobTab'

const TABS: { id: Tab; label: string; icon: string }[] = [
  { id: 'assistant', label: 'Assistant', icon: '💬' },
  { id: 'job', label: 'Job', icon: '📄' },
  { id: 'candidates', label: 'Candidates', icon: '👥' },
  { id: 'compare', label: 'Compare & rank', icon: '📊' },
  { id: 'interviews', label: 'Interviews', icon: '🎯' },
  { id: 'export', label: 'Export', icon: '⬇️' },
]

const VIEWS: Record<Tab, () => React.JSX.Element> = {
  assistant: AssistantTab, job: JobTab, candidates: CandidatesTab, compare: CompareTab, interviews: InterviewsTab, export: ExportTab,
}

export default function App() {
  return (
    <AccessGate>
      <Shell />
    </AccessGate>
  )
}

function Shell() {
  const { tab, setTab, clearSession, candidates, criteria, jobTitle, busy } = useStore()
  const View = VIEWS[tab]
  const counts: Partial<Record<Tab, string>> = {
    job: criteria.length ? `${criteria.length} criteria` : '',
    candidates: candidates.length ? String(candidates.length) : '',
  }
  return (
    <>
      <div id="app-root" className="flex min-h-screen">
        <aside className="sticky top-0 flex h-screen w-60 shrink-0 flex-col border-r border-slate-200 bg-white">
          <div className="px-5 py-5">
            <div className="text-lg font-semibold text-indigo-700">HR AI Assistant</div>
            <div className="truncate text-xs text-slate-500">{jobTitle || 'No job selected'}</div>
          </div>
          <nav className="flex-1 space-y-0.5 px-3">
            {TABS.map((t) => (
              <button key={t.id} onClick={() => setTab(t.id)}
                className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm font-medium ${tab === t.id ? 'bg-indigo-50 text-indigo-700' : 'text-slate-600 hover:bg-slate-50'}`}>
                <span>{t.icon}</span><span className="flex-1">{t.label}</span>
                {counts[t.id] && <span className="text-xs font-normal text-slate-400">{counts[t.id]}</span>}
              </button>
            ))}
          </nav>
          <div className="border-t border-slate-100 p-4 text-xs text-slate-500">
            <p className="mb-2">Session data stays in this browser tab only. Closing the tab clears it.</p>
            <button disabled={!!busy} className="font-medium text-rose-600 hover:underline disabled:text-slate-300"
              onClick={() => confirm('Clear everything in this session?') && clearSession()}>
              Clear session
            </button>
          </div>
        </aside>
        <main className="min-w-0 flex-1">
          <HealthBanner />
          <BusyBar />
          <div className="mx-auto max-w-6xl p-6"><View /></div>
        </main>
      </div>
      <div id="print-root" className="p-2"><PrintRoot /></div>
    </>
  )
}
