import assert from 'node:assert/strict'
import { setTimeout as wait } from 'node:timers/promises'
import { chromium } from 'playwright-core'
import { preview } from './preview.mjs'
import { roomChecks } from './room.mjs'
import cues from '../../../services/coach/cues.json' with { type: 'json' }

// Use a separate local API and fresh device cookies. Never read a user's browser profile.
const base = 'http://127.0.0.1:' + Number(process.env.CHUEASE_TEST_PORT || 18765)
const browser = await chromium.launch({ channel: process.env.CHUEASE_BROWSER || 'chrome' })
const errors = []
const log = (...args) => console.log(new Date().toLocaleTimeString(), ...args)
const button = (page, name) => page.getByRole('button', { name, exact: true })
const click = (page, name) => button(page, name).click()
const visible = (page, text, timeout = 10000) =>
  page.getByText(text, { exact: true }).waitFor({ timeout })
async function active(page) {
  const response = await page.request.get(base + '/v1/sessions/active')
  assert.equal(response.status(), 200)
  return response.json()
}
async function device(width) {
  const page = await browser.newPage({ viewport: { width, height: 844 }, timezoneId: 'Asia/Shanghai' })
  page.setDefaultTimeout(10000)
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(base + '/?mode=demo')
  await visible(page, '模拟')
  return page
}
async function pair() {
  const [pc, phone] = await Promise.all([device(1440), device(390)])
  await click(pc, '连接设备')
  const code = pc.getByLabel('本机配对码')
  await pc.locator('dialog .qr > svg[role="img"]').waitFor()
  await click(phone, '连接设备')
  await phone.getByPlaceholder('粘贴配对码').fill(await code.inputValue())
  await click(phone, '加入另一台设备')
  await Promise.all([phone.waitForEvent('load'), click(phone, '确认切换并配对')])
  await visible(phone, '模拟')
  await click(pc, '关闭')
  return [pc, phone]
}
async function handoff(pc, phone, plan, stage) {
  await click(pc, '换设备')
  await click(pc, '移交练习')
  const paused = await active(pc)
  assert.equal(paused.state, 'paused')
  assert.equal(paused.plan_id, plan)
  await click(pc, '确认转交')
  await phone.locator('.resume', { hasText: '接续本次练习' }).click()
  const moved = await active(phone)
  for (const key of ['id', 'plan_id', 'mode', 'state', 'elapsed_ms'])
    assert.equal(moved[key], paused[key])
  assert.notEqual(moved.owner_device, paused.owner_device)
  assert.equal(moved.revision, paused.revision + 1)
  await visible(phone, cues.lessons[plan][stage][0])
  await click(phone, '继续练习')
  await visible(phone, '第 ' + (stage + 1) + ' / 5 段')
  log(plan, '接续', moved.elapsed_ms, 'ms')
  return moved.elapsed_ms
}
async function start(pc, title, voice = false) {
  await pc.locator('.lesson', { hasText: title }).click()
  if (voice) await click(pc, '语音引导')
  await click(pc, '开始练习')
  await visible(pc, '第 1 / 5 段')
  assert.equal((await active(pc)).mode, voice ? 'voice' : 'silent')
}
async function timedChu() {
  const [pc, phone] = await pair()
  await start(pc, '杵针轻养')
  await visible(pc, '放下手里的物品')
  await visible(pc, '轻点两下，停一停', 25000)
  await visible(pc, '指尖画小圈', 45000)
  await handoff(pc, phone, 'chu_rhythm', 2)
  await visible(phone, '点叩与回旋', 45000)
  await visible(phone, '让双手休息', 55000)
  await click(phone, '结束')
  await click(phone, '无明显变化')
  await pc.getByRole('link', { name: '轻养记录' }).click()
  await visible(pc, '杵针轻养 · 无明显变化')
  log('T01 五段通过')
}
async function timedTaiji() {
  const [pc, phone] = await pair()
  await start(pc, '太极轻养', true)
  await visible(pc, '轻轻起手', 25000)
  await visible(pc, '向左划弧', 45000)
  await visible(pc, '01:45', 20000)
  const ms = await handoff(pc, phone, 'taiji_cloud', 2)
  assert.ok(ms >= 75000 && ms < 77000)
  await visible(phone, '交换高低，向右划弧', 30000)
  await visible(phone, '收回双手', 55000)
  await click(phone, '结束')
  await click(phone, '一般')
  await pc.getByRole('link', { name: '轻养记录' }).click()
  await visible(pc, '太极轻养 · 一般')
  log('T02 通过')
}
async function timedLift() {
  const [pc, phone] = await pair()
  const startTime = Date.now()
  await start(pc, '八段锦轻养')
  await visible(pc, '双掌轻托', 25000)
  await click(pc, '暂停')
  await visible(pc, '已暂停')
  const paused = await active(pc)
  await wait(10000)
  assert.equal((await active(pc)).elapsed_ms, paused.elapsed_ms)
  await click(pc, '继续练习')
  await visible(pc, '沿原路缓落', 45000)
  await handoff(pc, phone, 'baduanjin_lift', 2)
  await visible(phone, '随自己的节奏起落', 45000)
  await visible(phone, '放松收势', 55000)
  await visible(phone, '完成三分钟轻养', 35000)
  const duration = Date.now() - startTime
  assert.ok(duration >= 190000)
  await visible(phone, '八段锦轻养 · 03:00')
  await click(phone, '轻松多了')
  await pc.getByRole('link', { name: '轻养记录' }).click()
  await visible(pc, '八段锦轻养 · 轻松多了')
  await visible(pc, '模拟档案 · 已完成 · 03:00')
  assert.equal(await pc.locator('.summary strong').nth(1).innerText(), '1 次')
  log('T03 通过', duration, 'ms，计入 180 秒')
}

