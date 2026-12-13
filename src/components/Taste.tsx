/**
 * 画像类组件
 * ---------------------------------------------------------------
 * 音乐人格、听感四轴、流派偏好、行为统计、偏好调节滑块。
 * 四轴与流派柱状图在画像页、个人中心、歌单详情共用同一套视觉，
 * 避免同一指标在不同页面出现两种画法。
 */
import type { ReactNode } from 'react'
import type { MusicPersona, Track } from '../lib/types'
import type { PersonaId } from '../lib/personas'
import type { BehaviourStats } from '../lib/reco'
import { artwork, genreLabel } from '../lib/genres'
import { toSimplified } from '../lib/simplify'
import { playTrack } from '../lib/playback'
import { usePlayer } from '../lib/hooks'
import { IconSparkle, IconPlay, IconPause, IconWave } from './Icons'

/* ── 音乐人格 ─────────────────────────────────────────── */

export function MusicProfileCard({
  persona,
  reps,
  artists,
  selected,
  footer,
  compact,
  windowLabel,
}: {
  persona: MusicPersona
  /** 代表歌曲，来自窗口内真实播放与收藏记录 */
  reps: Track[]
  /** 代表歌手 */
  artists: { name: string; art: string; weight: number }[]
  /** 当前播放中的曲目，用于高亮 */
  selected?: number
  footer?: ReactNode
  compact?: boolean
  /** 当前统计窗口，例如「近 7 天」 */
  windowLabel?: string
}) {
  const ps = usePlayer()
  return (
    <div
      className={`mprofile${compact ? ' mprofile--compact' : ''}`}
      style={{ ['--persona' as string]: persona.color }}
    >
      <div className="mprofile__head">
        <div className="mprofile__kicker">
          <IconSparkle size={12} /> 音乐人格
          {persona.initial ? <span className="mprofile__initial">初步画像</span> : null}
          {windowLabel ? <span className="mprofile__window">{windowLabel}</span> : null}
        </div>
        <div className="mprofile__hero">
          <PersonaArt id={persona.id as PersonaId} color={persona.color} size={96} />
          <div className="mprofile__herotext">
            <h2 className="mprofile__name">{persona.name}</h2>
            <div className="mprofile__title">{persona.title}</div>
          </div>
        </div>
        <p className="mprofile__desc">{toSimplified(persona.desc)}</p>
        <div className="mprofile__feats">
          {persona.features.map((f) => (
            <span key={f} className="chip chip--xs">
              {toSimplified(f)}
            </span>
          ))}
        </div>
        <div className="mprofile__conf">
          <span>画像置信度</span>
          <span className="mprofile__confbar">
            <span className="mprofile__conffill" style={{ width: `${Math.round(persona.confidence * 100)}%` }} />
          </span>
          <span className="mprofile__confval">{Math.round(persona.confidence * 100)}%</span>
        </div>
        {persona.topGenres.length ? (
          <div className="mprofile__genres">
            {persona.topGenres.slice(0, 3).map((g) => (
              <span key={g.name} className="chip chip--xs">
                {genreLabel(g.name)} · {Math.round(g.weight * 100)}
              </span>
            ))}
          </div>
        ) : null}
      </div>

      <div className="mprofile__side">
        <div className="mprofile__label">代表性歌曲</div>
        {reps.length ? (
          <div className="mprofile__reps">
            {reps.map((t) => {
              const on = ps.current?.id === t.id
              return (
                <button
                  key={t.id}
                  className={`mprofile__rep${on ? ' mprofile__rep--on' : ''}`}
                  onClick={() => (on ? undefined : playTrack(t, reps))}
                >
                  <img src={artwork(t.art, 80)} alt="" />
                  <span className="mprofile__reptext">
                    <span className="mprofile__reptitle">{toSimplified(t.t)}</span>
                    <span className="mprofile__repartist">{toSimplified(t.ar)}</span>
                  </span>
                  <span className="mprofile__repplay">
                    {on && ps.playing ? <IconPause size={13} /> : <IconPlay size={13} />}
                  </span>
                </button>
              )
            })}
          </div>
        ) : (
          <div className="mprofile__empty">该时间窗内还没有播放记录，先听几首再回来。</div>
        )}

        <div className="mprofile__label" style={{ marginTop: 14 }}>
          代表性歌手
        </div>
        {artists.length ? (
          <div className="mprofile__artists">
            {artists.map((a) => (
              <span className="mprofile__artist" key={a.name} title={`累计行为权重 ${a.weight}`}>
                {a.art ? <img src={artwork(a.art, 60)} alt="" /> : <IconWave size={12} />}
                {toSimplified(a.name)}
              </span>
            ))}
          </div>
        ) : (
          <div className="mprofile__empty">该时间窗内暂无稳定的歌手偏好。</div>
        )}
      </div>
      {footer ? <div className="mprofile__foot">{footer}</div> : null}
    </div>
  )
}

