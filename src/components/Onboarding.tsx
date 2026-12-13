/**
 * 首次访问与偏好设置
 * ---------------------------------------------------------------
 * 欢迎页三个入口：直接开始探索 / 定制偏好 / 导入已有歌单。
 * 定制流程按「流派 → 歌手 → 歌曲 → 语言地区 → 使用场景 → 心情」分步，
 * 每一步都可跳过、可返回，选择保存在同一份状态里，返回不会丢失。
 * 心情只写入会话状态，不进入口味档案。
 */
import { useEffect, useMemo, useState } from 'react'
import type { ComponentType } from 'react'
import type { Catalog } from '../lib/catalog'
import type { GenreProfile } from '../lib/engine'
import { MOOD_PRESETS } from '../lib/engine'
import { LANGUAGES, languageCounts } from '../lib/languages'
import { SCENES } from '../lib/scenes'
import type { MoodId, SceneId } from '../lib/session'
import { MOOD_ORDER, sessionStore } from '../lib/session'
import type { SeedPrefs } from '../lib/seedPreferences'
import { buildSeedTaste, emptySeedPrefs, normalizeSeedPrefs } from '../lib/seedPreferences'
import { profileStore } from '../lib/profile'
import { useProfile } from '../lib/hooks'
import { useUser } from '../lib/userstore'
import { uiStore } from '../lib/ui'
import { artwork, genreLabel, isSelectableGenre } from '../lib/genres'
import { toSimplified } from '../lib/simplify'
import { navigate, href } from '../lib/router'
import {
  IconSparkle,
  IconCompass,
  IconApple,
  IconCheck,
  IconSearch,
  IconChevronLeft,
  IconChevronRight,
  IconClose,
  IconWave,
  IconPlay,
  IconClock,
  IconFlame,
  IconMoon,
  IconSun,
  IconCloud,
} from './Icons'

const MOOD_ICON: Record<string, ComponentType<{ size?: number }>> = {
  calm: IconCloud,
  focus: IconCompass,
  relax: IconWave,
  warm: IconSun,
  melancholy: IconMoon,
  energetic: IconFlame,
  dreamy: IconSparkle,
  groove: IconPlay,
}

/* ── 欢迎页 ───────────────────────────────────────────── */

export function Welcome({ cat }: { cat: Catalog }) {
  const user = useUser()

  const start = () => {
    profileStore.skipOnboarding()
    navigate(href.home)
  }

  const importList = () => {
    profileStore.skipOnboarding()
    navigate(href.home)
    uiStore.openModal({ type: 'appleMusic' })
  }

  return (
    <div className="welcomepage">
      <div className="welcomepage__bg" aria-hidden="true">
        <span className="welcomepage__blob welcomepage__blob--a" />
        <span className="welcomepage__blob welcomepage__blob--b" />
      </div>

      <div className="welcomepage__inner">
        <div className="welcomepage__brand">
          <span className="welcomepage__mark">
            <IconWave size={20} />
          </span>
          <span className="welcomepage__name">Echo</span>
        </div>

        <h1 className="welcomepage__title">
          先听到一首对的歌，
          <br />
          再谈你的口味。
        </h1>
        <p className="welcomepage__desc">
          曲库里 {cat.tracks.length} 首官方 30 秒试听，全部可按听感筛选。设置偏好是可选的 ——
          不填也能立刻播放。
        </p>

        <div className="welcomepage__options">
          <button className="welcomeopt welcomeopt--primary" onClick={start}>
            <span className="welcomeopt__icon">
              <IconPlay size={19} />
            </span>
            <span className="welcomeopt__texts">
              <span className="welcomeopt__title">开始探索</span>
              <span className="welcomeopt__desc">直接进入首页，先试听第一首</span>
            </span>
            <IconChevronRight size={17} />
          </button>

          <button className="welcomeopt" onClick={() => navigate(href.prefs(false))}>
            <span className="welcomeopt__icon">
              <IconSparkle size={19} />
            </span>
            <span className="welcomeopt__texts">
              <span className="welcomeopt__title">定制我的音乐偏好</span>
              <span className="welcomeopt__desc">流派 / 歌手 / 歌曲 / 语言地区 / 场景，约 1 分钟</span>
            </span>
            <IconChevronRight size={17} />
          </button>

          <button className="welcomeopt" onClick={importList}>
            <span className="welcomeopt__icon">
              <IconApple size={19} />
            </span>
            <span className="welcomeopt__texts">
              <span className="welcomeopt__title">导入已有歌单</span>
              <span className="welcomeopt__desc">
                {user.amLink ? `已连接本机 Apple Music · ${user.amLink.playlists} 个歌单` : '需要 macOS 本机「音乐」App，点击查看连接方式'}
              </span>
            </span>
            <IconChevronRight size={17} />
          </button>
        </div>

        <div className="welcomepage__foot">
          <span>30 秒官方试听 · 数据仅存本机</span>
          <button className="linkbtn" onClick={() => navigate(href.prefs(false))}>
            稍后也可以在这里修改
          </button>
        </div>
      </div>
    </div>
  )
}