async function personalAccount() {
  const [pc, phone] = await Promise.all([device(1440), device(360)])
  const username = '轻养_' + Date.now()
  const password = crypto.randomUUID()
  const change = async (page, name) => {
    await Promise.all([page.waitForEvent('load'), click(page, name)])
    await visible(page, '模拟')
  }
  async function sign(page, name, secret) {
    await click(page, '轻养设置')
    await click(page, name)
    await page.locator('input[name=username]').fill(username)
    await page.locator('input[name=password]').fill(secret)
    if (name === '注册账号') await page.locator('input[name=confirm]').fill(secret)
    await change(page, name)
  }
  for (const page of [pc, phone]) await page.getByRole('link', { name: '轻养记录' }).click()
  await click(pc, '记录健康摘要')
  await pc.locator('dialog input[type=number]').fill('433')
  await pc.locator('dialog input[type=checkbox]').check()
  await click(pc, '保存记录')
  await visible(pc, '睡眠时长 433 分钟')
  await sign(pc, '注册账号', password)
  await visible(pc, '睡眠时长 433 分钟')
  await visible(phone, '这一天还没有记录')
  await sign(phone, '登录账号', password)
  await visible(phone, '睡眠时长 433 分钟')
  await click(phone, '编辑')
  await phone.locator('dialog input[type=number]').fill('455')
  await click(phone, '保存记录')
  await visible(pc, '睡眠时长 455 分钟')
  await click(pc, '删除')
  await click(pc, '确认删除')
  await visible(phone, '这一天还没有记录')
  for (const page of [pc, phone]) await page.getByRole('link', { name: '今日轻养' }).click()
  await start(pc, '太极轻养')
  await handoff(pc, phone, 'taiji_cloud', 0)
  await click(phone, '结束')
  await click(phone, '轻松多了')
  await click(pc, '轻养设置')
  await pc.getByLabel('界面语言').selectOption('zh-TW')
  await pc.getByLabel('默认跟练方式').selectOption('voice')
  await pc.evaluate(() => {
    speechSynthesis.getVoices = () => [{ lang: 'zh-TW' }]
    speechSynthesis.speak = speech => { window.previewSpeech = [speech.lang, speech.volume] }
  })
  await pc.locator('#volume').fill('42')
  await click(pc, '试听')
  const [language, volume] = await pc.evaluate(() => window.previewSpeech)
  assert.equal(language, 'zh-TW')
  assert.ok(Math.abs(volume - 0.42) < 0.001)
  await click(pc, '保存设置')
  for (const page of [pc, phone]) await visible(page, '專注計時')
  await click(phone, '輕養設置')
  await visible(phone, username)
  assert.equal(await phone.locator('#volume').inputValue(), '42')
  assert.ok(await phone.locator('dialog').evaluate(el => el.scrollWidth <= el.clientWidth))
  await phone.locator('dialog select').first().selectOption('zh-CN')
  await click(phone, '保存設置')
  await visible(pc, '专注计时')
  await pc.locator('.lesson.taiji').click()
  assert.equal(await button(pc, '语音引导').getAttribute('aria-pressed'), 'true')
  await click(pc, '关闭')
  await click(phone, '轻养设置')
  await click(phone, '退出登录')
  await change(phone, '确认退出')
  await phone.getByRole('link', { name: '轻养记录' }).click()
  await visible(phone, '这一天还没有记录')
  await click(pc, '轻养设置')
  await click(pc, '修改密码')
  const next = crypto.randomUUID()
  await pc.locator('input[name=password]').fill(password)
  await pc.locator('input[name=new_password]').fill(next)
  await pc.locator('input[name=confirm]').fill(next)
  await change(pc, '确认修改')
  await sign(phone, '登录账号', next)
  await visible(phone, '太极轻养 · 轻松多了')
  await click(pc, '轻养设置')
  await click(pc, '注销账号并清档')
  await pc.locator('input[name=password]').fill(next)
  await change(pc, '确认清档')
  await visible(phone, '这一天还没有记录')
  await pc.close()
  await phone.close()
  log('T22 账号双端登录、编辑同步、接续、语言声音、退出、改密与清档通过')
}

