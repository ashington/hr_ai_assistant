import { useEffect, useRef } from 'react'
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
  { id: 'job', label: 'Job setup', icon: '📄' },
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
  // On phones the tab row scrolls sideways: keep the current tab in view.
  const nav = useRef<HTMLElement>(null)
  useEffect(() => {
    nav.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [tab])
  const counts: Partial<Record<Tab, string>> = {
    job: criteria.length ? `${criteria.length} criteria` : '',
    candidates: candidates.length ? String(candidates.length) : '',
  }
  return (
    <>
      {/* Phones: sidebar becomes a top bar with a scrollable tab row, so content keeps the full width. */}
      <div id="app-root" className="flex min-h-screen flex-col md:flex-row">
        <aside className="flex shrink-0 flex-col border-b border-slate-200 bg-white md:sticky md:top-0 md:h-screen md:w-60 md:border-b-0 md:border-r">
          <div className="px-5 py-3 md:py-5">
            <div className="text-lg font-semibold text-indigo-700">HR AI Assistant</div>
            <div className="truncate text-xs text-slate-500">{jobTitle || 'No job set up yet'}</div>
          </div>
          <nav ref={nav} aria-label="Sections" className="flex gap-1 overflow-x-auto px-3 pb-2 md:block md:flex-1 md:space-y-0.5 md:pb-0">
            {TABS.map((t) => (
              <button key={t.id} onClick={() => setTab(t.id)} aria-current={tab === t.id ? 'page' : undefined}
                className={`flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg px-3 py-2 text-left text-sm font-medium md:w-full md:gap-3 ${tab === t.id ? 'bg-indigo-50 text-indigo-700' : 'text-slate-600 hover:bg-slate-50'}`}>
                <span>{t.icon}</span><span className="flex-1">{t.label}</span>
                {counts[t.id] && <span className="text-xs font-normal text-slate-400">{counts[t.id]}</span>}
              </button>
            ))}
          </nav>
          <div className="border-t border-slate-100 px-5 py-2 text-xs text-slate-500 md:p-4">
            <p className="mb-2 hidden md:block">Session data stays in this browser tab only. Closing the tab clears it.</p>
            <button disabled={!!busy} className="font-medium text-rose-600 hover:underline disabled:text-slate-300"
              onClick={() => confirm('Clear everything in this session?') && clearSession()}>
              Clear session
            </button>
          </div>
        </aside>
        <main className="min-w-0 flex-1">
          <HealthBanner />
          <BusyBar />
          {/* One page frame for every tab: same gutters, left edge and max width (wide enough for side-by-side work). */}
          <div className="w-full max-w-[1600px] px-4 pb-5 pt-6 md:px-8 md:pb-6 md:pt-8"><View /></div>
        </main>
      </div>
      <div id="print-root" className="p-2"><PrintRoot /></div>
    </>
  )
}
