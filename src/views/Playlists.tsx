import { useUser } from '../lib/userstore'
import { uiStore } from '../lib/ui'
import { href, navigate } from '../lib/router'
import { PlaylistCard } from '../components/TrackList'
import { Empty } from '../components/States'
import { IconApple, IconNote, IconSparkle } from '../components/Icons'

/**
 * 歌单：个性化推荐的种子来源。
 * 主要来自 Apple Music 导入；打开任一歌单即进入「歌单电台」推荐流。
 */
export function Playlists() {
  const user = useUser()
  const playlists = user.playlists

  return (
    <div className="view__inner">
      <div className="pagehead">
        <div>
          <div className="pagehead__eyebrow">PLAYLIST RADIO</div>
          <h1 className="pagehead__title">歌单推荐</h1>
          <p className="pagehead__desc">
            以歌单为偏好中心生成推荐 · 链接 Apple Music 把你的歌单带进来
          </p>
        </div>
        <button className="btn btn--primary btn--sm" onClick={() => uiStore.openModal({ type: 'appleMusic' })}>
          <IconApple size={15} /> 链接 Apple Music
        </button>
      </div>

      {playlists.length ? (
        <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))' }}>
          {playlists.map((pl) => (
            <PlaylistCard
              key={pl.id}
              id={pl.id}
              name={pl.name}
              sub={`${pl.tracks.length} 首 · 歌单电台`}
              tracks={pl.tracks}
            />
          ))}
        </div>
      ) : (
        <Empty
          icon={<IconNote size={40} />}
          title="还没有歌单"
          desc="链接本机「音乐」App 导入 Apple Music 歌单，Echo 会基于歌单听感为你持续推荐。"
          action={
            <button className="btn btn--primary btn--sm" onClick={() => uiStore.openModal({ type: 'appleMusic' })}>
              <IconApple size={15} /> 导入 Apple Music 歌单
            </button>
          }
        />
      )}

      <div className="set-section" style={{ marginTop: 32 }}>
        <div className="set-section__title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <IconSparkle size={16} style={{ color: 'var(--accent)' }} /> 推荐如何工作
        </div>
        <div className="set-section__desc" style={{ lineHeight: 1.9 }}>
          每个歌单会聚合出一组听感坐标与流派偏好，Echo 据此在曲库中挑选气质相近、且不在歌单内的新曲目，
          生成「歌单电台」。你的喜欢与不喜欢会进一步校准推荐方向。
        </div>
        <button className="btn btn--ghost btn--sm" style={{ marginTop: 14 }} onClick={() => navigate(href.persona)}>
          查看我的听感画像
        </button>
      </div>
    </div>
  )
}