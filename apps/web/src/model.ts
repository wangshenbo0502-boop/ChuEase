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
    theme: '杵针 · 巴蜀医脉',
    reference: '中国非物质文化遗产网《中医诊疗法（李仲愚杵针疗法）》',
    chapters: [
      ['一门家学，走出川西', '李仲愚在家传经验的基础上，整理出一套有专门器具和手法的杵针疗法。这门技艺从家族传习走向师徒相授。如今，成都中医药大学附属医院（四川省中医医院）承担这一非遗项目的保护工作。'],
      ['杵与笔，名字里藏着什么', '四种器具中，三种称为杵，另一种叫奎星笔。把七曜混元杵、五星三台杵与金刚杵的名字并排读，能看到古人以星象、数目来命名器物的习惯。器形的设计也融入了易学中的数理观念。'],
      ['五个动词，五种节奏', '点叩让人想到短促的鼓点，升降有上下的方向，开阖像门扇的启闭，运转画出圆弧，分理则像把丝缕分开。把这些传统手法的名称读成一串动词，便能听出轻重、往复和停顿。'],
    ],
    story:
      '2021 年，四川申报的“中医诊疗法（李仲愚杵针疗法）”列入第五批国家级非遗代表性项目名录。七曜混元杵、五星三台杵和奎星笔都是传统器具，点叩与运转则是手法的名称。',
    adaptation: '把点叩的起落留给食指，把运转的弧线缩成一个小圈。两次轻点之间可以停一停。全程指尖悬空，放下笔帽和其他物品，不接触身体。',
    question: '为什么只动一根手指？',
    answer: '图书馆座位窄，动作缩小后，前臂就能放松地靠在桌边。也可以换另一只手，或只看节拍。',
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
    theme: '太极拳 · 动静相生',
    reference: '中国非物质文化遗产网「太极拳」专题、国家体育总局转载的青岛奥帆中心展演报道',
    chapters: [
      ['从陈家沟到海边', '十七世纪中叶，太极拳在河南温县陈家沟形成。随着拳师授徒和人群迁徙，各地发展出风格不同的拳架。有人在院落里两人推手，也有人在公园里列队走一套拳。'],
      ['圆弧里看虚实', '云手的趣味在交接处。一只手从身前掠过，另一只手已经从下方接续上来。视线沿着手的弧线走，还能发现躯干在转、重心在移。双脚轮流承重，拳里所讲的“虚”和“实”就在此消彼长。'],
      ['从一双手到一片云', '在青岛浮山湾畔的集体展演中，从起势到野马分鬃，再到揽雀尾、云手，口令把许多人的步调合在一起。近看，手臂交替划圆，远看，整排衣袖一层层起伏，像一片慢慢移过海面的云。'],
    ],
    story:
      '2025 年青岛奥帆中心的太极拳展演里，练习者跟随二十四式太极拳的口令一起转身云手。报道写到衣袖随动作起伏。把目光移到一双手上，也能看到一手渐起、一手渐落的连贯变化。',
    adaptation: '保留左右划弧和高低交替，改成坐姿。双手回到身前时，稍停片刻再换方向，弧线可以小到只在书本上方移动。',
    question: '左右总是跟反，怎么办？',
    answer: '先留意双手一高一低。从自己顺手的一边开始，回到中间再换边，不用追赶口令。',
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
    theme: '八段锦 · 导引与歌诀',
    reference: '国家体育总局健身气功管理中心八段锦源流资料、国家体育总局八段锦定式动作图解',
    chapters: [
      ['为何称为“锦”', '织锦由经纬交错而成，花纹一段连着一段。八段锦借用这个形象来形容一套导引动作。每段各有姿态，连起来又有共同的节拍，仿佛铺开一幅长锦。'],
      ['宋人的图景', '南宋《道枢》中的《众妙篇》已经写到仰掌、射雕和回顾等姿态。古籍里出现的动作与今天所见相互呼应。此后不同传本各有取舍，既有坐着练的坐式，也有站立的立式。'],
      ['用八个画面记住一套功法', '从托天、弯弓到单举，双手由对称转为一左一右。接下来的回望和摇头摆尾把目光引向身后。攀足时画面向下收拢，攥拳时又向前展开，最后以脚跟起落收尾。歌诀把每段最鲜明的画面留在名字里，便于口耳相传。'],
    ],
    story:
      '八段锦的第一式名叫“两手托天理三焦”。接着的第二式借用拉弓的形象，第三式则写到单手上举。读这些名字，可以先想想双手是一起移动，还是左右分开。八个动作各有一幅画面，串起来就像一卷织锦。',
    adaptation: '从第一式取“双手向上托”的意象。坐着把手掌从腿上轻托起来，沿原路放回去，留一点时间再重复。三分钟里也给回落和休息留了位置。',
    question: '要把手举过头顶吗？',
    answer: '不用。课桌前只需在自己觉得舒服的高度停下，手掌离开腿面一点也可以。',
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
  username: string | null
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
  guidance: 'silent' | 'voice'
  voice_volume: number
  language: 'zh-CN' | 'zh-TW'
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
  current_rating?: Exclude<Rating, 'skipped'>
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