/* ── 听感四轴 ─────────────────────────────────────────── */

export interface AxisDatum {
  key: string
  label: string
  low: string
  high: string
  value: number
}

export function TasteAxisChart({
  axes,
  averages,
  compact,
}: {
  axes: AxisDatum[]
  /** 曲库均值，用于画参考线 */
  averages?: Record<string, number>
  compact?: boolean
}) {
  return (
    <div className={`axes${compact ? ' axes--compact' : ''}`}>
      {axes.map((ax) => {
        const avg = averages?.[ax.key]
        const meaning = `${ax.label}：${Math.round(ax.value * 100)} / 100`
        return (
          <div className="axes__row" key={ax.key}>
            <div className="axes__head">
              <span className="axes__name">{ax.label}</span>
              <span className="axes__val">{Math.round(ax.value * 100)}</span>
            </div>
            <div className="axes__track" role="img" aria-label={meaning}>
              <span className="axes__fill" style={{ width: `${Math.max(3, ax.value * 100)}%` }} />
              {typeof avg === 'number' ? (
                <span className="axes__avg" style={{ left: `${avg * 100}%` }} title={`曲库均值 ${Math.round(avg * 100)}`} />
              ) : null}
            </div>
            <div className="axes__ends">
              <span>{ax.low}</span>
              {typeof avg === 'number' ? <span className="axes__avgtext">曲库均值 {Math.round(avg * 100)}</span> : <span />}
              <span>{ax.high}</span>
            </div>
          </div>
        )
      })}
    </div>
  )
}

/* ── 听感四轴：雷达图 ─────────────────────────────────── */

/**
 * 四轴雷达图：与 TasteAxisChart 使用同一组数值，换成面积型可视化。
 * 浅色多边形为曲库均值参考，实心多边形为当前口味中心。
 */
export function TasteRadar({
  axes,
  averages,
  size = 240,
}: {
  axes: AxisDatum[]
  averages?: Record<string, number>
  size?: number
}) {
  const c = size / 2
  const r = size * 0.29
  const n = Math.max(axes.length, 3)
  const at = (i: number, v: number) => {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / n
    return [c + Math.cos(a) * r * v, c + Math.sin(a) * r * v] as const
  }
  const poly = (vals: number[]) =>
    vals.map((v, i) => at(i, v).map((x) => x.toFixed(1)).join(',')).join(' ')
  const me = axes.map((a) => a.value)
  const ref = averages ? axes.map((a) => averages[a.key] ?? 0.5) : null

  return (
    <div className="radar" role="img" aria-label={`听感四轴雷达图：${axes.map((a) => `${a.label} ${Math.round(a.value * 100)}`).join('、')}`}>
      <svg viewBox={`0 0 ${size} ${size}`} width="100%" height="100%" aria-hidden="true">
        {[0.25, 0.5, 0.75, 1].map((k) => (
          <polygon key={k} className="radar__ring" points={poly(axes.map(() => k))} />
        ))}
        {axes.map((_, i) => {
          const [x, y] = at(i, 1)
          return <line key={i} className="radar__spoke" x1={c} y1={c} x2={x} y2={y} />
        })}
        {ref ? <polygon className="radar__ref" points={poly(ref)} /> : null}
        <polygon className="radar__area" points={poly(me)} />
        {axes.map((a, i) => {
          const [x, y] = at(i, a.value)
          return <circle key={a.key} className="radar__dot" cx={x} cy={y} r={3.6} />
        })}
        {axes.map((a, i) => {
          const [x, y] = at(i, 1.28)
          return (
            <text key={a.key} className="radar__label" x={x} y={y + 4} textAnchor="middle">
              {a.label} {Math.round(a.value * 100)}
            </text>
          )
        })}
      </svg>
      <div className="radar__legend">
        <span><i className="radar__key radar__key--me" /> 你的口味</span>
        {ref ? <span><i className="radar__key radar__key--ref" /> 曲库均值</span> : null}
      </div>
    </div>
  )
}

