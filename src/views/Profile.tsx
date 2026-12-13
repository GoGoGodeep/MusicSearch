import { useMemo } from 'react'
import type { Catalog } from '../lib/catalog'
import { describePersona } from '../lib/engine'
import { useProfile } from '../lib/hooks'
import { useUser } from '../lib/userstore'
import { href, navigate } from '../lib/router'
import { TrackCard, Shelf } from '../components/TrackList'
import { UserAvatar } from '../components/Chrome'
import { Empty } from '../components/States'
import {
  IconHeart,
  IconClock,
  IconDownload,
  IconSparkle,
  IconSettings,
  IconChevronRight,
  IconNote,
} from '../components/Icons'

interface Props {
  cat: Catalog
}

export function Profile({ cat }: Props) {
  const profile = useProfile()
  const user = useUser()

  const persona = useMemo(
    () => describePersona(profile.taste, profile.events.length),
    [profile.taste, profile.events.length]
  )

  const plays = Object.values(profile.playCount).reduce((s, n) => s + n, 0)
  const recentTracks = useMemo(
    () => profile.recent.map((id) => cat.byId.get(id)).filter((t): t is NonNullable<typeof t> => !!t).slice(0, 12),
    [profile.recent, cat]
  )

  const shortcuts = [
    { label: '我的歌单', desc: `${user.playlists.length} 个`, icon: IconNote, to: href.playlists },
    { label: '听感画像', desc: persona.name, icon: IconSparkle, to: href.persona },
  ]

  return (
    <div className="view__inner">
      <div className="profilehead">
        <UserAvatar size={96} className="profilehead__avatar" />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="pagehead__eyebrow">个人中心</div>
          <div className="profilehead__name">{user.settings.displayName}</div>
          <div className="profilehead__sub">
            音乐人格「{persona.name}」 · {persona.title} · 加入于 {new Date(profile.createdAt).toLocaleDateString('zh-CN')}
          </div>
        </div>
        <button className="btn btn--ghost btn--sm" onClick={() => navigate(href.settings)}>
          <IconSettings size={14} /> 编辑资料
        </button>
      </div>

      <div className="statgrid">
        <div className="statcard">
          <div className="statcard__num">{profile.liked.length}</div>
          <div className="statcard__label">喜欢的音乐</div>
        </div>
        <div className="statcard">
          <div className="statcard__num">{user.playlists.length}</div>
          <div className="statcard__label">歌单</div>
        </div>
        <div className="statcard">
          <div className="statcard__num">{plays}</div>
          <div className="statcard__label">播放次数</div>
        </div>
      </div>

      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', marginBottom: 40 }}>
        {shortcuts.map((s) => {
          const Icon = s.icon
          return (
            <div key={s.label} className="tile" style={{ height: 72, padding: '0 16px' }} onClick={() => navigate(s.to)}>
              <span style={{ width: 44, height: 44, borderRadius: 10, background: 'var(--accent-soft)', color: 'var(--accent)', display: 'flex', alignItems: 'center', justifyContent: 'center', flex: '0 0 auto' }}>
                <Icon size={20} />
              </span>
              <span style={{ flex: 1, minWidth: 0 }}>
                <span className="tile__name" style={{ display: 'block' }}>{s.label}</span>
                <span style={{ fontSize: 'calc(11.5px * var(--fs))', color: 'var(--text-2)' }}>{s.desc}</span>
              </span>
              <IconChevronRight size={16} style={{ color: 'var(--text-3)' }} />
            </div>
          )
        })}
      </div>

      {recentTracks.length ? (
        <Shelf title="最近播放">
          {recentTracks.map((t) => (
            <TrackCard key={t.id} track={t} queue={recentTracks} />
          ))}
        </Shelf>
      ) : (
        <Empty icon={<IconNote size={40} />} title="还没有播放记录" desc="去首页听听今日推荐吧。" action={<button className="btn btn--primary btn--sm" onClick={() => navigate(href.home)}>回到首页</button>} />
      )}

      <div className="set-section" style={{ marginTop: 8 }}>
        <div className="set-section__title">听感画像</div>
        <div className="set-section__desc">{persona.desc}</div>
        <div className="bars">
          {persona.axes.map((ax) => (
            <div className="bar" key={ax.key}>
              <span className="bar__name">{ax.label}</span>
              <span className="bar__track">
                <span className="bar__fill" style={{ width: `${ax.value * 100}%` }} />
              </span>
              <span className="bar__val">{Math.round(ax.value * 100)}</span>
            </div>
          ))}
        </div>
        <button className="btn btn--ghost btn--sm" style={{ marginTop: 18 }} onClick={() => navigate(href.persona)}>
          <IconSparkle size={14} /> 查看完整画像
        </button>
      </div>
    </div>
  )
}
