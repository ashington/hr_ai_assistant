import { useState } from 'react'
import { downloadExcel, exportRows, rowsAsTsv } from '../actions'
import { Button, Card, Empty, ErrorText, PageHeader, RecBadge, useAction } from '../components/ui'
import { candidateName, useStore } from '../store'
import { ROUNDS } from '../types'

export function ExportTab() {
  const { grades } = useStore()
  useStore((s) => s.candidates) // re-render on changes
  const rows = exportRows()
  const { run, error, busy } = useAction()
  const [copied, setCopied] = useState(false)
  if (!rows.length) return <div><PageHeader title="Export" subtitle="Download everything as Excel." /><Empty>No candidates yet.</Empty></div>
  return (
    <div className="space-y-5">
      <PageHeader title="Export" subtitle="Excel report with candidate details, scores, evidence and interview notes. Nothing is stored on the server, so download before closing the tab." />
      <Card title="Report preview" actions={
        <>
          <Button variant="secondary" onClick={async () => { await navigator.clipboard.writeText(rowsAsTsv()); setCopied(true); setTimeout(() => setCopied(false), 1500) }}>
            {copied ? 'Copied ✓' : 'Copy as table'}
          </Button>
          <Button disabled={busy} onClick={() => run(downloadExcel)}>Download Excel</Button>
        </>
      }>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="text-left text-xs uppercase tracking-wide text-slate-500">
              <th className="pb-2">Rank</th><th className="pb-2">Name</th><th className="pb-2">Match</th><th className="pb-2">Verdict</th>
              {ROUNDS.map((r) => <th key={r} className="pb-2">{r}</th>)}<th className="pb-2">Status</th>
            </tr></thead>
            <tbody>
              {rows.map(({ candidate: c, rank, status }) => (
                <tr key={c.id} className="border-t border-slate-100">
                  <td className="py-2">{rank ?? '—'}</td>
                  <td className="py-2 font-medium">{candidateName(c)}</td>
                  <td className="py-2 tabular-nums">{c.result ? `${Math.round(c.result.match_pct)}%` : '—'}</td>
                  <td className="py-2">{c.result ? <RecBadge rec={c.result.recommendation} /> : '—'}</td>
                  {ROUNDS.map((r) => <td key={r} className="py-2 text-xs">{[grades[c.id]?.[r]?.overall_rating, grades[c.id]?.[r]?.decision].filter(Boolean).join(' · ') || '—'}</td>)}
                  <td className="py-2 text-xs text-slate-600">{status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <ErrorText error={error} />
      </Card>
    </div>
  )
}
