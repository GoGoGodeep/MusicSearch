/**
 * 智能电台
 * ---------------------------------------------------------------
 * 只保留两条队列：以当前播放的曲目为起点，以及按我的口味连续推荐。
 * 每张卡片标注真实起点与曲目数；队列播完后仍会按相似度自动续播。
 */
import { useMemo } from 'react'
import type { Library, Track } from '../lib/types'
import type { Catalog } from '../lib/catalog'
import { radioFrom, recommend } from '../lib/engine'
import { makeCtx, dayKey } from '../lib/reco'
import { useProfile, usePlayer, toast } from '../lib/hooks'
import { useUser, userStore } from '../lib/userstore'
import { playAll } from '../lib/playback'
import { artwork, genreLabel, uniqueArtwork } from '../lib/genres'
import { toSimplified } from '../lib/simplify'
import { Section } from '../components/Cards'
import { Empty } from '../components/States'
import { IconRadio, IconPlay, IconPause, IconSparkle, IconCompass, IconClock, IconHeart } from '../components/Icons'

interface Station {
  id: string
  title: string
  seed: string
  desc: string
  tracks: Track[]
  art: string[]
}

export function Radio({ lib, cat }: { lib: Library; cat: Catalog }) {
  const profile = useProfile()
  const user = useUser()
  const ps = usePlayer()

  const recentTracks = useMemo(
    () => profile.recent.map((id) => cat.byId.get(id)).filter((t): t is Track => !!t),
    [profile.recent, cat]
  )
  const ctx = useMemo(
    () => makeCtx(profile, recentTracks, user.blockedArtists, cat),
    [profile, recentTracks, user.blockedArtists, cat]
  )

  const stations = useMemo<Station[]>(() => {
    const out: Station[] = []

    if (ps.current) {
      const items = radioFrom(ps.current, lib.tracks, 26, ctx, profile.taste)
      if (items.length >= 5) {
        out.push({
          id: 'now',
          title: '以此曲为起点',
          seed: `当前播放：${toSimplified(ps.current.t)}`,
          desc: `围绕《${toSimplified(ps.current.t)}》的听感相邻作品，共 ${items.length} 首`,
          tracks: items.map((i) => i.track),
          art: uniqueArtwork(items.map((i) => i.track), 150, 4),
        })
      }
    }

    const tasteItems = recommend(lib.tracks, profile.taste, {
      limit: 30,
      ctx: { ...ctx, seed: 41 },
      sharpness: 0.55,
    })
    if (tasteItems.length >= 8) {
      const topGenres = Object.entries(profile.taste.genres)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 2)
        .map(([g]) => genreLabel(g))
      out.push({
        id: 'taste',
        title: '我的口味电台',
        seed: topGenres.length ? `画像权重最高：${topGenres.join(' · ')}` : '冷启动口味',
        desc: `按听感中心连续推荐 ${tasteItems.length} 首，同艺人不会连续出现`,
        tracks: tasteItems.map((i) => i.track),
        art: uniqueArtwork(tasteItems.map((i) => i.track), 150, 4),
      })
    }

    return out
  }, [lib.tracks, cat.tracks, ctx, profile.taste, ps.current])

  const day = dayKey()

  return (
    <div className="view__inner">
      <header className="pagehead">
        <div>
          <div className="pagehead__eyebrow">发现 · 智能电台</div>
          <h1 className="pagehead__title">智能电台</h1>
          <p className="pagehead__desc">
            两条队列：一条从正在播放的曲目长出来，一条按你的口味连续推荐。播完后按相似度自动续播。
          </p>
          <div className="pagehead__meta">
            <span>{stations.length} 条队列</span>
            <span className="pagehead__sep" />
            <span>{day} 的批次</span>
          </div>
        </div>
      </header>

      {stations.length ? (
        <div className="radiogrid">
          {stations.map((s) => {
            const playing = ps.playing && s.tracks.some((t) => t.id === ps.current?.id)
            return (
              <article key={s.id} className={`radiocard${playing ? ' radiocard--playing' : ''}`}>
                <div className="radiocard__cover">
                  {s.art.length >= 4 ? (
                    <div className="radiocard__mosaic">
                      {s.art.map((src, i) => (
                        <img key={i} src={src} alt="" loading="lazy" />
                      ))}
                    </div>
                  ) : (
                    <img src={artwork(s.tracks[0]?.art || '', 300)} alt="" loading="lazy" />
                  )}
                  <button
                    className="radiocard__play"
                    aria-label={playing ? '暂停' : '播放电台'}
                    onClick={() => {
                      if (playing) {
                        toast('电台正在播放中')
                        return
                      }
                      playAll(s.tracks)
                      toast(`已开始播放「${s.title}」· ${s.tracks.length} 首`)
                    }}
                  >
                    {playing ? <IconPause size={18} /> : <IconPlay size={18} />}
                  </button>
                </div>
                <div className="radiocard__body">
                  <div className="radiocard__title">
                    <IconRadio size={14} /> {s.title}
                  </div>
                  <div className="radiocard__seed">{s.seed}</div>
                  <div className="radiocard__desc">{s.desc}</div>
                  <div className="radiocard__actions">
                    <button className="btn btn--ghost btn--sm" onClick={() => playAll(s.tracks)}>
                      <IconPlay size={13} /> 播放
                    </button>
                    <button className="btn btn--ghost btn--sm" onClick={() => playAll(s.tracks, true)}>
                      <IconCompass size={13} /> 随机
                    </button>
                    <span className="radiocard__count">{s.tracks.length} 首</span>
                  </div>
                </div>
              </article>
            )
          })}
        </div>
      ) : (
        <Empty
          icon={<IconRadio size={34} />}
          title="暂时没有可用电台"
          desc="播放一首歌、收藏几首曲目，或先完成偏好设置，这里会自动生成对应电台。"
        />
      )}

      <Section title="续播设置" desc="电台队列结束后是否继续按相似度延伸">
        <div className="radiosetting">
          <div>
            <div className="radiosetting__name">自动续播</div>
            <div className="radiosetting__hint">
              {user.settings.autoplay ? '开启：队列播完后继续追加听感相邻的作品' : '关闭：队列播完即停止'}
            </div>
          </div>
          <button
            className={`toggle${user.settings.autoplay ? ' toggle--on' : ''}`}
            role="switch"
            aria-checked={user.settings.autoplay}
            onClick={() => userStore.setSettings({ autoplay: !user.settings.autoplay })}
          >
            <span />
          </button>
        </div>
        <div className="radiosetting radiosetting--muted">
          <IconClock size={14} /> 电台队列与首页推荐共用同一个播放实例，切换页面不会中断。
        </div>
        <div className="radiosetting radiosetting--muted">
          <IconHeart size={14} /> 收藏与「不喜欢」会立即影响下一批电台的候选。
        </div>
        <div className="radiosetting radiosetting--muted">
          <IconSparkle size={14} /> 所有电台都是 30 秒官方试听片段，不提供完整曲目。
        </div>
      </Section>
    </div>
  )
}
