// Generated once per scene. Texture space is the view slope of the far shore.
// The same landscape is sampled in the lake reflection.
export function random(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
}

function surface(w: number, h: number) {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  return canvas.getContext('2d')!
}

function grain(ctx: CanvasRenderingContext2D, rand: () => number, amount: number) {
  const { width, height } = ctx.canvas
  const image = ctx.getImageData(0, 0, width, height)
  const data = image.data
  for (let i = 0; i < data.length; i += 4) {
    const d = (rand() + rand() - 1) * amount
    data[i] += d
    data[i + 1] += d
    data[i + 2] += d
  }
  ctx.putImageData(image, 0, 0)
}

export function landscape() {
  const rand = random(817)
  const ctx = surface(2048, 1024)
  const sky = ctx.createLinearGradient(0, 285, 0, 934)
  sky.addColorStop(0, '#7cb5b0')
  sky.addColorStop(0.48, '#bfdbcd')
  sky.addColorStop(0.78, '#f6edd4')
  sky.addColorStop(1, '#fff2d9')
  ctx.fillStyle = sky
  ctx.fillRect(0, 0, 2048, 1024)
  const halo = ctx.createRadialGradient(850, 743, 14, 850, 743, 230)
  halo.addColorStop(0, '#ffca7f')
  halo.addColorStop(0.45, '#ffdea4a0')
  halo.addColorStop(1, '#ffefc300')
  ctx.fillStyle = halo
  ctx.fillRect(0, 0, 2048, 1024)
  ctx.fillStyle = '#ffffe9'
  ctx.beginPath()
  ctx.arc(850, 743, 33, 0, Math.PI * 2)
  ctx.fill()

  function cloud(x: number, y: number, radius: number) {
    ctx.save()
    ctx.translate(x, y)
    ctx.scale(1, 0.085)
    const mist = ctx.createRadialGradient(0, 0, 0, 0, 0, radius)
    mist.addColorStop(0, '#fff9e992')
    mist.addColorStop(1, '#fffff500')
    ctx.fillStyle = mist
    ctx.fillRect(-radius, -radius, radius * 2, radius * 2)
    ctx.restore()
  }
  for (let n = 0; n < 66; n++) cloud(rand() * 2048, 480 + rand() * 335, 32 + rand() * 190)

  // Irregular ink ridges, vertical brushwork, trees and veils of valley mist.
  function ridge(color: string, base: number, peaks: number[][], trees: number) {
    const rough = new Float32Array(2049)
    for (let width = 64; width >= 1; width /= 2) {
      let last = 0
      for (let x = 0; x < 2048; x += width) {
        const next = (rand() - 0.5) * Math.pow(width, 0.81)
        for (let j = 0; j < width; j++) rough[x + j] += last + ((next - last) * j) / width
        last = next
      }
    }
    const brush = ctx.createLinearGradient(0, base - 140, 0, base)
    brush.addColorStop(0, color)
    brush.addColorStop(0.55, color + 'cf')
    brush.addColorStop(1, '#ebefdb')
    ctx.fillStyle = brush
    const heights: number[] = []
    ctx.beginPath()
    ctx.moveTo(0, base)
    for (let x = 0; x < 2048; x++) {
      const h = peaks.reduce(
        (v, [pos, amp, w]) => Math.max(v, amp * Math.exp(-(((x - pos) / w) ** 2))),
        10,
      )
      const y = base - h + rough[x] * Math.min(h / 115, 1)
      heights.push(y)
      ctx.lineTo(x, y)
    }
    ctx.lineTo(2048, base)
    ctx.fill()
    ctx.save()
    ctx.clip()
    for (let i = 0; i < 3950; i++) {
      const x = Math.floor(rand() * 2048),
        y = heights[x] - 6
      const l = rand() * (base - y)
      ctx.strokeStyle = rand() < 0.5 ? '#fff8d90b' : '#183f4008'
      ctx.lineWidth = rand() * 4 + 0.3
      ctx.beginPath()
      ctx.moveTo(x, y)
      ctx.quadraticCurveTo(x + rand() * 7, y + l * 0.46, x + rand() * 22 - 17, y + l)
      ctx.stroke()
    }
    ctx.fillStyle = '#e5f0e4'
    ctx.fillRect(0, base, 2048, 924 - base)
    ctx.restore()
    for (let n = 0; n < trees; n++) {
      const x = Math.floor(rand() * 2048)
      const y = heights[x] + 1
      const h = rand() * 10 + 2
      ctx.fillStyle = color + 'bd'
      for (let k = 0; k < 3; k++) {
        ctx.beginPath()
        const top = y - h + k * h * 0.24,
          r = h * (0.16 + k * 0.05)
        ctx.moveTo(x, top)
        ctx.lineTo(x - r, top + h * 0.52)
        ctx.lineTo(x + r, top + h * 0.52)
        ctx.fill()
      }
    }
    for (let n = 0; n < 27; n++) cloud(rand() * 2048, base - 6 - rand() * 46, 100 + rand() * 225)
  }
  ridge(
    '#85aca7',
    890,
    [
      [390, 245, 230],
      [625, 188, 124],
      [756, 106, 94],
      [947, 88, 130],
      [1180, 155, 108],
      [1280, 197, 113],
      [1420, 133, 205],
      [1660, 235, 143],
    ],
    0,
  )
  ridge(
    '#598e8c',
    912,
    [
      [325, 260, 213],
      [530, 182, 111],
      [723, 94, 139],
      [923, 52, 166],
      [1143, 71, 102],
      [1315, 147, 159],
      [1517, 208, 143],
      [1710, 160, 126],
    ],
    410,
  )
  ridge(
    '#3c7471',
    931,
    [
      [230, 190, 244],
      [476, 127, 147],
      [645, 83, 106],
      [782, 51, 120],
      [1060, 26, 142],
      [1200, 37, 74],
      [1435, 126, 189],
      [1630, 145, 220],
    ],
    1060,
  )
  ridge(
    '#235454',
    943,
    [
      [360, 95, 192],
      [559, 54, 138],
      [758, 27, 120],
      [1030, 19, 310],
      [1280, 53, 133],
      [1490, 83, 115],
      [1680, 117, 144],
    ],
    1580,
  )
  grain(ctx, rand, 10)
  return ctx.canvas
}

