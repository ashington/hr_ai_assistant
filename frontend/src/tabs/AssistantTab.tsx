import { useEffect, useRef, useState } from 'react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { addResumes, analyzeJd, compareCandidates, downloadExcel, errMsg, loadJdFile, resetForNewJd, screenCandidates } from '../actions'
import { Button } from '../components/ui'
import { candidateName, rankedCandidates, useStore } from '../store'

type Kind = 'jd' | 'resume'
interface Pending { file: File; kind: Kind }

/** Files named like "jd_…", "job_description…" are assumed to be the JD; the user can change it. */
const guessKind = (name: string): Kind =>
  /(^|[^a-z])(jd|job|description|vacancy|opening)([^a-z]|$)/i.test(name) ? 'jd' : 'resume'

const welcome = (max: number) => `Hi! Drop a **job description** and up to **${max} resumes** (PDF or Word) here, or paste the JD text below, then press **Send**.

I'll extract the screening criteria, screen every resume, rank the candidates and give you a report you can download as Excel.`

export function AssistantTab() {
  const s = useStore()
  const [pending, setPending] = useState<Pending[]>([])
  const [text, setText] = useState('')
  const [dragOver, setDragOver] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)
  const bottom = useRef<HTMLDivElement>(null)

  const lastText = s.chat.at(-1)?.text
  useEffect(() => { bottom.current?.scrollIntoView({ behavior: 'smooth' }) }, [s.chat.length, lastText])

  const addFiles = (list: FileList | null) => {
    if (!list) return
    const files = Array.from(list).filter((f) => /\.(pdf|docx)$/i.test(f.name))
    setPending((p) => [...p, ...files.map((file) => ({ file, kind: guessKind(file.name) }))])
  }

  const say = (t: string, actions = false) => s.addChat({ role: 'assistant', text: t, actions })

  const send = async () => {
    const jdFiles = pending.filter((p) => p.kind === 'jd').map((p) => p.file)
    const resumes = pending.filter((p) => p.kind === 'resume').map((p) => p.file)
    const pastedJd = text.trim()
    if (!jdFiles.length && !resumes.length && !pastedJd) return
    if (jdFiles.length > 1) return say('Please attach only **one** job description at a time.')

    const parts = [
      ...jdFiles.map((f) => `📄 JD: ${f.name}`),
      ...resumes.map((f) => `👤 Resume: ${f.name}`),
      ...(pastedJd ? [pastedJd.length > 300 ? pastedJd.slice(0, 300) + '…' : pastedJd] : []),
    ]
    s.addChat({ role: 'user', text: parts.join('\n\n') })
    setPending([]); setText('')

    try {
      // 1. Job description
      if (jdFiles.length || pastedJd.length >= 50) {
        if (jdFiles.length) await loadJdFile(jdFiles[0])
        else useStore.getState().set({ jdText: pastedJd })
        resetForNewJd()
        const criteria = await analyzeJd()
        const { jobTitle } = useStore.getState()
        say(`Got the job description${jobTitle ? ` for **${jobTitle}**` : ''}. Screening criteria:\n\n` +
          criteria.map((c) => `- ${c.name}: ${c.type === 'must' ? 'must-have' : 'nice-to-have'}, ${c.weight}%`).join('\n') +
          '\n\nYou can adjust these in the Job tab.')
      } else if (pastedJd) {
        say('That text is too short to be a job description. Paste the full JD, or attach it as a file.')
      }
      if (!useStore.getState().criteria.length) {
        if (resumes.length) say('I need a **job description** before I can screen resumes. Attach or paste one and send again; your resumes will be kept.')
        if (!resumes.length) return
      }

      // 2. Resumes
      if (resumes.length) {
        const results = await addResumes(resumes)
        const bad = results.filter((r) => r.error)
        const okCount = results.length - bad.length
        say(`Read **${okCount}** resume(s).` + (bad.length ? `\n\nCould not use:\n${bad.map((b) => `- ${b.filename}: ${b.error}`).join('\n')}` : ''))
      }
      if (!useStore.getState().criteria.length) return

      // 3. Screen
      const todo = useStore.getState().candidates.filter((c) => !c.result).length
      if (todo) {
        const progressId = say(`Screening ${todo} candidate(s)… 0/${todo}`)
        await screenCandidates(undefined, (done, total) => useStore.getState().updateChat(progressId, { text: `Screening candidates… ${done}/${total} done` }))
        const failed = useStore.getState().candidates.filter((c) => c.screenError)
        useStore.getState().updateChat(progressId, { text: `Screened ${todo} candidate(s).` + (failed.length ? ` ${failed.length} failed: ${failed.map((f) => f.filename).join(', ')}` : '') })
      }

      // 4. Rank + report
      const screened = useStore.getState().candidates.filter((c) => c.result)
      if (screened.length >= 2) await compareCandidates(screened.map((c) => c.id))
      const st = useStore.getState()
      const ranked = rankedCandidates(st)
      if (!ranked.length) return
      // Top two reasons each way; a "Not a fit" leads with why not.
      const why = new Map(st.comparison?.ranking.map((r) => {
        const fit = (r.fit_reasons ?? []).slice(0, 2).join('; '), unfit = (r.unfit_reasons ?? []).slice(0, 2).join('; ')
        const parts = [fit && `Fit: ${fit}`, unfit && `Not fit: ${unfit}`].filter(Boolean)
        return [r.candidate_id, (r.recommendation === 'Not a fit' ? parts.reverse() : parts).join(' · ')]
      }))
      const table = ['| # | Candidate | Match | Verdict | Why |', '|---|---|---|---|---|',
        ...ranked.map((c) => `| ${c.rank} | ${candidateName(c)} | ${Math.round(c.result!.match_pct)}% | ${c.result!.recommendation} | ${(why.get(c.id) || c.result!.summary).replace(/\|/g, '/').replace(/\n/g, ' ')} |`)].join('\n')
      say(`## Screening report\n\n${st.comparison?.summary ?? ''}\n\n${table}\n\nOpen **Candidates** for the full report on each person (with evidence), or **Interviews** for R1–R3 questions.`, true)
    } catch (e) {
      say(`⚠️ ${errMsg(e)}`)
    }
  }

  return (
    <div className="flex h-[calc(100vh-7rem)] flex-col">
      <div className="mb-3">
        <h1 className="text-2xl font-semibold text-slate-900">Assistant</h1>
        <p className="text-sm text-slate-500">Upload a JD and resumes here and get a ranked report.</p>
      </div>
      <div className="flex-1 space-y-4 overflow-y-auto rounded-xl border border-slate-200 bg-white p-5"
        onDragOver={(e) => { e.preventDefault(); setDragOver(true) }} onDragLeave={() => setDragOver(false)}
        onDrop={(e) => { e.preventDefault(); setDragOver(false); addFiles(e.dataTransfer.files) }}>
        <Bubble role="assistant" text={welcome(s.maxCandidates)} />
        {s.chat.map((m) => (
          <div key={m.id}>
            <Bubble role={m.role} text={m.text} />
            {m.actions && (
              <div className="ml-11 mt-2 flex flex-wrap gap-2">
                <Button variant="secondary" onClick={() => s.setTab('candidates')}>Candidate reports</Button>
                <Button variant="secondary" onClick={() => s.setTab('compare')}>Comparison</Button>
                <Button variant="secondary" onClick={() => s.setTab('interviews')}>Interview questions</Button>
                <Button onClick={() => downloadExcel().catch((e) => say(`⚠️ ${errMsg(e)}`))}>Download Excel</Button>
              </div>
            )}
          </div>
        ))}
        {dragOver && <div className="rounded-xl border-2 border-dashed border-indigo-400 bg-indigo-50 p-6 text-center text-sm text-indigo-700">Drop files to attach</div>}
        <div ref={bottom} />
      </div>

      <div className="mt-3 rounded-xl border border-slate-200 bg-white p-3">
        {pending.length > 0 && (
          <div className="mb-2 flex flex-wrap gap-2">
            {pending.map((p, i) => (
              <span key={i} className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 py-1 pl-2 pr-1 text-xs">
                <span className="max-w-48 truncate">{p.file.name}</span>
                <select value={p.kind} onChange={(e) => setPending(pending.map((x, k) => (k === i ? { ...x, kind: e.target.value as Kind } : x)))}
                  className={`rounded border-0 px-1 py-0.5 text-xs font-medium ${p.kind === 'jd' ? 'bg-indigo-100 text-indigo-800' : 'bg-emerald-100 text-emerald-800'}`}>
                  <option value="jd">Job description</option><option value="resume">Resume</option>
                </select>
                <button className="px-1 text-slate-400 hover:text-rose-600" onClick={() => setPending(pending.filter((_, k) => k !== i))}>✕</button>
              </span>
            ))}
          </div>
        )}
        <div className="flex items-end gap-2">
          <Button variant="secondary" onClick={() => fileInput.current?.click()} disabled={!!s.busy}>📎 Attach</Button>
          <input ref={fileInput} type="file" hidden multiple accept=".pdf,.docx" onChange={(e) => { addFiles(e.target.files); e.target.value = '' }} />
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={1} placeholder="…or paste a job description"
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send() } }}
            className="max-h-40 min-h-10 flex-1 resize-y rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500" />
          <Button onClick={send} disabled={!!s.busy || (!pending.length && !text.trim())}>Send</Button>
        </div>
        {pending.length > 0 && <p className="mt-1.5 text-xs text-slate-500">Check each file is marked correctly as a job description or a resume.</p>}
      </div>
    </div>
  )
}

function Bubble({ role, text }: { role: 'user' | 'assistant'; text: string }) {
  const mine = role === 'user'
  return (
    <div className={`flex gap-3 ${mine ? 'flex-row-reverse' : ''}`}>
      <div className={`grid h-8 w-8 shrink-0 place-items-center rounded-full text-xs font-semibold ${mine ? 'bg-slate-200 text-slate-700' : 'bg-indigo-600 text-white'}`}>{mine ? 'You' : 'AI'}</div>
      <div className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-sm ${mine ? 'whitespace-pre-wrap bg-indigo-600 text-white' : 'bg-slate-100 text-slate-800'}
        [&_h2]:mb-2 [&_h2]:text-base [&_h2]:font-semibold [&_li]:ml-5 [&_li]:list-disc [&_p]:my-1.5 [&_table]:my-2 [&_table]:w-full [&_td]:border-t [&_td]:border-slate-200 [&_td]:px-2 [&_td]:py-1 [&_td]:align-top [&_th]:px-2 [&_th]:py-1 [&_th]:text-left`}>
        {mine ? text : <Markdown remarkPlugins={[remarkGfm]}>{text}</Markdown>}
      </div>
    </div>
  )
}
