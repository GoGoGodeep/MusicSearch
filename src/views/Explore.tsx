/**
 * 音乐探索
 * ---------------------------------------------------------------
 * 三个维度并列：流派 / 语言地区 / 场景。
 * 每个维度显示真实样本量，选中后按听感排序（或按热度 / 年份排序），
 * 样本不足时明确提示，不生成空卡片。
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import type { Library, Track } from '../lib/types'
import type { Catalog } from '../lib/catalog'
import { recommend } from '../lib/engine'
import { makeCtx, genreSamples } from '../lib/reco'
import { languageCounts, languageLabel, languageOf, LANGUAGES } from '../lib/languages'
import { SCENES, scenePool, sceneRecommend, shortSceneHint } from '../lib/scenes'
import type { SceneId } from '../lib/session'
import { useProfile } from '../lib/hooks'
import { useUser } from '../lib/userstore'
import { artwork, genreLabel, isSelectableGenre } from '../lib/genres'
import { toSimplified } from '../lib/simplify'
import { Section } from '../components/Cards'
import { ListActions, TrackTable } from '../components/Lists'
import { IconSearch, IconClose, IconCompass, IconWave, IconSparkle } from '../components/Icons'

type Tab = 'genre' | 'language' | 'scene'
type Sort = 'reco' | 'pop' | 'new'

export function Explore({
  lib,
  cat,
  initialGenre,
}: {
  lib: Library
  cat: Catalog
  initialGenre?: string
}) {
  const profile = useProfile()
  const user = useUser()
  const [tab, setTab] = useState<Tab>('genre')
  const [genre, setGenre] = useState(initialGenre || '')
  const [language, setLanguage] = useState('')
  const [sceneId, setSceneId] = useState<SceneId>('focus')
  const [sort, setSort] = useState<Sort>('reco')
  const [q, setQ] = useState('')
  const listRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!initialGenre) return
    setTab('genre')
    setGenre(initialGenre)
  }, [initialGenre])

  // 选中分类后把结果列表带到视口：分类卡数量较多，避免用户手动滚过整页
  useEffect(() => {
    if (!(genre || language || tab === 'scene')) return
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    listRef.current?.scrollIntoView({ block: 'start', behavior: reduce ? 'auto' : 'smooth' })
    // 只在选择变化时触发，排序与搜索不改变位置
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [genre, language, sceneId])

  const recentTracks = useMemo(
    () => profile.recent.map((id) => cat.byId.get(id)).filter((t): t is Track => !!t),
    [profile.recent, cat]
  )
  const ctx = useMemo(
    () => makeCtx(profile, recentTracks, user.blockedArtists, cat),
    [profile, recentTracks, user.blockedArtists, cat]
  )

  const genres = useMemo(() => {
    const stats = genreSamples(cat)
    const art = new Map<string, string>()
    for (const t of cat.tracks) if (t.cg && !art.has(t.cg)) art.set(t.cg, t.art)
    return stats
      .filter((s) => isSelectableGenre(s.genre) && s.count >= 20)
      .map((s) => ({ ...s, art: art.get(s.genre) || '' }))
  }, [cat])

  const languages = useMemo(() => languageCounts(cat.tracks), [cat.tracks])

  const scenePools = useMemo(
    () =>
      SCENES.filter((s) => s.id !== 'foryou').map((s) => ({
        def: s,
        size: scenePool(cat, s.id, ctx).length,
      })),
    [cat, ctx]
  )

  const sceneResult = useMemo(
    () => sceneRecommend(cat, profile.taste, ctx, sceneId, null, 60, 'explore'),
    [cat, profile.taste, ctx, sceneId]
  )

  const pool = useMemo(() => {
    if (tab === 'genre' && genre) return cat.tracks.filter((t) => t.cg === genre)
    if (tab === 'language' && language) return cat.tracks.filter((t) => languageOf(t) === language)
    if (tab === 'scene') return sceneResult.items.map((i) => i.track)
    return []
  }, [tab, genre, language, sceneResult, cat])

  const list = useMemo(() => {
    if (!pool.length) return []
    if (tab === 'scene') return pool
    if (sort === 'pop') return [...pool].sort((a, b) => b.pop - a.pop).slice(0, 80)
    if (sort === 'new') return [...pool].sort((a, b) => (b.y || 0) - (a.y || 0) || b.pop - a.pop).slice(0, 80)
    return recommend(pool, profile.taste, {
      limit: 80,
      ctx: { ...ctx, seed: 21 },
      sharpness: 0.58,
    }).map((i) => i.track)
  }, [pool, sort, tab, profile.taste, ctx])

  const filteredGenres = useMemo(() => {
    const term = toSimplified(q).toLowerCase().trim()
    if (!term) return genres
    return genres.filter((g) => toSimplified(g.genre).toLowerCase().includes(term))
  }, [genres, q])

  const title =
    tab === 'genre'
      ? genre
        ? genreLabel(genre)
        : '选择流派'
      : tab === 'language'
        ? language
          ? languageLabel(language)
          : '选择语言地区'
        : sceneResult.scene.label

  return (
    <div className="view__inner">
      <header className="pagehead">
        <div>
          <div className="pagehead__eyebrow">发现 · 音乐探索</div>
          <h1 className="pagehead__title">音乐探索</h1>
          <p className="pagehead__desc">
            按流派、语言地区或场景进入曲库。分类计数来自当前曲库 {lib.tracks.length} 首的真实样本，点击后按听感排序。
          </p>
        </div>
      </header>

      <div className="exptabs">
        <button className={`exptab${tab === 'genre' ? ' exptab--on' : ''}`} onClick={() => setTab('genre')}>
          流派 <span>{genres.length}</span>
        </button>
        <button className={`exptab${tab === 'language' ? ' exptab--on' : ''}`} onClick={() => setTab('language')}>
          语言地区 <span>{languages.length}</span>
        </button>
        <button className={`exptab${tab === 'scene' ? ' exptab--on' : ''}`} onClick={() => setTab('scene')}>
          场景 <span>{scenePools.length}</span>
        </button>
      </div>

      {tab === 'genre' ? (
        <>
          <label className="prefsearch exptabs__search">
            <IconSearch size={16} />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="筛选流派" aria-label="筛选流派" />
            {q ? (
              <button className="prefsearch__clear" onClick={() => setQ('')} aria-label="清空">
                <IconClose size={14} />
              </button>
            ) : null}
          </label>
          <div className="gendergrid">
            {filteredGenres.map((g) => (
              <button
                key={g.genre}
                className={`gendercard${genre === g.genre ? ' gendercard--on' : ''}`}
                onClick={() => setGenre(g.genre)}
              >
                <span className="gendercard__art">
                  <img src={artwork(g.art, 200)} alt="" loading="lazy" />
                </span>
                <span className="gendercard__texts">
                  <span className="gendercard__name">{genreLabel(g.genre)}</span>
                  <span className="gendercard__meta">{g.count} 首</span>
                </span>
              </button>
            ))}
            {!filteredGenres.length ? <div className="emptyline">没有匹配「{q}」的流派。</div> : null}
          </div>
        </>
      ) : null}

      {tab === 'language' ? (
        <div className="langgrid">
          {LANGUAGES.map((l) => {
            const count = languages.find((c) => c.id === l.id)?.count || 0
            return (
              <button
                key={l.id}
                className={`langcard${language === l.id ? ' langcard--on' : ''}`}
                disabled={!count}
                onClick={() => setLanguage(l.id)}
              >
                <span className="langcard__label">{l.label}</span>
                <span className="langcard__hint">{l.hint}</span>
                <span className="langcard__count">{count ? `${count} 首` : '暂无样本'}</span>
              </button>
            )
          })}
        </div>
      ) : null}

      {tab === 'scene' ? (
        <div className="scenegrid">
          {scenePools.map((s) => (
            <button
              key={s.def.id}
              className={`scenecard${sceneId === s.def.id ? ' scenecard--on' : ''}`}
              onClick={() => setSceneId(s.def.id)}
            >
              <span className="scenecard__icon">
                {s.def.id === 'shuffle' ? <IconCompass size={18} /> : s.def.id === 'relax' ? <IconWave size={18} /> : <IconSparkle size={18} />}
              </span>
              <span className="scenecard__label">{s.def.label}</span>
              <span className="scenecard__hint">{s.def.hint}</span>
              <span className="scenecard__count">{s.size} 首候选</span>
            </button>
          ))}
        </div>
      ) : null}

      {tab !== 'scene' && !pool.length ? (
        <div className="exptabs__prompt">
          {tab === 'genre' ? '选择一个流派查看曲目。' : '选择一个语言地区查看曲目。'}
        </div>
      ) : null}

      {tab === 'scene' && sceneResult.short ? (
        <div className="notice notice--warn">{shortSceneHint(sceneResult)}</div>
      ) : null}

      {list.length ? (
        <div ref={listRef}>
          <Section
          title={title}
          desc={
            tab === 'scene'
              ? `${sceneResult.scene.hint} · 候选 ${sceneResult.poolSize} 首`
              : `共 ${pool.length} 首 · 当前显示 ${list.length} 首 · ${sort === 'reco' ? '按听感排序' : sort === 'pop' ? '按主流度排序' : '按发行年份排序'}`
          }
          action={
            <div className="exptabs__actions">
              <div className="seg seg--sm">
                {([
                  ['reco', '听感'],
                  ['pop', '热度'],
                  ['new', '最新'],
                ] as [Sort, string][]).map(([id, label]) => (
                  <button
                    key={id}
                    className={`seg__opt${sort === id ? ' seg__opt--on' : ''}`}
                    disabled={tab === 'scene'}
                    onClick={() => setSort(id)}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <ListActions tracks={list} compact />
            </div>
          }
        >
          <TrackTable tracks={list} queue={list} />
        </Section>
        </div>
      ) : null}
    </div>
  )
}
