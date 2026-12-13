/**
 * 人格海报
 * ---------------------------------------------------------------
 * 可预览、可下载的本地生成海报（Canvas 绘制，不请求外部图片，避免跨域污染）。
 * 默认只包含听感画像数值：人格、四轴、流派、代表歌手与探索比例；
 * 不含昵称、头像、账号、逐条播放记录或授权信息，是否分享由用户决定。
 */
import { useMemo, useRef, useState } from 'react'
import type { MusicPersona } from '../lib/types'
import { genreLabel } from '../lib/genres'
import { toSimplified } from '../lib/simplify'
import { toast } from '../lib/hooks'

export interface PosterData {
  persona: MusicPersona
  genres: { name: string; weight: number }[]
  artists: string[]
  topTrack?: { t: string; ar: string }
  languages: { label: string; share: number }[]
  eras: { era: string; share: number }[]
  exploration: number
  windowLabel: string
  plays: number
  likes: number
}

const W = 1080
const H = 1440

function hexToRgb(hex: string): [number, number, number] {
  const m = hex.replace('#', '')
  const v = m.length === 3 ? m.split('').map((c) => c + c).join('') : m
  const n = parseInt(v, 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}
const rgba = (hex: string, a: number) => {
  const [r, g, b] = hexToRgb(hex)
  return `rgba(${r},${g},${b},${a})`
}

/** 按宽度截断文本 */
function fitText(ctx: CanvasRenderingContext2D, text: string, maxW: number): string {
  if (ctx.measureText(text).width <= maxW) return text
  let s = text
  while (s.length > 1 && ctx.measureText(s + '…').width > maxW) s = s.slice(0, -1)
  return s + '…'
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

export function drawPoster(canvas: HTMLCanvasElement, data: PosterData): void {
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const { persona } = data
  canvas.width = W
  canvas.height = H

  // 背景
  const bg = ctx.createLinearGradient(0, 0, W, H)
  bg.addColorStop(0, '#141419')
  bg.addColorStop(0.55, '#191921')
  bg.addColorStop(1, '#0f0f14')
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, W, H)

  // 人格主色光斑
  const blob = ctx.createRadialGradient(W * 0.78, H * 0.2, 0, W * 0.78, H * 0.2, 640)
  blob.addColorStop(0, rgba(persona.color, 0.55))
  blob.addColorStop(1, rgba(persona.color, 0))
  ctx.fillStyle = blob
  ctx.fillRect(0, 0, W, H)

  const blob2 = ctx.createRadialGradient(W * 0.12, H * 0.94, 0, W * 0.12, H * 0.94, 520)
  blob2.addColorStop(0, rgba(persona.color, 0.28))
  blob2.addColorStop(1, rgba(persona.color, 0))
  ctx.fillStyle = blob2
  ctx.fillRect(0, 0, W, H)

  const font = (size: number, weight = 400) =>
    `${weight} ${size}px "PingFang SC","Hiragino Sans GB","Noto Sans CJK SC",system-ui,sans-serif`

  // 顶部标识
  ctx.fillStyle = rgba('#ffffff', 0.62)
  ctx.font = font(24, 500)
  ctx.fillText('ECHO · 听感画像', 72, 96)
  ctx.fillStyle = rgba(persona.color, 0.9)
  ctx.fillRect(72, 116, 72, 4)

  // 人格
  ctx.fillStyle = '#ffffff'
  ctx.font = font(88, 600)
  ctx.fillText(fitText(ctx, persona.name, W - 144), 72, 252)
  ctx.fillStyle = rgba('#ffffff', 0.72)
  ctx.font = font(34, 400)
  ctx.fillText(fitText(ctx, persona.title, W - 144), 72, 310)

  // 关键特征
  ctx.font = font(24, 400)
  let cx = 72
  const chipY = 356
  for (const f of persona.features.slice(0, 4)) {
    const text = toSimplified(f)
    const w = ctx.measureText(text).width + 40
    if (cx + w > W - 72) break
    ctx.fillStyle = rgba(persona.color, 0.18)
    roundRect(ctx, cx, chipY, w, 48, 24)
    ctx.fill()
    ctx.fillStyle = rgba('#ffffff', 0.9)
    ctx.fillText(text, cx + 20, chipY + 32)
    cx += w + 12
  }

  // 四轴
  const axisTop = 470
  ctx.fillStyle = rgba('#ffffff', 0.5)
  ctx.font = font(22, 500)
  ctx.fillText('听感四轴', 72, axisTop - 18)
  persona.axes.forEach((ax, i) => {
    const y = axisTop + 26 + i * 82
    ctx.fillStyle = rgba('#ffffff', 0.72)
    ctx.font = font(24, 400)
    ctx.fillText(`${ax.label}  ${ax.low} ↔ ${ax.high}`, 72, y)
    const barX = 330
    const barW = W - barX - 150
    ctx.fillStyle = rgba('#ffffff', 0.12)
    roundRect(ctx, barX, y - 16, barW, 18, 9)
    ctx.fill()
    ctx.fillStyle = rgba(persona.color, 0.95)
    roundRect(ctx, barX, y - 16, Math.max(18, barW * ax.value), 18, 9)
    ctx.fill()
    ctx.fillStyle = '#ffffff'
    ctx.font = font(26, 600)
    ctx.textAlign = 'right'
    ctx.fillText(String(Math.round(ax.value * 100)), W - 72, y)
    ctx.textAlign = 'left'
  })

  // 流派 / 歌手 / 代表曲
  let y = 860
  const section = (title: string, lines: string[]) => {
    ctx.fillStyle = rgba('#ffffff', 0.45)
    ctx.font = font(22, 500)
    ctx.fillText(title, 72, y)
    y += 40
    ctx.fillStyle = rgba('#ffffff', 0.92)
    ctx.font = font(30, 500)
    for (const line of lines) {
      ctx.fillText(fitText(ctx, line, W - 144), 72, y)
      y += 46
    }
    y += 26
  }

  section(
    '主要流派',
    data.genres.length
      ? data.genres.slice(0, 3).map((g) => `${genreLabel(g.name)}  ${Math.round(g.weight * 100)}`)
      : ['尚未形成稳定偏好']
  )
  if (data.artists.length) section('代表歌手', [data.artists.slice(0, 3).join(' · ')])
  if (data.topTrack) section('代表曲目', [`《${toSimplified(data.topTrack.t)}》 ${toSimplified(data.topTrack.ar)}`])

  // 数据条
  const statY = H - 210
  ctx.fillStyle = rgba('#ffffff', 0.08)
  roundRect(ctx, 72, statY - 58, W - 144, 116, 20)
  ctx.fill()
  const stats: [string, string][] = [
    ['探索比例', `${Math.round(data.exploration)}%`],
    ['播放', String(data.plays)],
    ['收藏', String(data.likes)],
    ['统计窗口', data.windowLabel],
  ]
  stats.forEach(([k, v], i) => {
    const x = 104 + i * ((W - 208) / 4)
    ctx.fillStyle = rgba('#ffffff', 0.5)
    ctx.font = font(20, 400)
    ctx.fillText(k, x, statY - 14)
    ctx.fillStyle = '#ffffff'
    ctx.font = font(34, 600)
    ctx.fillText(fitText(ctx, v, (W - 208) / 4 - 24), x, statY + 30)
  })

  // 页脚
  ctx.fillStyle = rgba('#ffffff', 0.38)
  ctx.font = font(20, 400)
  ctx.fillText('由本机播放与收藏行为计算 · 不含账号与逐条播放记录', 72, H - 44)
  ctx.textAlign = 'right'
  ctx.fillText(new Date().toLocaleDateString('zh-CN'), W - 72, H - 44)
  ctx.textAlign = 'left'
}

export function PersonaPoster({
  data,
  title = '人格海报',
}: {
  data: PosterData
  title?: string
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [previewed, setPreviewed] = useState(false)

  const preview = () => {
    const canvas = canvasRef.current
    if (!canvas) return
    drawPoster(canvas, data)
    setPreviewed(true)
  }

  const download = () => {
    const canvas = canvasRef.current || document.createElement('canvas')
    drawPoster(canvas, data)
    try {
      const url = canvas.toDataURL('image/png')
      const a = document.createElement('a')
      a.href = url
      a.download = `echo-persona-${data.persona.id}-${new Date().toISOString().slice(0, 10)}.png`
      a.click()
      toast('海报已下载 · 图片只包含画像数值')
    } catch {
      toast('海报生成失败，请重试')
    }
  }

  const summary = useMemo(
    () => `${data.persona.name} · ${data.genres.slice(0, 2).map((g) => genreLabel(g.name)).join('、') || '流派待形成'}`,
    [data]
  )

  return (
    <div className="posterbox">
      <div className="posterbox__head">
        <div>
          <div className="posterbox__title">{title}</div>
          <div className="posterbox__desc">
            {summary} · 不含昵称、头像、账号与逐条播放记录，是否分享由你决定。
          </div>
        </div>
        <div className="posterbox__actions">
          <button className="btn btn--ghost btn--sm" onClick={preview} data-qa="poster-preview">
            预览海报
          </button>
          <button className="btn btn--primary btn--sm" onClick={download} data-qa="poster-download">
            下载 PNG
          </button>
        </div>
      </div>
      <canvas
        ref={canvasRef}
        className={`posterbox__canvas${previewed ? ' posterbox__canvas--on' : ''}`}
        aria-label="人格海报预览"
      />
      {!previewed ? <div className="posterbox__idle">点击「预览海报」生成 1080×1440 的图片</div> : null}
    </div>
  )
}
