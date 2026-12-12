import { useEffect, useRef, useState } from 'react'
import { Timer, Pause, Play, Square } from 'lucide-react'
import { request, uniqueKey, describe } from './api'
import { clock, quiet, type Identity, type Prefs } from './model'
import { HeaderText } from './ui'

export function Focus({
  visible,
  user,
  prefs,
  free,
  remind,
  onTime,
  finished,
}: {
  visible: boolean
  user: Identity
  prefs: Prefs
  free: boolean
  remind: () => void
  onTime: (label: string) => void
  finished: () => void
}) {
  const [kind, setKind] = useState('阅读')
  const [start, setStart] = useState(0)
  const [base, setBase] = useState(0)
  const [elapsed, setElapsed] = useState(0)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [threshold, setThreshold] = useState(90)
  const [next, setNext] = useState(90 * 60)
  const [alert, setAlert] = useState(false)
  const id = useRef(uniqueKey())
  const begin = useRef(0)
  useEffect(() => {
    if (!start) return
    const tick = () => setElapsed(base + Math.floor((performance.now() - start) / 1000))
    const timer = setInterval(tick, 500)
    return () => clearInterval(timer)
  }, [base, start])
  useEffect(() => {
    onTime(start ? clock(elapsed) : '')
    if (start && elapsed >= next && free && !quiet(prefs)) {
      setNext(Infinity)
      setAlert(true)
    }
  }, [start, elapsed, next, prefs, free])
  const toggle = () => {
    if (start) {
      setBase(elapsed)
      setStart(0)
    } else {
      if (!begin.current) begin.current = Date.now()
      setStart(performance.now())
    }
  }
  async function finish(simulate = false) {
    setStart(0)
    setBase(elapsed)
    setSaving(true)
    setError('')
    try {
      const now = Date.now()
      await request('/observations', 'POST', {
        kind: 'focus_min',
        value: simulate ? 90 : Number((elapsed / 60).toFixed(2)),
        unit: 'min',
        start: new Date(simulate ? now - 5400000 : begin.current).toISOString(),
        end: new Date(now).toISOString(),
        source: user.profile_mode === 'demo' ? 'simulated' : 'pc_timer',
        origin: kind,
        source_key: id.current,
      })
      id.current = uniqueKey()
      begin.current = 0
      setElapsed(0)
      setBase(0)
      setNext(threshold * 60)
      setAlert(false)
      if (simulate && !quiet(prefs)) remind()
      else finished()
    } catch (e) {
      setError(describe(e))
    } finally {
      setSaving(false)
    }
  }
  return (
    <>
      {visible && (
        <>
          <HeaderText title="专注计时" sub="从点击开始计时，到点提醒你停下来休息。" />
          <section className="focus-panel">
            <div className="options">
              {['阅读', '编码', '备考'].map((label) => (
                <button
                  key={label}
                  className="selector"
                  disabled={!!begin.current}
                  aria-pressed={kind === label}
                  onClick={() => setKind(label)}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="time-left">{clock(elapsed)}</div>
            <label className="reminder">
              <Timer size={20} />
              专注
              <select
                value={threshold}
                disabled={!!begin.current}
                onChange={(e) => {
                  setThreshold(+e.target.value)
                  setNext(+e.target.value * 60)
                }}
              >
                {[25, 45, 60, 90].map((t) => (
                  <option value={t} key={t}>
                    {t} 分钟
                  </option>
                ))}
              </select>
              后提醒我
            </label>
            <div className="actions">
              <button className="primary" onClick={toggle} disabled={saving}>
                {start ? <Pause /> : <Play />}
                {start ? '暂停计时' : begin.current ? '继续专注' : '开始专注'}
              </button>
              {!!begin.current && (
                <button className="secondary" disabled={saving} onClick={() => finish()}>
                  <Square />
                  结束并记录
                </button>
              )}
            </div>
            <p>本页打开期间计时，关闭或刷新前请先结束并记录。{quiet(prefs) && '当前处于免打扰时段。'}</p>
            {user.profile_mode === 'demo' && !begin.current && (
              <button className="text-button" disabled={saving} onClick={() => finish(true)}>
                模拟专注 90 分钟
              </button>
            )}
            {error && <p className="error">{error}</p>}
          </section>
        </>
      )}
      {alert && free && !quiet(prefs) && (
        <aside className="alert">
          <strong>已专注 {Math.floor(elapsed / 60)} 分钟，歇一歇吗？</strong>
          <div className="actions">
            <button
              className="primary"
              onClick={() => {
                if (start) toggle()
                setAlert(false)
                remind()
              }}
            >
              现在休息
            </button>
            <button
              className="text-button"
              onClick={() => {
                setAlert(false)
                setNext(elapsed + 900)
              }}
            >
              15 分钟后
            </button>
            <button className="text-button" onClick={() => setAlert(false)}>
              暂时不用
            </button>
          </div>
        </aside>
      )}
    </>
  )
}