/* ── 偏好设置向导 ─────────────────────────────────────── */

type StepId = 'genres' | 'artists' | 'tracks' | 'languages' | 'scenes' | 'mood'

interface Step {
  id: StepId
  title: string
  desc: string
  optional: boolean
}

const STEPS: Step[] = [
  { id: 'genres', title: '你常听哪些流派', desc: '选 3–5 项就够。这里只列曲库样本足够的流派，健身训练属于场景，不放在这里。', optional: true },
  { id: 'artists', title: '挑几位你喜欢的歌手', desc: '用真实专辑封面呈现，可搜索。选择会换算成听感坐标的起点。', optional: true },
  { id: 'tracks', title: '选几首一听就知道是你', desc: '歌曲是最直接的表达，权重高于流派。', optional: true },
  { id: 'languages', title: '你更常听哪些语言', desc: '语言地区影响推荐里的地区亲和度，与流派分开设置。', optional: true },
  { id: 'scenes', title: '通常在什么场景听', desc: '场景决定首页场景栏的初始选择，之后可以随时切换。', optional: true },
  { id: 'mood', title: '此刻想听什么感觉', desc: '这一项只影响当前会话，不会写进你的长期口味。', optional: true },
]

function norm(s: string) {
  return toSimplified(s).toLowerCase()
}