async function routes() {
  const [pc, phone] = await pair()
  const cases = [
    ['杵针轻养', 'chu_rhythm', '轻松多了', '放下笔帽'],
    ['太极轻养', 'taiji_cloud', '一般', '缓缓移动双手'],
    ['八段锦轻养', 'baduanjin_lift', '无明显变化', '坐姿舒展'],
  ]
  for (const [title, plan, rating, reason] of cases) {
    if (plan === 'chu_rhythm') {
      await click(pc, '为我推荐')
      await pc.getByText(/暂无专注或健康摘要/).waitFor()
      await click(pc.getByRole('dialog'), '眼睛疲劳')
      await click(pc, '图书馆')
      await pc.locator('textarea').fill('桌上只有笔帽')
      await click(pc, '查看推荐')
      const first = pc.locator('.choice').first()
      assert.match(await first.innerText(), /放下笔帽/)
      await first.click()
    } else {
      await pc.locator('.lesson', { hasText: title }).click()
    }
    await pc.locator('.detail', { hasText: reason }).waitFor()
    await pc.locator('.outline summary').click()
    assert.deepEqual(await pc.locator('.outline li b').allTextContents(),
      cues.lessons[plan].map(([title]) => title))
    assert.equal(await active(pc), null)
    await click(pc, '开始练习')
    await visible(pc, cues.lessons[plan][0][0])
    await visible(pc, '接下来 · ' + cues.lessons[plan][1][0])
    assert.equal(await button(pc, '掌部预览').count(), plan === 'chu_rhythm' ? 1 : 0)
    await handoff(pc, phone, plan, 0)
    await click(phone, '结束')
    await click(phone, rating)
    await pc.getByRole('link', { name: '轻养记录' }).click()
    await visible(pc, title + ' · ' + rating)
    await pc.getByRole('link', { name: '今日轻养' }).click()
  }
  for (const page of [pc, phone]) {
    await page.reload()
    await page.getByRole('link', { name: '轻养记录' }).click()
    for (const [title, , rating] of cases) {
      await visible(page, title + ' · ' + rating)
      await visible(page, title + ' 1 次')
    }
    assert.equal(await page.locator('.entry').count(), 6)
    assert.equal(await page.evaluate(() => document.body.scrollWidth <= innerWidth), true)
  }
  log('T01、T05 三路线双端复盘通过')
  await click(phone, '修改自评 · 一般')
  await click(phone, '轻松多了')
  await click(phone, '保存自评')
  await visible(pc, '太极轻养 · 轻松多了')
  await pc.locator('.story-link').waitFor()
  const taiji = pc.locator('.entry').filter({ has: pc.getByText('太极轻养', { exact: true }) })
  await click(taiji, '修改自评 · 轻松多了')
  await click(pc, '不保留自评')
  await click(pc, '保存自评')
  await visible(phone, '补充自评')
  assert.equal(await phone.locator('.entry').count(), 5)
  await click(phone, '补充自评')
  await click(phone, '一般')
  await click(phone, '保存自评')
  await visible(pc, '太极轻养 · 一般')
  assert.equal(await pc.locator('.entry').count(), 6)
  log('T13 双端修改、撤下与补填自评通过')
}

