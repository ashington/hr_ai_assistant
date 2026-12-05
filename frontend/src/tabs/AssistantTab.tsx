import { TYPE_LABEL } from '../criteria'
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import Markdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { addResumes, analyzeJd, compareCandidates, downloadExcel, errMsg, loadJdFile, resetForNewJd, screenCandidates } from '../actions'
import { JobStatus } from '../components/JobStatus'
import { Button, PageHeader } from '../components/ui'
import { candidateName, rankedCandidates, useStore } from '../store'

type Kind = 'jd' | 'resume'
interface Pending { file: File; kind: Kind }

/** Files named like "jd_…", "job_description…" are assumed to be the JD; the user can change it. */
const guessKind = (name: string): Kind =>
  /(^|[^a-z])(jd|job|description|vacancy|opening)([^a-z]|$)/i.test(name) ? 'jd' : 'resume'


export function AssistantTab() {
  const s = useStore()
  const [pending, setPending] = useState<Pending[]>([])
  const [text, setText] = useState('')
  const [dragOver, setDragOver] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)
  const bottom = useRef<HTMLDivElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const height = useFitHeight(panel)

  // The prompt box grows with its text, up to about 8 lines, then scrolls.
  useLayoutEffect(() => {
    const el = input.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`
  }, [text])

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
        // This JD is now the job everywhere: the previous job's title and generated JD record no longer
        // describe it (the title is read from the new JD below). Role details in Job setup are kept.
        useStore.getState().set({ jobTitle: '', jdGenerated: null })
        resetForNewJd()
        const criteria = await analyzeJd()
        const { jobTitle } = useStore.getState()
        say(`Got the job description${jobTitle ? ` for **${jobTitle}**` : ''}. Screening criteria:\n\n` +
          criteria.map((c) => `- ${c.name}: ${TYPE_LABEL[c.type]}, ${c.weight}%`).join('\n') +
          '\n\nReview or edit the job description and criteria in **Job setup**.')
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
    <div>
      <PageHeader title="Assistant" subtitle="The conversational workspace: send a job description and resumes, and I'll set up the job, screen, rank and report in one go. The job is shared with Job setup." />
      <div className="mb-3"><JobStatus onOpen={() => s.setTab('job')} /></div>
      {/* One panel fills the rest of the screen: history scrolls, the composer stays at the bottom. */}
      <div ref={panel} style={{ height }} className="relative flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm"
        onDragOver={(e) => { e.preventDefault(); setDragOver(true) }} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragOver(false) }}
        onDrop={(e) => { e.preventDefault(); setDragOver(false); addFiles(e.dataTransfer.files) }}>
        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className={`${COLUMN} space-y-5 py-6`}>
            {/* Until the first message, a short intro and where to start; after that, only the conversation. */}
            {!s.chat.length && (
              <Welcome hasJob={s.criteria.length > 0} busy={!!s.busy}
                onAttach={() => fileInput.current?.click()} onWriteJd={() => s.setTab('job')} />
            )}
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
            <div ref={bottom} />
          </div>
        </div>
        {dragOver && (
          <div className="pointer-events-none absolute inset-2 grid place-items-center rounded-xl border-2 border-dashed border-indigo-400 bg-indigo-50/90 text-sm font-medium text-indigo-700">
            Drop files to attach
          </div>
        )}

        <div className="shrink-0 border-t border-slate-200 bg-slate-50/60 py-3">
          <div className={COLUMN}>
            <div className="rounded-xl border border-slate-300 bg-white focus-within:border-indigo-500 focus-within:ring-1 focus-within:ring-indigo-500">
              {pending.length > 0 && (
                <div className="flex max-h-28 flex-wrap gap-2 overflow-y-auto border-b border-slate-100 p-2">
                  {pending.map((p, i) => (
                    <span key={i} className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 py-1 pl-2 pr-1 text-xs">
                      <span className="max-w-56 truncate" title={p.file.name}>{p.file.name}</span>
                      <select value={p.kind} onChange={(e) => setPending(pending.map((x, k) => (k === i ? { ...x, kind: e.target.value as Kind } : x)))}
                        className={`rounded border-0 px-1 py-0.5 text-xs font-medium ${p.kind === 'jd' ? 'bg-indigo-100 text-indigo-800' : 'bg-emerald-100 text-emerald-800'}`}>
                        <option value="jd">Job description</option><option value="resume">Resume</option>
                      </select>
                      <button className="px-1 text-slate-400 hover:text-rose-600" aria-label={`Remove ${p.file.name}`} onClick={() => setPending(pending.filter((_, k) => k !== i))}>✕</button>
                    </span>
                  ))}
                </div>
              )}
              <textarea ref={input} value={text} onChange={(e) => setText(e.target.value)} rows={2} aria-label="Message"
                placeholder={s.criteria.length ? 'Attach resumes to screen, or paste a new job description' : 'Paste a job description, or attach a JD and resumes'}
                onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send() } }}
                className="block w-full resize-none rounded-xl bg-transparent px-3 py-2.5 text-sm outline-none" />
              <div className="flex items-center gap-2 px-2 pb-2">
                <Button variant="ghost" onClick={() => fileInput.current?.click()} disabled={!!s.busy}>📎 Attach files</Button>
                <input ref={fileInput} type="file" hidden multiple accept=".pdf,.docx" onChange={(e) => { addFiles(e.target.files); e.target.value = '' }} />
                <span className="ml-auto hidden text-xs text-slate-400 sm:inline">Enter to send · Shift+Enter for a new line</span>
                <Button onClick={send} disabled={!!s.busy || (!pending.length && !text.trim())}>Send</Button>
              </div>
            </div>
            <p className="mt-1.5 text-xs text-slate-500">
              {pending.length > 0
                ? 'Check each file is marked correctly as a job description or a resume.'
                : `PDF or Word (.docx) with selectable text (scanned PDFs can't be read) · 1 job description and up to ${s.maxCandidates} resumes · ${s.maxUploadMb} MB per file`}
            </p>
          </div>
        </div>
      </div>
    </div>
  )
}

/** First-run intro: what the Assistant does and one clear place to start. Gone after the first message. */
function Welcome({ hasJob, busy, onAttach, onWriteJd }: { hasJob: boolean; busy: boolean; onAttach: () => void; onWriteJd: () => void }) {
  const steps = [
    ['📄', 'Screening criteria', 'Turns the job description into weighted must-have and nice-to-have criteria'],
    ['👥', 'Screening', 'Scores every resume against them, with an evidence quote for each score'],
    ['📊', 'Ranking', 'Ranks candidates with reasons why each fits or not'],
    ['🎯', 'Next steps', 'Interview questions per round and an Excel report'],
  ]
  return (
    <div className="mx-auto max-w-3xl py-4 text-center">
      <h2 className="text-lg font-semibold text-slate-900">Screen candidates for a role in one step</h2>
      <p className="mt-1 text-sm text-slate-600">Send a job description and resumes. I'll handle the steps below and report back here.</p>
      <div className="mt-4 rounded-lg bg-indigo-50 p-4">
        <div className="text-xs font-semibold uppercase tracking-wide text-indigo-700">Start here</div>
        {hasJob ? (
          <>
            <p className="mt-1 text-sm text-indigo-950">The current job is ready. Attach resumes to screen them against it.</p>
            <div className="mt-3"><Button onClick={onAttach} disabled={busy}>📎 Attach resumes</Button></div>
            <p className="mt-3 text-xs text-indigo-900">Hiring for a different role? Attach or paste its job description instead; it replaces the current job.</p>
          </>
        ) : (
          <>
            <p className="mt-1 text-sm text-indigo-950">Have a job description? Attach it with the resumes (or paste its text below) and press Send.</p>
            <div className="mt-3"><Button onClick={onAttach} disabled={busy}>📎 Attach JD and resumes</Button></div>
            <p className="mt-3 text-xs text-indigo-900">
              No JD yet? <button type="button" className="font-medium text-indigo-700 underline hover:text-indigo-900" onClick={onWriteJd}>Create one in Job setup</button>, then come back to add resumes.
            </p>
          </>
        )}
      </div>
      <ol className="mt-5 grid gap-3 text-left sm:grid-cols-2" aria-label="What happens next">
        {steps.map(([icon, title, text], i) => (
          <li key={title} className="flex gap-3 rounded-lg border border-slate-200 p-3">
            <span aria-hidden className="text-lg leading-6">{icon}</span>
            <div className="min-w-0 text-sm">
              <div className="font-medium text-slate-900">{i + 1}. {title}</div>
              <div className="text-slate-600">{text}</div>
            </div>
          </li>
        ))}
      </ol>
    </div>
  )
}

/** Width of the conversation column: wide enough for reports and tables, still comfortable to read. */
const COLUMN = 'mx-auto w-full max-w-6xl px-4 md:px-6'

/** Height that takes the panel from where it starts to the bottom of the window (never under 420px).
 * Re-measured when the window resizes or something above it (status bars) appears or goes. */
function useFitHeight(ref: RefObject<HTMLElement | null>) {
  const [h, setH] = useState<number>()
  useLayoutEffect(() => {
    const fit = () => {
      const el = ref.current
      if (!el) return
      const top = el.getBoundingClientRect().top + window.scrollY
      const pad = parseFloat(getComputedStyle(el.parentElement!.parentElement!).paddingBottom) || 0
      setH(Math.max(420, Math.floor(window.innerHeight - top - pad)))
    }
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(document.querySelector('main') ?? document.body)
    window.addEventListener('resize', fit)
    return () => { ro.disconnect(); window.removeEventListener('resize', fit) }
  }, [ref])
  return h
}

/** Report tables scroll sideways inside the message if they're wider than it. */
const MD: Components = {
  table: ({ node: _n, ...p }) => <div className="my-2 overflow-x-auto"><table {...p} /></div>,
}

function Bubble({ role, text }: { role: 'user' | 'assistant'; text: string }) {
  const mine = role === 'user'
  return (
    <div className={`flex gap-3 ${mine ? 'flex-row-reverse' : ''}`}>
      <div className={`grid h-8 w-8 shrink-0 place-items-center rounded-full text-xs font-semibold ${mine ? 'bg-slate-200 text-slate-700' : 'bg-indigo-600 text-white'}`}>{mine ? 'You' : 'AI'}</div>
      {/* Your messages: up to 75% wide, right-aligned. AI messages (reports, tables): the full column. */}
      <div className={`min-w-0 rounded-2xl px-4 py-3 text-sm leading-relaxed ${mine ? 'max-w-[75%] whitespace-pre-wrap wrap-break-word bg-indigo-600 text-white' : 'flex-1 bg-slate-100 text-slate-800'}
        [&_h2]:mb-2 [&_h2]:text-base [&_h2]:font-semibold [&_li]:ml-5 [&_li]:list-disc [&_p]:my-1.5 [&_table]:w-full [&_table]:min-w-[36rem] [&_td]:border-t [&_td]:border-slate-200 [&_td]:px-2 [&_td]:py-1.5 [&_td]:align-top [&_td:not(:last-child)]:whitespace-nowrap [&_td:last-child]:min-w-72 [&_th]:whitespace-nowrap [&_th]:px-2 [&_th]:py-1.5 [&_th]:text-left [&_th]:text-xs [&_th]:font-semibold [&_th]:uppercase [&_th]:tracking-wide [&_th]:text-slate-500`}>
        {mine ? text : <Markdown remarkPlugins={[remarkGfm]} components={MD}>{text}</Markdown>}
      </div>
    </div>
  )
}