export function PreferenceWizard({
  cat,
  profiles,
  edit,
  onDone,
  onCancel,
}: {
  cat: Catalog
  profiles: GenreProfile[]
  edit: boolean
  onDone: () => void
  onCancel: () => void
}) {
  const profile = useProfile()
  const [step, setStep] = useState(0)
  const [prefs, setPrefs] = useState<SeedPrefs>(() =>
    edit ? normalizeSeedPrefs(profile.seedPrefs) : emptySeedPrefs()
  )
  const [mood, setMood] = useState<string | null>(null)
  const [q, setQ] = useState('')

  const current = STEPS[step]

  useEffect(() => {
    setQ('')
  }, [step])

  const toggleIn = (key: keyof SeedPrefs, value: string | number, max: number) => {
    setPrefs((p) => {
      const arr = [...(p[key] as unknown as (string | number)[])]
      const next = arr.includes(value) ? arr.filter((x) => x !== value) : arr.length >= max ? arr : [...arr, value]
      return { ...p, [key]: next } as SeedPrefs
    })
  }

  const selectedCount =
    prefs.genres.length + prefs.artists.length + prefs.tracks.length + prefs.languages.length + prefs.scenes.length

  const finish = () => {
    const taste = buildSeedTaste(prefs, profiles, cat)
    if (edit) profileStore.applySeedPrefs(prefs, taste)
    else profileStore.completeOnboarding(prefs.genres, [], taste, prefs)
    sessionStore.setMood((mood as MoodId) || null)
    if (prefs.scenes.length) sessionStore.setScene(prefs.scenes[0])
    onDone()
  }

  const skipAll = () => {
    if (edit) {
      onCancel()
      return
    }
    profileStore.skipOnboarding()
    onDone()
  }

  return (
    <div className="prefwizard">
      <aside className="prefwizard__rail">
        <div className="prefwizard__brand">
          <span className="welcomepage__mark">
            <IconWave size={17} />
          </span>
          <span>偏好设置</span>
        </div>
        <ol className="prefwizard__steps">
          {STEPS.map((s, i) => (
            <li key={s.id}>
              <button
                className={`prefwizard__step${i === step ? ' prefwizard__step--on' : ''}${i < step ? ' prefwizard__step--done' : ''}`}
                onClick={() => setStep(i)}
              >
                <span className="prefwizard__stepdot">{i < step ? <IconCheck size={11} /> : i + 1}</span>
                <span>{s.title}</span>
              </button>
            </li>
          ))}
        </ol>
        <div className="prefwizard__railfoot">
          <button className="linkbtn" onClick={skipAll}>
            {edit ? '取消修改' : '跳过全部设置'}
          </button>
        </div>
      </aside>

      <section className="prefwizard__main">
        <header className="prefwizard__head">
          <div>
            <div className="prefwizard__kicker">
              第 {step + 1} 步 / 共 {STEPS.length} 步
              {selectedCount ? ` · 已选 ${selectedCount} 项` : ''}
            </div>
            <h1 className="prefwizard__title">{current.title}</h1>
            <p className="prefwizard__desc">{current.desc}</p>
          </div>
          <button className="iconbtn" onClick={skipAll} aria-label={edit ? '取消修改' : '跳过设置'}>
            <IconClose size={18} />
          </button>
        </header>

        <div className="prefwizard__body">
          {current.id === 'genres' ? (
            <GenreStep
              profiles={profiles}
              selected={prefs.genres}
              onToggle={(g) => toggleIn('genres', g, 10)}
            />
          ) : null}

          {current.id === 'artists' ? (
            <ArtistStep
              cat={cat}
              selected={prefs.artists}
              q={q}
              setQ={setQ}
              onToggle={(name) => toggleIn('artists', name, 10)}
            />
          ) : null}

          {current.id === 'tracks' ? (
            <TrackStep
              cat={cat}
              selected={prefs.tracks}
              q={q}
              setQ={setQ}
              onToggle={(id) => toggleIn('tracks', id, 12)}
            />
          ) : null}

          {current.id === 'languages' ? (
            <LanguageStep
              cat={cat}
              selected={prefs.languages}
              onToggle={(id) => toggleIn('languages', id, 6)}
            />
          ) : null}

          {current.id === 'scenes' ? (
            <SceneStep
              selected={prefs.scenes}
              onToggle={(id) => toggleIn('scenes', id, 5)}
            />
          ) : null}

          {current.id === 'mood' ? (
            <MoodStep mood={mood} onPick={(id) => setMood(mood === id ? null : id)} />
          ) : null}
        </div>

        <footer className="prefwizard__foot">
          <div className="prefwizard__nav">
            <button
              className="btn btn--ghost btn--sm"
              disabled={step === 0}
              onClick={() => setStep((s) => Math.max(0, s - 1))}
            >
              <IconChevronLeft size={14} /> 上一步
            </button>
            <button className="btn btn--ghost btn--sm" onClick={() => setStep((s) => Math.min(STEPS.length - 1, s + 1))}>
              跳过此步
            </button>
          </div>
          <div className="prefwizard__nav">
            <span className="prefwizard__hint">
              {step === STEPS.length - 1 ? '完成后会立即按这些选择生成推荐' : current.optional ? '每一步都可跳过' : ''}
            </span>
            {step < STEPS.length - 1 ? (
              <button className="btn btn--primary btn--sm" onClick={() => setStep((s) => s + 1)}>
                下一步 <IconChevronRight size={14} />
              </button>
            ) : (
              <button className="btn btn--primary btn--sm" onClick={finish}>
                <IconSparkle size={14} /> {edit ? '保存偏好' : '生成我的推荐'}
              </button>
            )}
          </div>
        </footer>
      </section>
    </div>
  )
}

