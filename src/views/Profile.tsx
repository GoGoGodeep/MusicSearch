/**
 * 我的（个人中心）
 * ---------------------------------------------------------------
 * 移动端底部导航只有四栏，因此画像、收藏、歌单、关注、设置与平台连接
 * 都收敛到这里作为二级入口；桌面端仍可从侧栏直达各页。
 * 页面只做聚合与概览，具体数据在各页维护，避免重复展示同一批内容。
 */
import { useMemo } from 'react'
import type { Library } from '../lib/types'
import type { Catalog } from '../lib/catalog'
import { useProfile } from '../lib/hooks'
import { useUser, userStore } from '../lib/userstore'
import { href, navigate } from '../lib/router'
import { uiStore } from '../lib/ui'
import { UserAvatar } from '../components/Chrome'
import { Section } from '../components/Cards'
import { PRIVACY_EFFECTS } from '../lib/privacy'
import {
  IconHeart,
  IconClock,
  IconLibrary,
  IconUser,
  IconSettings,
  IconSparkle,
  IconDownload,
  IconShield,
  IconNote,
  IconApple,
  IconChevronRight,
  IconList,
  IconTrash,
} from '../components/Icons'

export function Profile({ lib, cat }: { lib: Library; cat: Catalog }) {
  const profile = useProfile()
  const user = useUser()

  void lib
  const stats = useMemo(() => {
    const plays = Object.values(profile.playCount).reduce((s, n) => s + n, 0)
    const likedArtists = new Set(
      (profile.likedTracks || []).map((t) => t.ar).concat(profile.liked.map((id) => cat.byId.get(id)?.ar || ''))
    )
    likedArtists.delete('')
    return {
      likes: profile.liked.length,
      playlists: user.playlists.length,
      followed: user.followed.length,
      plays,
      artists: likedArtists.size,
      personaEvents: profile.events.length,
      disliked: profile.disliked.length,
      blocked: user.blockedArtists.length,
    }
  }, [profile, user.playlists.length, user.followed.length, user.blockedArtists.length, cat])

  const storage = userStore.storageInfo()

  const mine = [
    { id: 'persona', label: '听感画像', hint: '八种人格 · 四轴雷达 · 时间窗对比', icon: IconSparkle, to: href.persona },
    { id: 'liked', label: '收藏', hint: `${stats.likes} 首 · 正向偏好来源`, icon: IconHeart, to: href.liked },
    { id: 'playlists', label: '歌单', hint: `${stats.playlists} 个 · 可作相似推荐中心`, icon: IconLibrary, to: href.playlists },
    { id: 'artists', label: '关注歌手', hint: `${stats.followed} 位 · 本机保留`, icon: IconUser, to: href.artists },
    { id: 'recent', label: '最近播放', hint: `${profile.recent.length} 首 · 按播放顺序`, icon: IconClock, to: href.recent },
    { id: 'settings', label: '设置', hint: '偏好、播放、外观与数据', icon: IconSettings, to: href.settings },
  ]

  return (
    <div className="view__inner">
      <header className="profilehead">
        <UserAvatar size={80} className="profilehead__avatar" />
        <div className="profilehead__main">
          <div className="pagehead__eyebrow">我的</div>
          <div className="profilehead__name">{user.settings.displayName || 'Echo 乐迷'}</div>
          <div className="profilehead__sub">
            <span>加入于 {new Date(profile.createdAt).toLocaleDateString('zh-CN')}</span>
            <span className="pagehead__sep" />
            <span>{profile.events.length} 次行为</span>
            <span className="pagehead__sep" />
            <span>{user.settings.privateSession ? '隐私模式' : '数据仅存本机'}</span>
          </div>
        </div>
        <div className="profilehead__actions">
          <button className="btn btn--ghost btn--sm" onClick={() => navigate(href.settings)}>
            <IconSettings size={14} /> 编辑资料
          </button>
          <button className="btn btn--ghost btn--sm" onClick={() => navigate(href.persona)}>
            <IconSparkle size={14} /> 听感画像
          </button>
        </div>
      </header>

      <div className="overview">
        {[
          { num: String(stats.likes), label: '收藏曲目' },
          { num: String(stats.playlists), label: '我的歌单' },
          { num: String(stats.followed), label: '关注歌手' },
          { num: String(stats.plays), label: '累计播放' },
        ].map((o) => (
          <div className="overview__cell" key={o.label}>
            <div className="overview__num">{o.num}</div>
            <div className="overview__label">{o.label}</div>
          </div>
        ))}
      </div>

      {user.settings.privateSession ? (
        <div className="mine__privacy">
          <IconShield size={16} />
          <div>
            <strong>隐私模式已开启</strong>
            <span>{PRIVACY_EFFECTS.slice(0, 2).join('；')}；显式收藏与歌单仍会保存</span>
          </div>
          <button className="btn btn--ghost btn--sm" onClick={() => navigate(href.settings)}>
            管理
          </button>
        </div>
      ) : null}

      <Section title="我的音乐与设置" desc="移动端四栏导航下，这些入口集中在「我的」">
        <div className="entrygrid">
          {mine.map((e) => {
            const Icon = e.icon
            return (
              <button key={e.id} className="entrycard" onClick={() => navigate(e.to)}>
                <span className="entrycard__icon">
                  <Icon size={18} />
                </span>
                <span className="entrycard__texts">
                  <span className="entrycard__name">{e.label}</span>
                  <span className="entrycard__hint">{e.hint}</span>
                </span>
                <IconChevronRight size={15} />
              </button>
            )
          })}
          <button className="entrycard" onClick={() => uiStore.openModal({ type: 'appleMusic' })}>
            <span className="entrycard__icon">
              <IconApple size={18} />
            </span>
            <span className="entrycard__texts">
              <span className="entrycard__name">平台连接 · Apple Music</span>
              <span className="entrycard__hint">
                {user.amLink ? `已导入 ${user.amLink.playlists} 个歌单 · 仅 macOS` : '仅 macOS 本机可用 · 未连接'}
              </span>
            </span>
            <IconChevronRight size={15} />
          </button>
        </div>
      </Section>

      <Section title="推荐数据" desc="每一条都能在设置页查看与撤销，不做隐性收集">
        <div className="datacard">
          <div className="datacard__row">
            <span>
              <IconList size={14} /> 不喜欢的曲目
            </span>
            <strong>{stats.disliked} 首</strong>
          </div>
          <div className="datacard__row">
            <span>
              <IconTrash size={14} /> 屏蔽的歌手
            </span>
            <strong>{stats.blocked} 位</strong>
          </div>
          <div className="datacard__row">
            <span>
              <IconNote size={14} /> 行为记录
            </span>
            <strong>{stats.personaEvents} 条（最多 600 条）</strong>
          </div>
          <div className="datacard__actions">
            <button className="btn btn--ghost btn--sm" onClick={() => navigate(href.settings)}>
              查看与管理
            </button>
          </div>
        </div>
      </Section>

      <Section title="数据与备份" desc="localStorage 为主副本，IndexedDB 为镜像；导出文件带版本号，可合并或替换">
        <div className="datacard">
          <div className="datacard__row">
            <span>本地占用</span>
            <strong>{Math.max(1, Math.round(storage.bytes / 1024))} KB</strong>
          </div>
          <div className="datacard__row">
            <span>最近保存</span>
            <strong>{storage.lastSavedAt ? new Date(storage.lastSavedAt).toLocaleString('zh-CN') : '尚未写入'}</strong>
          </div>
          <div className="datacard__row">
            <span>镜像状态</span>
            <strong className={storage.mirrorOk ? 'datacard__ok' : 'datacard__warn'}>
              {storage.mirrorOk ? 'IndexedDB 已同步' : 'IndexedDB 暂未同步'}
            </strong>
          </div>
          <div className="datacard__row">
            <span>曲库样本</span>
            <strong>{cat.tracks.length} 首</strong>
          </div>
          <div className="datacard__actions">
            <button className="btn btn--ghost btn--sm" onClick={() => navigate(href.settings)}>
              <IconDownload size={14} /> 导出 / 导入
            </button>
            <button className="btn btn--ghost btn--sm" onClick={() => navigate(href.prefs(false))}>
              <IconSparkle size={14} /> 重新定制偏好
            </button>
          </div>
        </div>
      </Section>
    </div>
  )
}
