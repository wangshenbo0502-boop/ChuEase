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
  onPending,
  finished,
}: {
  visible: boolean
  user: Identity
  prefs: Prefs
  free: boolean
  remind: () => void
  onPending: (pending: boolean) => void
  onTime: (label: string) => void
  finished: () => void
}) {
  const [kind, setKind] = useState('阅读')
  const [start, setStart] = useState(0)
  const [base, setBase] = useState(0)
  const [elapsed, setElapsed] = useState(0)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [duration, setDuration] = useState('90')
  const [custom, setCustom] = useState('25')
  const threshold = Number(duration === 'custom' ? custom : duration)
  const valid = Number.isInteger(threshold) && threshold >= 1 && threshold <= 1440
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
      if (!begin.current) {
        if (!valid) return
        begin.current = Date.now()
        onPending(true)
        setNext(threshold * 60)
      }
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
      onPending(false)
      setElapsed(0)
      setBase(0)
      setNext(Infinity)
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
            <div className={elapsed >= 6000 ? 'time-left long-time' : 'time-left'}>{clock(elapsed)}</div>
            <div className="duration-picker">
              <div className="reminder">
                <Timer size={20} />
                <label htmlFor="focus-duration">提醒时间</label>
                <select id="focus-duration" value={duration} disabled={!!begin.current || saving}
                  onChange={(e) => setDuration(e.target.value)}>
                  {Array.from({ length: 24 }, (_, i) => (i + 1) * 5).map((t) => (
                    <option value={t} key={t}>{t} 分钟</option>
                  ))}
                  <option value="custom">自定义</option>
                </select>
              </div>
              {!begin.current && (
                <div className="options">
                  {['15', '30', '45', '60', 'custom'].map((value) => (
                    <button className="selector" key={value} disabled={saving}
                      aria-pressed={duration === value} onClick={() => setDuration(value)}>
                      {value === 'custom' ? '自定义' : value + ' 分'}
                    </button>
                  ))}
                </div>
              )}
              {duration === 'custom' && (
                <label className="custom-time">
                  自定义时长
                  <input type="number" inputMode="numeric" min={1} max={1440} step={1}
                    value={custom} disabled={!!begin.current || saving} aria-invalid={!valid}
                    onChange={(e) => setCustom(e.target.value)} />
                  分钟
                </label>
              )}
              {!valid && <p role="alert" className="error">请输入 1 至 1440 之间的整数分钟。</p>}
              {!!begin.current && Number.isFinite(next) && (
                <small>距离下次提醒 {clock(Math.max(0, next - elapsed))}</small>
              )}
            </div>
            <div className="actions">
              <button className="primary" onClick={toggle} disabled={saving || !valid}>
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