/* ── 各步骤 ───────────────────────────────────────────── */

function GenreStep({
  profiles,
  selected,
  onToggle,
}: {
  profiles: GenreProfile[]
  selected: string[]
  onToggle: (g: string) => void
}) {
  const options = useMemo(
    () =>
      profiles
        .filter((p) => p.count >= 20 && isSelectableGenre(p.genre))
        .slice(0, 26),
    [profiles]
  )
  return (
    <div className="prefgenres">
      {options.map((p) => (
        <button
          key={p.genre}
          className={`prefgenre${selected.includes(p.genre) ? ' prefgenre--on' : ''}`}
          aria-pressed={selected.includes(p.genre)}
          onClick={() => onToggle(p.genre)}
        >
          <span className="prefgenre__label">{genreLabel(p.genre)}</span>
          <span className="prefgenre__count">{p.count} 首</span>
          {selected.includes(p.genre) ? (
            <span className="prefgenre__check">
              <IconCheck size={12} />
            </span>
          ) : null}
        </button>
      ))}
    </div>
  )
}

function ArtistStep({
  cat,
  selected,
  q,
  setQ,
  onToggle,
}: {
  cat: Catalog
  selected: string[]
  q: string
  setQ: (v: string) => void
  onToggle: (name: string) => void
}) {
  const list = useMemo(() => {
    const term = norm(q.trim())
    const pool = term
      ? cat.artists.filter((a) => norm(a.name).includes(term))
      : [...cat.artists].sort((a, b) => b.tracks.length - a.tracks.length)
    return pool.slice(0, 30)
  }, [cat, q])

  return (
    <div>
      <label className="prefsearch">
        <IconSearch size={16} />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="搜索歌手名" aria-label="搜索歌手" />
        {q ? (
          <button className="prefsearch__clear" onClick={() => setQ('')} aria-label="清空">
            <IconClose size={14} />
          </button>
        ) : null}
      </label>
      <div className="prefartists">
        {list.map((a) => {
          const on = selected.includes(a.name)
          return (
            <button
              key={a.name}
              className={`prefartist${on ? ' prefartist--on' : ''}`}
              aria-pressed={on}
              onClick={() => onToggle(a.name)}
            >
              <span className="prefartist__art">
                {a.art ? <img src={artwork(a.art, 200)} alt="" loading="lazy" /> : null}
                {on ? (
                  <span className="prefartist__check">
                    <IconCheck size={14} />
                  </span>
                ) : null}
              </span>
              <span className="prefartist__name">{toSimplified(a.name)}</span>
              <span className="prefartist__meta">{a.tracks.length} 首</span>
            </button>
          )
        })}
        {!list.length ? <div className="emptyline">曲库里没有匹配「{q}」的歌手。</div> : null}
      </div>
    </div>
  )
}

