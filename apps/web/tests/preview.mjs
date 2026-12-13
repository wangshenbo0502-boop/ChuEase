import assert from 'node:assert/strict'

// An empty local video track and numerical landmark fixtures exercise the preview
// without granting access to a physical webcam or distributing camera images.
export async function preview(page) {
  await page.addInitScript(() => {
    const source = document.createElement('canvas')
    source.width = 640
    source.height = 480
    const ctx = source.getContext('2d')
    window.setInterval(() => ctx.clearRect(0, 0, 640, 480), 50)
    navigator.mediaDevices.getUserMedia = async ({ audio }) => {
      if (audio !== false) throw Error('Unexpected microphone request')
      if (window.deferCamera) await new Promise((resolve) => { window.allowCamera = resolve })
      const stream = source.captureStream(20)
      window.track = stream.getVideoTracks()[0]
      return stream
    }
    window.hands = 1
    window.frames = 0
    window.Worker = class {
      constructor() {
        window.setTimeout(() => this.onmessage({ data: { type: 'ready' } }), 0)
      }
      terminate() {}
      postMessage({ image, timestamp }) {
        image.close()
        if (window.hands < 0) return
        const points = Array.from({ length: 21 }, () => ({ x: 0.4, y: 0.5 }))
        points[5].x = 0.25
        points[17].x = 0.55
        const landmarks = Array(window.hands).fill(points)
        window.frames++
        this.onmessage({ data: { type: 'result', timestamp, landmarks } })
      }
    }
    window.hasCircle = () => {
      const canvas = document.querySelector('.preview-frame canvas')
      const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height)
      return data.data.some((v) => v > 0)
    }
  })
  const click = (name) => page.getByRole('button', { name, exact: true }).click()
  await page.reload()
  await page.locator('.lesson.chu').click()
  await click('开始练习')
  await click('掌部预览')
  await page.waitForFunction(() => window.hasCircle())
  assert.ok(await page.evaluate(() => window.frames >= 3))
  assert.equal(await page.locator('.preview-frame').evaluate((el) =>
    new DOMMatrix(getComputedStyle(el).transform).a), -1)
  for (const hands of [0, 2]) {
    await page.evaluate((n) => { window.hands = n }, hands)
    await page.waitForFunction(() => !window.hasCircle())
    if (hands === 2) await page.getByText(/多只手/).waitFor()
    await page.evaluate(() => { window.hands = 1 })
    await page.waitForFunction(() => window.hasCircle())
  }
  await page.setViewportSize({ width: 844, height: 390 })
  await page.waitForFunction(() => !window.hasCircle())
  await page.waitForFunction(() => window.hasCircle())
  await page.locator('dialog').evaluate((el) => { el.scrollTop = el.scrollHeight })
  const stop = page.locator('.practice > .danger')
  assert.ok(await stop.evaluate((el) => {
    const rect = el.getBoundingClientRect()
    return el.contains(document.elementFromPoint(rect.x + 10, rect.y + 10))
  }))
  await page.evaluate(() => { window.hands = -1 })
  await page.waitForFunction(() => !window.hasCircle(), null, { timeout: 500 })
  await page.getByText(/定位暂时没有响应/).waitFor()
  assert.equal(await page.evaluate(() => window.track.readyState), 'ended')
  await page.evaluate(() => { window.hands = 1 })
  await click('重试')
  await page.waitForFunction(() => window.hasCircle())
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { value: true, configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await page.getByText('已暂停', { exact: true }).waitFor()
  assert.equal(await page.evaluate(() => window.track.readyState), 'ended')
  await page.evaluate(() => {
    delete document.hidden
    document.dispatchEvent(new Event('visibilitychange'))
    window.deferCamera = true
  })
  await click('继续练习')
  await click('掌部预览')
  await page.getByText(/相机开启超时/).waitFor({ timeout: 18000 })
  await page.evaluate(() => window.allowCamera())
  await page.waitForFunction(() => window.track.readyState === 'ended')
  await click('关闭预览')
  await click('结束')
  await click('跳过')
  console.log('T15 模拟单手、遮挡、多手、旋屏、推理超时、后台释放与迟到授权通过')
}
