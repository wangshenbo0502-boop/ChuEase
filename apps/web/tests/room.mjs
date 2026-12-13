import assert from 'node:assert/strict'

// Exercise the production page's LiveKit event handlers with no real room or media capture.
const roomModule = `
  export const RoomEvent = new Proxy({}, {get: (_, name) => name})
  export const Track = {Kind: {Audio: 'audio'}}
  export class Room {
    constructor() {
      window.room = this
      this.localParticipant = {setMicrophoneEnabled: async () => {this.publishing = true}}
    }
    on(name, callback) { this[name] = callback }
    async connect() {}
    async disconnect() { this.publishing = false }
    subscribe(blocked) {
      const audio = document.createElement('audio')
      audio.play = () => blocked ? Promise.reject(Error('blocked')) : Promise.resolve()
      this.track = {kind: 'audio', attach: () => audio, detach: () => [audio]}
      this.TrackSubscribed(this.track, {}, {identity: 'chuease-coach'})
    }
  }
`

export async function roomChecks(page) {
  await page.route('**/assets/livekit-client*.js', (route) =>
    route.fulfill({ contentType: 'text/javascript', body: roomModule }))
  await page.route('**/rtc-token', (route) =>
    route.fulfill({ json: { url: 'wss://example.invalid', token: 'test' } }))
  const click = (name) => page.getByRole('button', { name, exact: true }).click()
  const open = async () => {
    await click('实时陪练')
    await click('同意并开启')
    await page.getByText(/等待陪练声音/).waitFor()
    assert.equal(await page.getByText('已连接实时语音陪练').count(), 0)
  }
  const released = async () => {
    assert.equal(await page.evaluate(() => window.room.publishing), false)
    assert.equal(await page.locator('audio').count(), 0)
  }
  await page.locator('.lesson.taiji').click()
  await click('语音引导')
  await click('开始练习')
  await open()
  await page.evaluate(() => window.room.subscribe(true))
  await page.getByText(/无法播放陪练声音/).waitFor()
  await released()
  await click('继续练习')
  await open()
  await page.evaluate(() => window.room.subscribe(false))
  await page.getByText('已连接实时语音陪练').waitFor()
  await page.evaluate(() => {
    window.room.TrackUnsubscribed(window.room.track, {}, { identity: 'chuease-coach' })
  })
  await page.getByText(/陪练音轨已中断/).waitFor()
  await released()
  await click('继续练习')
  await open()
  await page.getByText(/等待陪练音轨超时/).waitFor({ timeout: 14000 })
  await released()
  await click('继续练习')
  await open()
  await click('挂断通话')
  await released()
  await open()
  await page.evaluate(() => {
    window.room.DataReceived(new TextEncoder().encode('risk_stop'),
      { identity: 'chuease-coach' }, null, 'chuease.control')
  })
  await page.getByText('我知道了').waitFor()
  await released()
  console.log('T20 模拟房间播放受阻、断轨、超时、挂断、陪练停止通过')
}