export function stone() {
  const ctx = surface(1536, 1536)
  const rand = random(57)
  ctx.translate(768, 768)
  const stone = ctx.createRadialGradient(-180, -120, 50, 0, 0, 780)
  stone.addColorStop(0, '#fff7de')
  stone.addColorStop(0.8, '#dbdac5')
  stone.addColorStop(1, '#adb8a8')
  ctx.fillStyle = stone
  ctx.fillRect(-768, -768, 1536, 1536)
  for (let n = 0; n < 5400; n++) {
    ctx.fillStyle = rand() < 0.5 ? '#4a766a08' : '#fffff51f'
    ctx.beginPath()
    ctx.ellipse(rand() * 1536 - 768, rand() * 1536 - 768, rand() * 34, rand() * 8, -0.45, 0, Math.PI * 2)
    ctx.fill()
  }
  function ring(radius: number, width: number, color: string) {
    ctx.strokeStyle = color
    ctx.lineWidth = width
    ctx.beginPath()
    ctx.arc(0, 0, radius, 0, Math.PI * 2)
    ctx.stroke()
  }
  for (const r of [421, 547, 671, 746]) {
    ring(r + 2, 3, '#fffce2')
    ring(r, 2, '#808f7d')
  }
  for (let i = 0; i < 32; i++) {
    ctx.rotate(Math.PI / 16)
    ctx.strokeStyle = '#829686'
    ctx.lineWidth = 1.6
    ctx.beginPath()
    ctx.moveTo(547, 0)
    ctx.lineTo(671, 0)
    ctx.stroke()
    ctx.save()
    ctx.rotate(Math.PI / 32)
    ctx.beginPath()
    ctx.moveTo(421, 0)
    ctx.lineTo(547, 0)
    ctx.moveTo(671, 0)
    ctx.lineTo(768, 0)
    ctx.stroke()
    ctx.restore()
  }
  ring(708, 55, '#39645b')
  ring(731, 3, '#d7b276')
  ring(684, 3, '#d7b276')
  ring(400, 3, '#cba569')
  ring(412, 5, '#789787')
  ring(160, 2, '#bfac7d')
  for (let i = 0; i < 48; i++) {
    ctx.rotate(Math.PI / 24)
    ctx.strokeStyle = '#e1bd86'
    ctx.lineWidth = 3
    ctx.beginPath()
    ctx.moveTo(707, -47)
    ctx.lineTo(707, -29)
    ctx.lineTo(720, -29)
    ctx.lineTo(720, 27)
    ctx.lineTo(697, 27)
    ctx.lineTo(697, -13)
    ctx.lineTo(706, -13)
    ctx.lineTo(706, 12)
    ctx.moveTo(707, 27)
    ctx.lineTo(707, 47)
    ctx.stroke()
  }
  // An understated eight-petal lotus under the future root transform.
  for (let i = 0; i < 8; i++) {
    ctx.rotate(Math.PI / 4)
    ctx.strokeStyle = '#b59859a1'
    ctx.lineWidth = 3
    ctx.beginPath()
    ctx.moveTo(0, 0)
    ctx.quadraticCurveTo(81, -77, 0, -146)
    ctx.quadraticCurveTo(-81, -77, 0, 0)
    ctx.stroke()
  }
  for (const [x, y, r] of [
    [-735, 225, 380],
    [698, 462, 430],
    [740, -125, 235],
  ]) {
    const shade = ctx.createRadialGradient(x, y, 0, x, y, r)
    shade.addColorStop(0, '#26442c78')
    shade.addColorStop(1, '#2b453500')
    ctx.fillStyle = shade
    ctx.fillRect(-768, -768, 1536, 1536)
  }
  grain(ctx, rand, 24)
  return ctx.canvas
}
