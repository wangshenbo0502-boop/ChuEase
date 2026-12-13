import { writeFile } from 'node:fs/promises'
import { build } from 'esbuild'
import { chromium } from 'playwright-core'

// Only run when changing the art. Production loads the baked textures directly.
const bundle = await build({
  stdin: {
    contents: "export * from './src/scene/ink'; export * from './src/scene/lake'",
    resolveDir: process.cwd(),
  },
  bundle: true,
  globalName: 'Stage',
  write: false,
})
const browser = await chromium.launch({
  channel: process.env.CHUEASE_BROWSER || 'chrome',
  args: ['--enable-unsafe-swiftshader'],
})
try {
  const page = await browser.newPage()
  const errors = []
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text())
  })
  await page.addScriptTag({ content: bundle.outputFiles[0].text })
  const images = await page.evaluate(() => {
    const output = {}
    function save(name, canvas, quality) {
      output[name] = canvas.toDataURL('image/webp', quality).split(',')[1]
    }
    const mountain = Stage.landscape(),
      stone = Stage.stone()
    save('ink', mountain, 0.84)
    save('stone', stone, 0.8)
    const view = document.createElement('canvas')
    const engine = Stage.createLake(view, [mountain, stone])
    for (const [name, w, h] of [
      ['wide', 1440, 810],
      ['tall', 720, 1500],
    ]) {
      engine.resize(w, h)
      engine.draw(5.5)
      save(name, view, 0.9)
    }
    // Check the entire rehearsal volume before publishing either fallback.
    for (const [w, h] of [[390, 844], [320, 568], [844, 390], [1440, 810], [326, 228]]) {
      engine.resize(w, h)
      for (const x of [-1.35, 1.35]) {
        for (const y of [0, 2.45]) {
          for (const z of [-0.35, 0.35]) {
            const point = engine.anchor.position.clone().set(x, y, z)
            engine.anchor.localToWorld(point).project(engine.camera)
            if (Math.max(Math.abs(point.x), Math.abs(point.y)) > 0.95) {
              throw new Error('练习区域越界 ' + w + '×' + h)
            }
          }
        }
      }
    }
    engine.dispose()
    return output
  })
  if (errors.length) throw new Error(errors.join('\n'))
  for (const [name, data] of Object.entries(images)) {
    await writeFile('public/art/lake-' + name + '.webp', Buffer.from(data, 'base64'))
  }
} finally {
  await browser.close()
}
