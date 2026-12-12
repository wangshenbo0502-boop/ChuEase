import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision'

async function createTracker() {
  // MediaPipe calls this hook in module workers. Keep Vite from treating the
  // packaged WASM loader in public/ as an application source import.
  Object.assign(self, { import: (url: string) => import(/* @vite-ignore */ new URL(url, self.location.origin).href) })
  const files = await FilesetResolver.forVisionTasks('/vision', true)
  const response = await fetch('/vision/hand_landmarker.task')
  if (!response.ok) throw new Error('模型不可用')
  const bytes = await response.arrayBuffer()
  const hash = await crypto.subtle.digest('SHA-256', bytes)
  const hex = Array.from(new Uint8Array(hash), x => x.toString(16).padStart(2, '0')).join('')
  if (hex !== 'fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1') {
    throw new Error('模型校验失败')
  }
  return HandLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetBuffer: new Uint8Array(bytes), delegate: 'CPU' },
    runningMode: 'VIDEO',
    numHands: 2,
    minHandDetectionConfidence: 0.6,
    minHandPresenceConfidence: 0.6,
    minTrackingConfidence: 0.6,
  })
}

createTracker().then(tracker => {
  self.onmessage = ({ data }: MessageEvent<{ image: ImageBitmap; timestamp: number }>) => {
    const { image, timestamp } = data
    try {
      const { landmarks } = tracker.detectForVideo(image, timestamp)
      self.postMessage({ type: 'result', timestamp, landmarks })
    } catch {
      self.postMessage({ type: 'error' })
    } finally {
      image.close()
    }
  }
  self.postMessage({ type: 'ready' })
}).catch(() => self.postMessage({ type: 'error' }))