/* ── 流派偏好：环形占比图 ─────────────────────────────── */

export function GenreDonut({ items, limit = 5 }: { items: { genre: string; weight: number }[]; limit?: number }) {
  const top = items.slice(0, limit)
  const total = top.reduce((s, it) => s + it.weight, 0)
  const C = 2 * Math.PI * 54
  let offset = 0
  const segs = top.map((it, i) => {
    const len = total ? (it.weight / total) * C : 0
    const seg = { i, genre: it.genre, weight: it.weight, len, offset }
    offset += len
    return seg
  })

  return (
    <div className="donut" role="img" aria-label={`流派占比环形图：${top.map((it) => `${genreLabel(it.genre)} ${Math.round((it.weight / (total || 1)) * 100)}%`).join('、')}`}>
      <div className="donut__chart">
        <svg viewBox="0 0 140 140" aria-hidden="true">
          <circle className="donut__base" cx="70" cy="70" r="54" />
          {segs.map((s) => (
            <circle
              key={s.genre}
              className={`donut__seg donut__seg--${(s.i % 5) + 1}`}
              cx="70"
              cy="70"
              r="54"
              strokeDasharray={`${Math.max(0, s.len - 2)} ${C}`}
              strokeDashoffset={-s.offset}
              transform="rotate(-90 70 70)"
            />
          ))}
        </svg>
        <div className="donut__center">
          <strong>{top.length}</strong>
          <span>主要流派</span>
        </div>
      </div>
      <div className="donut__legend">
        {segs.map((s) => (
          <div className="donut__item" key={s.genre}>
            <i className={`donut__key donut__key--${(s.i % 5) + 1}`} />
            <span className="donut__name">{genreLabel(s.genre)}</span>
            <span className="donut__val">{total ? Math.round((s.weight / total) * 100) : 0}%</span>
          </div>
        ))}
      </div>
    </div>
  )
}

/* ── 行为活跃度：日历热力格 ───────────────────────────── */

export function ActivityGrid({ events, days = 28 }: { events: { at: number }[]; days?: number }) {
  const DAY = 86_400_000
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const start = today.getTime() - (days - 1) * DAY
  const counts = Array.from({ length: days }, () => 0)
  for (const e of events) {
    const idx = Math.floor((e.at - start) / DAY)
    if (idx >= 0 && idx < days) counts[idx] += 1
  }
  const max = Math.max(1, ...counts)
  const active = counts.filter((c) => c > 0).length

  return (
    <div className="heat">
      <div className="heat__grid">
        {counts.map((c, i) => {
          const level = c === 0 ? 0 : Math.min(4, Math.max(1, Math.ceil((c / max) * 4)))
          const d = new Date(start + i * DAY)
          return (
            <span
              key={i}
              className={`heat__cell heat__cell--l${level}`}
              title={`${d.getMonth() + 1}/${d.getDate()} · ${c} 次行为`}
            />
          )
        })}
      </div>
      <div className="heat__axis">
        <span>{days} 天前</span>
        <span>{active} 天有行为</span>
        <span>今天</span>
      </div>
      <div className="heat__legend">
        <span>少</span>
        {[1, 2, 3, 4].map((l) => <i key={l} className={`heat__cell heat__cell--l${l}`} />)}
        <span>多</span>
      </div>
    </div>
  )
}

/* ── 流派偏好 ─────────────────────────────────────────── */

export function GenrePreferenceBars({
  items,
  emptyHint,
}: {
  items: { genre: string; weight: number }[]
  emptyHint?: string
}) {
  if (!items.length) {
    return <div className="bars__empty">{emptyHint ?? '暂无可用的流派偏好，先听几首曲目。'}</div>
  }
  return (
    <div className="bars">
      {items.map((it) => (
        <div className="bars__row" key={it.genre}>
          <span className="bars__name" title={it.genre}>
            {genreLabel(it.genre)}
          </span>
          <span className="bars__track">
            <span className="bars__fill" style={{ width: `${Math.max(3, it.weight * 100)}%` }} />
          </span>
          <span className="bars__val">{Math.round(it.weight * 100)}</span>
        </div>
      ))}
    </div>
  )
}