function TrackStep({
  cat,
  selected,
  q,
  setQ,
  onToggle,
}: {
  cat: Catalog
  selected: number[]
  q: string
  setQ: (v: string) => void
  onToggle: (id: number) => void
}) {
  const list = useMemo(() => {
    const term = norm(q.trim())
    if (!term) {
      return [...cat.tracks]
        .filter((t) => t.pop >= 0.5)
        .sort((a, b) => b.pop - a.pop)
        .slice(0, 24)
    }
    return cat.tracks
      .filter((t) => norm(t.t).includes(term) || norm(t.ar).includes(term) || norm(t.al || '').includes(term))
      .sort((a, b) => b.pop - a.pop)
      .slice(0, 30)
  }, [cat, q])

  return (
    <div>
      <label className="prefsearch">
        <IconSearch size={16} />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="搜索歌曲、歌手或专辑" aria-label="搜索歌曲" />
        {q ? (
          <button className="prefsearch__clear" onClick={() => setQ('')} aria-label="清空">
            <IconClose size={14} />
          </button>
        ) : null}
      </label>
      <div className="preftracks">
        {list.map((t) => {
          const on = selected.includes(t.id)
          return (
            <button
              key={t.id}
              className={`preftrack${on ? ' preftrack--on' : ''}`}
              aria-pressed={on}
              onClick={() => onToggle(t.id)}
            >
              <img className="preftrack__art" src={artwork(t.art, 120)} alt="" loading="lazy" />
              <span className="preftrack__texts">
                <span className="preftrack__title">{toSimplified(t.t)}</span>
                <span className="preftrack__meta">
                  {toSimplified(t.ar)} · {genreLabel(t.cg || t.g)}
                </span>
              </span>
              <span className="preftrack__check">{on ? <IconCheck size={15} /> : null}</span>
            </button>
          )
        })}
        {!list.length ? <div className="emptyline">没有匹配「{q}」的曲目，试试只输入歌名的一部分。</div> : null}
      </div>
    </div>
  )
}

function LanguageStep({
  cat,
  selected,
  onToggle,
}: {
  cat: Catalog
  selected: string[]
  onToggle: (id: string) => void
}) {
  const counts = useMemo(() => languageCounts(cat.tracks), [cat.tracks])
  return (
    <div className="preflangs">
      {LANGUAGES.map((l) => {
        const count = counts.find((c) => c.id === l.id)?.count || 0
        const on = selected.includes(l.id)
        return (
          <button
            key={l.id}
            className={`preflang${on ? ' preflang--on' : ''}${count ? '' : ' preflang--empty'}`}
            aria-pressed={on}
            disabled={!count}
            onClick={() => onToggle(l.id)}
          >
            <span className="preflang__label">{l.label}</span>
            <span className="preflang__hint">{l.hint}</span>
            <span className="preflang__count">{count ? `${count} 首` : '曲库暂无样本'}</span>
            {on ? (
              <span className="preflang__check">
                <IconCheck size={13} />
              </span>
            ) : null}
          </button>
        )
      })}
    </div>
  )
}

function SceneStep({ selected, onToggle }: { selected: SceneId[]; onToggle: (id: SceneId) => void }) {
  const scenes = SCENES.filter((s) => s.id !== 'foryou')
  return (
    <div className="prefscenes">
      {scenes.map((s) => {
        const on = selected.includes(s.id)
        return (
          <button
            key={s.id}
            className={`prefscene${on ? ' prefscene--on' : ''}`}
            aria-pressed={on}
            onClick={() => onToggle(s.id)}
          >
            <span className="prefscene__label">{s.label}</span>
            <span className="prefscene__hint">{s.hint}</span>
            {on ? (
              <span className="prefscene__check">
                <IconCheck size={13} />
              </span>
            ) : null}
          </button>
        )
      })}
    </div>
  )
}

function MoodStep({ mood, onPick }: { mood: string | null; onPick: (id: string) => void }) {
  return (
    <div>
      <div className="prefmoods">
        {MOOD_ORDER.map((id) => {
          const preset = MOOD_PRESETS.find((m) => m.id === id)
          if (!preset) return null
          const Icon = MOOD_ICON[id] || IconSparkle
          const on = mood === id
          return (
            <button
              key={id}
              className={`prefmood${on ? ' prefmood--on' : ''}`}
              aria-pressed={on}
              onClick={() => onPick(id)}
            >
              <span className="prefmood__icon">
                <Icon size={18} />
              </span>
              <span className="prefmood__label">{preset.label}</span>
              <span className="prefmood__hint">{preset.hint}</span>
            </button>
          )
        })}
      </div>
      <div className="prefmood__note">
        <IconClock size={13} /> 心情只影响本次浏览的推荐排序，关闭标签页即失效；长期偏好只由播放与收藏改写。
      </div>
    </div>
  )
}

/** 供设置页复用：重新进入偏好设置 */
export function reopenPreferences() {
  navigate(href.prefs(false))
}
