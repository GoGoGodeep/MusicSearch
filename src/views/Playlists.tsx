/**
 * 歌单
 * ---------------------------------------------------------------
 * 只剩「我的歌单」。为你精选 / 风格探索 / 场景歌单已删除，
 * 相似音乐与编辑精选已移到首页；推荐集合的详情页仍然保留，
 * 从首页卡片点开即可，旧链接也照旧能打开。
 *
 * 这个页面只做一件事：实名列出本机保存的歌单，并提供新建与导入入口。
 */
import type { Library } from '../lib/types'
import type { Catalog } from '../lib/catalog'
import { useUser } from '../lib/userstore'
import { uiStore } from '../lib/ui'
import { href, navigate } from '../lib/router'
import { formatTotal } from '../lib/catalog'
import { genreLabel, uniqueArtwork } from '../lib/genres'
import { toSimplified } from '../lib/simplify'
import { Section } from '../components/Cards'
import { IconApple, IconPlus, IconNote } from '../components/Icons'

interface Props {
  lib: Library
  cat: Catalog
}

export function Playlists({ lib, cat }: Props) {
  const user = useUser()
  void cat

  return (
    <div className="view__inner">
      <header className="pagehead">
        <div>
          <div className="pagehead__eyebrow">音乐库</div>
          <h1 className="pagehead__title">歌单</h1>
          <p className="pagehead__desc">
            本机保存的歌单都在这里；Apple Music 导入的歌单只作为推荐偏好来源，不提供整单播放。
          </p>
          <div className="pagehead__meta">
            <span>{user.playlists.length} 个歌单</span>
            <span className="pagehead__sep" />
            <span>{lib.tracks.length} 首曲库样本</span>
          </div>
        </div>
      </header>

      <Section
        title="我的歌单"
        desc={user.playlists.length ? `${user.playlists.length} 个歌单 · 可作为首页「相似音乐」的偏好中心` : '还没有自己的歌单'}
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
    </div>
  )
}