/* ── 行为统计 ─────────────────────────────────────────── */

export function BehaviourStats({ stats }: { stats: BehaviourStats }) {
  const items = [
    { label: '播放次数', value: String(stats.plays), hint: '含开始播放与主动重播' },
    { label: '收藏', value: String(stats.likes), hint: '主动收藏，计 +5' },
    { label: '试听完成率', value: `${stats.completeRate}%`, hint: '30 秒试听播完的比例，不代表整曲听完' },
    { label: '5 秒内跳过', value: `${stats.skipRate}%`, hint: '仅统计 5 秒内的主动切歌' },
    { label: '探索比例', value: `${stats.exploration}%`, hint: '窗口内首次出现的艺人占比' },
    { label: '试听时长', value: `${stats.listenedMinutes} 分钟`, hint: '来自事件里的实际收听毫秒' },
    { label: '活跃天数', value: `${stats.activeDays} 天`, hint: '有行为记录的天数' },
  ]
  return (
    <div className="stats">
      {items.map((it) => (
        <div className="stats__cell" key={it.label}>
          <div className="stats__num">{it.value}</div>
          <div className="stats__label">{it.label}</div>
          <div className="stats__hint">{it.hint}</div>
        </div>
      ))}
    </div>
  )
}

/* ── 偏好调节滑块 ─────────────────────────────────────── */

export function PreferenceSlider({
  label,
  value,
  onChange,
  lowLabel,
  highLabel,
  desc,
}: {
  label: string
  value: number
  onChange: (v: number) => void
  lowLabel: string
  highLabel: string
  desc: string
}) {
  return (
    <div className="pref">
      <div className="pref__head">
        <span className="pref__name">{label}</span>
        <span className="pref__val" key={value}>{value}</span>
      </div>
      <input
        type="range"
        min={0}
        max={100}
        value={value}
        aria-label={label}
        onChange={(e) => onChange(Number(e.target.value))}
        style={{ ['--fill' as string]: `${value}%` }}
      />
      <div className="pref__ends">
        <span>{lowLabel}</span>
        <span>{highLabel}</span>
      </div>
      <div className="pref__desc">{desc}</div>
    </div>
  )
}

/* ── 人格插画 ─────────────────────────────────────────── */

/**
 * 八种人格的独立插画，全部为内联 SVG：
 * 不依赖外部图片，颜色取人格主色，深色 / 浅色主题下都可用。
 */
