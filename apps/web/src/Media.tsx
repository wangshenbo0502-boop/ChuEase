import { useEffect, useState } from 'react'
import type { Plan } from './model'

type Asset = {
  id: string
  plan_id: string
  approved: boolean
  version: string
  src: string
  poster?: string
  sha256: string
  captions?: string
  rights_ref: string
}
function sameOrigin(url: string) {
  const parsed = new URL(url, location.origin)
  if (parsed.origin !== location.origin || !parsed.pathname.startsWith('/media/'))
    throw Error('无效素材路径')
  return parsed.href
}
export function Media({ plan }: { plan: Plan }) {
  const [video, setVideo] = useState<{ url: string; captions?: string; poster?: string }>()
  const [label, setLabel] = useState('白模演示待导入')
  useEffect(() => {
    const controller = new AbortController()
    let localUrl: string | undefined
    async function load() {
      const manifest = await fetch('/media/manifest.json', { signal: controller.signal }).then((r) =>
        r.json(),
      )
      const asset: Asset | undefined = manifest.assets.find(
        (a: Asset) => a.plan_id === plan && a.approved === true && a.rights_ref && a.version,
      )
      if (!asset) return
      const file = await fetch(sameOrigin(asset.src), { signal: controller.signal })
      if (!file.ok) throw Error()
      const blob = await file.blob()
      const hash = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())
      const hex = Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('')
      if (hex !== asset.sha256.toLowerCase()) throw Error()
      if (controller.signal.aborted) return
      localUrl = URL.createObjectURL(blob)
      setVideo({
        url: localUrl,
        captions: asset.captions && sameOrigin(asset.captions),
        poster: asset.poster && sameOrigin(asset.poster),
      })
    }
    load().catch(() => {
      if (!controller.signal.aborted) setLabel('白模演示暂不可用')
    })
    return () => {
      controller.abort()
      if (localUrl) URL.revokeObjectURL(localUrl)
    }
  }, [plan])
  return video ? (
    <video
      controls
      playsInline
      poster={video.poster}
      src={video.url}
      onError={() => {
        setVideo(undefined)
        setLabel('白模演示暂不可用')
      }}
    >
      {video.captions && (
        <track kind="captions" src={video.captions} srcLang="zh" label="中文" default />
      )}
    </video>
  ) : (
    <small>{label}</small>
  )
}
