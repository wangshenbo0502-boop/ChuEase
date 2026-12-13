import { useEffect, useRef, useState } from 'react'
import { Maximize2, Minimize2, Pause, Play } from 'lucide-react'
import './lake.css'

type Engine = ReturnType<typeof import('./lake').createLake>

export function LakeStage({
  immersive = false,
  inactive = false,
  hold = false,
  compact = false,
}: {
  immersive?: boolean
  inactive?: boolean
  hold?: boolean
  compact?: boolean
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [state, setState] = useState<'loading' | 'drawn' | 'fallback'>('loading')
  const [motion, setMotion] = useState(() => !matchMedia('(prefers-reduced-motion: reduce)').matches)
  const animate = useRef(false)
  const invalidate = useRef<() => void>(() => {})
  useEffect(() => {
    const query = matchMedia('(prefers-reduced-motion: reduce)')
    const change = () => setMotion(!query.matches)
    query.addEventListener('change', change)
    return () => query.removeEventListener('change', change)
  }, [])
  useEffect(() => {
    animate.current = motion && !inactive && !hold
    invalidate.current()
  }, [motion, inactive, hold])
  useEffect(() => {
    const el = canvas.current!
    let engine: Engine | undefined,
      closed = false,
      visible = false,
      frame = 0,
      last = 0,
      elapsed = 0,
      failed = false
    const schedule = () => {
      if (closed || failed || !visible || document.hidden || !engine || !animate.current || frame) return
      frame = requestAnimationFrame(tick)
    }
    function tick(now: number) {
      frame = 0
      if (!animate.current || document.hidden || !visible || closed || failed || !engine) return
      if (now - last >= 1000 / 24) {
        elapsed += Math.min(0.1, (now - last) / 1000)
        last = now
        engine.draw(elapsed)
      }
      schedule()
    }
    function fallback() {
      failed = true
      if (!closed) setState('fallback')
    }
    function resize() {
      if (!engine || closed || failed || !el.clientWidth || !el.clientHeight) return
      engine.resize(el.clientWidth, el.clientHeight)
      engine.draw(elapsed)
    }
    const dimensions = new ResizeObserver(resize)
    const viewport = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting
      if (visible) schedule()
    })
    el.addEventListener('webglcontextlost', fallback)
    document.addEventListener('visibilitychange', schedule)
    invalidate.current = schedule
    dimensions.observe(el)
    viewport.observe(el)
    const gl = el.getContext('webgl2', { antialias: true, powerPreference: 'low-power' })
    if (!gl) fallback()
    else {
      const textures = Promise.all(
        ['ink', 'stone'].map(async (name) => {
          const image = new Image()
          image.src = '/art/lake-' + name + '.webp'
          await image.decode()
          return image
        }),
      )
      Promise.all([import('./lake'), textures])
        .then(([{ createLake }, images]) => {
          if (closed) return
          engine = createLake(el, images)
          resize()
          if (!failed) setState('drawn')
          schedule()
        })
        .catch(fallback)
    }
    return () => {
      closed = true
      invalidate.current = () => {}
      dimensions.disconnect()
      viewport.disconnect()
      el.removeEventListener('webglcontextlost', fallback)
      document.removeEventListener('visibilitychange', schedule)
      cancelAnimationFrame(frame)
      engine?.dispose()
      gl?.getExtension('WEBGL_lose_context')?.loseContext()
    }
  }, [])
  return (
    <div
      className={'lake ' + (immersive ? 'immersive' : compact ? 'compact' : 'gallery')}
      data-render={state}
    >
      <canvas ref={canvas} role="img" aria-label="竹影映湖，临水石台与远山亭榭" />
      {!compact && (
        <div className="lake-name">
          <b>云水台</b>
          <span>杵韵</span>
        </div>
      )}
      <div className="lake-controls">
        {state === 'fallback' && <small>静态景色</small>}
        {state === 'drawn' && !hold && (
          <button aria-label={motion ? '暂停景色' : '播放景色'} onClick={() => setMotion(!motion)}>
            {motion ? <Pause size={17} /> : <Play size={17} />}
          </button>
        )}
        {!compact && (
          <a
            href={immersive ? '#culture' : '#lake'}
            aria-label={immersive ? '返回文化小馆' : '展开云水台'}
          >
            {immersive ? <Minimize2 size={18} /> : <Maximize2 size={18} />}
            {immersive ? '返回' : '展开'}
          </a>
        )}
      </div>
    </div>
  )
}
