export { HandPreview } from './HandPreview'

export function speakCue(text: string, unavailable: () => void) {
  if (!window.speechSynthesis || !window.SpeechSynthesisUtterance) return unavailable()
  try {
    const voices = speechSynthesis.getVoices()
    // An empty list can also mean the browser is still loading its voices.
    if (voices.length && !voices.some((voice) => /^zh([-_]|$)/i.test(voice.lang))) return unavailable()
    const utterance = new SpeechSynthesisUtterance(text)
    utterance.lang = 'zh-CN'
    utterance.rate = 0.89
    utterance.onerror = ({ error }) => {
      if (error !== 'canceled' && error !== 'interrupted') unavailable()
    }
    speechSynthesis.cancel()
    speechSynthesis.speak(utterance)
  } catch {
    unavailable()
  }
}
export function pulseCue() {
  return navigator.vibrate?.([45, 140, 45]) ?? false
}
export function stopCues() {
  window.speechSynthesis?.cancel()
  navigator.vibrate?.(0)
}

type Recognition = {
  lang: string
  continuous: boolean
  interimResults: boolean
  onresult: (event: {
    resultIndex: number
    results: ArrayLike<ArrayLike<{ transcript: string }>>
  }) => void
  onerror: (event: { error: string }) => void
  onend: () => void
  start: () => void
  abort: () => void
}
type Recognizer = new () => Recognition
const speechWindow = window as Window & {
  SpeechRecognition?: Recognizer
  webkitSpeechRecognition?: Recognizer
}
const Speech = speechWindow.SpeechRecognition || speechWindow.webkitSpeechRecognition
export const canListen = () => !!Speech && window.isSecureContext

export function listenForStop(stop: (risk: boolean) => void, error: (msg: string) => void) {
  if (!Speech) {
    error('当前浏览器不支持语音识别。')
    return () => {}
  }
  const mic = new Speech()
  mic.lang = 'zh-CN'
  mic.continuous = true
  mic.interimResults = true
  let active = true
  mic.onresult = (e) => {
    if (!active) return
    const text = Array.from(e.results)
      .slice(e.resultIndex)
      .map((item) => item[0].transcript)
      .join('')
      .replace(/\s/g, '')
    const risk = /头晕|疼|痛|麻木|发麻|无力|红肿|外伤|发烧|发热|不舒服|不适|喘不上气|胸闷|呼吸困难/.test(
      text,
    )
    if (risk || /停|结束|别练了/.test(text)) {
      active = false
      stop(risk)
    }
  }
  mic.onerror = (event) => {
    if (active) error(event.error === 'not-allowed'
      ? '未获麦克风或语音识别权限，请使用停止按钮。'
      : '语音识别不可用，请使用停止按钮。')
    active = false
  }
  mic.onend = () => {
    if (active) error('语音喊停已关闭，请重新开启或用按钮停止。')
  }
  try {
    mic.start()
  } catch {
    error('麦克风无法启动。')
  }
  return () => {
    active = false
    mic.abort()
  }
}

export async function connectCoach(
  ticket: { url: string; token: string },
  stop: (risk: boolean) => void,
  status: (msg: string) => void,
  disconnected: () => void,
  signal: AbortSignal,
) {
  const { Room, RoomEvent, Track } = await import('livekit-client')
  signal.throwIfAborted()
  const room = new Room()
  let closed = false
  let timeout: number | undefined
  const nodes = new Set<HTMLMediaElement>()
  const release = () => {
    if (closed) return
    closed = true
    signal.removeEventListener('abort', release)
    clearTimeout(timeout)
    for (const node of nodes) {
      node.pause()
      node.remove()
    }
    nodes.clear()
    void room.disconnect(true)
  }
  signal.addEventListener('abort', release, { once: true })
  const fail = () => {
    if (closed) return
    release()
    disconnected()
  }
  room.on(RoomEvent.TrackSubscribed, (track, _publication, sender) => {
    if (closed || sender.identity !== 'chuease-coach' || track.kind !== Track.Kind.Audio) return
    clearTimeout(timeout)
    const audio = track.attach()
    nodes.add(audio)
    document.body.appendChild(audio)
    void audio.play().catch(() => status('浏览器阻止了语音播放，请检查声音设置。'))
    status('已连接实时语音陪练')
  })
  room.on(RoomEvent.TrackUnsubscribed, (track) =>
    track.detach().forEach((node) => {
      node.remove()
      nodes.delete(node)
    }),
  )
  room.on(RoomEvent.DataReceived, (bytes, sender, _kind, topic) => {
    if (topic !== 'chuease.control' || sender?.identity !== 'chuease-coach') return
    const action = new TextDecoder().decode(bytes)
    if (!closed && (action === 'stop' || action === 'risk_stop')) stop(action === 'risk_stop')
  })
  room.on(RoomEvent.Disconnected, fail)
  room.on(RoomEvent.ParticipantDisconnected, (participant) => {
    if (participant.identity === 'chuease-coach') fail()
  })
  try {
    await room.connect(ticket.url, ticket.token)
    signal.throwIfAborted()
    await room.localParticipant.setMicrophoneEnabled(true)
    if (closed) {
      await room.disconnect(true)
      throw new Error('通话已取消')
    }
    if (!nodes.size) {
      status('已连接语音房间，等待陪练加入。')
      timeout = window.setTimeout(fail, 10000)
    }
    return release
  } catch (error) {
    release()
    throw error
  }
}
