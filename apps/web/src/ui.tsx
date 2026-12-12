import { useEffect, useRef, type ReactNode } from 'react'
import { ArrowUpRight, Clock3, Play, X } from 'lucide-react'
import { lessons, routes, type Plan } from './model'

export function Dialog({
  title,
  close,
  children,
  wide = false,
}: {
  title: string
  close?: () => void
  children: ReactNode
  wide?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current!
    el.showModal()
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      el.close()
      document.body.style.overflow = previous
    }
  }, [])
  return (
    <dialog
      className={wide ? 'wide' : ''}
      ref={ref}
      aria-labelledby="dialog-title"
      onCancel={(event) => {
        event.preventDefault()
        close?.()
      }}
      onClick={(event) => {
        if (event.target === ref.current) close?.()
      }}
    >
      <div className="dialog-body">
        <div className="dialog-head">
          <h2 id="dialog-title">{title}</h2>
          {close && (
            <button className="icon" aria-label="关闭" onClick={close}>
              <X size={21} />
            </button>
          )}
        </div>
        {children}
      </div>
    </dialog>
  )
}
export function Cards({ open, culture = false }: { open: (p: Plan) => void; culture?: boolean }) {
  return (
    <div className="cards">
      {routes.map((key) => {
        const l = lessons[key]
        return (
          <button key={key} onClick={() => open(key)} className={'lesson ' + l.route}>
            <div className="cover">
              <img src={l.image} alt="" />
              {!culture && (
                <span className="duration">
                  <Clock3 size={14} />3 分钟
                </span>
              )}
            </div>
            <div className="caption">
              <div>
                <h3>{culture ? l.origin : l.title}</h3>
                <p>{culture ? l.source : l.name + ' · ' + l.cue}</p>
              </div>
              <span className="play">
                {culture ? <ArrowUpRight size={20} /> : <Play size={17} fill="currentColor" />}
              </span>
            </div>
          </button>
        )
      })}
    </div>
  )
}
export function HeaderText({ title, sub }: { title: string; sub: string }) {
  return (
    <div className="page-title">
      <h1>{title}</h1>
      <p>{sub}</p>
    </div>
  )
}
