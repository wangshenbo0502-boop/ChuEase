import { useState } from 'react'
import { lessons, type routes } from './model'
import { Dialog } from './ui'
import { Media } from './Media'

type Story = (typeof routes)[number]

export function Culture({ plan, close, start }: { plan: Story; close: () => void; start: () => void }) {
  const [expanded, setExpanded] = useState(false)
  const lesson = lessons[plan]
  return (
    <Dialog wide title={lesson.origin} close={close}>
      <article className="reading">
        <img alt="" className="detail-img" src={lesson.image} />
        <div className="section-title">
          <b>{lesson.theme}</b>
          <div role="group" aria-label="阅读篇幅">
            {['简读', '细读'].map((label, index) => (
              <button key={label} aria-pressed={expanded === !!index}
                onClick={() => setExpanded(!!index)}>{label}</button>
            ))}
          </div>
        </div>
        <p>{lesson.story}</p>
        {expanded && lesson.chapters.map(([title, body], index) => (
          <section key={title}>
            <h3><span>0{index + 1}</span>{title}</h3>
            <p>{body}</p>
          </section>
        ))}
        <small>参考资料 · {lesson.reference}</small>
      </article>
      <h4>校园改编 · {lesson.name}</h4>
      <p>{lesson.adaptation}</p>
      <details className="signals">
        <summary>{lesson.question}</summary>
        <p>{lesson.answer}</p>
      </details>
      <div className="media"><Media plan={plan} /></div>
      <button className="primary full" onClick={start}>体验{lesson.name}</button>
    </Dialog>
  )
}