export function PersonaArt({ id, color, size = 96 }: { id: PersonaId; color: string; size?: number }) {
  const c = color
  const stroke = { fill: 'none', stroke: c, strokeWidth: 2.4, strokeLinecap: 'round' as const }
  let art: ReactNode = null

  if (id === 'deep-silence') {
    art = (
      <>
        {[0, 1, 2, 3].map((i) => (
          <path
            key={i}
            {...stroke}
            opacity={0.85 - i * 0.18}
            d={`M12 ${52 + i * 14} C 30 ${38 + i * 14}, 44 ${66 + i * 14}, 62 ${52 + i * 14} S 94 ${38 + i * 14}, 108 ${52 + i * 14}`}
          />
        ))}
        <circle cx="60" cy="30" r="6" fill={c} opacity="0.65" />
      </>
    )
  } else if (id === 'city-nightwalker') {
    art = (
      <>
        <circle cx="84" cy="30" r="11" fill={c} opacity="0.28" />
        {[
          [20, 62, 14, 40],
          [38, 50, 12, 52],
          [54, 70, 10, 32],
          [68, 44, 14, 58],
          [86, 66, 12, 36],
        ].map(([x, y, w, h], i) => (
          <rect key={i} x={x} y={y} width={w} height={h} rx="2" fill={c} opacity={0.22 + i * 0.09} />
        ))}
        <path {...stroke} d="M14 102 H106" />
      </>
    )
  } else if (id === 'romantic') {
    art = (
      <>
        {[0, 60, 120].map((a, i) => (
          <ellipse key={i} cx="60" cy="40" rx="14" ry="26" fill={c} opacity={0.2 + i * 0.12} transform={`rotate(${a} 60 60)`} />
        ))}
        <circle cx="60" cy="60" r="9" fill={c} opacity="0.85" />
      </>
    )
  } else if (id === 'soul-wanderer') {
    art = (
      <>
        <circle cx="60" cy="60" r="34" {...stroke} opacity="0.75" />
        <circle cx="60" cy="60" r="22" {...stroke} opacity="0.45" />
        <circle cx="60" cy="60" r="10" {...stroke} opacity="0.3" />
        <circle cx="60" cy="60" r="4.5" fill={c} />
      </>
    )
  } else if (id === 'distortionist') {
    art = (
      <>
        <path {...stroke} d="M10 60 L24 60 L32 30 L44 92 L54 44 L64 78 L74 34 L84 88 L94 52 L110 60" />
        <path {...stroke} opacity="0.35" d="M10 74 L28 74 L38 58 L48 86 L60 66 L72 82 L86 62 L110 74" />
      </>
    )
  } else if (id === 'sound-explorer') {
    art = (
      <>
        <path d="M60 16 L104 96 H16 Z" {...stroke} opacity="0.7" />
        <path d="M60 16 L74 44" {...stroke} opacity="0.5" />
        <path d="M60 16 L46 44" {...stroke} opacity="0.5" />
        <path d="M60 16 L60 96" {...stroke} opacity="0.25" />
        <circle cx="60" cy="16" r="4" fill={c} />
      </>
    )
  } else if (id === 'classic-collector') {
    art = (
      <>
        {[22, 42, 62, 82].map((x, i) => (
          <path key={x} {...stroke} opacity={0.45 + i * 0.12} d={`M${x} 100 V46 A10 10 0 0 1 ${x + 20} 46 V100`} />
        ))}
        <path {...stroke} d="M12 100 H108" />
      </>
    )
  } else {
    art = (
      <>
        {[18, 30, 42, 54, 66, 78, 90, 102].map((x, i) => {
          const h = [18, 34, 52, 28, 62, 40, 54, 24][i]
          return <rect key={x} x={x} y={64 - h / 2} width="7" height={h} rx="3.5" fill={c} opacity={0.5 + (i % 3) * 0.16} />
        })}
      </>
    )
  }

  return (
    <div className="personaart" style={{ width: size, height: size }} aria-hidden="true">
      <svg viewBox="0 0 120 120" width="100%" height="100%">
        {art}
      </svg>
    </div>
  )
}

/* ── 通用分布条 ───────────────────────────────────────── */

/** 语言 / 年代等分布：share 为 0..1，自动排成带百分比的条形 */
export function DistributionBars({
  items,
  emptyHint,
  unit,
}: {
  items: { label: string; share: number; value?: number }[]
  emptyHint?: string
  unit?: string
}) {
  if (!items.length) return <div className="bars__empty">{emptyHint ?? '该时间窗内还没有记录。'}</div>
  return (
    <div className="bars">
      {items.map((it) => (
        <div className="bars__row" key={it.label}>
          <span className="bars__name">{it.label}</span>
          <span className="bars__track">
            <span className="bars__fill" style={{ width: `${Math.max(3, Math.round(it.share * 100))}%` }} />
          </span>
          <span className="bars__val">
            {Math.round(it.share * 100)}%
            {unit && typeof it.value === 'number' ? <em>{it.value}{unit}</em> : null}
          </span>
        </div>
      ))}
    </div>
  )
}

/* ── 收听时段 ─────────────────────────────────────────── */

export function HourBars({ hours }: { hours: number[] }) {
  const total = hours.reduce((s, n) => s + n, 0)
  if (!total) return <div className="bars__empty">该时间窗内还没有播放记录。</div>
  const max = Math.max(...hours)
  const peak = hours.indexOf(max)
  return (
    <div className="hourbars">
      <div className="hourbars__grid">
        {hours.map((n, h) => (
          <div className="hourbars__col" key={h} title={`${h}:00 · ${n} 次播放`}>
            <span
              className={`hourbars__bar${h === peak ? ' hourbars__bar--peak' : ''}`}
              style={{ height: `${Math.max(3, (n / max) * 100)}%` }}
            />
            {h % 6 === 0 ? <span className="hourbars__tick">{h}</span> : null}
          </div>
        ))}
      </div>
      <div className="hourbars__axis">
        <span>0 时</span>
        <span>
          高峰 {peak}:00 · 共 {total} 次播放
        </span>
        <span>23 时</span>
      </div>
    </div>
  )
}

