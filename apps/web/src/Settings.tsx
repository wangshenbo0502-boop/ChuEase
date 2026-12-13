import { useEffect, useState, type FormEvent } from 'react'
import { Bell, ChevronRight, Languages, MonitorSmartphone, UserRound, Volume2 } from 'lucide-react'
import { ApiError, describe, request } from './api'
import { speakCue } from './device'
import type { Identity, Prefs } from './model'
import { Dialog } from './ui'

const titles = {
  register: '注册账号', login: '登录账号', password: '修改密码',
  logout: '退出登录', clear: '清除项目记录',
}
type Action = keyof typeof titles
type Props = {
  user: Identity
  pending: boolean
  prefs: Prefs
  close: () => void
  pair: () => void
  save: (p: Prefs) => void
}

function AccountForm({ action, user, back, close }: {
  action: Action; user: Identity; back: () => void; close: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [warn, setWarn] = useState(false)
  const [confirmed, setConfirmed] = useState(false)
  const signing = action === 'register' || action === 'login'
  const creating = action === 'register' || action === 'password'
  const clear = action === 'clear'
  const title = clear && user.username ? '注销账号并清档' : titles[action]
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const fields = new FormData(e.currentTarget)
    const password = String(fields.get('password') || '')
    const username = String(fields.get('username') || '').trim()
    const next = action === 'password' ? String(fields.get('new_password')) : password
    if (creating && !next.trim()) return setError('密码不能全是空格。')
    if (creating && next !== fields.get('confirm')) return setError('两次输入的密码不一致。')
    setBusy(true)
    setError('')
    try {
      if (clear) await request('/profile', 'DELETE', user.username ? { password } : undefined)
      else if (action === 'logout') await request('/account/logout', 'POST')
      else if (action === 'password') await request('/account/password', 'PUT', { password, new_password: next })
      else if (action === 'login') await request('/account/login', 'POST', { username, password, confirm_switch: confirmed })
      else await request('/account/register', 'POST', { username, password })
      location.reload()
    } catch (e) {
      if (e instanceof ApiError && e.code === 'guest_data') setWarn(true)
      setError(describe(e))
      setBusy(false)
    }
  }
  return (
    <Dialog title={title} close={busy ? undefined : close}>
      <form className="account-form" onSubmit={submit}>
        {action === 'register' && <p>将当前{user.profile_mode === 'demo' ? '模拟' : '访客'}档案保存为个人账号。现有记录和已配对设备都会保留，请确认这些设备属于你。</p>}
        {action === 'login' && <p>在电脑和手机上登录同一账号，即可同步记录、偏好并接续练习。访客记录不会合并。</p>}
        {action === 'password' && <p>改密后，本机保持登录，其他设备需重新登录或配对。</p>}
        {action === 'logout' && <p>仅退出本机，已保存的记录和其他已登录设备会保留。</p>}
        {clear && <p>将结束练习，永久删除{user.username ? '账号和' : ''}所有关联设备的记录、设置和配对关系。此操作无法撤销。</p>}
        {signing && <label>账号名
          <input name="username" autoComplete="username" placeholder="3–32 位汉字、字母、数字或下划线"
            pattern="[a-zA-Z0-9_一-鿿]{3,32}" required maxLength={32} />
        </label>}
        {action !== 'logout' && (!clear || user.username) && <label>
          {action === 'password' || clear ? '当前密码' : '密码'}
          <input type="password" name="password" required minLength={8} maxLength={128}
            placeholder="8–128 位" autoComplete={action === 'register' ? 'new-password' : 'current-password'} />
        </label>}
        {action === 'password' && <label>新密码
          <input type="password" name="new_password" required minLength={8} maxLength={128} autoComplete="new-password" />
        </label>}
        {creating && <label>确认密码
          <input type="password" name="confirm" required minLength={8} maxLength={128} autoComplete="new-password" />
        </label>}
        {warn && <label className="agree">
          <input type="checkbox" checked={confirmed} required onChange={e => setConfirmed(e.target.checked)} />
          确认切换。如果这是最后一台访客设备，原访客记录将被永久删除。
        </label>}
        {error && <p className="error" role="alert">{error}</p>}
        <div className="actions">
          <button type="button" className="secondary" onClick={back} disabled={busy}>返回</button>
          <button type="submit" className={clear ? 'danger' : 'primary'} disabled={busy || (warn && !confirmed)}>
            {clear ? '确认清档' : action === 'logout' ? '确认退出' : action === 'password' ? '确认修改' : title}
          </button>
        </div>
      </form>
    </Dialog>
  )
}

