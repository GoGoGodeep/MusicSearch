/**
 * 封面失败兜底
 * ---------------------------------------------------------------
 * 曲库封面来自 mzstatic，偶发网络重置或 404。这里统一捕获图片加载失败，
 * 替换成内联 SVG 占位图并标记 `img--failed`，避免出现破图与控制台报错。
 * 只处理封面（mzstatic / apple），不影响头像与上传图片。
 */
const PLACEHOLDER =
  "data:image/svg+xml;charset=utf-8," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><rect width="120" height="120" fill="#ececf1"/><g fill="none" stroke="#b9b9c4" stroke-width="3" stroke-linecap="round"><circle cx="60" cy="46" r="13"/><path d="M34 90c4-16 13-24 26-24s22 8 26 24"/></g></svg>'
  )

let installed = false

export function installImageFallback() {
  if (installed || typeof document === 'undefined') return
  installed = true
  document.addEventListener(
    'error',
    (e) => {
      const el = e.target as HTMLImageElement | null
      if (!el || el.tagName !== 'IMG') return
      if (el.dataset.fallback === '1') return
      const src = el.currentSrc || el.src || ''
      if (!/mzstatic|apple\.com/.test(src)) return
      el.dataset.fallback = '1'
      el.classList.add('img--failed')
      el.src = PLACEHOLDER
    },
    true
  )
}