/* ── 播放 / 收藏趋势 ──────────────────────────────────── */

export function TrendChart({ days }: { days: { day: string; plays: number; likes: number; skips: number }[] }) {
  if (!days.length) return <div className="bars__empty">该时间窗内还没有趋势数据。</div>
  const w = 560
  const h = 140
  const padX = 8
  const padY = 14
  const max = Math.max(1, ...days.map((d) => Math.max(d.plays, d.likes)))
  const step = days.length > 1 ? (w - padX * 2) / (days.length - 1) : 0
  const x = (i: number) => padX + i * step
  const y = (v: number) => h - padY - (v / max) * (h - padY * 2)
  const line = (key: 'plays' | 'likes') => days.map((d, i) => `${x(i).toFixed(1)},${y(d[key]).toFixed(1)}`).join(' ')
  const area = `${x(0).toFixed(1)},${h - padY} ${line('plays')} ${x(days.length - 1).toFixed(1)},${h - padY}`
  const totalPlays = days.reduce((s, d) => s + d.plays, 0)
  const totalLikes = days.reduce((s, d) => s + d.likes, 0)

  return (
    <div className="trend">
      <svg viewBox={`0 0 ${w} ${h}`} width="100%" height="100%" role="img" aria-label="播放与收藏趋势">
        {[0.25, 0.5, 0.75].map((k) => (
          <line key={k} x1={padX} x2={w - padX} y1={y(max * k)} y2={y(max * k)} className="trend__grid" />
        ))}
        <polygon points={area} className="trend__area" />
        <polyline points={line('plays')} className="trend__plays" />
        <polyline points={line('likes')} className="trend__likes" />
        {days.map((d, i) =>
          d.likes > 0 ? <circle key={d.day} cx={x(i)} cy={y(d.likes)} r="2.6" className="trend__dot" /> : null
        )}
      </svg>
      <div className="trend__legend">
        <span><i className="trend__key trend__key--plays" /> 播放 {totalPlays}</span>
        <span><i className="trend__key trend__key--likes" /> 收藏 {totalLikes}</span>
        <span>{days[0].day.slice(5)} → {days[days.length - 1].day.slice(5)}</span>
      </div>
    </div>
  )
}

/* ── 歌手排行 ─────────────────────────────────────────── */

export function ArtistRanking({
  items,
}: {
  items: { name: string; weight: number; share: number; art?: string }[]
}) {
  if (!items.length) return <div className="bars__empty">该时间窗内还没有歌手记录。</div>
  return (
    <div className="ranking">
      {items.map((it, i) => (
        <div className="ranking__row" key={it.name}>
          <span className="ranking__idx">{i + 1}</span>
          {it.art ? (
            <img className="ranking__art" src={it.art} alt="" loading="lazy" />
          ) : (
            <span className="ranking__art ranking__art--empty" />
          )}
          <span className="ranking__name">{toSimplified(it.name)}</span>
          <span className="ranking__bar">
            <span className="ranking__fill" style={{ width: `${Math.max(4, Math.round(it.share * 100))}%` }} />
          </span>
          <span className="ranking__val">{Math.round(it.share * 100)}%</span>
        </div>
      ))}
    </div>
  )
}

/* ── 探索比例 ─────────────────────────────────────────── */

export function ExplorationMeter({
  value,
  hint,
  label = '探索比例',
}: {
  /** null 表示当前窗口无法计算（例如「全部时间」） */
  value: number | null
  hint?: string
  label?: string
}) {
  const pct = value === null ? 0 : Math.max(0, Math.min(100, Math.round(value)))
  const C = 2 * Math.PI * 42
  return (
    <div className="exmeter">
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <circle cx="50" cy="50" r="42" className="exmeter__base" />
        <circle
          cx="50"
          cy="50"
          r="42"
          className="exmeter__fill"
          strokeDasharray={`${(pct / 100) * C} ${C}`}
          transform="rotate(-90 50 50)"
        />
      </svg>
      <div className="exmeter__center">
        <strong>{value === null ? '—' : `${pct}%`}</strong>
        <span>{label}</span>
      </div>
      {hint ? <div className="exmeter__hint">{hint}</div> : null}
    </div>
  )
}
