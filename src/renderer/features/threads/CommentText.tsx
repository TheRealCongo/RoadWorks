import { Fragment } from 'react'

const TOKEN = /(https?:\/\/[^\s<>"]+)|(@"[^"]+"|@[A-Za-z0-9_-]+)/g

/** Comment text with clickable links and highlighted @mentions. Plain text only, never HTML. */
export function CommentText({ text }: { text: string }): JSX.Element {
  const parts: JSX.Element[] = []
  let last = 0
  let m: RegExpExecArray | null
  TOKEN.lastIndex = 0
  let i = 0
  while ((m = TOKEN.exec(text))) {
    if (m.index > last) parts.push(<Fragment key={i++}>{text.slice(last, m.index)}</Fragment>)
    if (m[1]) {
      const url = m[1].replace(/[.,;:!?)]+$/, '')
      parts.push(
        <a
          key={i++}
          href={url}
          onClick={(e) => {
            e.preventDefault()
            void window.pb.app.openExternal(url)
          }}
        >
          {url}
        </a>
      )
      last = m.index + url.length
      TOKEN.lastIndex = last
      continue
    }
    parts.push(
      <span key={i++} className="pb-thread-mention">
        {m[2]}
      </span>
    )
    last = m.index + m[0].length
  }
  if (last < text.length) parts.push(<Fragment key={i++}>{text.slice(last)}</Fragment>)
  return <p className="pb-thread-text">{parts}</p>
}
