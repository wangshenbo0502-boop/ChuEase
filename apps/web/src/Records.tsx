import { useEffect, useState } from 'react'
import { CalendarDays, Plus, History, BookOpen } from 'lucide-react'
import {
  type Entry,
  type Identity,
  type Insights,
  type Observation,
  type Plan,
  type Rating,
  day,
  lessons,
  ratings,
  clock,
  routes,
} from './model'
import { request, describe, timezone, uniqueKey } from './api'
import { Dialog, HeaderText } from './ui'

const units = { sleep_min: '分钟', heart_avg: '次/分', steps: '步', focus_min: '分钟' }
const names = { sleep_min: '睡眠时长', heart_avg: '心率样本均值', steps: '步数', focus_min: '专注时长' }
const sources: Record<string, string> = {
  health_connect: 'Health Connect',
  self_report: '手动填写',
  pc_timer: '专注计时',
  simulated: '模拟数据',
}
const stateNames = {
  ready: '准备中',
  paused: '已暂停',
  running: '练习中',
  completed: '已完成',
  stopped: '提前结束',
  safety_stopped: '不适停止',
}
const healthKinds = ['steps', 'sleep_min', 'heart_avg'] as const
const stamp = new Intl.DateTimeFormat('zh-CN', {
  month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
})
function windowLabel(o: Observation) {
  return stamp.format(new Date(o.start)) + ' 至 ' + stamp.format(new Date(o.end))
}
function HealthSummary({ items }: { items: Entry[] }) {
  const latest = new Map<string, Observation>()
  for (const { observation } of items) {
    if (observation?.source === 'health_connect') latest.set(observation.kind, observation)
  }
  return (
    <details className="signals health-summary">
      <summary>Health Connect · {latest.size ? '当日已同步 ' + latest.size + ' 项' : '当日暂无同步'}</summary>
      <p>按统计结束日期显示各项最新摘要，重叠时段不累加。</p>
      <dl>
        {healthKinds.map((kind) => {
          const item = latest.get(kind)
          return (
            <div key={kind}>
              <dt>{kind === 'sleep_min' ? '睡眠记录时段' : names[kind]}</dt>
              <dd>
                {item ? (
                  <>
                    <b>{item.value} {units[kind]}</b>
                    <small>{windowLabel(item)}</small>
                    <small>来源应用 · {item.origin}</small>
                  </>
                ) : '暂无记录'}
              </dd>
            </div>
          )
        })}
      </dl>
      <p>在“连接设备”中配对 Android 健康同步端，再到手机勾选并授权需要同步的指标，点击“同步近 24 小时摘要”。</p>
    </details>
  )
}
function entryText(item: Entry) {
  if (item.observation) {
    const o = item.observation
    return [
      (o.source === 'health_connect' && o.kind === 'sleep_min' ? '睡眠记录时段' : names[o.kind]) +
        ' ' + o.value + ' ' + units[o.kind],
      sources[o.source] + ' · ' + o.origin + (o.quality_note ? ' · ' + o.quality_note : ''),
    ]
  }
  const title = (item.plan_id && lessons[item.plan_id]?.title) || '轻养练习（旧版）'
  if (item.rating) return [title + ' · ' + ratings[item.rating], '本人反馈']
  return [
    title,
    (item.state ? stateNames[item.state] : '') +
      ' · ' +
      clock(Math.floor((item.elapsed_ms || 0) / 1000)),
  ]
}
export function RecentSignals() {
  const [rows, setRows] = useState<Entry[] | null>()
  useEffect(() => {
    let active = true
    const now = Date.now()
    const since = now - 86400000
    const dates = new Set([day(new Date(since)), day()])
    const queries = Array.from(dates, (date) =>
      request<Entry[]>('/timeline?' + new URLSearchParams({ date, timezone })),
    )
    Promise.all(queries)
      .then((groups) => {
        const latest = new Map<string, Entry>()
        for (const item of groups.flat()) {
          const time = Date.parse(item.at)
          if (item.observation && time >= since && time <= now) latest.set(item.observation.kind, item)
        }
        if (active) setRows([...latest.values()])
      })
      .catch(() => {
        if (active) setRows(null)
      })
    return () => {
      active = false
    }
  }, [])
  if (rows === undefined) return <p className="signals">正在读取近 24 小时记录…</p>
  if (!rows?.length)
    return (
      <p className="signals" role="status">
        {rows ? '近 24 小时暂无专注或健康摘要。' : '暂时无法读取近 24 小时记录。'}
        仍可按当前感受选择练习。
      </p>
    )
  return (
    <details className="signals">
      <summary>近 24 小时记录 · {rows.length} 项</summary>
      <Entries items={rows} />
    </details>
  )
}
function removable(item: Entry) {
  return item.type !== 'session' || ['completed', 'stopped', 'safety_stopped'].includes(item.state || '')
}