async function reconnect() {
  const page = await device(390)
  await page.addInitScript(() => {
    window.pulses = []
    Object.defineProperty(navigator, 'vibrate', { value: (pattern) => {
      window.pulses.push(pattern)
      return true
    } })
  })
  await page.reload()
  await click(page, '轻养设置')
  await page.getByLabel('跟练时震动提示').check()
  await click(page, '保存设置')
  await start(page, '杵针轻养')
  await click(page, '静音')
  await page.waitForTimeout(250)
  assert.equal(await page.evaluate(() => window.pulses.filter(Boolean).length), 1)
  await page.context().setOffline(true)
  await visible(page, '重新同步')
  assert.equal(await page.evaluate(() => window.pulses.at(-1)), 0)
  await wait(10500)
  await page.context().setOffline(false)
  await visible(page, '继续练习')
  const paused = await active(page)
  assert.equal(paused.state, 'paused')
  assert.equal(await page.evaluate(() => window.pulses.filter(Boolean).length), 1)
  await page.reload()
  await page.locator('.resume').click()
  await visible(page, '继续练习')
  assert.equal((await active(page)).elapsed_ms, paused.elapsed_ms)
  await click(page, '继续练习')
  await visible(page, '暂停')
  await click(page, '结束')
  await click(page, '跳过')
  log('T12、T16 恢复后手动继续、刷新进度和震动调用通过')
}

async function offlineStop() {
  const [pc, phone] = await pair()
  await start(pc, '太极轻养')
  await pc.context().setOffline(true)
  await visible(pc, '重新同步')
  await click(pc, '我不舒服，立即停止')
  await visible(pc, '同步停止状态')
  await wait(10500)
  const paused = await active(phone)
  assert.equal(paused.state, 'paused')
  assert.equal(paused.elapsed_ms, 0)
  await pc.context().setOffline(false)
  await visible(pc, '我知道了')
  assert.equal(await active(phone), null)
  await click(pc, '我知道了')
  await phone.getByRole('link', { name: '轻养记录' }).click()
  await phone.getByText(/不适停止/).waitFor()
  assert.equal(await phone.locator('.edit-rating').count(), 0)
  assert.equal(await phone.locator('.entry').count(), 1)
  log('T12 离线停止通过')
  await click(pc, '轻养设置')
  await click(pc, '清除项目记录')
  await click(pc, '确认清档')
  await visible(phone, '这一天还没有记录')
  assert.equal(await phone.locator('.entry').count(), 0)
  log('T14 配对端清档通过')
}

