// Standalone, read-only source review. No application credentials or storage.
const $ = selector => document.querySelector(selector)
let topic, selected, objectName, kind, chapter, player
let start, end, looping = false
const clock = seconds => [Math.floor(seconds / 60), Math.floor(seconds % 60)]
  .map(n => String(n).padStart(2, '0')).join(':')
const precise = seconds => clock(seconds) + '.' + String(Math.floor(seconds * 100) % 100).padStart(2, '0')
function button(label, action, active) {
  const el = document.createElement('button')
  el.textContent = label
  el.onclick = action
  if (active !== undefined) el.setAttribute('aria-pressed', String(active))
  return el
}
function chooseGroup(group, name = '全部', type = '全部', id) {
  topic = group
  objectName = name
  kind = type
  $('nav').replaceChildren(...catalog.map(t => button(t.name, () => chooseGroup(t), t === topic)))
  $('h1').textContent = topic.title
  $('#intro').textContent = topic.text
  const objects = topic.objects || []
  $('#filters').replaceChildren(...(objects.length ? ['全部', ...objects.map(o => o[0])] : [])
    .map(label => button(label, () => chooseGroup(topic, label), objectName === label)))
  const object = objects.find(o => o[0] === name)
  $('#gaps').textContent = object ? object[1] + object[2] : ''
  const items = topic.items.filter(x => name === '全部' || x.tags?.includes(name))
  $('#types').replaceChildren(...['全部', ...new Set(items.map(x => x.kind))].map(label =>
    button(label, () => chooseGroup(topic, name, label), type === label)))
  const filtered = items.filter(x => kind === '全部' || kind === x.kind)
  $('#count').textContent = filtered.length + ' 条'
  $('#list').replaceChildren(...filtered.map(item => {
    const btn = button('', () => {
      show(item)
      if (matchMedia('(max-width:800px)').matches) $('.viewer').scrollIntoView()
    })
    const tag = document.createElement('b')
    tag.textContent = item.kind
    const title = document.createElement('span')
    const by = document.createElement('small')
    by.textContent = item.source
    title.append(item.name, by)
    btn.append(tag, title)
    btn.dataset.id = item.id
    return btn
  }))
  show(filtered.find(x => x.id === id) || filtered[0])
}
function show(item) {
  if (player) {
    player.pause()
    player.removeAttribute('src')
    player.load()
    player = null
  }
  selected = item
  chapter = item.defaultChapter ?? item.chapters?.[0]?.[0]
  looping = false
  start = 0
  end = item.duration || 0
  $('#rate').value = '1'
  $('#time').textContent = '00:00.00'
  $('#status').textContent = ''
  $('#tools').hidden = true
  $('#export').hidden = !(item.marks?.length || item.chapters?.length)
  $('#original').hidden = !item.url
  $('#original').href = item.url || item.page
  $('#meta').textContent = [item.source, item.width && item.width + ' × ' + item.height,
    item.duration && clock(item.duration)].filter(Boolean).join(' · ')
  $('#name').textContent = item.name
  $('#note').textContent = item.note
  $('#source').href = item.page
  for (const row of $('#list').children) row.setAttribute('aria-pressed', String(row.dataset.id === item.id))
  const launch = button(item.url ? '加载原站' + item.kind : '查看原站图文 ↗', () => {
    if (item.url) loadItem(start)
    else window.open(item.page, '_blank', 'noopener,noreferrer')
  })
  launch.className = 'load'
  $('#stage').replaceChildren(launch)
  renderMarks()
  history.replaceState(null, '', '#' + item.id)
}
function renderMarks() {
  const chapters = selected.chapters || []
  const marks = selected.marks || []
  const from = chapter ?? 0
  const to = chapters.find(([s]) => s > from)?.[0] ?? selected.duration
  const visible = marks.filter(([s]) => s >= from && s < to)
  $('#chapters').replaceChildren(...chapters.map(([s, label]) =>
    button(clock(s) + '  ' + label, () => {
      chapter = s
      renderMarks()
      seek(s)
    }, s === chapter)))
  $('#steps').replaceChildren(...visible.map(([s, label]) => {
    const btn = button(label, () => seek(s), false)
    const tag = document.createElement('time')
    tag.textContent = clock(s)
    btn.prepend(tag)
    btn.dataset.seconds = s
    return btn
  }))
  start = visible[0]?.[0] ?? from
  end = Math.min(to || 0, visible.length ? visible.at(-1)[0] + 1 : Infinity)
  looping = false
  interval()
}
function loadItem(at = 0) {
  const item = selected
  const el = document.createElement(item.kind === '图片' ? 'img' : 'video')
  const message = text => { if (el.isConnected) $('#status').textContent = text }
  el.onerror = () => message('原站暂时无法加载，请用上方“查看出处”核对原文，或换一条来源。')
  $('#stage').replaceChildren(el)
  if (item.kind === '图片') {
    el.alt = item.name
    el.onload = () => message('')
    const link = document.createElement('a')
    link.href = item.url
    link.target = '_blank'
    link.rel = 'noopener noreferrer'
    link.append(el)
    $('#stage').replaceChildren(link)
    el.title = '在新标签页查看原始尺寸'
    message('正在读取原图…')
  } else {
    player = el
    el.controls = true
    el.playsInline = true
    el.preload = 'metadata'
    el.muted = true
    $('#tools').hidden = false
    el.onloadedmetadata = () => {
      if (player !== el) return
      el.playbackRate = Number($('#rate').value)
      if (!el.currentTime) el.currentTime = at
      message('')
    }
    el.onwaiting = () => message('正在缓冲原站视频…')
    el.onseeking = () => message('正在定位画面…')
    el.oncanplay = el.onseeked = () => message('')
    el.ontimeupdate = () => {
      if (player !== el) return
      if (looping && !el.seeking && (el.currentTime >= end || el.currentTime < start - .01)) {
        el.currentTime = start
      }
      $('#time').textContent = precise(el.currentTime)
      const buttons = [...$('#steps').children]
      const current = buttons.filter(b => Number(b.dataset.seconds) <= el.currentTime + .01).at(-1)
      for (const b of buttons) b.setAttribute('aria-pressed', String(b === current))
    }
    el.onended = () => { if (player === el && looping) playLoop() }
    message('正在连接原站，高清片源首次定位可能较慢…')
  }
  el.src = item.url
}
function seek(seconds) {
  if (!player) return loadItem(seconds)
  looping = false
  interval()
  player.pause()
  player.currentTime = Math.min(selected.duration, Math.max(0, seconds))
  $('#time').textContent = precise(player.currentTime)
}
function interval() {
  $('#interval').textContent = precise(start) + ' – ' + precise(end)
  $('#loop').setAttribute('aria-pressed', String(looping))
  $('#loop').textContent = looping ? '停止循环' : '循环片段'
  $('#loop').disabled = !(end > start + .05)
}
function playLoop() {
  const el = player
  el.currentTime = start
  el.play().catch(() => {
    if (el !== player) return
    looping = false
    interval()
    $('#status').textContent = '播放未开始，请先使用视频自带的播放键。'
  })
}
$('#loop').onclick = () => {
  looping = !looping
  if (looping) playLoop()
  else player.pause()
  interval()
}
$('#prev').onclick = () => seek(player.currentTime - .05)
$('#next').onclick = () => seek(player.currentTime + .05)
$('#begin').onclick = () => { looping = false; start = player.currentTime; interval() }
$('#end').onclick = () => { looping = false; end = player.currentTime; interval() }
$('#rate').onchange = e => { player.playbackRate = Number(e.target.value) }
// Only export our observations, never the original media.
function vttTime(seconds) {
  return '00:' + clock(seconds) + '.' + String(Math.round(seconds * 1000) % 1000).padStart(3, '0')
}
$('#export').onclick = () => {
  const item = selected
  const chapters = item.chapters || []
  const moments = new Map(chapters)
  for (const [s, label] of item.marks || []) {
    const section = chapters.filter(([time]) => time <= s).at(-1)
    moments.set(s, section ? section[1] + ' · ' + label : label)
  }
  const cues = [...moments].sort(([a], [b]) => a - b)
  const text = cues.map(([s, label], i) => {
    const until = Math.min(s + 3, cues[i + 1]?.[0] ?? item.duration)
    return vttTime(s) + ' --> ' + vttTime(until) + '\n' + label + '\n'
  })
  const file = new Blob(['WEBVTT\n\nNOTE ' + item.page + '\n\n' + text.join('\n')], { type: 'text/vtt' })
  const link = document.createElement('a')
  link.href = URL.createObjectURL(file)
  link.download = item.id + '-观察标记.vtt'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 10000)
}

function init() {
  const id = location.hash.slice(1)
  const group = catalog.find(t => t.items.some(item => item.id === id))
  chooseGroup(group || catalog[0], '全部', '全部', id)
}
window.addEventListener('hashchange', init)
init()
