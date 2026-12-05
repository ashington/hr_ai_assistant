import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'

/**
 * The one renderer for the job description: the Job page preview and the PDF (print) both use
 * it, so they always match. Raw HTML in the Markdown is dropped (skipHtml) rather than rendered,
 * and react-markdown already blocks unsafe link URLs. A single newline is shown as a line break
 * (whitespace-pre-line), the same as the Word export does.
 */
export function JdDocument({ markdown }: { markdown: string }) {
  return (
    <article className="text-[15px] leading-relaxed text-slate-800 wrap-break-word
      [&_h1]:mb-4 [&_h1]:text-2xl [&_h1]:font-bold [&_h1]:text-slate-900
      [&_h2]:mb-2 [&_h2]:mt-6 [&_h2]:border-b [&_h2]:border-slate-200 [&_h2]:pb-1 [&_h2]:text-lg [&_h2]:font-semibold [&_h2]:text-slate-900 [&_h2]:break-after-avoid
      [&_h3]:mb-1 [&_h3]:mt-4 [&_h3]:font-semibold [&_h3]:text-slate-900 [&_h3]:break-after-avoid
      [&_p]:mb-3 [&_p]:whitespace-pre-line
      [&_ul]:mb-3 [&_ul]:list-disc [&_ul]:pl-6 [&_ol]:mb-3 [&_ol]:list-decimal [&_ol]:pl-6
      [&_li]:mb-1 [&_li]:break-inside-avoid [&_li]:pl-1
      [&_strong]:font-semibold [&_em]:text-slate-500">
      <Markdown remarkPlugins={[remarkGfm]} skipHtml>{markdown}</Markdown>
    </article>
  )
}
