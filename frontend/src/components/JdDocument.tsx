import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'

/**
 * The one renderer for the job description: the Job setup preview and the PDF (print) both use
 * it, so they always match. The Word export (backend/app/jd.py) uses the same hierarchy:
 * a large bold title, section headings with a thin rule under them, spaced paragraphs and
 * bullet lists, and grey italics for placeholders such as "To be confirmed by the hiring team."
 *
 * Raw HTML in the Markdown is dropped (skipHtml) rather than rendered, and react-markdown already
 * blocks unsafe link URLs. A single newline is shown as a line break (whitespace-pre-line), the
 * same as the Word export does.
 */
export function JdDocument({ markdown }: { markdown: string }) {
  return (
    <article className="text-[15px] leading-7 text-slate-800 wrap-break-word
      [&_h1]:mb-6 [&_h1]:text-3xl [&_h1]:font-bold [&_h1]:leading-tight [&_h1]:tracking-tight [&_h1]:text-slate-900
      [&_h2]:mb-3 [&_h2]:mt-8 [&_h2]:border-b [&_h2]:border-slate-200 [&_h2]:pb-1.5 [&_h2]:text-lg [&_h2]:font-semibold [&_h2]:text-slate-900 [&_h2]:break-after-avoid
      [&_h3]:mb-2 [&_h3]:mt-5 [&_h3]:font-semibold [&_h3]:text-slate-900 [&_h3]:break-after-avoid
      [&_p]:mb-4 [&_p]:whitespace-pre-line [&_p:last-child]:mb-0
      [&_ul]:mb-4 [&_ul]:list-disc [&_ul]:space-y-1.5 [&_ul]:pl-6 [&_ol]:mb-4 [&_ol]:list-decimal [&_ol]:space-y-1.5 [&_ol]:pl-6
      [&_li]:break-inside-avoid [&_li]:pl-1 [&_li]:marker:text-slate-400
      [&_strong]:font-semibold [&_strong]:text-slate-900 [&_em]:text-slate-500">
      <Markdown remarkPlugins={[remarkGfm]} skipHtml>{markdown}</Markdown>
    </article>
  )
}
