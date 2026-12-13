/**
 * 关注歌手
 * 已关注 / 常听的歌手 / 可能喜欢，三个来源都来自真实数据：
 * 关注名单、播放次数、画像里的高权重流派。
 */
import { useMemo } from 'react'
import type { Catalog } from '../lib/catalog'
import type { Artist } from '../lib/catalog'
import { useProfile, toast } from '../lib/hooks'
import { useUser, userStore } from '../lib/userstore'
import { uiStore } from '../lib/ui'
import { playAll, playTrack } from '../lib/playback'
import { artwork, genreLabel } from '../lib/genres'
import { toSimplified } from '../lib/simplify'
import { Section } from '../components/Cards'
import { Empty } from '../components/States'
import { IconUser, IconPlay, IconPlus, IconCheck, IconHeart } from '../components/Icons'

function ArtistCard({ artist, followed }: { artist: Artist; followed: boolean }) {
  const open = () => {
    uiStore.openModal({
      type: 'collection',
      title: artist.name,
      desc: `${artist.tracks.length} 首 · ${artist.genres.map(genreLabel).join('、')}`,
      tracks: artist.top.length >= 5 ? artist.top : artist.tracks.slice(0, 20),
      source: followed ? '已关注的歌手' : '歌手热门曲目',
    })
  }

  return (
    <article className="artistcard artistcard--lg">
      <button className="artistcard__art" onClick={open} aria-label={`查看 ${artist.name}`}>
        <img src={artwork(artist.art, 320)} alt="" loading="lazy" />
      </button>
      <div className="artistcard__row">
        <button className="artistcard__namebtn" onClick={open}>
          <span className="artistcard__name">{toSimplified(artist.name)}</span>
          <span className="artistcard__meta">
            {artist.tracks.length} 首 · {genreLabel(artist.genres[0] || '')}
          </span>
        </button>
        <div className="artistcard__acts">
          <button
            className="iconbtn"
            aria-label="播放热门曲目"
            title="播放热门曲目"
            onClick={() => {
              const tracks = artist.top.length >= 3 ? artist.top : artist.tracks.slice(0, 10)
              playTrack(tracks[0], tracks)
              toast(`正在播放 ${toSimplified(artist.name)} 的热门曲目`)
            }}
          >
            <IconPlay size={15} />
          </button>
          <button
            className={`iconbtn${followed ? ' iconbtn--on' : ''}`}
            aria-label={followed ? '取消关注' : '关注歌手'}
            title={followed ? '取消关注' : '关注歌手'}
            onClick={() => {
              const on = userStore.toggleFollow(artist.name)
              toast(on ? `已关注 ${toSimplified(artist.name)}` : `已取消关注 ${toSimplified(artist.name)}`)
            }}
          >
            {followed ? <IconCheck size={15} /> : <IconPlus size={15} />}
          </button>
        </div>
      </div>
    </article>
  )
}

export function Artists({ cat }: { cat: Catalog }) {
  const profile = useProfile()
  const user = useUser()

  const followed = useMemo(
    () => user.followed.map((name) => cat.artistMap.get(name)).filter((a): a is Artist => !!a),
    [user.followed, cat]
  )

  const mostPlayed = useMemo(() => {
    const weight = new Map<string, number>()
    for (const [id, n] of Object.entries(profile.playCount)) {
      const t = cat.byId.get(Number(id))
      if (!t) continue
      weight.set(t.ar, (weight.get(t.ar) || 0) + n)
    }
    return [...weight.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([name, n]) => ({ artist: cat.artistMap.get(name), n }))
      .filter((x): x is { artist: Artist; n: number } => !!x.artist)
      .slice(0, 8)
  }, [profile.playCount, cat])

  const suggestions = useMemo(() => {
    const topGenres = new Set(
      Object.entries(profile.taste.genres)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
        .map(([g]) => g)
    )
    const exclude = new Set([...user.followed, ...mostPlayed.map((m) => m.artist.name)])
    return cat.artists
      .filter((a) => !exclude.has(a.name))
      .map((a) => ({
        artist: a,
        hit: topGenres.size ? a.genres.filter((g) => topGenres.has(g)).length : 0,
      }))
      .filter((x) => x.hit > 0)
      .sort((a, b) => b.hit - a.hit || b.artist.tracks.length - a.artist.tracks.length)
      .slice(0, 8)
      .map((x) => x.artist)
  }, [cat, profile.taste.genres, user.followed, mostPlayed])

  return (
    <div className="view__inner">
      <header className="pagehead">
        <div>
          <div className="pagehead__eyebrow">音乐库</div>
          <h1 className="pagehead__title">关注歌手</h1>
          <p className="pagehead__desc">
            关注用于整理你常听的艺人；推荐排序仍由播放、收藏与跳过学习，不用关注数充当代替指标。
          </p>
        </div>
      </header>

      <Section
        title="已关注"
        desc={followed.length ? `${followed.length} 位歌手` : '还没有关注的歌手'}
        action={
          followed.length ? (
            <button
              className="section__more"
              onClick={() => playAll(followed.flatMap((a) => a.top.slice(0, 2)))}
            >
              播放关注歌手热门
            </button>
          ) : null
        }
      >
        {followed.length ? (
          <div className="artistgrid artistgrid--wide">
            {followed.map((a) => (
              <ArtistCard key={a.name} artist={a} followed />
            ))}
          </div>
        ) : (
          <Empty
            icon={<IconUser size={34} />}
            title="还没有关注任何歌手"
            desc="在下面的常听与推荐里点「+」即可关注，关注名单会保留在本机。"
          />
        )}
      </Section>

      {mostPlayed.length ? (
        <Section
          title="常听的歌手"
          desc={`按累计播放次数排序 · 共 ${Object.keys(profile.playCount).length} 首曲目有播放记录`}
        >
          <div className="artistgrid artistgrid--wide">
            {mostPlayed.map(({ artist }) => (
              <ArtistCard key={artist.name} artist={artist} followed={user.followed.includes(artist.name)} />
            ))}
          </div>
        </Section>
      ) : null}

      {suggestions.length ? (
        <Section
          title="可能喜欢"
          desc={`与你画像里权重最高的 ${Math.min(3, Object.keys(profile.taste.genres).length)} 个流派相关`}
        >
          <div className="artistgrid artistgrid--wide">
            {suggestions.map((a) => (
              <ArtistCard key={a.name} artist={a} followed={user.followed.includes(a.name)} />
            ))}
          </div>
        </Section>
      ) : null}

      {!followed.length && !mostPlayed.length && !suggestions.length ? (
        <Empty icon={<IconHeart size={34} />} title="还没有足够的歌手数据" desc="多播放几首，这里会按流派与播放记录补全。" />
      ) : null}
    </div>
  )
}
