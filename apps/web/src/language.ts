import { useEffect } from 'react'
import type { Prefs } from './model'

// Keep form values, identifiers and React's node references intact. Only translate
// displayed copy. Remember the original so a language change never needs a reload.
function translatePage(convert: (text: string) => string) {
  const attributes = ['aria-label', 'title', 'placeholder', 'alt']
  const original = new WeakMap<Node, Map<string, [string, string]>>()
  function translate(node: Node, restore = false) {
    if (node instanceof Element && node.matches('script, style, textarea, [translate=no]')) return
    const element = node instanceof Element ? node : null
    const keys = element ? attributes : node.nodeType === Node.TEXT_NODE ? ['text'] : []
    for (const key of keys) {
      const value = element ? element.getAttribute(key) : node.nodeValue
      if (!value || !/[一-龥]/u.test(value)) continue
      const previous = original.get(node)?.get(key)
      if (restore ? previous?.[1] !== value : previous?.[1] === value) continue
      const next = restore ? previous![0] : convert(value)
      if (next === value) continue
      if (!original.has(node)) original.set(node, new Map())
      original.get(node)!.set(key, [value, next])
      if (element) element.setAttribute(key, next)
      else node.nodeValue = next
    }
    for (const child of node.childNodes) translate(child, restore)
  }
  const observer = new MutationObserver((updates) => {
    for (const update of updates) {
      const parent = update.target instanceof Element ? update.target : update.target.parentElement
      if (parent?.closest('[translate=no], textarea, script, style')) continue
      if (update.type === 'childList') update.addedNodes.forEach((node) => translate(node))
      else translate(update.target)
    }
  })
  translate(document.body)
  const title = document.title
  document.title = convert(title)
  document.documentElement.lang = 'zh-TW'
  observer.observe(document.body, {
    subtree: true, childList: true, characterData: true, attributeFilter: attributes,
  })
  return () => {
    observer.disconnect()
    translate(document.body, true)
    document.title = title
    document.documentElement.lang = 'zh-CN'
  }
}

let converter: ((text: string) => string) | undefined
export function useLanguage(language?: Prefs['language']) {
  useEffect(() => {
    if (language !== 'zh-TW') return
    let active = true
    let restore: (() => void) | undefined
    void import('opencc-js/cn2t').then(({ Converter }) => {
      if (!active) return
      converter ??= Converter({ from: 'cn', to: 'tw' })
      restore = translatePage(converter)
    }).catch(() => {
      if (active) document.documentElement.lang = 'zh-CN'
    })
    return () => {
      active = false
      restore?.()
    }
  }, [language])
}