async function deniedMedia() {
  const page = await device(390)
  // Simulate denied permissions without ever asking for a real camera or microphone.
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      throw new DOMException('Denied', 'NotAllowedError')
    }
    window.SpeechRecognition = class {
      start() { queueMicrotask(() => this.onerror({ error: 'not-allowed' })) }
      abort() {}
    }
    speechSynthesis.getVoices = () => [{ lang: 'en-US' }]
  })
  await page.reload()
  await start(page, '杵针轻养', true)
  await visible(page, '此设备无法播报中文，请查看字幕。')
  await click(page, '掌部预览')
  await page.getByText(/相机未开启|手部模型不可用/).waitFor({ timeout: 25000 })
  log('T16', await page.locator('section[aria-label="手部参考区"] p').innerText())
  await click(page, '关闭预览')
  await click(page, '语音喊停')
  await click(page, '同意并开启')
  await page.getByText(/未获麦克风/).waitFor()
  await click(page, '实时陪练')
  await click(page, '同意并开启')
  await page.getByText(/实时陪练未配置/).waitFor()
  await visible(page, '暂停')
  await click(page, '我不舒服，立即停止')
  await visible(page, '我知道了')
  assert.equal(await button(page, '轻松多了').count(), 0)
  log('T16、T18 文字回退通过')
}

async function restAndSources() {
  const page = await device(390)
  await page.getByRole('link', { name: '专注计时' }).click()
  await click(page, '模拟专注 90 分钟')
  await page.locator('.signals summary').click()
  await visible(page, '专注时长 90 分钟')
  await page.getByText(/模拟数据 · 阅读/).waitFor()
  await click(page, '床边')
  await page.locator('textarea').fill('床头，只想静坐')
  await click(page, '查看推荐')
  await page.locator('.choice').first().waitFor()
  assert.deepEqual((await page.locator('.choice b').allTextContents()).sort(), ['睡前放松', '静默休息'])
  await page.locator('.choice', { hasText: '静默休息' }).click()
  await click(page, '开始练习')
  await visible(page, '先把手边的事放下')
  await click(page, '结束')
  await click(page, '跳过')
  await page.getByRole('link', { name: '今日轻养' }).click()
  await click(page, '安静休息')
  await page.locator('.choice', { hasText: '睡前放松' }).click()
  await click(page, '开始练习')
  await visible(page, '放稳手机')
  await click(page, '结束')
  await click(page, '跳过')
  await page.getByRole('link', { name: '轻养记录' }).click()
  await visible(page, '睡前放松 1 次')
  await visible(page, '静默休息 1 次')
  await visible(page, '专注时长 90 分钟')
  assert.equal(await page.locator('.entry').count(), 3)
  await page.route('**/v1/timeline?*', (route) => route.abort())
  await page.getByRole('link', { name: '今日轻养' }).click()
  await click(page, '为我推荐')
  await page.getByText(/暂时无法读取近 24 小时记录/).waitFor()
  await click(page, '查看推荐')
  await page.locator('.choice').first().waitFor()
  await click(page, '关闭')
  await page.getByRole('link', { name: '轻养记录' }).click()
  await visible(page, '重试')
  await page.unroute('**/v1/timeline?*')
  await click(page, '重试')
  await visible(page, '专注时长 90 分钟')
  await click(page, '编辑')
  await page.locator('dialog input[type=number]').fill('51.5')
  await click(page, '保存记录')
  await visible(page, '专注时长 51.5 分钟')
  await click(page, '多选')
  await click(page, '全选')
  await page.getByLabel('选择专注时长 51.5 分钟').uncheck()
  await click(page, '删除所选（2）')
  await click(page, '取消删除')
  assert.equal(await page.locator('.entry').count(), 3)
  await click(page, '删除所选（2）')
  await click(page, '确认删除')
  await page.locator('.summary strong').first().filter({hasText:'0 次'}).waitFor()
  await click(page, '删除')
  await click(page, '确认删除')
  await visible(page, '这一天还没有记录')
  log('T04、T07、T21 休息、模拟来源、重试、修改、取消、批量和单条删除通过')
}

