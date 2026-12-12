import { useEffect, useRef, useState } from 'react'

type Point = { x: number; y: number }
type Circle = Point & { radius: number }
type Prediction = {
  type: 'result'
  timestamp: number
  landmarks: Point[][]
}

function handCircle(points: Point[], video: HTMLVideoElement): Circle | null {
  if (points.length !== 21 || points.some(p => !Number.isFinite(p.x + p.y))) return null
  const width = video.clientWidth
  const height = video.clientHeight
  const scale = Math.max(width / video.videoWidth, height / video.videoHeight)
  const sw = video.videoWidth * scale
  const sh = video.videoHeight * scale
  // Camera and overlay share the same CSS mirror. Project the unmirrored frame once.
  const palm = [0, 5, 9, 13, 17].map(i => ({
    x: points[i].x * sw + (width - sw) / 2,
    y: points[i].y * sh + (height - sh) / 2,
  }))
  if (palm.some(p => p.x < 0 || p.x > width || p.y < 0 || p.y > height)) return null
  const span = Math.hypot(palm[1].x - palm[4].x, palm[1].y - palm[4].y)
  if (span < 0.09 * width || span > 0.85 * width) return null
  return {
    x: palm.reduce((sum, p) => sum + p.x, 0) / palm.length,
    y: palm.reduce((sum, p) => sum + p.y, 0) / palm.length,
    radius: span * 0.18,
  }
}

function drawCircle(canvas: HTMLCanvasElement, circle: Circle | null) {
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const ratio = window.devicePixelRatio || 1
  canvas.width = Math.round(canvas.clientWidth * ratio)
  canvas.height = Math.round(canvas.clientHeight * ratio)
  if (!circle) return
  ctx.scale(ratio, ratio)
  ctx.beginPath()
  ctx.arc(circle.x, circle.y, circle.radius, 0, Math.PI * 2)
  ctx.fillStyle = 'rgba(97, 236, 196, .31)'
  ctx.fill()
  ctx.lineWidth = 2.5
  ctx.shadowBlur = 7
  ctx.shadowColor = '#125a44'
  ctx.strokeStyle = '#c1ffea'
  ctx.stroke()
}