export function Settings({ user, prefs, close, save, pair, pending }: Props) {
  const [changes, setChanges] = useState<Partial<Prefs>>({})
  const form = { ...prefs, ...changes }
  function setForm(next: Prefs) {
    setChanges(Object.fromEntries((Object.keys(next) as (keyof Prefs)[])
      .filter((key) => next[key] !== prefs[key]).map((key) => [key, next[key]])))
  }
  const [action, setAction] = useState<Action>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  useEffect(() => () => window.speechSynthesis?.cancel(), [])
  async function apply() {
    setBusy(true)
    try {
      if (Object.keys(changes).length) save(await request<Prefs>('/preferences', 'PUT', changes))
      close()
    } catch (e) {
      setError(describe(e))
      setBusy(false)
    }
  }
  if (action) return <AccountForm action={action} user={user} close={close} back={() => setAction(undefined)} />
  return (
    <Dialog title="轻养设置" close={busy ? undefined : close} wide>
      <div className="settings">
        <section className="profile-card">
          <div className="profile-name">
            <UserRound />
            <div>
              <strong>{user.username ? <span translate="no">{user.username}</span> : (user.profile_mode === 'demo' ? '模拟访客' : '访客档案')}</strong>
              <small>{user.username ? '个人档案 · 记录与偏好已同步' : '注册保留现有记录，登录后可在手机和电脑接续'}</small>
            </div>
          </div>
          <div className="options">
            {(user.username ? ['password', 'logout'] as const : ['login', 'register'] as const).map((key, index) => (
              <button key={key} className={index ? 'secondary' : 'primary'} disabled={pending}
                onClick={() => setAction(key)}>{titles[key]}</button>
            ))}
          </div>
          {pending && <p>请先结束并记录本次专注，再进行账号操作。</p>}
          <button className="line" onClick={pair}>
            <MonitorSmartphone size={19} /><span>我的设备与扫码配对</span><ChevronRight size={17} />
          </button>
        </section>
        <section>
          <h3><Languages size={19} />语言与声音</h3>
          <label className="line">界面语言
            <select value={form.language} onChange={e => setForm({ ...form, language: e.target.value as Prefs['language'] })}>
              <option translate="no" value="zh-CN">简体中文</option>
              <option translate="no" value="zh-TW">繁體中文</option>
            </select>
          </label>
          <label className="line">默认跟练方式
            <select value={form.guidance} onChange={e => setForm({ ...form, guidance: e.target.value as Prefs['guidance'] })}>
              <option value="silent">静音字幕</option>
              <option value="voice">语音引导</option>
            </select>
          </label>
          <div className="line volume">
            <label htmlFor="volume">音量 {form.voice_volume}%</label>
            <input id="volume" type="range" min={1} max={100} value={form.voice_volume}
              onChange={e => setForm({ ...form, voice_volume: Number(e.target.value) })} />
            <button className="text-button" onClick={() => {
              setNotice('')
              speakCue('跟随自己的节奏，慢慢放松。', () => setNotice('本机暂时无法播报中文，请使用静音字幕。'), form)
            }}><Volume2 size={17} />试听</button>
          </div>
          {notice && <p role="status">{notice}</p>}
        </section>
        <section>
          <h3><Bell size={18} />提醒与内容</h3>
          {([['haptics', '跟练时震动提示'], ['culture_cards', '推荐文化故事'], ['dnd_enabled', '上课 / 考试免打扰']] as const)
            .map(([key, text]) => (
              <label className="line" key={key}>
                {text}
                <input type="checkbox" checked={form[key]} onChange={e => setForm({ ...form, [key]: e.target.checked })} />
              </label>
            ))}
          {form.dnd_enabled && <>
            <div className="options">
              <label>从<input type="time" value={form.dnd_start} onChange={e => setForm({ ...form, dnd_start: e.target.value })} /></label>
              <label>至<input type="time" value={form.dnd_end} onChange={e => setForm({ ...form, dnd_end: e.target.value })} /></label>
            </div>
            <small>按 {form.timezone} 时区提醒，起止相同时全天免打扰。</small>
          </>}
        </section>
        <button className="text-button remove" disabled={pending} onClick={() => setAction('clear')}>
          {user.username ? '注销账号并清档' : '清除项目记录'}
        </button>
        <footer>
          {error && <p className="error" role="alert">{error}</p>}
          <button className="primary full" disabled={busy} onClick={apply}>保存设置</button>
        </footer>
      </div>
    </Dialog>
  )
}