async function cultureAndMedia() {
  const page = await device(390)
  await page.getByRole('link', { name: '文化小馆', exact: true }).click()
  const stories = [
    ['从点叩到运转', '七曜混元杵', '杵与笔'],
    ['云手为什么像云', '二十四式太极拳', '圆弧里看虚实'],
    ['从八段锦的第一式说起', '两手托天理三焦', '宋人的图景'],
  ]
  for (const [title, text, chapter] of stories) {
    const response = page.waitForResponse('**/media/manifest.json')
    await page.locator('.lesson', { hasText: title }).click()
    await response
    await page.locator('dialog p', { hasText: text }).waitFor()
    await page.getByText(/校园改编 ·/).waitFor()
    await page.locator('dialog summary').click()
    await page.locator('dialog details p').waitFor()
    assert.equal(await page.locator('dialog a').count(), 0)
    await click(page, '细读')
    await page.locator('dialog h3', { hasText: chapter }).waitFor()
    assert.equal(await page.locator('.reading section').count(), 3)
    await click(page, '简读')
    assert.equal(await page.locator('.reading section').count(), 0)
    await visible(page, '白模演示待导入')
    await click(page, '关闭')
  }
  // Only test invalid metadata and bytes. No demonstration footage is needed.
  const asset = {
    id: 'test', approved: true, version: '1', rights_ref: 'test',
    src: '/media/invalid', sha256: '0'.repeat(64), plan_id: 'taiji_cloud',
  }
  let reads = 0
  await page.route('**/media/invalid', (route) => {
    reads++
    return route.fulfill({ body: 'invalid' })
  })
  await page.route('**/media/manifest.json', (route) => route.fulfill({ json: { assets: [asset] } }))
  await page.locator('.lesson.chu').click()
  await visible(page, '白模演示待导入')
  await click(page, '关闭')
  await page.locator('.lesson.taiji').click()
  await visible(page, '白模演示暂不可用')
  assert.equal(reads, 1)
  assert.equal(await page.locator('video').count(), 0)
  await click(page, '关闭')
  await page.route('**/media/manifest.json', (route) => route.abort())
  await page.locator('.lesson.baduanjin').click()
  await visible(page, '白模演示暂不可用')
  await click(page, '体验坐姿托举')
  await visible(page, '开始练习')
  log('T06、T17 三条出处、空清单、跨路线、校验和读取失败通过')
}

async function healthSummary() {
  // Use a disposable real-mode profile, with synthetic display data only in the page.
  const page = await browser.newPage({ viewport: { width: 320, height: 720 } })
  page.setDefaultTimeout(8000)
  await page.goto(base + '/#records')
  await page.getByText(/当日暂无同步/).click()
  assert.equal(await page.locator('.health-summary dd').count(), 3)
  const end = Math.floor(Date.now() / 3600000) * 3600000
  const at = new Date(end).toISOString()
  await page.route('**/v1/timeline?*', (route) => route.fulfill({ json: [
    { id: 'fixture', at, type: 'observation', profile_mode: 'real', observation: {
      kind: 'steps', unit: 'count', value: 0, source: 'health_connect', origin: 'test.provider',
      start: new Date(end - 86400000).toISOString(), end: at,
    } },
  ] }))
  await page.reload()
  await page.getByText(/当日已同步 1 项/).click()
  const panel = page.locator('.health-summary')
  await visible(panel, '0 步')
  await visible(panel, '来源应用 · test.provider')
  assert.equal(await panel.getByText('暂无记录').count(), 2)
  assert.equal(await page.evaluate(() => document.body.scrollWidth <= innerWidth), true)
  await click(page, '轻养设置')
  await click(page, '清除项目记录')
  await Promise.all([page.waitForResponse((res) => res.url().endsWith('/profile') && res.status() === 204),
    click(page, '确认清档')])
  await page.close()
  log('T19 独立视口模拟同步来源、零值和缺项通过')
}

