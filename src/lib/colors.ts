/**
 * 封面主色提取
 * ---------------------------------------------------------------
 * 将封面缩采样到 24×24，按色相分桶找出两个最具代表性的颜色，
 * 用于播放器 / 详情页的动态渐变背景。跨域失败时退回确定性色板。
 */
import { useEffect, useState } from 'react'
import { hashSeed } from './engine'

export type RGB = [number, number, number]
export interface Palette {
  a: RGB
  b: RGB
}

const cache = new Map<string, Palette>()

function hslToRgb(h: number, s: number, l: number): RGB {
  h = ((h % 360) + 360) % 360
  const c = (1 - Math.abs(2 * l - 1)) * s
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1))
  const m = l - c / 2
  let rgb: RGB
  if (h < 60) rgb = [c, x, 0]
  else if (h < 120) rgb = [x, c, 0]
  else if (h < 180) rgb = [0, c, x]
  else if (h < 240) rgb = [0, x, c]
  else if (h < 300) rgb = [x, 0, c]
  else rgb = [c, 0, x]
  return rgb.map((v) => Math.round((v + m) * 255)) as RGB
}

export function fallbackPalette(seed: string): Palette {
  const h = hashSeed(seed) % 360
  return { a: hslToRgb(h, 0.58, 0.5), b: hslToRgb(h + 42, 0.5, 0.36) }
}

/** 主题强调色作为兜底：封面取色失败时仍能保持品牌色 */
export function themePalette(): Palette {
  const read = (name: string, fallback: string) => {
    try {
      const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim()
      return v || fallback
    } catch {
      return fallback
    }
  }
  const parse = (v: string): RGB | null => {
    const hex = v.replace('#', '')
    if (!/^[0-9a-f]{6}$/i.test(hex)) return null
    return [parseInt(hex.slice(0, 2), 16), parseInt(hex.slice(2, 4), 16), parseInt(hex.slice(4, 6), 16)]
  }
  const accent = parse(read('--accent', '#d94e9b')) || [217, 78, 155]
  const [h, s, l] = rgbToHsl(accent[0], accent[1], accent[2])
  return { a: accent, b: hslToRgb(h + 38, Math.min(0.72, s * 0.92), Math.max(0.22, l - 0.2)) }
}

export const rgbCss = (c: RGB, alpha = 1) =>
  alpha >= 1 ? `rgb(${c[0]},${c[1]},${c[2]})` : `rgba(${c[0]},${c[1]},${c[2]},${alpha})`

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255
  g /= 255
  b /= 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  if (max === min) return [0, 0, l]
  const d = max - min
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  let h: number
  if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60
  else if (max === g) h = ((b - r) / d + 2) * 60
  else h = ((r - g) / d + 4) * 60
  return [h, s, l]
}

export async function extractPalette(url: string, fallback?: Palette): Promise<Palette> {
  const hit = cache.get(url)
  if (hit) return hit
  const fb = fallback || fallbackPalette(url)
  if (!url) return fb

  try {
    const small = url.replace(/\/\d+x\d+bb\.(jpg|png)$/, '/64x64bb.$1')
    const img = new Image()
    img.crossOrigin = 'anonymous'
    const loaded = new Promise<void>((resolve, reject) => {
      img.onload = () => resolve()
      img.onerror = () => reject(new Error('load'))
      setTimeout(() => reject(new Error('timeout')), 5000)
    })
    img.src = small
    await loaded

    const N = 24
    const canvas = document.createElement('canvas')
    canvas.width = N
    canvas.height = N
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) return fb
    ctx.drawImage(img, 0, 0, N, N)
    const data = ctx.getImageData(0, 0, N, N).data

    const buckets = new Map<number, { r: number; g: number; b: number; w: number; n: number }>()
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i]
      const g = data[i + 1]
      const b = data[i + 2]
      const [h, s, l] = rgbToHsl(r, g, b)
      if (l < 0.14 || l > 0.92 || s < 0.14) continue
      const key = Math.floor(h / 30)
      const w = s * (1 - Math.abs(l - 0.5))
      const cur = buckets.get(key) || { r: 0, g: 0, b: 0, w: 0, n: 0 }
      cur.r += r * w
      cur.g += g * w
      cur.b += b * w
      cur.w += w
      cur.n++
      buckets.set(key, cur)
    }

    const ranked = [...buckets.entries()]
      .filter(([, v]) => v.n >= 4)
      .sort((x, y) => y[1].w - x[1].w)
    if (!ranked.length) {
      return fb
    }

    const toRGB = (v: { r: number; g: number; b: number; w: number }): RGB => [
      Math.round(v.r / v.w),
      Math.round(v.g / v.w),
      Math.round(v.b / v.w),
    ]
    const a = toRGB(ranked[0][1])
    const second = ranked.find(([k]) => Math.abs(k - ranked[0][0]) >= 2)
    const b = second
      ? toRGB(second[1])
      : (() => {
          const [h, s, l] = rgbToHsl(a[0], a[1], a[2])
          return hslToRgb(h + 36, Math.min(0.7, s + 0.1), Math.max(0.24, l - 0.16))
        })()

    const palette = { a, b }
    cache.set(url, palette)
    return palette
  } catch {
    return fb
  }
}

export function usePalette(url?: string, fallback?: Palette): Palette {
  const [palette, setPalette] = useState<Palette>(() => fallback || fallbackPalette(url || 'echo'))
  useEffect(() => {
    let alive = true
    if (!url) {
      setPalette(fallback || themePalette())
      return
    }
    extractPalette(url, fallback).then((p) => {
      if (alive) setPalette(p)
    })
    return () => {
      alive = false
    }
  }, [url, fallback])
  return palette
}