export function HandPreview({ onClose }: { onClose?: () => void }) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [message, setMessage] = useState('正在准备本机手部定位…')
  const [attempt, setAttempt] = useState(0)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    const video = videoRef.current!
    const canvas = canvasRef.current!
    let worker: Worker | undefined
    let stream: MediaStream | undefined
    let stopped = false
    let pending = false
    let frame = 0
    let previousFrame = 0
    let lastValid = 0
    let lastGeometryChange = 0
    let validCount = 0
    let prior: Circle | null = null
    let timeout: number | undefined

    function clearCircle() {
      if (prior) drawCircle(canvas, null)
      validCount = 0
      prior = null
    }

    function dispose() {
      stopped = true
      clearCircle()
      window.clearTimeout(timeout)
      cancelAnimationFrame(frame)
      worker?.terminate()
      stream?.getTracks().forEach(track => track.stop())
      video.srcObject = null
    }

    function fail(reason: string) {
      if (stopped) return
      dispose()
      setMessage(reason)
      setFailed(true)
    }

    function render(data: Prediction) {
      pending = false
      const now = performance.now()
      const points = data.landmarks
      const fresh = now - data.timestamp < 250 && data.timestamp > lastGeometryChange
      const circle = fresh && points.length === 1 ? handCircle(points[0], video) : null
      if (!circle) {
        clearCircle()
        if (points.length > 1) setMessage('画面中有多只手，请只保留一只。')
        else if (now - lastValid >= 1000) setMessage('把一只手放回画面，掌心朝向镜头。')
        return
      }
      lastValid = data.timestamp
      validCount += 1
      if (validCount < 3) return
      if (prior) {
        circle.x = circle.x * 0.4 + prior.x * 0.6
        circle.y = circle.y * 0.4 + prior.y * 0.6
      }
      prior = circle
      drawCircle(canvas, circle)
      setMessage('已找到手部，光圈仅用于构图参考。')
    }

    function tick(now: number) {
      if (stopped) return
      if (prior && now - lastValid >= 250) clearCircle()
      if (now - lastValid >= 1000 && pending) setMessage('请把一只手放入画面。')
      if (!pending && now - previousFrame >= 1000 / 12 && video.readyState >= 2) {
        pending = true
        previousFrame = now
        createImageBitmap(video).then(image => {
          if (stopped) image.close()
          else worker!.postMessage({ image, timestamp: now }, [image])
        }).catch(() => fail('画面读取失败，请检查摄像头或换用其他浏览器。'))
      }
      frame = requestAnimationFrame(tick)
    }

    async function launch() {
      if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
        fail('请通过 HTTPS 或本机 localhost 访问，才能打开摄像头。')
        return
      }
      if (typeof createImageBitmap !== 'function' || typeof OffscreenCanvas !== 'function') {
        fail('当前浏览器缺少本机追踪能力，可关闭预览继续练习。')
        return
      }
      worker = new Worker(new URL('./hand.worker.ts', import.meta.url), { type: 'module' })
      timeout = window.setTimeout(() => fail('定位模型加载超时，请检查本机模型文件。'), 20000)
      worker.onerror = () => fail('定位组件加载失败，可关闭预览继续练习。')
      worker.onmessage = async ({ data }) => {
        if (stopped) return
        if (data.type === 'result') return render(data)
        if (data.type !== 'ready') return fail('手部模型不可用，请检查资源或稍后重试。')
        window.clearTimeout(timeout)
        setMessage('请允许摄像头权限，画面只在本机处理。')
        try {
          const source = await navigator.mediaDevices.getUserMedia({
            audio: false,
            video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
          })
          if (stopped) {
            source.getTracks().forEach(t => t.stop())
            return
          }
          stream = source
          source.getVideoTracks()[0].onended = () => fail('相机已关闭，点击重试重新开启。')
          video.srcObject = source
          await video.play()
          if (stopped) return
          setMessage('请将一只手摊开，掌心朝向镜头。')
          frame = requestAnimationFrame(tick)
        } catch {
          fail('相机未开启，请检查浏览器授权和其他应用的相机占用。')
        }
      }
    }

    const resized = () => { lastGeometryChange = performance.now(); clearCircle() }
    const hidden = () => {
      if (document.hidden) fail('页面已切至后台，相机已关闭。')
    }
    const observer = new ResizeObserver(resized)
    observer.observe(video)
    document.addEventListener('visibilitychange', hidden)
    launch().catch(() => fail('当前浏览器无法启动手部定位。'))
    return () => {
      observer.disconnect()
      document.removeEventListener('visibilitychange', hidden)
      dispose()
    }
  }, [attempt])

  return (
    <section aria-label="手部参考区" style={{ width: '100%', margin: '0 auto', maxWidth: '30rem' }}>
      <div hidden={failed} style={{ position: 'relative', aspectRatio: '4 / 3', overflow: 'hidden', borderRadius: 16, transform: 'scaleX(-1)', background: '#1c3430' }}>
        <video muted playsInline ref={videoRef} style={{ width: '100%', height: '100%', display: 'block', objectFit: 'cover' }} />
        <canvas ref={canvasRef} aria-hidden style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }} />
      </div>
      <p role="status">{message}</p>
      <small>摄像头画面只在本机处理，关闭预览即停止采集。</small>
      <div style={{ display: 'flex', gap: 12, marginTop: 12 }}>
        {failed && <button type="button" onClick={() => {
          setFailed(false)
          setMessage('正在重新加载…')
          setAttempt(n => n + 1)
        }}>重试</button>}
        {onClose && <button type="button" onClick={onClose}>关闭预览</button>}
      </div>
    </section>
  )
}