async function reminders() {
  const page = await device(1440)
  await page.clock.install({ time: new Date('2026-12-13T23:00:00+08:00') })
  await page.getByRole('link', { name: '专注计时' }).click()
  await click(page, '轻养设置')
  await page.getByLabel('上课 / 考试免打扰').check()
  await click(page, '保存设置')
  await page.getByText(/当前处于免打扰时段/).waitFor()
  await page.clock.fastForward('03:00:00')
  await page.reload()
  await page.getByText(/当前处于免打扰时段/).waitFor()
  await click(page, '轻养设置')
  await page.locator('input[type=time]').last().fill('22:00')
  await click(page, '保存设置')
  await page.clock.fastForward('10:00:00')
  await page.reload()
  await page.getByText(/当前处于免打扰时段/).waitFor()
  await click(page, '轻养设置')
  await page.getByLabel('上课 / 考试免打扰').uncheck()
  await click(page, '保存设置')
  await page.getByText(/当前处于免打扰时段/).waitFor({ state: 'hidden' })
  const presets = await page.locator('.reminder option').allTextContents()
  assert.deepEqual(presets.slice(0, -1).map((v) => parseInt(v)), Array.from({ length: 24 }, (_, i) => 5 * (i + 1)))
  await page.locator('.reminder select').selectOption('25')
  await click(page, '自定义')
  for (const value of ['', '0', '2.5', '1441']) {
    await page.locator('.custom-time input').fill(value)
    assert.ok(await button(page, '开始专注').isDisabled())
  }
  await page.locator('.custom-time input').fill('17')
  await click(page, '开始专注')
  await page.clock.fastForward('16:58')
  assert.equal(await page.locator('aside.alert').count(), 0)
  await page.clock.fastForward('00:03')
  await click(page, '15 分钟后')
  await page.getByText(/距离下次提醒 1[45]:/).waitFor()
  await page.clock.fastForward('14:50')
  assert.equal(await page.locator('aside.alert').count(), 0)
  await page.clock.fastForward('00:12')
  await click(page, '暂时不用')
  await page.setViewportSize({ width: 320, height: 720 })
  await page.clock.fastForward('21:00:00')
  await page.locator('.long-time').waitFor()
  assert.ok(await page.evaluate(() => document.body.scrollWidth <= innerWidth))
  await page.close()
  log('T08 模拟时钟跨夜、全天、关闭、延后和跳过通过')
}

async function stopLatency() {
  const page = await device(390)
  await page.addInitScript(() => {
    const samples = []
    let start, speech, pulse
    window.stopSamples = samples
    document.addEventListener('click', (event) => {
      if (event.target.closest('.practice > .danger')) {
        start = performance.now()
        speech = pulse = undefined
      }
    }, true)
    speechSynthesis.getVoices = () => [{ lang: 'zh-CN' }]
    speechSynthesis.speak = () => {}
    speechSynthesis.cancel = () => {
      if (start !== undefined) speech = performance.now()
    }
    Object.defineProperty(navigator, 'vibrate', { value: (pattern) => {
      if (start !== undefined && pattern === 0 && speech !== undefined) {
        pulse = performance.now()
        samples.push(Math.max(pulse, speech) - start)
        start = undefined
      }
      return true
    } })
  })
  await page.reload()
  await click(page, '轻养设置')
  await page.getByLabel('跟练时震动提示').check()
  await click(page, '保存设置')
  for (let i = 0; i < 20; i++) {
    await start(page, ['杵针轻养', '太极轻养', '八段锦轻养'][i % 3], true)
    await click(page, '我不舒服，立即停止')
    await click(page, '我知道了')
  }
  const times = await page.evaluate(() => window.stopSamples)
  assert.equal(times.length, 20)
  times.sort((a, b) => a - b)
  log('20 次停止按钮 click 到模拟语音和震动取消调用，P95', times[18].toFixed(2), 'ms')
  assert.ok(times[18] < 200)
}

try {
  log('浏览器', browser.version())
  if (process.argv.includes('--latency')) await stopLatency()
  await personalAccount()
  await routes()
  await Promise.all([
    offlineStop(), reconnect(), deniedMedia(), restAndSources(), cultureAndMedia(), reminders(),
    device(390).then(preview), device(390).then(roomChecks), healthSummary(),
  ])
  if (process.argv.includes('--timed')) await Promise.all([timedChu(), timedTaiji(), timedLift()])
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
