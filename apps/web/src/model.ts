import cues from '../../../services/coach/cues.json'
import { CloudMoon, Eye, UnfoldHorizontal, Wind } from 'lucide-react'

export const lessons = {
  chu_rhythm: {
    route: 'chu',
    title: '杵针轻养',
    name: '空中点叩',
    image: '/art/chu.webp',
    description: '跟着轻拍与回旋的节律，活动指尖。',
    cue: '手指轻动',
    origin: '从点叩到运转',
    source: '中国非物质文化遗产网',
    href: 'https://www.ihchina.cn/project_details/23825.html',
    story:
      '在巴蜀传承的中医诊疗法（李仲愚杵针疗法）中，七曜混元杵是代表性器具之一。点叩有起落，运转走弧线。这里借用两种节律，把动作缩小到指尖，在空中就能完成。',
    steps: cues.lessons.chu_rhythm,
  },
  taiji_cloud: {
    route: 'taiji',
    title: '太极轻养',
    name: '坐姿云手',
    image: '/art/taiji.webp',
    description: '双手缓缓划弧，在一开一合间放松。',
    cue: '舒缓节奏',
    origin: '云手为什么像云',
    source: '国家体育总局',
    href: 'https://www.sport.gov.cn/n14471/n14504/n14534/c29134162/content.html',
    story:
      '云手是二十四式太极拳中的一式。看双手交替划弧，一手渐起，一手渐落，像云在山间相遇又分开。校园版把弧线缩小到身前，坐在稳固的椅子上也能体会这种连贯。',
    steps: cues.lessons.taiji_cloud,
  },
  baduanjin_lift: {
    route: 'baduanjin',
    title: '八段锦轻养',
    name: '坐姿托举',
    image: '/art/ba.webp',
    description: '随双掌轻托、缓落，舒展久坐的肩背。',
    cue: '轻柔舒展',
    origin: '从八段锦的第一式说起',
    source: '国家体育总局',
    href: 'https://www.sport.gov.cn/n20001280/n20001265/n20067611/c20106840/content.html',
    story:
      '八段锦的第一式名叫“两手托天理三焦”。这个名字描绘了两手向上托起的动作。这里取托起、缓落的意象，改为坐姿小幅度练习，把活动空间留在身前。',
    steps: cues.lessons.baduanjin_lift,
  },
  quiet_rest: {
    route: 'any',
    title: '静默休息',
    name: '离屏小憩',
    image: '/art/hero.webp',
    description: '让眼睛暂时离开屏幕。',
    cue: '无需动作',
    steps: cues.lessons.quiet_rest,
  },
  unwind: {
    route: 'any',
    title: '睡前放松',
    name: '晚间静息',
    image: '/art/hero.webp',
    description: '留一点时间，安静下来。',
    cue: '无需动作',
    steps: cues.lessons.unwind,
  },
}
export type Plan = keyof typeof lessons
export const routes = ['chu_rhythm', 'taiji_cloud', 'baduanjin_lift'] as const
export const stages = cues.stages
export const moods = [
  { id: 'neck', label: '肩颈发紧', icon: UnfoldHorizontal },
  { id: 'eyes', label: '眼睛疲劳', icon: Eye },
  { id: 'tired', label: '有点困倦', icon: CloudMoon },
  { id: 'tense', label: '心情紧绷', icon: Wind },
]
export const ratings = { better: '轻松多了', neutral: '一般', no_change: '无明显变化', skipped: '跳过' }
export type Rating = keyof typeof ratings
export type Device = { id: string; name: string; type: string }
export type Identity = {
  device: Device
  profile_mode: 'real' | 'demo'
  profile_id: string
  csrf_token: string
}
export type Choice = { plan_id: Plan; title: string; reason: string; modes: string[] }
export type Recommendation = {
  id: string
  decision: 'choices' | 'skip' | 'stop' | 'clarify'
  message: string
  choices: Choice[]
}
export type Session = {
  id: string
  plan_id: Plan
  mode: string
  owner_device: string
  revision: number
  elapsed_ms: number
  state: 'ready' | 'running' | 'paused' | 'completed' | 'stopped' | 'safety_stopped'
  running_since: string | null
  server_time: string
}
export type Prefs = {
  dnd_enabled: boolean
  dnd_start: string
  dnd_end: string
  timezone: string
  haptics: boolean
  culture_cards: boolean
}
export type Insights = {
  sessions: number
  completed: number
  minutes: number
  positive_7d: number
  by_plan: Partial<Record<Plan, number>>
}
export type Observation = {
  kind: 'sleep_min' | 'heart_avg' | 'steps' | 'focus_min'
  value: number
  unit: string
  source: string
  origin: string
  start: string
  end: string
  quality_note?: string
}
export type Entry = {
  id: string
  type: 'observation' | 'session' | 'feedback'
  at: string
  plan_id?: Plan
  state?: Session['state']
  rating?: Rating
  observation?: Observation
  elapsed_ms?: number
  profile_mode: string
  session_id?: string
}

export function day(date = new Date()) {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-')
}
export function clock(seconds: number) {
  const parts = [Math.floor(seconds / 60), Math.floor(seconds % 60)]
  return parts.map((part) => String(part).padStart(2, '0')).join(':')
}
export function quiet(prefs: Prefs) {
  if (!prefs.dnd_enabled) return false
  const time = new Date().toLocaleTimeString('en-GB', {
    timeZone: prefs.timezone,
    hour: '2-digit',
    minute: '2-digit',
  })
  return prefs.dnd_start < prefs.dnd_end
    ? time >= prefs.dnd_start && time < prefs.dnd_end
    : time >= prefs.dnd_start || time < prefs.dnd_end
}
