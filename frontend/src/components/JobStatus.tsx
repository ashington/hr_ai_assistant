import { jdSource } from '../actions'
import { checkCriteria } from '../criteria'
import { useStore } from '../store'

/**
 * The one job shared by Job setup, the Assistant, Candidates, Compare and Interviews, described
 * the same way on the Assistant and Job setup pages so it's clear both show the same job.
 */
export function JobStatus({ onOpen }: { onOpen?: () => void }) {
  const s = useStore()
  const source = jdSource(s)
  const n = s.criteria.length
  const bad = checkCriteria(s.criteria).errorCount
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm text-slate-600 shadow-sm">
      <span className="font-medium text-slate-500">Current job:</span>
      {source ? (
        <>
          <span className="font-semibold text-slate-900 wrap-break-word">{s.jobTitle || 'Untitled job'}</span>
          <span aria-hidden className="text-slate-300">·</span>
          <span>Job description {source}</span>
          <span aria-hidden className="text-slate-300">·</span>
          <span className={n && !bad ? '' : 'text-amber-700'}>{n ? `${n} screening criteria${bad ? `, ${bad} need${bad === 1 ? 's' : ''} fixing` : ''}` : 'No screening criteria yet'}</span>
        </>
      ) : <span>None yet</span>}
      {onOpen && source && (
        <button type="button" onClick={onOpen} className="ml-auto font-medium text-indigo-600 hover:underline">Open in Job setup →</button>
      )}
    </div>
  )
}
