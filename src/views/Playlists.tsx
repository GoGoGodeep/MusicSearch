import { useMemo, useState } from 'react'
import type { Library } from '../lib/types'
import type { Catalog } from '../lib/catalog'
import { useUser, userStore } from '../lib/userstore'
import { useProfile, toast } from '../lib/hooks'
import { profileStore } from '../lib/profile'
import { uiStore } from '../lib/ui'
import { href, navigate } from '../lib/router'
import {
  editorialCollections,
  exploreCollections,
  likedCollection,
  makeCtx,
  sceneCollections,
  similarCollections,
  tasteCollections,
} from '../lib/reco'
import { describePersona } from '../lib/engine'
import { formatTotal } from '../lib/catalog'
import { genreLabel, uniqueArtwork } from '../lib/genres'
import { toSimplified } from '../lib/simplify'
import { RecoPlaylistCard, Section, ShelfRow } from '../components/Cards'
import { PreferenceSlider } from '../components/Taste'
import {
  IconApple,
  IconChevronDown,
  IconRefresh,
  IconSparkle,
  IconShield,
  IconPlus,
  IconNote,
} from '../components/Icons'

interface Props {
  lib: Library
  cat: Catalog
}

export function Playlists({ lib, cat }: Props) {
  const user = useUser()
  const profile = useProfile()
  const [reroll, setReroll] = useState(0)
  const [showHow, setShowHow] = useState(false)
  const [showSettings, setShowSettings] = useState(false)

  const recentTracks = useMemo(
    () => profile.recent.map((id) => cat.byId.get(id)).filter((t): t is NonNullable<typeof t> => !!t),
    [profile.recent, cat]
  )
  const ctx = useMemo(
    () => makeCtx(profile, recentTracks, user.blockedArtists, cat),
    [profile, recentTracks, user.blockedArtists, cat]
  )

  const persona = useMemo(
    () => describePersona(profile.taste, profile.events.length),
    [profile.taste, profile.events.length]
  )

  const blocks = useMemo(() => {
    // 换一批 = 轮换展示的推荐集合，而不是改写集合内容，保证卡片与详情页始终一致
    const rotate = <T,>(arr: T[], n: number): T[] =>
      arr.length ? [...arr.slice(n % arr.length), ...arr.slice(0, n % arr.length)] : arr
    const taste = rotate(tasteCollections(cat, profile.taste, ctx, 8), reroll).slice(0, 4)
    const similar = similarCollections(cat, profile.taste, ctx, user.playlists, 4)
    const liked = likedCollection(cat, profile, profile.taste, ctx)
    const explore = rotate(exploreCollections(cat, profile.taste, ctx, 8), reroll).slice(0, 4)
    const scenes = sceneCollections(cat, profile.taste, ctx, 5)
    const editorial = editorialCollections(cat, profile.taste, 4)
    return {
      taste,
      similar: (() => {
        const list = [...similar]
        if (liked && !list.some((c) => c.id === liked.id)) list.push(liked)
        return list.slice(0, 4)
      })(),
      explore,
      scenes,
      editorial,
    }
  }, [cat, profile, ctx, user.playlists, reroll])

  const total =
    blocks.taste.length +
    blocks.similar.length +
    blocks.explore.length +
    blocks.scenes.length +
    blocks.editorial.length

  return (
    <div className="view__inner">
      <header className="pagehead">
        <div>
          <div className="pagehead__eyebrow">音乐库</div>
          <h1 className="pagehead__title">歌单</h1>
          <p className="pagehead__desc">我的歌单与按口味生成的推荐集合都在这里，推荐歌单点开有独立详情页。</p>
          <div className="pagehead__meta">
            <span>{total} 个推荐集合</span>
            <span className="pagehead__sep" />
            <span>{lib.tracks.length} 首曲库样本</span>
            <span className="pagehead__sep" />
            <span>当前人格「{persona.name}」</span>
          </div>
        </div>
        <div className="pagehead__actions">
          <button
            className={`btn btn--ghost btn--sm${user.amLink ? ' btn--ok' : ''}`}
            onClick={() => uiStore.openModal({ type: 'appleMusic' })}
            title={user.amLink ? `已导入 ${user.amLink.playlists} 个歌单` : '尚未连接本机 Apple Music'}
          >
            <IconApple size={14} />
            <span className="am-long">
              {user.amLink ? `Apple Music · ${user.amLink.playlists} 个歌单` : 'Apple Music 未连接'}
            </span>
            <span className="am-short">Apple Music</span>
            <span className={`am-dot${user.amLink ? ' am-dot--on' : ''}`} />
          </button>
          <button className="btn btn--ghost btn--sm" onClick={() => setReroll((r) => r + 1)}>
            <IconRefresh size={14} /> 换一批
          </button>
          <div className="popwrap">
            <button
              className={`btn btn--ghost btn--sm${showSettings ? ' btn--on' : ''}`}
              onClick={() => setShowSettings((v) => !v)}
              aria-expanded={showSettings}
            >
              <IconSparkle size={14} /> 推荐设置
              <IconChevronDown size={13} style={{ transform: showSettings ? 'rotate(180deg)' : undefined }} />
            </button>
            {showSettings ? (
              <div className="popover">
                <div className="popover__label">影响推荐结果的参数</div>
                <PreferenceSlider
                  label="求新程度"
                  value={Math.round(profile.taste.novelty * 100)}
                  onChange={(v) => profileStore.patchTaste({ novelty: v / 100 })}
                  lowLabel="熟悉优先"
                  highLabel="陌生优先"
                  desc="越高越倾向推荐没听过的艺人"
                />
                <div className="popover__row">
                  <div>
                    <div className="popover__name">自动续播</div>
                    <div className="popover__hint">队列结束后按相似度继续</div>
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
                <div className="popover__row">
                  <div>
                    <div className="popover__name">已屏蔽艺人</div>
                    <div className="popover__hint">{user.blockedArtists.length ? user.blockedArtists.join('、') : '暂无'}</div>
                  </div>
                  {user.blockedArtists.length ? (
                    <button
                      className="popover__link"
                      onClick={() => {
                        user.blockedArtists.forEach((a) => userStore.unblockArtist(a))
                        toast('已恢复全部艺人推荐')
                      }}
                    >
                      全部恢复
                    </button>
                  ) : null}
                </div>
                <button className="popover__link" onClick={() => navigate(href.persona)}>
                  在听感画像里精细调整 →
                </button>
              </div>
            ) : null}
          </div>
        </div>
      </header>

      <Section
        title="我的歌单"
        desc={user.playlists.length ? `${user.playlists.length} 个歌单 · 可作为相似推荐与歌单电台的偏好中心` : '还没有自己的歌单'}
        action={
          <div className="pagehead__actions">
            <button className="btn btn--ghost btn--sm" onClick={() => uiStore.openModal({ type: 'createPlaylist' })}>
              <IconPlus size={13} /> 新建
            </button>
            <button className="btn btn--ghost btn--sm" onClick={() => uiStore.openModal({ type: 'appleMusic' })}>
              <IconApple size={13} /> 导入
            </button>
          </div>
        }
      >
        {user.playlists.length ? (
          <div className="plgrid">
            {user.playlists.map((pl) => {
              const genre = pl.tracks.length ? pl.tracks[0].cg : ''
              const dur = pl.tracks.reduce((s, t) => s + t.ms, 0)
              return (
                <button key={pl.id} className="minecard" onClick={() => navigate(href.playlist(pl.id))}>
                  <span className="minecard__cover">
                    {uniqueArtwork(pl.tracks, 120, 4).map((src, i) => (
                      <img key={i} src={src} alt="" loading="lazy" />
                    ))}
                    {pl.tracks.length === 0 ? <IconNote size={22} /> : null}
                  </span>
                  <span className="minecard__texts">
                    <span className="minecard__name">{toSimplified(pl.name)}</span>
                    <span className="minecard__meta">
                      {pl.tracks.length} 首
                      {pl.tracks.length ? ` · ${formatTotal(dur)}` : ''}
                      {genre ? ` · ${genreLabel(genre)}` : ''}
                    </span>
                  </span>
                </button>
              )
            })}
          </div>
        ) : (
          <div className="emptyline">
            新建一个歌单，或用 Apple Music 导入已有歌单；导入的歌单只作为推荐偏好来源，不提供整单播放。
          </div>
        )}
      </Section>

      {blocks.taste.length ? (
        <Section
          title="为你精选"
          desc="按画像里的流派权重分配席位，每张歌单的贴合度由列表内曲目的四轴距离计算"
        >
          <ShelfRow wide>
            {blocks.taste.map((c) => (
              <RecoPlaylistCard key={c.id} item={c} />
            ))}
          </ShelfRow>
        </Section>
      ) : null}

      {blocks.similar.length ? (
        <Section
          title="相似音乐"
          desc={
            user.playlists.some((p) => p.tracks.length >= 4)
              ? '以你已有的歌单为偏好中心，补齐其中没有的相邻作品'
              : '以「我喜欢的音乐」为偏好中心生成的相邻歌单'
          }
        >
          <ShelfRow wide>
            {blocks.similar.map((c) => (
              <RecoPlaylistCard key={c.id} item={c} />
            ))}
          </ShelfRow>
        </Section>
      ) : null}

      {blocks.explore.length ? (
        <Section
          title="风格探索"
          desc="画像里权重最低、但曲库样本足够的流派，优先补上你没碰过的部分"
          action={
            user.blockedArtists.length ? (
              <span className="section__note">
                <IconShield size={12} /> 已屏蔽 {user.blockedArtists.length} 位艺人
              </span>
            ) : null
          }
        >
          <ShelfRow wide>
            {blocks.explore.map((c) => (
              <RecoPlaylistCard key={c.id} item={c} />
            ))}
          </ShelfRow>
        </Section>
      ) : null}

      {blocks.scenes.length ? (
        <Section title="场景歌单" desc="以场景的听感目标与你的口味按比例混合，同一场景每天结果不同">
          <ShelfRow wide>
            {blocks.scenes.map((c) => (
              <RecoPlaylistCard key={c.id} item={c} />
            ))}
          </ShelfRow>
        </Section>
      ) : null}

      {blocks.editorial.length ? (
        <Section title="编辑精选" desc="不掺入个人偏好的曲库规则切片，用来校准推荐池的覆盖">
          <ShelfRow wide>
            {blocks.editorial.map((c) => (
              <RecoPlaylistCard key={c.id} item={c} />
            ))}
          </ShelfRow>
        </Section>
      ) : null}

      <div className="howline">
        <button className="howline__btn" onClick={() => setShowHow((v) => !v)} aria-expanded={showHow}>
          <IconSparkle size={13} /> 这些歌单是怎么来的？
          <IconChevronDown size={13} style={{ transform: showHow ? 'rotate(180deg)' : undefined }} />
        </button>
        {showHow ? (
          <div className="howline__body">
            <p>
              每张推荐歌单都是当场由推荐引擎生成的，不是静态内容：先把你的行为（完整播放、收藏、跳过、不喜欢、
              屏蔽艺人）折算成四轴听感坐标与流派权重，再在曲库里按距离挑选，最后用 MMR 重排避免同一艺人或流派刷屏。
            </p>
            <p>
              「贴合度」= 列表内每首曲目与偏好中心的高斯核相似度均值；场景歌单的偏好中心是「你的口味 ×
              场景氛围」。没有足够计算依据时，界面不会显示百分比。
            </p>
            <div className="howline__links">
              <button className="howline__link" onClick={() => navigate(href.persona)}>
                查看我的听感画像
              </button>
              <button className="howline__link" onClick={() => uiStore.openModal({ type: 'appleMusic' })}>
                链接 Apple Music
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  )
}
