import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  BookOpen,
  Check,
  ChevronRight,
  CirclePlay,
  Coffee,
  Feather,
  House,
  Leaf,
  MonitorSmartphone,
  NotebookTabs,
  Settings2,
  Sparkles,
  Timer,
  X,
} from 'lucide-react'
import { ApiError, describe, identify, request, timezone } from './api'
import {
  lessons,
  moods,
  routes,
  type Plan,
  type Identity,
  type Prefs,
  type Session,
  type Insights,
} from './model'
import { Cards, Dialog, HeaderText } from './ui'
import { Pairing } from './Account'
import { Settings } from './Settings'
import { useLanguage } from './language'
import { Records } from './Records'
import { Setup } from './Setup'
import { Practice, isActive, pendingStop, send } from './Practice'
import { Focus } from './Focus'
import { Culture } from './Culture'
import './style.css'
import { LakeStage } from './scene/LakeStage'

const navigation = [
  ['今日轻养', House],
  ['专注计时', Timer],
  ['轻养记录', NotebookTabs],
  ['文化小馆', BookOpen],
] as const
const pages = ['today', 'focus', 'records', 'culture', 'lake']
const pairToken = new URLSearchParams(location.hash.slice(1)).get('pair') || ''
if (pairToken) history.replaceState(null, '', location.pathname + location.search)
const pageFromHash = () => Math.max(0, pages.indexOf(location.hash.slice(1)))
type Modal = 'pair' | 'settings' | 'setup' | 'practice' | 'story' | 'rest' | null
const emptyStats = { sessions: 0, completed: 0, minutes: 0, positive_7d: 0, by_plan: {} }
function App() {
  const [page, setPage] = useState(pageFromHash)
  const [user, setUser] = useState<Identity>()
  const [prefs, setPrefs] = useState<Prefs>()
  const [stats, setStats] = useState<Insights>(emptyStats)
  const [version, setVersion] = useState(0)
  const [modal, setModal] = useState<Modal>(pairToken ? 'pair' : null)
  const [plan, setPlan] = useState<Plan>()
  const [feelings, setFeelings] = useState<string[]>([])
  const [session, setSession] = useState<Session | null>(null)
  const [message, setMessage] = useState('')
  const [failure, setFailure] = useState('')
  const [token, setToken] = useState(pairToken)
  useLanguage(prefs?.language)
  const [focusPending, setFocusPending] = useState(false)
  const [focusTime, setFocusTime] = useState('')
  const sessionRef = useRef(session)
  sessionRef.current = session
  const revision = useRef(0)
  const active = session && isActive(session) ? session : null
  function update(next: Session) {
    revision.current++
    setSession((old) => (old?.id === next.id && old.revision > next.revision ? old : next))
  }
  function close() {
    if (session && !isActive(session)) setSession(null)
    setModal(null)
    setToken('')
  }
  async function setup(p?: Plan) {
    if (active) {
      try {
        const current = await request<Session | null>('/sessions/active')
        if (current) {
          update(current)
          setModal('practice')
          return
        }
        setSession(null)
      } catch (e) {
        handleError(e)
        return
      }
    }
    setPlan(p)
    setModal('setup')
  }
  function showStory(p: Plan) {
    setPlan(p)
    setModal('story')
  }
  function handleError(e: unknown) {
    if (e instanceof ApiError && e.status === 401) {
      location.reload()
      return
    }
    setMessage(describe(e))
  }
  async function refresh() {
    const stats = await request<Insights>('/insights?timezone=' + encodeURIComponent(timezone))
    setStats(stats)
    setVersion((v) => v + 1)
  }
  async function sync() {
    const ticket = ++revision.current
    const current = sessionRef.current
    const next = await request<Session | null>('/sessions/active')
    if (ticket !== revision.current) return
    if (next) {
      update(next)
      return
    }
    if (current && isActive(current)) {
      const end = await request<Session>('/sessions/' + current.id)
      if (ticket === revision.current) update(end)
    }
  }
  useEffect(() => {
    const navigate = () => {
      setPage(pageFromHash())
      window.scrollTo(0, 0)
    }
    const exitScene = (e: KeyboardEvent) => {
      if (location.hash === '#lake' && e.key === 'Escape' && !document.querySelector('dialog[open]'))
        location.hash = 'culture'
    }
    window.addEventListener('keydown', exitScene)
    window.addEventListener('hashchange', navigate)
    async function init() {
      const actor = await identify()
      const [config, exercise] = await Promise.all([
        request<Prefs>('/preferences'),
        request<Session | null>('/sessions/active'),
        refresh(),
      ])
      setPrefs(config)
      setUser(actor)
      setSession(exercise)
      if (
        exercise &&
        ((exercise.owner_device === actor.device.id && exercise.state === 'running') ||
          pendingStop(exercise.id))
      )
        setModal('practice')
    }
    init().catch((e) => setFailure(describe(e)))
    return () => {
      window.removeEventListener('keydown', exitScene)
      window.removeEventListener('hashchange', navigate)
    }
  }, [])
  useEffect(() => {
    if (!user) return
    const stream = new EventSource('/v1/events')
    const reload = () => {
      void sync().catch(handleError)
      void refresh().catch(handleError)
    }
    const config = () => request<Prefs>('/preferences').then(setPrefs).catch(handleError)
    const identity = () => request<Identity>('/me').then((current) => {
      if (current.profile_id !== user.profile_id) location.reload()
      else if (current.username !== user.username) setUser(current)
    }).catch(handleError)
    stream.addEventListener('device.changed', identity)
    stream.addEventListener('session.changed', reload)
    stream.addEventListener('feedback.changed', reload)
    stream.addEventListener('observation.changed', reload)
    stream.addEventListener('records.changed', reload)
    stream.addEventListener('preferences.changed', config)
    stream.addEventListener('reset', () => {
      reload()
      void config()
    })
    stream.addEventListener('profile.deleted', () => {
      stream.close()
      location.reload()
    })
    stream.onopen = () => {
      reload()
      void identity()
      void config()
    }
    const timer = setInterval(() => {
      if (!document.hidden && stream.readyState !== EventSource.OPEN) reload()
    }, 5000)
    window.addEventListener('online', reload)
    return () => {
      stream.close()
      clearInterval(timer)
      window.removeEventListener('online', reload)
    }
  }, [user])
  useEffect(() => {
    if (!message) return
    const id = setTimeout(() => setMessage(''), 4200)
    return () => clearTimeout(id)
  }, [message])
  if (!user || !prefs)
    return (
      <main className="loading">
        <Leaf />
        <h2>杵韵·轻养</h2>
        {failure ? (
          <>
            <p>{failure}</p>
            <button className="primary" onClick={() => location.reload()}>
              重新连接
            </button>
          </>
        ) : (
          <p>正在打开轻养空间…</p>
        )}
      </main>
    )
  const story = routes.find((key) => key === plan)
  const now = new Date()
  const hour = now.getHours()
  const greeting =
    hour < 5 ? '夜深了' : hour < 12 ? '上午好' : hour < 14 ? '中午好' : hour < 18 ? '下午好' : '晚上好'
  return (
    <>
      <header hidden={page === 4}>
        <div className="wrap bar">
          <a href="#today" className="brand">
            <span className="brand-mark">
              <Feather strokeWidth={1.6} />
            </span>
            杵韵<span className="dot">·</span>轻养
          </a>
          <nav>
            {navigation.map(([label, Icon], i) => (
              <a href={'#' + pages[i]} key={label} aria-current={page === i ? 'page' : undefined}>
                <Icon size={19} />
                {i === 1 && focusTime ? focusTime : label}
              </a>
            ))}
          </nav>
          <div className="utilities">
            {user.profile_mode === 'demo' && <b className="demo">模拟</b>}
            <button aria-label="连接设备" className="device-btn" onClick={() => setModal('pair')}>
              <MonitorSmartphone size={20} />
              <span>连接设备</span>
            </button>
            <button
              aria-label="轻养设置"
              title="轻养设置"
              className="icon"
              onClick={() => setModal('settings')}
            >
              <Settings2 size={22} />
            </button>
          </div>
        </div>
      </header>
      <main className="wrap">
        {active && (
          <button className="resume" onClick={() => setModal('practice')}>
            <CirclePlay />
            {lessons[active.plan_id].title} ·{' '}
            {active.owner_device === user.device.id ? '接续本次练习' : '查看另一台设备的练习'}
            <ChevronRight />
          </button>
        )}
        {page === 0 && (
          <>
            <section className="hero">
              <div className="greeting">
                <Leaf size={17} />
                {greeting}
                <i />
                {now.toLocaleDateString('zh-CN', { month: 'long', day: 'numeric', weekday: 'long' })}
              </div>
              <h1>此刻，感觉怎么样？</h1>
              <div className="moods">
                {moods.map(({ id, label, icon: Icon }) => (
                  <button
                    key={id}
                    aria-pressed={feelings.includes(id)}
                    onClick={() =>
                      setFeelings((old) =>
                        old.includes(id) ? old.filter((x) => x !== id) : [...old, id],
                      )
                    }
                  >
                    {feelings.includes(id) ? <Check size={17} /> : <Icon size={17} />}
                    {label}
                  </button>
                ))}
              </div>
              <div className="hero-actions">
                <button className="primary" onClick={() => setup()}>
                  <Sparkles size={18} />
                  为我推荐
                </button>
                <button className="text-button" onClick={() => setModal('rest')}>
                  <Coffee size={18} />
                  安静休息
                </button>
              </div>
            </section>
            <section>
              <div className="section-title home-title">
                <h2>三分钟轻养</h2>
                <a href="#culture">
                  探访文化小馆
                  <ChevronRight size={16} />
                </a>
              </div>
              <Cards open={setup} />
            </section>
            <div className="week">
              <span>本周轻养</span>
              <b>{stats.sessions}</b>次<i />
              <b>{stats.minutes}</b>分钟
              <a href="#records">
                查看记录
                <ChevronRight size={16} />
              </a>
            </div>
          </>
        )}
        <Focus
          visible={page === 1}
          user={user}
          prefs={prefs}
          free={!modal && !active}
          remind={() => setup()}
          onTime={setFocusTime}
          onPending={setFocusPending}
          finished={() => {
            setMessage('专注已记录')
            void refresh().catch(handleError)
          }}
        />
        {page === 2 && (
          <Records
            stats={stats}
            version={version}
            user={user}
            showStory={prefs.culture_cards}
            recommend={showStory}
          />
        )}
        {page === 4 && <LakeStage immersive inactive={!!modal} />}
        {page === 3 && (
          <>
            <HeaderText title="文化小馆" sub="读一件器物，看一式拳法，听一段导引歌诀。" />
            {modal !== 'practice' && <LakeStage inactive={!!modal} />}
            <Cards open={showStory} culture />
          </>
        )}
      </main>
      {modal === 'story' && story && (
        <Culture plan={story} close={close} start={() => setup(story)} />
      )}
      {modal === 'rest' && (
        <Dialog title="安静休息" close={close}>
          <div className="rows">
            {(['quiet_rest', 'unwind'] as const).map((key) => (
              <button className="choice" key={key} onClick={() => setup(key)}>
                <div>
                  <b>{lessons[key].title}</b>
                  <p>{lessons[key].description}</p>
                </div>
                <ChevronRight />
              </button>
            ))}
          </div>
        </Dialog>
      )}
      {modal === 'setup' && (
        <Setup
          guidance={prefs.guidance}
          plan={plan}
          initial={feelings}
          close={close}
          started={async (s) => {
            update(s)
            setModal('practice')
            try {
              update(await send(s, 'start'))
            } catch (e) {
              handleError(e)
            }
          }}
        />
      )}
      {modal === 'settings' && (
        <Settings user={user} pending={focusPending} prefs={prefs} save={setPrefs}
          pair={() => setModal('pair')} close={close} />
      )}
      {modal === 'pair' && (
        <Pairing
          user={user}
          token={token}
          session={active}
          close={close}
          onTransfer={(s) => {
            update(s)
            close()
            setMessage('已移交，请在另一台设备上继续')
          }}
        />
      )}
      {modal === 'practice' && session && (
        <Practice
          key={session.id}
          session={session}
          user={user}
          prefs={prefs}
          update={update}
          close={close}
          transfer={() => setModal('pair')}
          saved={() => {
            close()
            setFeelings([])
            setMessage('已保存到轻养记录')
            void refresh().catch(handleError)
          }}
        />
      )}
      {message && (
        <div className="toast" role="status">
          {message}
          <button aria-label="关闭提示" onClick={() => setMessage('')}>
            <X size={16} />
          </button>
        </div>
      )}
    </>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
