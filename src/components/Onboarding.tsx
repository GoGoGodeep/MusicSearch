import { useMemo, useState } from 'react'
import type { GenreProfile } from '../lib/engine'
import { MOOD_PRESETS, seedTaste } from '../lib/engine'
import { profileStore } from '../lib/profile'
import { genreLabel, genreFamily, familyColor } from '../lib/genres'
import { IconSparkle } from './Icons'

interface Props {
  profiles: GenreProfile[]
  onDone: () => void
}

export function Onboarding({ profiles, onDone }: Props) {
  const [step, setStep] = useState(0)
  const [genres, setGenres] = useState<string[]>([])
  const [moods, setMoods] = useState<string[]>([])

  // 只展示样本量足够的核心流派，避免选了之后候选池过窄
  const options = useMemo(() => profiles.filter((p) => p.count >= 20).slice(0, 26), [profiles])

  const toggle = (arr: string[], v: string, max: number) => {
    if (arr.includes(v)) return arr.filter((x) => x !== v)
    if (arr.length >= max) return arr
    return [...arr, v]
  }

  const finish = () => {
    const taste = seedTaste(genres, moods, profiles)
    profileStore.completeOnboarding(genres, moods, taste)
    onDone()
  }

  return (
    <div className="onb">
      <div className="onb__panel">
        {step === 0 ? (
          <>
            <div className="onb__step">
              <IconSparkle size={13} />
              第 1 步 / 共 2 步
            </div>
            <h1 className="onb__title">先说说你在听什么</h1>
            <p className="onb__desc">
              选出常听的类型，Echo 会把它换算成一组听感坐标作为起点。
              之后每一次完整播放、收藏与跳过，都会让这组坐标向你靠拢。
            </p>

            <div className="onb__grid">
              {options.map((p) => (
                <button
                  key={p.genre}
                  className={`onb__chip${genres.includes(p.genre) ? ' onb__chip--on' : ''}`}
                  onClick={() => setGenres((g) => toggle(g, p.genre, 8))}
                >
                  <span
                    style={{
                      display: 'inline-block',
                      width: 5,
                      height: 5,
                      borderRadius: '50%',
                      marginRight: 7,
                      verticalAlign: 'middle',
                      background: familyColor(genreFamily(p.genre)),
                    }}
                  />
                  {genreLabel(p.genre)}
                </button>
              ))}
            </div>

            <div className="onb__foot">
              <span className="onb__hint">
                {genres.length ? `已选 ${genres.length} 项${genres.length >= 8 ? '（已达上限）' : ''}` : '至少选 1 项，选 3–5 项效果更好'}
              </span>
              <button
                className="btn btn--primary"
                disabled={genres.length === 0}
                onClick={() => setStep(1)}
                style={{ opacity: genres.length ? 1 : 0.4, cursor: genres.length ? 'pointer' : 'default' }}
              >
                下一步
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="onb__step">
              <IconSparkle size={13} />
              第 2 步 / 共 2 步
            </div>
            <h1 className="onb__title">此刻，你想要哪种声音</h1>
            <p className="onb__desc">
              这一项决定推荐的情绪基调。可以多选 —— 如果你在不同场景下需要完全不同的声音，
              多选会让初始口味更宽泛，探索空间也更大。
            </p>

            <div className="onb__mood">
              {MOOD_PRESETS.map((m) => (
                <button
                  key={m.id}
                  className={`onb__moodcard${moods.includes(m.id) ? ' onb__moodcard--on' : ''}`}
                  onClick={() => setMoods((x) => toggle(x, m.id, 3))}
                >
                  <div className="onb__moodname">{m.label}</div>
                  <div className="onb__moodhint">{m.hint}</div>
                </button>
              ))}
            </div>

            <div className="onb__foot">
              <button className="btn btn--ghost" onClick={() => setStep(0)}>
                返回
              </button>
              <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
                <span className="onb__hint">{moods.length ? `已选 ${moods.length} 项` : '可跳过，稍后由行为推断'}</span>
                <button className="btn btn--primary" onClick={finish}>
                  <IconSparkle size={14} />
                  生成我的推荐
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
