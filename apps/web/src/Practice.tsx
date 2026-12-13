import { useEffect, useRef, useState } from 'react'
import {
  Camera,
  Mic,
  MonitorSmartphone,
  Pause,
  Phone,
  Play,
  ShieldAlert,
  Square,
  Volume2,
  VolumeX,
} from 'lucide-react'
import { ApiError, describe, request } from './api'
import {
  clock,
  lessons,
  ratings,
  stages,
  type Identity,
  type Prefs,
  type Rating,
  type Session,
} from './model'
import {
  canListen,
  connectCoach,
  HandPreview,
  listenForStop,
  pulseCue,
  speakCue,
  stopCues,
} from './device'
import { Dialog } from './ui'
import { LakeStage } from './scene/LakeStage'

type Props = {
  session: Session
  user: Identity
  prefs: Prefs
  update: (s: Session) => void
  close: () => void
  transfer: () => void
  saved: () => void
}
export function isActive(s: Session) {
  return ['running', 'ready', 'paused'].includes(s.state)
}
// A blocked or full storage area must never prevent a local stop or its network request.
const unsaved = new Map<string, string>()
export function pendingStop(id: string) {
  if (unsaved.has(id)) return unsaved.get(id)
  try {
    const action = localStorage.getItem('cy.stop.' + id)
    return action === 'risk_stop' || action === 'stop' ? action : null
  } catch {
    return null
  }
}
function storeStop(id: string, action: string | null) {
  unsaved.delete(id)
  try {
    if (action) localStorage.setItem('cy.stop.' + id, action)
    else localStorage.removeItem('cy.stop.' + id)
  } catch {
    if (action) unsaved.set(id, action)
  }
}
function position(s: Session) {
  const diff = s.running_since ? Date.parse(s.server_time) - Date.parse(s.running_since) : 0
  return Math.min(180000, s.elapsed_ms + Math.max(0, diff))
}
export function send(s: Session, action: string, extra: Record<string, unknown> = {}) {
  return request<Session>('/sessions/' + s.id + '/commands', 'POST', {
    expected_revision: s.revision,
    action,
    ...extra,
  })
}
export function Practice({ session: s, user, prefs, update, close, transfer, saved }: Props) {
  const lesson = lessons[s.plan_id]
  const owner = s.owner_device === user.device.id
  const [ms, setMs] = useState(() => position(s))
  const [voice, setVoice] = useState(s.mode === 'voice')
  const [camera, setCamera] = useState(false)
  const [listen, setListen] = useState(false)
  const [calling, setCalling] = useState(false)
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [cut, setCut] = useState(() => !!pendingStop(s.id))
  const [blocked, setBlocked] = useState(() => pendingStop(s.id) === 'risk_stop')
  const [consent, setConsent] = useState('')
  const [retry, setRetry] = useState('')
  const interrupted = useRef(false)
  const disconnect = useRef<() => void>(undefined)
  const epoch = useRef(0)
  const playing = owner && s.state === 'running' && !cut
  const stage = stages.filter((second) => second * 1000 <= ms).length - 1
  const [headline, detail] = lesson.steps[stage]
  function silence() {
    interrupted.current = true
    epoch.current++
    stopCues()
    disconnect.current?.()
    disconnect.current = undefined
    setCamera(false)
    setCalling(false)
    setListen(false)
    setCut(true)
    setConsent('')
  }
  useEffect(
    () => () => {
      epoch.current++
      stopCues()
      disconnect.current?.()
    },
    [],
  )
  useEffect(() => {
    if (!owner || !isActive(s) || s.state === 'paused') silence()
    if (s.state !== 'running') setMs(s.elapsed_ms)
  }, [s.state, owner, s.elapsed_ms])
  useEffect(() => {
    if (retry !== 'pause' || !owner || pendingStop(s.id)) return
    if (s.state === 'paused') {
      setRetry('')
      setNotice('进度已同步，准备好后再继续。')
      return
    }
    // A short outage can end before the server lease expires.
    const confirmPause = () => void act('pause')
    window.addEventListener('online', confirmPause)
    return () => window.removeEventListener('online', confirmPause)
  }, [s.id, s.state, owner, retry])
  async function act(action: string) {
    const stopping = action === 'stop' || action === 'risk_stop'
    const queued = pendingStop(s.id)
    if (queued && action !== queued && action !== 'risk_stop') return
    if (stopping || action === 'pause' || action === 'finish') silence()
    if (action === 'risk_stop') setBlocked(true)
    setNotice('')
    setBusy(true)
    if (stopping) storeStop(s.id, action)
    try {
      const next = await send(s, action)
      if (!stopping && pendingStop(s.id)) return
      setRetry('')
      if ((action === 'start' || action === 'resume') && !pendingStop(s.id)) {
        interrupted.current = false
        setCut(false)
      }
      update(next)
      return true
    } catch (e) {
      if (!stopping && pendingStop(s.id)) return
      if (e instanceof ApiError && e.status === 409) {
        const latest = await request<Session>('/sessions/' + s.id).catch(() => null)
        if (latest) {
          update(latest)
          if (action === 'finish' && latest.state === 'running') {
            interrupted.current = false
            setCut(false)
            return
          }
          if (latest.state === 'paused' && action === 'pause') {
            setRetry('')
            return true
          }
        }
      }
      setNotice(describe(e))
      if (stopping || action === 'pause' || action === 'finish') setRetry(action)
    } finally {
      setBusy(false)
    }
  }
  useEffect(() => {
    if (!isActive(s)) {
      storeStop(s.id, null)
      return
    }
    const syncStop = () => {
      const action = pendingStop(s.id)
      if (action) void act(action)
    }
    syncStop()
    window.addEventListener('online', syncStop)
    return () => window.removeEventListener('online', syncStop)
  }, [s.id, s.state])
  useEffect(() => {
    if (!playing) return
    const base = performance.now() - position(s)
    let inFlight = false
    const timer = window.setInterval(() => {
      if (interrupted.current) return
      const next = Math.min(180000, performance.now() - base)
      setMs(next)
      if (next >= 180000) void act('finish')
    }, 200)
    const heartbeat = window.setInterval(async () => {
      if (interrupted.current || inFlight) return
      inFlight = true
      try {
        const next = await send(s, 'heartbeat', {
          elapsed_ms: Math.min(180000, Math.floor(performance.now() - base)),
        })
        if (next.state !== 'running' || next.owner_device !== user.device.id) update(next)
      } catch {
        if (!interrupted.current) {
          silence()
          setRetry('pause')
          setNotice('连接中断，已暂停。请恢复网络后同步进度。')
        }
      } finally {
        inFlight = false
      }
    }, 3000)
    const pause = () => {
      if (!interrupted.current) void act('pause')
    }
    const hidden = () => {
      if (document.hidden) pause()
    }
    document.addEventListener('visibilitychange', hidden)
    window.addEventListener('offline', pause)
    window.addEventListener('pagehide', pause)
    hidden()
    return () => {
      clearInterval(timer)
      clearInterval(heartbeat)
      document.removeEventListener('visibilitychange', hidden)
      window.removeEventListener('offline', pause)
      window.removeEventListener('pagehide', pause)
    }
  }, [playing, s.id, s.revision])
  useEffect(() => {
    if (!playing || interrupted.current) return
    let current = true
    if (voice && !calling)
      speakCue(headline + '。' + detail, () => {
        if (current && !interrupted.current) {
          setVoice(false)
          setNotice('此设备无法播报中文，请查看字幕。')
        }
      }, prefs)
    return () => {
      current = false
      window.speechSynthesis?.cancel()
    }
  }, [playing, stage, voice, calling, prefs.voice_volume, prefs.language])
  useEffect(() => {
    if (!playing || interrupted.current || !prefs.haptics) return
    if (!pulseCue()) setNotice('当前设备不支持震动，请按字幕节奏练习。')
    return () => { navigator.vibrate?.(0) }
  }, [playing, stage, prefs.haptics])
  useEffect(() => {
    if (!playing || !listen) return
    return listenForStop(
      (risk) => void act(risk ? 'risk_stop' : 'stop'),
      (msg) => {
        setNotice(msg)
        setListen(false)
      },
    )
  }, [listen, playing])
  async function callCoach() {
    setConsent('')
    setListen(false)
    const at = ++epoch.current
    const controller = new AbortController()
    disconnect.current = () => controller.abort()
    setCalling(true)
    try {
      const ticket = await request<{ url: string; token: string }>(
        '/sessions/' + s.id + '/rtc-token',
        'POST',
        { audio_consent: true, video_consent: false },
      )
      if (at !== epoch.current) return
      const release = await connectCoach(
        ticket,
        (risk) => void act(risk ? 'risk_stop' : 'stop'),
        (msg) => {
          if (at === epoch.current) setNotice(msg)
        },
        (reason) => {
          if (at === epoch.current) {
            void act('pause')
            setNotice(reason + '。练习已暂停。')
          }
        },
        controller.signal,
      )
      if (at !== epoch.current) {
        release()
        return
      }
      disconnect.current = release
      stopCues()
    } catch (e) {
      if (at !== epoch.current) return
      controller.abort()
      setCalling(false)
      disconnect.current = undefined
      setNotice(e instanceof ApiError ? e.message : '通话未连接，可继续使用字幕或本机语音。')
    }
  }
  async function saveFeedback(value: Rating) {
    setBusy(true)
    try {
      await request('/sessions/' + s.id + '/feedback', 'PUT', { rating: value })
      saved()
    } catch (e) {
      setNotice(describe(e))
      setBusy(false)
    }
  }
  if (s.state === 'safety_stopped' || blocked)
    return (
      <Dialog title="练习已停止">
        <p>
          请放下手边物品，联系校医或医疗机构。如果突然出现一侧无力、言语不清等情况，请立即联系当地急救服务，并请身边的人协助。
        </p>
        {notice && <p role="alert">{notice}</p>}
        <button
          className="primary full"
          disabled={busy}
          onClick={() => (isActive(s) ? act('risk_stop') : close())}
        >
          {isActive(s) ? '同步停止状态' : '我知道了'}
        </button>
      </Dialog>
    )
  if (!isActive(s))
    return (
      <Dialog title={s.state === 'completed' ? '完成三分钟轻养' : '本次练习已结束'} close={close}>
        <p>
          {lesson.title} · {clock(Math.floor(s.elapsed_ms / 1000))}
        </p>
        <h3>现在感觉怎么样？</h3>
        <div className="rows">
          {Object.entries(ratings).map(([key, label]) => (
            <button
              disabled={busy}
              className={key === 'skipped' ? 'text-button' : 'selector'}
              key={key}
              onClick={() => saveFeedback(key as Rating)}
            >
              {label}
            </button>
          ))}
        </div>
        {notice && <p className="error">{notice}</p>}
      </Dialog>
    )
  if (!owner)
    return (
      <Dialog title="已在另一台设备接续" close={close}>
        <p>
          {lesson.title} · {lesson.name}，请在接收设备上继续。
        </p>
        <button className="primary full" onClick={close}>
          回到首页
        </button>
        <button className="danger full" onClick={() => act('risk_stop')}>
          我不舒服，停止练习
        </button>
      </Dialog>
    )
  return (
    <Dialog
      title={lesson.title + ' · ' + lesson.name}
      close={s.state === 'paused' && !pendingStop(s.id) ? close : undefined}
      wide
    >
      <div className="practice">
        {lesson.route !== 'any' && !camera && <LakeStage compact hold={!playing} />}
        <div className="time-left">{clock(Math.ceil((180000 - ms) / 1000))}</div>
        <div className="segments">
          {stages.map((start, i) => (
            <i key={start} style={{ flex: (stages[i + 1] || 180) - start }}>
              <span
                style={{
                  width:
                    Math.min(
                      100,
                      Math.max(0, ((ms / 1000 - start) / ((stages[i + 1] || 180) - start)) * 100),
                    ) + '%',
                }}
              />
            </i>
          ))}
        </div>
        <div aria-live="polite">
          <small>
            {playing ? '第 ' + (stage + 1) + ' / 5 段' : s.state === 'ready' ? '准备开始' : '已暂停'}
          </small>
          <h2>{headline}</h2>
          <p>{detail}</p>
        </div>
        <div className="stage-next">
          <span>本段还剩 {Math.ceil((stages[stage + 1] ?? 180) - ms / 1000)} 秒</span>
          <span>{lesson.steps[stage + 1] ? '接下来 · ' + lesson.steps[stage + 1][0] : '最后一段'}</span>
        </div>
        <div className="actions">
          <button
            className="primary"
            disabled={busy}
            onClick={() => act(retry || (playing ? 'pause' : s.state === 'ready' ? 'start' : 'resume'))}
          >
            {playing ? <Pause /> : <Play />}
            {retry ? '重新同步' : playing ? '暂停' : s.state === 'ready' ? '开始' : '继续练习'}
          </button>
          <button className="secondary" onClick={() => act('stop')}>
            <Square />
            结束
          </button>
        </div>
        <button className="danger" onClick={() => act('risk_stop')}>
          <ShieldAlert size={19} />
          我不舒服，立即停止
        </button>
        {camera && <HandPreview onClose={() => setCamera(false)} />}
        <div className="tools">
          <button disabled={calling} onClick={() => setVoice(!voice)} aria-pressed={voice}>
            {voice ? <Volume2 /> : <VolumeX />}
            {voice ? '语音开' : '静音'}
          </button>
          {playing && s.plan_id === 'chu_rhythm' && (
            <button aria-pressed={camera} onClick={() => setCamera(!camera)}>
              <Camera />
              掌部预览
            </button>
          )}
          {playing && canListen() && !calling && (
            <button
              onClick={() => {
                if (listen) setListen(false)
                else setConsent('listen')
              }}
              aria-pressed={listen}
            >
              <Mic />
              语音喊停
            </button>
          )}
          {playing && s.mode === 'voice' && (
            <button
              onClick={() => {
                if (calling) {
                  epoch.current++
                  disconnect.current?.()
                  disconnect.current = undefined
                  setCalling(false)
                  setNotice('通话已结束')
                } else setConsent('rtc')
              }}
            >
              <Phone />
              {calling ? '挂断通话' : '实时陪练'}
            </button>
          )}
          <button
            disabled={busy || !!pendingStop(s.id)}
            onClick={async () => {
              if (!playing || (await act('pause'))) transfer()
            }}
          >
            <MonitorSmartphone />
            换设备
          </button>
        </div>
        {consent && (
          <div className="note">
            <p>
              {consent === 'rtc'
                ? '麦克风音频将发给当前部署的 LiveKit 和 OpenAI 语音识别服务，用来回应和识别停止指令。可随时挂断。'
                : '说“停止”可结束练习。浏览器语音识别可能由浏览器的云服务处理音频。'}
            </p>
            <button
              className="secondary"
              onClick={() => {
                if (consent === 'rtc') void callCoach()
                else {
                  setListen(true)
                  setConsent('')
                }
              }}
            >
              同意并开启
            </button>{' '}
            <button className="text-button" onClick={() => setConsent('')}>
              取消
            </button>
          </div>
        )}
        {notice && (
          <p className={calling ? 'note' : 'error'} role="status">
            {notice}
          </p>
        )}
      </div>
    </Dialog>
  )
}