export function Entries({ items, edit, remove, selection, toggle }: {
  items: Entry[]
  edit?: (item: Entry) => void
  remove?: (item: Entry) => void
  selection?: string[]
  toggle?: (id: string) => void
}) {
  if (!items.length)
    return (
      <div className="empty">
        <History />
        这一天还没有记录
      </div>
    )
  return (
    <div>
      {items
        .slice()
        .reverse()
        .map((item) => {
          const [label, sub] = entryText(item)
          return (
            <div className="entry" key={item.id}>
              <time>
                {new Date(item.at).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}
              </time>
              <div>
                <b>{label}</b>
                <small>
                  {item.profile_mode === 'demo' ? '模拟档案 · ' : ''}
                  {sub}
                </small>
                {item.observation && <small>{windowLabel(item.observation)}</small>}
                {edit && !selection && removable(item) && (
                  <div className="record-actions">
                    {item.type === 'session' && item.state !== 'safety_stopped' && (
                      <button className="text-button edit-rating" onClick={() => edit(item)}>
                        {item.current_rating ? '修改自评 · ' + ratings[item.current_rating] : '补充自评'}
                      </button>
                    )}
                    {item.type !== 'session' && item.observation?.source !== 'health_connect' && (
                      <button className="text-button edit-rating" onClick={() => edit(item)}>编辑</button>
                    )}
                    <button className="text-button remove" onClick={() => remove?.(item)}>删除</button>
                  </div>
                )}
              </div>
              {selection && removable(item) && (
                <input type="checkbox" aria-label={'选择' + label} checked={selection.includes(item.id)}
                  onChange={() => toggle?.(item.id)} />
              )}
            </div>
          )
        })}
    </div>
  )
}
function EditRating({ item, close, saved }: { item: Entry; close: () => void; saved: () => void }) {
  const [value, setValue] = useState<Rating | undefined>(item.current_rating)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function save() {
    if (!value || !item.session_id) return
    setBusy(true)
    try {
      await request('/sessions/' + item.session_id + '/feedback', 'PUT', { rating: value })
      saved()
    } catch (e) {
      setBusy(false)
      setError(describe(e))
    }
  }
  return (
    <Dialog title={item.current_rating ? '修改自评' : '补充自评'} close={busy ? undefined : close}>
      <p>{(item.plan_id && lessons[item.plan_id]?.title) || '轻养练习（旧版）'} · {stamp.format(new Date(item.at))}</p>
      <div className="rows">
        {(Object.keys(ratings) as Rating[]).map((rating) => (
          <button key={rating} className="selector" aria-pressed={value === rating}
            disabled={busy} onClick={() => setValue(rating)}>
            {rating === 'skipped' ? '不保留自评' : ratings[rating]}
          </button>
        ))}
      </div>
      <p className="note">每次练习只保留一份自评。修改后，自评显示在保存当天，练习日期和时长不变。</p>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="primary full" disabled={busy || !value || value === item.current_rating}
        onClick={save}>保存自评</button>
    </Dialog>
  )
}
export function Records({
  stats,
  user,
  version,
  showStory,
  recommend,
}: {
  stats: Insights
  user: Identity
  version: number
  showStory: boolean
  recommend: (p: Plan) => void
}) {
  const [date, setDate] = useState(day())
  const [items, setItems] = useState<Entry[]>()
  const [timelineError, setTimelineError] = useState('')
  const [editing, setEditing] = useState<Entry>()
  const [selection, setSelection] = useState<string[]>()
  const [deleting, setDeleting] = useState<Entry[]>()
  const available = (items || []).filter(removable)
  const selected = available.filter((item) => selection?.includes(item.id))
  const [show, setShow] = useState(false)
  const [kind, setKind] = useState<Observation['kind']>('sleep_min')
  const [value, setValue] = useState('')
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)
  const [consent, setConsent] = useState(false)
  const [busy, setBusy] = useState(false)
  const demo = user.profile_mode === 'demo'
  useEffect(() => {
    setTimelineError('')
    if (!date) return
    let valid = true
    request<Entry[]>('/timeline?' + new URLSearchParams({ date, timezone }))
      .then((data) => {
        if (valid) setItems(data)
      })
      .catch((e) => {
        if (valid) {
          setItems(undefined)
          setTimelineError(describe(e))
        }
      })
    return () => {
      valid = false
    }
  }, [date, version, revision])
  function edit(item: Entry) {
    setError('')
    if (item.observation) {
      setKind(item.observation.kind)
      setValue(String(item.observation.value))
      setShow(true)
    }
    setEditing(item.rating && item.rating !== 'skipped' ? { ...item, current_rating: item.rating } : item)
  }
  function confirmDeletion(entries: Entry[]) {
    setError('')
    setDeleting(entries)
  }
  async function remove() {
    if (!deleting) return
    setBusy(true)
    try {
      await request('/records/delete', 'POST', { ids: deleting.map((item) => item.id) })
      setSelection(undefined)
      setDeleting(undefined)
      setRevision((v) => v + 1)
    } catch (e) {
      setError(describe(e))
    } finally {
      setBusy(false)
    }
  }
  function closeForm() {
    setEditing(undefined)
    setShow(false)
    setConsent(false)
    setValue('')
    setKind('sleep_min')
  }
  async function record() {
    setBusy(true)
    try {
      if (editing) {
        await request('/records/value', 'PUT', { id: editing.id, value: Number(value) })
        setRevision((v) => v + 1)
        closeForm()
        return
      }
      const end = Date.now()
      await request('/observations', 'POST', {
        kind,
        value: Number(value),
        unit: kind === 'heart_avg' ? 'bpm' : kind === 'steps' ? 'count' : 'min',
        start: new Date(end - 86400000).toISOString(),
        end: new Date(end).toISOString(),
        source: demo ? 'simulated' : 'self_report',
        origin: demo ? '演示录入' : '近 24 小时自述',
        source_key: uniqueKey(),
        recording_method: 'manual',
      })
      if (date !== day()) setItems(undefined)
      setDate(day())
      setRevision((v) => v + 1)
      closeForm()
    } catch (e) {
      setError(describe(e))
    } finally {
      setBusy(false)
    }
  }
  const favorite = routes
    .filter((plan) => stats.by_plan[plan])
    .sort((a, b) => (stats.by_plan[b] || 0) - (stats.by_plan[a] || 0))[0]
  return (
    <>
      <HeaderText title="轻养记录" sub="回看学习与休息的节奏。" />
      <div className="summary">
        {[
          ['本周练习', stats.sessions + ' 次'],
          ['完整跟练', stats.completed + ' 次'],
          ['轻养时长', stats.minutes + ' 分钟'],
        ].map(([label, value]) => (
          <div key={label}>
            <small>{label}</small>
            <strong>{value}</strong>
          </div>
        ))}
        {stats.sessions > 0 && (
          <ul className="plan-counts" aria-label="本周各方案次数">
            {Object.entries(stats.by_plan).map(([plan, count]) => (
              <li key={plan}>
                {lessons[plan as Plan]?.title ?? '轻养练习（旧版）'} {count} 次
              </li>
            ))}
          </ul>
        )}
      </div>
      {showStory && favorite && stats.positive_7d >= 2 && (
        <button className="story-link" onClick={() => recommend(favorite)}>
          <BookOpen />
          {lessons[favorite].origin} · 去文化小馆看看
        </button>
      )}
      <section className="panel">
        <div className="section-title">
          <h2>每日时间线</h2>
          <button
            className="text-button"
            onClick={() => {
              setSelection(undefined)
              setError('')
              setShow(true)
            }}
          >
            <Plus size={19} />
            记录健康摘要
          </button>
        </div>
        <label className="date">
          <CalendarDays size={18} />
          <input
            aria-label="时间线日期"
            type="date"
            max={day()}
            value={date}
            onChange={(e) => {
              setItems(undefined)
              setSelection(undefined)
              setDate(e.target.value)
            }}
          />
        </label>
        {timelineError ? (
          <p role="alert" className="error">
            {timelineError}
            <button className="text-button" onClick={() => setRevision((v) => v + 1)}>
              重试
            </button>
          </p>
        ) : items ? (
          <>
            {!demo && <HealthSummary items={items} />}
            {(available.length > 0 || selection) && (
              <div className="record-tools">
                {selection ? (
                  <>
                    <button className="text-button" onClick={() => setSelection(undefined)}>取消</button>
                    <button className="text-button" onClick={() => setSelection(
                      selected.length === available.length ? [] : available.slice(0, 500).map((item) => item.id)
                    )}>{selected.length === available.length ? '取消全选' : available.length > 500 ? '选前 500 条' : '全选'}</button>
                    <button className="text-button remove" disabled={!selected.length}
                      onClick={() => confirmDeletion(selected)}>删除所选（{selected.length}）</button>
                  </>
                ) : <button className="text-button" onClick={() => setSelection([])}>多选</button>}
              </div>
            )}
            <Entries items={items} edit={edit} remove={(item) => confirmDeletion([item])}
              selection={selection} toggle={(id) => {
                const ids = selected.map((item) => item.id)
                setSelection(ids.includes(id) ? ids.filter((key) => key !== id) : [...ids, id].slice(0, 500))
              }} />
          </>
        ) : (
          <p role="status">{date ? '正在读取时间线…' : '请选择日期'}</p>
        )}
      </section>
      {deleting && (
        <Dialog title={'删除 ' + deleting.length + ' 条记录？'} close={busy ? undefined : () => setDeleting(undefined)}>
          <p>{deleting.slice(0, 3).map((item) => entryText(item)[0]).join('、')}{deleting.length > 3 && '…'}</p>
          <p>删除后所有已连接的设备都会同步移除，无法撤销。</p>
          {deleting.some((item) => item.type === 'session') && <p>练习关联的自评（含其他日期）也会删除。</p>}
          {deleting.some((item) => item.observation?.source === 'health_connect') &&
            <p>来源应用中的数据不受影响，再次同步时可能重新出现。</p>}
          {error && <p className="error" role="alert">{error}</p>}
          <div className="actions">
            <button className="secondary" disabled={busy} onClick={() => setDeleting(undefined)}>取消删除</button>
            <button className="danger" disabled={busy} onClick={remove}>确认删除</button>
          </div>
        </Dialog>
      )}
      {editing && !editing.observation && (
        <EditRating
          item={editing}
          close={() => setEditing(undefined)}
          saved={() => {
            setEditing(undefined)
            setRevision((v) => v + 1)
          }}
        />
      )}
      {show && (
        <Dialog title={editing ? '编辑' + names[kind] : demo ? '模拟健康摘要' : '记录近 24 小时摘要'}
          close={busy ? undefined : closeForm}>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              void record()
            }}
          >
            {editing?.observation ? <p>保留原始来源与时段 · {windowLabel(editing.observation)}</p> : <label>
              指标
              <select
                value={kind}
                onChange={(e) => {
                  setKind(e.target.value as Observation['kind'])
                  setValue('')
                }}
              >
                {(['sleep_min', 'heart_avg', 'steps'] as const).map((k) => (
                  <option value={k} key={k}>
                    {names[k]}
                  </option>
                ))}
              </select>
            </label>}
            <label>
              数值（{units[kind]}）
              <input
                required
                type="number"
                min={kind === 'heart_avg' ? 1 : 0}
                max={kind === 'sleep_min' ? 1440 : undefined}
                step={kind === 'focus_min' ? 0.01 : kind === 'heart_avg' ? 0.1 : 1}
                value={value}
                onChange={(e) => setValue(e.target.value)}
              />
            </label>
            {!editing && <label className="agree">
              <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
              同意将本次{demo ? '模拟' : '手填'}摘要保存在项目服务，供已配对设备复盘。可在设置中清档。
            </label>}
            <button type="submit" disabled={(!editing && !consent) || busy} className="primary full">
              保存记录
            </button>
          </form>
          {error && <p className="error">{error}</p>}
        </Dialog>
      )}
    </>
  )
}
