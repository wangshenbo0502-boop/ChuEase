import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { mkdir } from 'node:fs/promises'

const base = 'http://127.0.0.1:' + Number(process.env.CHUEASE_TEST_PORT || 18765) + '/?mode=demo'
const browser = await chromium.launch({
  channel: process.env.CHUEASE_BROWSER || 'chrome',
  args: ['--enable-unsafe-swiftshader'],
})
const errors = []
const output = process.env.CHUEASE_SCENE_PREVIEWS
async function capture(page, name) {
  if (output) await page.screenshot({ path: output + '/' + name + '.png' })
}
async function fits(page) {
  const info = await page.evaluate(() => {
    const c = document.querySelector('.lake canvas')
    return {
      ratio: c.width / c.height,
      css: c.clientWidth / c.clientHeight,
      overflow: document.body.scrollWidth - innerWidth,
    }
  })
  assert.ok(Math.abs(info.ratio - info.css) < 0.01, JSON.stringify(info))
  assert.ok(info.overflow <= 1)
}
try {
  if (output) await mkdir(output, { recursive: true })
  const page = await browser.newPage({
    viewport: { width: 1366, height: 820 },
    reducedMotion: 'no-preference',
  })
  page.setDefaultTimeout(15000)
  page.on('pageerror', (err) => errors.push(err.message))
  page.on('console', (msg) => {
    if (msg.type() === 'error' && msg.text().includes('WebGL')) errors.push(msg.text())
  })
  const byLabel = (name) => page.getByLabel(name, { exact: true })
  const click = (name) => page.getByRole('button', { name, exact: true }).click()
  const drawn = '.lake[data-render="drawn"]'
  await page.goto(base + '#culture')
  await page.locator(drawn + '.gallery').waitFor()
  await fits(page)
  const canvas = page.locator('.lake canvas')
  const first = await canvas.screenshot()
  await page.waitForTimeout(350)
  assert.ok(!first.equals(await canvas.screenshot()), 'lake must move')
  await click('暂停景色')
  await byLabel('播放景色').waitFor()
  await page.waitForTimeout(250)
  const frozen = await canvas.screenshot()
  await page.waitForTimeout(250)
  assert.ok(frozen.equals(await canvas.screenshot()), 'pause must freeze frame')
  await capture(page, 'culture')
  await click('播放景色')
  await byLabel('展开云水台').click()
  await page.locator(drawn + '.immersive').waitFor()
  for (const [width, height] of [
    [1366, 820],
    [390, 844],
    [844, 390],
    [320, 568],
  ]) {
    await page.setViewportSize({ width, height })
    await page.waitForFunction(() => {
      const c = document.querySelector('.lake canvas')
      return (
        c.clientWidth === innerWidth &&
        c.clientHeight === innerHeight &&
        Math.abs(c.width / c.height - innerWidth / innerHeight) < 0.01
      )
    })
    await fits(page)
    await capture(page, 'lake-' + width)
  }
  await page.keyboard.press('Escape')
  await page.locator(drawn + '.gallery').waitFor()
  await fits(page)
  await page.getByRole('link', { name: '今日轻养' }).click()
  await page.locator('.lesson', { hasText: '太极轻养' }).click()
  await click('开始练习')
  await page.locator(drawn + '.compact').waitFor()
  for (const [width, height] of [
    [320, 568],
    [390, 844],
    [568, 320],
    [844, 390],
    [1366, 820],
  ]) {
    await page.setViewportSize({ width, height })
    await page.waitForTimeout(350)
    await capture(page, 'practice-' + width)
    await fits(page)
    const stop = await page.locator('.practice .danger').evaluate((el) => {
      const box = el.getBoundingClientRect()
      const details = document.querySelector('.practice [aria-live] p').getBoundingClientRect()
      const clear = box.top >= details.bottom || box.right <= details.left
      return (
        clear && el.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2))
      )
    })
    assert.ok(stop, 'stop button must be reachable at ' + width)
  }
  await click('暂停')
  await byLabel('暂停景色').waitFor({ state: 'hidden' })
  await click('继续练习')
  await click('我不舒服，立即停止')
  await click('我知道了')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(base + '#lake')
  await byLabel('播放景色').waitFor()
  await page.reload()
  await page.locator(drawn).waitFor()
  await canvas.evaluate((c) => c.getContext('webgl2').getExtension('WEBGL_lose_context').loseContext())
  await page.locator('.lake[data-render="fallback"]').waitFor()
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (type, ...args) {
      return type === 'webgl2' ? null : original.call(this, type, ...args)
    }
  })
  await page.reload()
  await page.locator('.lake[data-render="fallback"]').waitFor()
  await byLabel('返回文化小馆').click()
  await page.locator('.lake.gallery[data-render="fallback"]').waitFor()
  assert.deepEqual(errors, [])
  console.log('云水台横竖屏、暂停、跟练、立即停止、减少动态及无 WebGL 回退通过')
} finally {
  await browser.close()
}
