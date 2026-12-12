import { createHash } from 'node:crypto'
import { copyFile, mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

// Only build time contacts the model host. Camera frames never leave the browser.
const expected = 'fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1'
const url = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task'
const output = fileURLToPath(new URL('../../public/vision/', import.meta.url))
const model = join(output, 'hand_landmarker.task')
const require = createRequire(import.meta.url)
const wasm = join(dirname(require.resolve('@mediapipe/tasks-vision')), 'wasm')
const verified = bytes => bytes && createHash('sha256').update(bytes).digest('hex') === expected

await mkdir(output, { recursive: true })
for (const name of await readdir(wasm)) {
  if (/\.(wasm|js|mjs)$/.test(name)) await copyFile(join(wasm, name), join(output, name))
}

if (!verified(await readFile(model).catch(() => null))) {
  try {
    let bytes
    if (process.env.CHUEASE_HAND_MODEL) {
      bytes = await readFile(process.env.CHUEASE_HAND_MODEL)
    } else {
      const response = await fetch(url, { signal: AbortSignal.timeout(20000) })
      if (!response.ok) throw new Error(`下载失败 (HTTP ${response.status})`)
      bytes = new Uint8Array(await response.arrayBuffer())
    }
    if (!verified(bytes)) throw new Error('模型 SHA-256 校验失败')
    await writeFile(model, bytes)
  } catch (error) {
    // A missing model must not break the rest of the practice flow.
    console.warn('手部预览暂不可用。可设置 CHUEASE_HAND_MODEL 指向官方模型文件后重试。', error.message)
  }
}
