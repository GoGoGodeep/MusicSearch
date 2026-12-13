import { useMemo } from 'react'
import type { Library } from '../lib/types'
import { describePersona, libraryAverages } from '../lib/engine'
import { useProfile, toast } from '../lib/hooks'
import { profileStore } from '../lib/profile'
import { uiStore } from '../lib/ui'
import { genreLabel } from '../lib/genres'
import { IconSparkle, IconRefresh, IconTrash, IconWave } from '../components/Icons'

interface Props {
  lib: Library
}

export function Persona({ lib }: Props) {
  const profile = useProfile()

  const persona = useMemo(
    () => describePersona(profile.taste, profile.events.length),
    [profile.taste, profile.events.length]
  )

  const avg = useMemo(() => libraryAverages(lib.tracks), [lib.tracks])

  const stats = useMemo(() => {
    const plays = Object.values(profile.playCount).reduce((s, n) => s + n, 0)
    const skips = profile.events.filter((e) => e.kind === 'skip').length
    const completes = profile.events.filter((e) => e.kind === 'complete').length
    const total = profile.events.length || 1
    return {
      plays,
      likes: profile.liked.length,
      skips,
      completes,
      skipRate: Math.round((skips / total) * 100),
      completeRate: Math.round((completes / total) * 100),
    }
  }, [profile])

  const topGenres = useMemo(() => {
    return Object.entries(profile.taste.genres)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
  }, [profile.taste.genres])

  const exportProfile = () => {
    const blob = new Blob([profileStore.exportJSON()], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `echo-profile-${new Date().toISOString().slice(0, 10)}.json`
    a.click()
    URL.revokeObjectURL(url)
    toast('档案已导出')
  }

  return (
    <div className="view__inner">
      <div className="pagehead">
        <div>
          <div className="pagehead__eyebrow">口味档案</div>
          <h1 className="pagehead__title">你的听感画像</h1>
          <p className="pagehead__desc">
            这组坐标由冷启动选择与后续行为共同拟合。所有数据仅保存在当前浏览器，不会上传。
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="btn btn--ghost btn--sm" onClick={exportProfile}>
            导出档案
          </button>
          <button
            className="btn btn--ghost btn--sm"
            onClick={() =>
              uiStore.openModal({
                type: 'confirm',
                title: '清空口味档案？',
                desc: '此操作不可撤销，清空后将重新进入引导。',
                danger: true,
                action: () => {
                  profileStore.reset()
                  toast('档案已清空，将重新进入引导')
                },
              })
            }
          >
            <IconTrash size={13} />
            重置
          </button>
        </div>
      </div>

      <div className="persona">
        <div className="panel">
          <div className="panel__label">音乐人格</div>
          <div className="panel__big">{persona.name}</div>
          <div style={{ fontSize: 'calc(12px * var(--fs))', color: 'var(--accent)', letterSpacing: '0.08em', marginBottom: 12, fontWeight: 600 }}>
            {persona.title}
          </div>
          <div className="panel__sub">{persona.desc}</div>
          <div className="panel__conf">
            <IconSparkle size={11} />
            画像置信度
            <span className="confbar">
              <span className="confbar__fill" style={{ width: `${persona.confidence * 100}%` }} />
            </span>
            <span style={{ fontVariantNumeric: 'tabular-nums' }}>{Math.round(persona.confidence * 100)}%</span>
          </div>
        </div>

        <div className="panel">
          <div className="panel__label">听感四轴 · 与曲库均值对比</div>
          {persona.axes.map((ax) => {
            const base = avg[ax.key as keyof typeof avg]
            return (
              <div className="axis" key={ax.key}>
                <div className="axis__head">
                  <span className="axis__name">{ax.label}</span>
                  <span className="axis__val">{Math.round(ax.value * 100)}</span>
                </div>
                <div className="axis__bar">
                  <div className="axis__fill" style={{ width: `${ax.value * 100}%` }} />
                  <span className="axis__avg" style={{ left: `${base * 100}%` }} title={`曲库均值 ${Math.round(base * 100)}`} />
                </div>
                <div className="axis__ends">
                  <span>{ax.low}</span>
                  <span>{ax.high}</span>
                </div>
              </div>
            )
          })}
        </div>
      </div>

      <div className="persona">
        <div className="panel">
          <div className="panel__label">流派亲和度</div>
          {topGenres.length ? (
            <div className="bars">
              {topGenres.map(([g, w]) => (
                <div className="bar" key={g}>
                  <span className="bar__name" title={g}>
                    {genreLabel(g)}
                  </span>
                  <span className="bar__track">
                    <span className="bar__fill" style={{ width: `${Math.max(4, w * 100)}%` }} />
                  </span>
                  <span className="bar__val">{Math.round(w * 100)}</span>
                </div>
              ))}
            </div>
          ) : (
            <div style={{ fontSize: 'calc(12.5px * var(--fs))', color: 'var(--text-3)', lineHeight: 1.8 }}>
              暂无流派偏好。多播放、收藏几首曲目后，这里会逐渐建立起分布。
            </div>
          )}
        </div>

        <div className="panel">
          <div className="panel__label">行为统计</div>
          <div className="stats" style={{ marginBottom: 20 }}>
            <div className="stat">
              <div className="stat__num">{stats.plays}</div>
              <div className="stat__label">播放次数</div>
            </div>
            <div className="stat">
              <div className="stat__num">{stats.likes}</div>
              <div className="stat__label">收藏</div>
            </div>
            <div className="stat">
              <div className="stat__num">{stats.completeRate}%</div>
              <div className="stat__label">完整听完</div>
            </div>
            <div className="stat">
              <div className="stat__num">{stats.skipRate}%</div>
              <div className="stat__label">提前跳过</div>
            </div>
          </div>

          <div className="panel__label" style={{ marginTop: 6 }}>
            推荐策略微调
          </div>
          <div className="sliders">
            <div>
              <div className="slider__head">
                <span className="slider__name">求新程度</span>
                <span className="slider__val">{Math.round(profile.taste.novelty * 100)}</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                value={Math.round(profile.taste.novelty * 100)}
                onChange={(e) => profileStore.patchTaste({ novelty: Number(e.target.value) / 100 })}
              />
            </div>
            <div>
              <div className="slider__head">
                <span className="slider__name">主流倾向</span>
                <span className="slider__val">{Math.round(profile.taste.mainstream * 100)}</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                value={Math.round(profile.taste.mainstream * 100)}
                onChange={(e) => profileStore.patchTaste({ mainstream: Number(e.target.value) / 100 })}
              />
            </div>
            <div>
              <div className="slider__head">
                <span className="slider__name">口味宽容度</span>
                <span className="slider__val">
                  {Math.round(((profile.taste.spread - 0.14) / 0.34) * 100)}
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                value={Math.round(((profile.taste.spread - 0.14) / 0.34) * 100)}
                onChange={(e) =>
                  profileStore.patchTaste({ spread: 0.14 + (Number(e.target.value) / 100) * 0.34 })
                }
              />
            </div>
          </div>
          <div style={{ fontSize: 'calc(11px * var(--fs))', color: 'var(--text-4)', marginTop: 16, lineHeight: 1.7, display: 'flex', gap: 6 }}>
            <IconWave size={13} style={{ flex: '0 0 auto', marginTop: 2 }} />
            调高求新会更多推荐陌生艺人；宽容度越大，推荐越不受四轴坐标约束。
          </div>
        </div>
      </div>

      <div className="panel" style={{ marginBottom: 20 }}>
        <div className="panel__label">冷启动来源</div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {profile.seeds.genres.length || profile.seeds.moods.length ? (
            <>
              {profile.seeds.genres.map((g) => (
                <span key={g} className="chip" style={{ cursor: 'default' }}>
                  {genreLabel(g)}
                </span>
              ))}
              {profile.seeds.moods.map((m) => (
                <span key={m} className="chip chip--on" style={{ cursor: 'default' }}>
                  {m}
                </span>
              ))}
            </>
          ) : (
            <span style={{ fontSize: 'calc(12.5px * var(--fs))', color: 'var(--text-3)' }}>未使用冷启动选择，口味完全由行为推断</span>
          )}
        </div>
      </div>
    </div>
  )
}
