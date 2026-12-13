/**
 * 最近播放
 * 保留最近一次播放顺序，可清空；清空只影响列表，不删除收藏与行为日志。
 */
import { useMemo } from 'react'
import type { Catalog } from '../lib/catalog'
import type { Track } from '../lib/types'
import { useProfile, toast } from '../lib/hooks'
import { profileStore } from '../lib/profile'
import { uiStore } from '../lib/ui'
import { navigate, href } from '../lib/router'
import { ListActions, TrackTable } from '../components/Lists'
import { Empty } from '../components/States'
import { IconClock, IconTrash } from '../components/Icons'

export function Recent({ cat }: { cat: Catalog }) {
  const profile = useProfile()

  const tracks = useMemo(
    () => profile.recent.map((id) => cat.byId.get(id)).filter((t): t is Track => !!t),
    [profile.recent, cat]
  )

  return (
    <div className="view__inner">
      <header className="pagehead">
        <div>
          <div className="pagehead__eyebrow">音乐库</div>
          <h1 className="pagehead__title">最近播放</h1>
          <p className="pagehead__desc">
            {tracks.length ? `最近 ${tracks.length} 首 · 按最后一次播放排序` : '播放记录会出现在这里。'}
          </p>
        </div>
        {tracks.length ? (
          <div className="pagehead__actions">
            <button
              className="btn btn--ghost btn--sm"
              onClick={() =>
                uiStore.openModal({
                  type: 'confirm',
                  title: '清空最近播放？',
                  desc: '只清空这个列表，收藏、歌单与行为日志不受影响。',
                  danger: true,
                  action: () => {
                    profileStore.clearRecent()
                    toast('已清空最近播放')
                  },
                })
              }
            >
              <IconTrash size={14} /> 清空列表
            </button>
          </div>
        ) : null}
      </header>

      {tracks.length ? (
        <>
          <ListActions tracks={tracks} extra={<span className="listactions__note">{tracks.length} 首</span>} />
          <TrackTable tracks={tracks} queue={tracks} />
        </>
      ) : (
        <Empty
          icon={<IconClock size={36} />}
          title="还没有播放记录"
          desc="去首页听一首，播放会立即计入最近播放与听感画像。"
          action={
            <button className="btn btn--primary btn--sm" onClick={() => navigate(href.home)}>
              去首页
            </button>
          }
        />
      )}
    </div>
  )
}
