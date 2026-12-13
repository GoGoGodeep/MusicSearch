import { useEffect, useMemo, useRef, useState } from 'react'
import { useUser, userStore } from '../lib/userstore'
import { useProfile, toast } from '../lib/hooks'
import { profileStore } from '../lib/profile'
import { getCachedLibrary } from '../lib/api'
import { formatBytes } from '../lib/localdb'
import { uiStore } from '../lib/ui'
import { navigate, href } from '../lib/router'
import { describeSeedPrefs } from '../lib/seedPreferences'
import { applyBundle, exportBundle, inspectBundle } from '../lib/backup'
import type { BundleInspection, ImportMode } from '../lib/backup'
import { useRecoHistory, clearRecommendations, RECO_KIND_LABEL } from '../lib/recohistory'
import { PRIVACY_EFFECTS, EXPLICIT_EFFECTS, discardSessionNow } from '../lib/privacy'
import { clearCachedLibrary } from '../lib/libcache'
import { artwork, genreLabel } from '../lib/genres'
import { toSimplified } from '../lib/simplify'
import {
  clearBridge,
  getBridge,
  isLocalPage,
  setBridge,
  subscribeBridge,
  testBridge,
} from '../lib/bridge'
import type { BridgeConfig } from '../lib/bridge'
import { UserAvatar } from '../components/Chrome'
import {
  IconDownload,
  IconTrash,
  IconApple,
  IconShield,
  IconRefresh,
  IconUpload,
  IconList,
  IconCheck,
} from '../components/Icons'

function Switch({ on, onChange }: { on: boolean; onChange: (v: boolean) => void }) {
  return (
    <button className={`switch${on ? ' switch--on' : ''}`} role="switch" aria-checked={on} onClick={() => onChange(!on)}>
      <span className="switch__knob" />
    </button>
  )
}

function Seg<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T
  options: { id: T; label: string }[]
  onChange: (v: T) => void
}) {
  return (
    <span className="seg">
      {options.map((o) => (
        <button key={o.id} className={`seg__opt${value === o.id ? ' seg__opt--on' : ''}`} onClick={() => onChange(o.id)}>
          {o.label}
        </button>
      ))}
    </span>
  )
}

/* ── 云端 → 本机桥接配置 ─────────────────────────────── */

const BRIDGE_INPUT = {
  width: '100%',
  background: 'var(--hover)',
  border: '1px solid var(--line)',
  borderRadius: 8,
  padding: '9px 12px',
  color: 'var(--text)',
  fontSize: 'calc(13px * var(--fs))',
  outline: 'none',
  fontFamily: 'inherit',
} as const

const shortHost = (url: string) => {
  try {
    return new URL(url).host
  } catch {
    return url
  }
}

/**
 * 线上版本通过隧道访问本机「音乐」App。
 * 地址与令牌只存在本机浏览器，不会进入导出文件。
 */
function BridgeRow() {
  const [cfg, setCfg] = useState<BridgeConfig | null>(() => getBridge())
  const [open, setOpen] = useState(false)
  const [url, setUrl] = useState(() => getBridge()?.url || '')
  const [token, setToken] = useState(() => getBridge()?.token || '')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  useEffect(
    () =>
      subscribeBridge(() => {
        const next = getBridge()
        setCfg(next)
        setUrl(next?.url || '')
        setToken(next?.token || '')
      }),
    []
  )

  if (isLocalPage()) {
    return (
      <div className="set-row">
        <div>
          <div className="set-row__name">云端连接本机</div>
          <div className="set-row__hint">当前在本机打开，Apple Music 功能直接可用，无需隧道</div>
        </div>
        <span className="set-badge">本机</span>
      </div>
    )
  }

  const save = async () => {
    if (busy) return
    setBusy(true)
    setMsg(null)
    const draft = { url: url.trim(), token: token.trim() }
    const result = await testBridge(draft)
    setBusy(false)
    setMsg({ ok: result.ok, text: result.message })
    if (result.ok) {
      setBridge(draft)
      setOpen(false)
      toast('已连接本机 Apple Music')
    }
  }

  const disconnect = () => {
    clearBridge()
    setMsg(null)
    setOpen(false)
    toast('已断开本机连接，仅保留云端能力')
  }

  return (
    <>
      <div className="set-row" style={{ alignItems: 'flex-start' }}>
        <div>
          <div className="set-row__name">云端连接本机</div>
          <div className="set-row__hint">
            {cfg ? `已连接 ${shortHost(cfg.url)}` : '云端版本需连回本机，才能读写「音乐」App 歌单'}
          </div>
        </div>
        <span style={{ display: 'flex', gap: 8, flex: '0 0 auto' }}>
          {cfg ? (
            <button className="btn btn--ghost btn--sm" onClick={disconnect}>断开</button>
          ) : null}
          <button className="btn btn--ghost btn--sm" onClick={() => setOpen((v) => !v)}>
            {open ? '收起' : cfg ? '修改' : '配置'}
          </button>
        </span>
      </div>

      {open ? (
        <div style={{ padding: '2px 0 16px' }}>
          <div className="set-row__hint" style={{ maxWidth: 560, marginBottom: 12 }}>
            在 Mac 上运行 <code style={{ fontSize: 'calc(11.5px * var(--fs))' }}>npm run bridge</code>，
            终端会打印隧道地址与访问令牌，粘贴到下面。令牌等同于操作本机音乐资料库的凭证，请勿分享，也不会写入导出文件。
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, maxWidth: 460 }}>
            <div>
              <div className="set-row__hint" style={{ marginBottom: 5 }}>隧道地址</div>
              <input
                style={BRIDGE_INPUT}
                value={url}
                placeholder="https://xxxx.trycloudflare.com"
                spellCheck={false}
                autoComplete="off"
                onChange={(e) => setUrl(e.target.value)}
              />
            </div>
            <div>
              <div className="set-row__hint" style={{ marginBottom: 5 }}>访问令牌</div>
              <input
                style={BRIDGE_INPUT}
                value={token}
                type="password"
                placeholder="终端输出的 48 位令牌"
                spellCheck={false}
                autoComplete="off"
                onChange={(e) => setToken(e.target.value)}
              />
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button className="btn btn--primary btn--sm" disabled={busy || !url.trim() || !token.trim()} onClick={save}>
                {busy ? '测试中…' : '保存并测试'}
              </button>
              <button
                className="btn btn--ghost btn--sm"
                onClick={() => {
                  setUrl(cfg?.url || '')
                  setToken(cfg?.token || '')
                  setMsg(null)
                }}
              >
                还原
              </button>
            </div>
            {msg ? (
              <div style={{ fontSize: 'calc(12px * var(--fs))', color: msg.ok ? 'var(--accent)' : 'var(--danger)', lineHeight: 1.6 }}>
                {msg.text}
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </>
  )
}

/* ── 设置页 ───────────────────────────────────────────── */

export function Settings() {
  const user = useUser()
  const storage = userStore.storageInfo()
  const profile = useProfile()
  const s = user.settings
  const fileRef = useRef<HTMLInputElement>(null)
  const avatarRef = useRef<HTMLInputElement>(null)
  const backupRef = useRef<HTMLInputElement>(null)
  const lib = getCachedLibrary()
  const recos = useRecoHistory()
  const [preview, setPreview] = useState<BundleInspection | null>(null)
  const [expanded, setExpanded] = useState<'disliked' | 'blocked' | 'recos' | null>(null)

  const byId = useMemo(() => new Map((lib?.tracks || []).map((t) => [t.id, t])), [lib])

  const dislikedTracks = useMemo(
    () => profile.disliked.map((id) => byId.get(id)).filter((t): t is NonNullable<typeof t> => !!t),
    [profile.disliked, byId]
  )

  const pickAvatar = (file: File) => {
    if (file.size > 1.5 * 1024 * 1024) {
      toast('图片过大，请选择 1.5MB 以内的图片')
      return
    }
    const reader = new FileReader()
    reader.onload = () => {
      userStore.setSettings({ avatar: String(reader.result) })
      toast('头像已更新')
    }
    reader.readAsDataURL(file)
  }

  const doExport = () => {
    const text = exportBundle()
    const blob = new Blob([text], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `echo-backup-${new Date().toISOString().slice(0, 10)}.json`
    a.click()
    URL.revokeObjectURL(url)
    toast('已导出备份（不含令牌与头像）')
  }

  const readBackup = (file: File) => {
    if (file.size > 12 * 1024 * 1024) {
      toast('备份文件超过 12MB，请确认文件是否正确')
      return
    }
    const reader = new FileReader()
    reader.onload = () => {
      const result = inspectBundle(String(reader.result))
      setPreview(result)
      if (!result.ok) toast(`无法导入：${result.error}`)
    }
    reader.readAsText(file)
  }

  const runImport = (mode: ImportMode) => {
    if (!preview?.bundle) return
    const res = applyBundle(preview.bundle, mode)
    if (res.ok) {
      toast(mode === 'merge' ? '已合并导入' : '已替换为本机数据')
      setPreview(null)
    } else {
      toast(`导入失败：${res.error}${res.rolledBack ? '（已回滚到导入前）' : '（回滚未完成，请检查数据）'}`)
    }
  }

  return (
    <div className="view__inner" style={{ maxWidth: 860 }}>
      <div className="pagehead">
        <div>
          <div className="pagehead__eyebrow">系统设置</div>
          <h1 className="pagehead__title">设置</h1>
          <p className="pagehead__desc">偏好、推荐数据、隐私与备份都在这里；画像重置与全部清空严格区分。</p>
        </div>
      </div>

      <div className="set-section">
        <div className="set-section__title">个人资料</div>
        <div className="set-section__desc">仅保存在本机，不会上传服务器</div>
        <div className="set-row">
          <div>
            <div className="set-row__name">头像</div>
            <div className="set-row__hint">显示在顶栏、首页与个人中心</div>
          </div>
          <span style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <UserAvatar size={44} />
            <button className="btn btn--ghost btn--sm" onClick={() => avatarRef.current?.click()}>上传</button>
            {s.avatar ? (
              <button className="btn btn--ghost btn--sm" onClick={() => userStore.setSettings({ avatar: '' })}>移除</button>
            ) : null}
            <input
              ref={avatarRef}
              type="file"
              accept="image/*"
              style={{ display: 'none' }}
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) pickAvatar(f)
                e.target.value = ''
              }}
            />
          </span>
        </div>
        <div className="set-row">
          <div>
            <div className="set-row__name">昵称</div>
            <div className="set-row__hint">显示在个人中心与歌单署名</div>
          </div>
          <input
            className="field"
            style={{ width: 200, maxWidth: '46vw', background: 'var(--hover)', border: '1px solid var(--line)', borderRadius: 8, padding: '8px 12px', color: 'var(--text)', fontSize: 'calc(13.5px * var(--fs))', outline: 'none' }}
            value={s.displayName}
            maxLength={20}
            onChange={(e) => userStore.setSettings({ displayName: e.target.value })}
          />
        </div>
      </div>

      <div className="set-section">
        <div className="set-section__title">偏好与画像</div>
        <div className="set-section__desc">流派、歌手、歌曲、语言地区与场景构成推荐的起点；重新进入不会丢失已选项</div>
        <div className="set-row">
          <div>
            <div className="set-row__name">偏好来源</div>
            <div className="set-row__hint">
              {describeSeedPrefs(profile.seedPrefs).join(' · ') || '尚未设置，当前使用宽泛的冷启动口味'}
            </div>
          </div>
          <button className="btn btn--ghost btn--sm" onClick={() => navigate(href.prefs(false))}>重新定制</button>
        </div>
        <div className="set-row">
          <div>
            <div className="set-row__name">侧栏图标模式</div>
            <div className="set-row__hint">桌面端把侧栏折叠为图标栏，为内容让出宽度</div>
          </div>
          <Switch on={s.rail} onChange={(v) => userStore.setSettings({ rail: v })} />
        </div>
        <div className="set-row">
          <div>
            <div className="set-row__name">重置听感画像</div>
            <div className="set-row__hint">
              只清空口味、行为日志、不喜欢与屏蔽记录；收藏、歌单、关注歌手与设置保留
            </div>
          </div>
          <button
            className="btn btn--ghost btn--sm"
            onClick={() =>
              uiStore.openModal({
                type: 'confirm',
                title: '重置听感画像？',
                desc: '将清空：口味向量、600 条行为记录、最近播放、不喜欢列表、屏蔽歌手、推荐参数与画像快照。\n会保留：收藏、歌单、关注歌手、搜索历史与全部设置。\n清除后你需要重新完成偏好引导。',
                danger: true,
                action: () => {
                  profileStore.reset()
                  void clearRecommendations()
                  toast('听感画像已重置，收藏与歌单保留')
                  navigate(href.home)
                },
              })
            }
          >
            <IconRefresh size={14} /> 重置画像
          </button>
        </div>
      </div>

      <div className="set-section">
        <div className="set-section__title">推荐数据</div>
        <div className="set-section__desc">每条记录都来自真实操作，可逐项撤销；隐私模式下不会新增</div>
        <div className="set-row">
          <div>
            <div className="set-row__name">不喜欢的曲目</div>
            <div className="set-row__hint">
              {dislikedTracks.length ? `${dislikedTracks.length} 首 · 不会出现在推荐里` : '还没有标记不喜欢的曲目'}
            </div>
          </div>
          <span style={{ display: 'flex', gap: 8 }}>
            <button
              className="btn btn--ghost btn--sm"
              onClick={() => setExpanded(expanded === 'disliked' ? null : 'disliked')}
              disabled={!dislikedTracks.length}
            >
              <IconList size={14} /> {expanded === 'disliked' ? '收起' : '查看'}
            </button>
            {dislikedTracks.length ? (
              <button
                className="btn btn--ghost btn--sm"
                onClick={() => {
                  profileStore.restoreAllDisliked()
                  toast('已恢复全部不喜欢的曲目')
                }}
              >
                全部恢复
              </button>
            ) : null}
          </span>
        </div>
        {expanded === 'disliked' ? (
          <div className="dislike-list">
            {dislikedTracks.map((t) => (
              <div key={t.id} className="dislike-row">
                <img src={artwork(t.art, 64)} alt="" loading="lazy" />
                <div className="dislike-texts">
                  <div className="dislike-title">{toSimplified(t.t)}</div>
                  <div className="dislike-meta">{toSimplified(t.ar)} · {genreLabel(t.cg || t.g)}</div>
                </div>
                <button
                  className="btn btn--ghost btn--sm"
                  onClick={() => {
                    profileStore.restoreDisliked(t.id)
                    toast(`已恢复「${toSimplified(t.t)}」`)
                  }}
                >
                  恢复
                </button>
              </div>
            ))}
            {profile.disliked.length > dislikedTracks.length ? (
              <div className="dislike-meta">
                另有 {profile.disliked.length - dislikedTracks.length} 首不在当前曲库内（曲库更新后可能暂时无法显示封面），
                仍可通过「全部恢复」清除。
              </div>
            ) : null}
          </div>
        ) : null}

        <div className="set-row">
          <div>
            <div className="set-row__name">屏蔽的歌手</div>
            <div className="set-row__hint">{user.blockedArtists.length ? `${user.blockedArtists.length} 位 · 推荐链路整体跳过` : '还没有屏蔽歌手'}</div>
          </div>
          <button
            className="btn btn--ghost btn--sm"
            onClick={() => setExpanded(expanded === 'blocked' ? null : 'blocked')}
            disabled={!user.blockedArtists.length}
          >
            {expanded === 'blocked' ? '收起' : '查看'}
          </button>
        </div>
        {expanded === 'blocked' ? (
          <div className="set-chips">
            {user.blockedArtists.map((a) => (
              <span key={a} className="set-chip">
                {toSimplified(a)}
                <button
                  aria-label={`恢复 ${a}`}
                  onClick={() => {
                    userStore.unblockArtist(a)
                    toast(`已恢复 ${toSimplified(a)}`)
                  }}
                >
                  <IconCheck size={12} />
                </button>
              </span>
            ))}
          </div>
        ) : null}

        <div className="set-row">
          <div>
            <div className="set-row__name">推荐历史</div>
            <div className="set-row__hint">
              {recos.length ? `最近 ${recos.length} 批 · 只记录曲目 id 与批次，不参与学习` : '还没有记录（隐私模式下不记录）'}
            </div>
          </div>
          <span style={{ display: 'flex', gap: 8 }}>
            <button
              className="btn btn--ghost btn--sm"
              onClick={() => setExpanded(expanded === 'recos' ? null : 'recos')}
              disabled={!recos.length}
            >
              {expanded === 'recos' ? '收起' : '查看'}
            </button>
            {recos.length ? (
              <button
                className="btn btn--ghost btn--sm btn--danger"
                onClick={() => {
                  clearRecommendations()
                  toast('推荐历史已清空')
                }}
              >
                清空
              </button>
            ) : null}
          </span>
        </div>
        {expanded === 'recos' ? (
          <div className="reco-list">
            {[...recos].reverse().slice(0, 10).map((r) => (
              <div key={r.id} className="reco-row">
                <div className="reco-row__head">
                  <span className="reco-row__kind">{RECO_KIND_LABEL[r.kind] || r.kind}</span>
                  <span className="reco-row__label">{r.label}</span>
                  <span className="reco-row__time">{new Date(r.at).toLocaleString('zh-CN', { hour12: false })}</span>
                </div>
                <div className="reco-row__tracks">
                  {r.tracks.slice(0, 5).map((t) => (
                    <span key={t.id} className="reco-row__track">{toSimplified(t.t)}</span>
                  ))}
                  {r.tracks.length > 5 ? <span className="reco-row__more">+{r.tracks.length - 5}</span> : null}
                </div>
              </div>
            ))}
          </div>
        ) : null}

        <div className="set-row">
          <div>
            <div className="set-row__name">减少推荐的降权</div>
            <div className="set-row__hint">「减少此类推荐」按 30 天半衰期衰减，可随时全部恢复</div>
          </div>
          <button
            className="btn btn--ghost btn--sm"
            onClick={() => {
              profileStore.clearSoftDown()
              toast('已恢复全部降权')
            }}
          >
            恢复
          </button>
        </div>
      </div>

      <div className="set-section">
        <div className="set-section__title">隐私模式</div>
        <div className="set-section__desc">
          开启后暂停写入被动行为；显式收藏与歌单会先询问。关闭不会补写历史。
        </div>
        <div className="set-row">
          <div>
            <div className="set-row__name">私密会话</div>
            <div className="set-row__hint">{s.privateSession ? '已开启 · 播放与搜索不落盘' : '关闭中 · 行为用于改进推荐'}</div>
          </div>
          <Switch
            on={s.privateSession}
            onChange={(v) => {
              userStore.setSettings({ privateSession: v })
              if (v) toast('隐私模式已开启：被动行为不再记录')
              else toast('隐私模式已关闭：从这里开始重新记录，不补写之前')
            }}
          />
        </div>
        {s.privateSession ? (
          <div className="privacy-block">
            <div className="privacy-block__col">
              <div className="privacy-block__title">不会记录</div>
              {PRIVACY_EFFECTS.map((x) => (
                <div key={x} className="privacy-block__item">{x}</div>
              ))}
            </div>
            <div className="privacy-block__col">
              <div className="privacy-block__title">仍会保存（询问一次）</div>
              {EXPLICIT_EFFECTS.map((x) => (
                <div key={x} className="privacy-block__item">{x}</div>
              ))}
            </div>
          </div>
        ) : null}
        <div className="set-row">
          <div>
            <div className="set-row__name">丢弃本次会话</div>
            <div className="set-row__hint">清除场景、心情与探索档位，不触碰已保存的数据</div>
          </div>
          <button
            className="btn btn--ghost btn--sm"
            onClick={() => {
              discardSessionNow()
              toast('本次会话状态已丢弃')
            }}
          >
            丢弃
          </button>
        </div>
      </div>

      <div className="set-section">
        <div className="set-section__title">备份与迁移</div>
        <div className="set-section__desc">
          一个文件包含画像 + 歌单 + 收藏 + 关注 + 屏蔽 + 搜索历史，带格式与版本号；不含令牌、桥接地址与头像
        </div>
        <div className="set-row">
          <div>
            <div className="set-row__name">导出备份</div>
            <div className="set-row__hint">JSON · 可用于换设备迁移或导入前留底</div>
          </div>
          <button className="btn btn--ghost btn--sm" onClick={doExport}>
            <IconDownload size={14} /> 导出
          </button>
        </div>
        <div className="set-row">
          <div>
            <div className="set-row__name">导入备份</div>
            <div className="set-row__hint">先校验再预览冲突，可选择合并或替换；失败自动回滚</div>
          </div>
          <button className="btn btn--ghost btn--sm" onClick={() => backupRef.current?.click()}>
            <IconUpload size={14} /> 选择文件
          </button>
          <input
            ref={backupRef}
            type="file"
            accept="application/json"
            style={{ display: 'none' }}
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) readBackup(f)
              e.target.value = ''
            }}
          />
        </div>

        {preview ? (
          <div className={`import-preview${preview.ok ? '' : ' import-preview--bad'}`}>
            {!preview.ok ? (
              <div className="import-preview__error">无法导入：{preview.error}</div>
            ) : (
              <>
                <div className="import-preview__head">
                  <strong>{preview.legacy ? '旧版档案' : `备份 v${preview.bundle?.version}`}</strong>
                  <span>
                    {preview.bundle?.exportedAt
                      ? '· ' + new Date(preview.bundle.exportedAt).toLocaleString('zh-CN')
                      : '无导出时间'}
                  </span>
                </div>
                <div className="import-preview__stats">
                  <span>收藏 {preview.stats?.liked}</span>
                  <span>不喜欢 {preview.stats?.disliked}</span>
                  <span>行为 {preview.stats?.events}</span>
                  <span>歌单 {preview.stats?.playlists}</span>
                  <span>关注 {preview.stats?.followed}</span>
                  <span>屏蔽 {preview.stats?.blocked}</span>
                </div>
                {preview.warnings.map((w) => (
                  <div key={w} className="import-preview__warn">{w}</div>
                ))}
                {preview.conflicts ? (
                  <div className="import-preview__conflicts">
                    <div>与本机重叠：收藏 {preview.conflicts.likedOverlap} 首 · 关注 {preview.conflicts.followedOverlap} 位 · 歌单曲目 {preview.conflicts.playlistTrackOverlap} 首</div>
                    {preview.conflicts.sameNamePlaylists.length ? (
                      <div>同名歌单（合并时保留两份）：{preview.conflicts.sameNamePlaylists.join('、')}</div>
                    ) : null}
                  </div>
                ) : null}
                <div className="import-preview__actions">
                  <button className="btn btn--primary btn--sm" onClick={() => runImport('merge')}>
                    合并导入（去重）
                  </button>
                  <button className="btn btn--ghost btn--sm btn--danger" onClick={() => runImport('replace')}>
                    替换本机数据
                  </button>
                  <button className="btn btn--ghost btn--sm" onClick={() => setPreview(null)}>
                    取消
                  </button>
                </div>
              </>
            )}
          </div>
        ) : null}
      </div>

      <div className="set-section">
        <div className="set-section__title">播放</div>
        <div className="set-row">
          <div>
            <div className="set-row__name">自动续播</div>
            <div className="set-row__hint">队列播完后，自动推荐听感相似的歌曲</div>
          </div>
          <Switch on={s.autoplay} onChange={(v) => userStore.setSettings({ autoplay: v })} />
        </div>
      </div>

      <div className="set-section">
        <div className="set-section__title">外观</div>
        <div className="set-row">
          <div>
            <div className="set-row__name">主题</div>
            <div className="set-row__hint">浅色为默认；深色适合夜间沉浸播放</div>
          </div>
          <Seg
            value={s.theme}
            options={[
              { id: 'light', label: '浅色' },
              { id: 'dark', label: '深色' },
              { id: 'system', label: '跟随系统' },
            ]}
            onChange={(v) => userStore.setSettings({ theme: v })}
          />
        </div>
        <div className="set-row">
          <div>
            <div className="set-row__name">强调色</div>
            <div className="set-row__hint">按钮、高亮与进度条的颜色</div>
          </div>
          <Seg
            value={s.accent}
            options={[
              { id: 'magenta', label: '玫红' },
              { id: 'green', label: '经典绿' },
            ]}
            onChange={(v) => userStore.setSettings({ accent: v })}
          />
        </div>
        <div className="set-row">
          <div>
            <div className="set-row__name">动态背景</div>
            <div className="set-row__hint">从专辑封面提取主色，生成播放器渐变背景</div>
          </div>
          <Switch on={s.dynamicBg} onChange={(v) => userStore.setSettings({ dynamicBg: v })} />
        </div>
      </div>

      <div className="set-section">
        <div className="set-section__title">Apple Music</div>
        <div className="set-section__desc">
          读取本机「音乐」App 中已登录 Apple Music 账户的歌单，匹配曲库后用于「歌单电台」推荐
        </div>
        <div className="set-row">
          <div>
            <div className="set-row__name">链接状态</div>
            <div className="set-row__hint">
              {user.amLink
                ? `已导入 ${user.amLink.playlists} 个歌单 / ${user.amLink.tracks} 首 · ${new Date(user.amLink.at).toLocaleDateString('zh-CN')}`
                : '尚未导入歌单'}
            </div>
          </div>
          <button className="btn btn--ghost btn--sm" onClick={() => uiStore.openModal({ type: 'appleMusic' })}>
            <IconApple size={14} /> {user.amLink ? '重新导入' : '导入歌单'}
          </button>
        </div>
        <BridgeRow />
      </div>

      <div className="set-section">
        <div className="set-section__title">本地清理</div>
        <div className="set-section__desc">以下操作只影响本机；全部清空后无法恢复，建议先导出备份</div>
        <div className="set-row">
          <div>
            <div className="set-row__name">本地自动保存</div>
            <div className="set-row__hint">
              歌单、收藏与设置写入本机浏览器 {formatBytes(storage.bytes)}
              {storage.lastSavedAt ? ` · 更新于 ${new Date(storage.lastSavedAt).toLocaleTimeString('zh-CN', { hour12: false })}` : ''}
              {!storage.localOk ? ' · 浏览器存储已满，已转存本地数据库' : ''}
            </div>
          </div>
          <span className="set-badge">{storage.mirrorOk ? '双副本' : '单副本'}</span>
        </div>
        <div className="set-row">
          <div>
            <div className="set-row__name">清空最近播放</div>
            <div className="set-row__hint">只清列表，不删除收藏与行为记录</div>
          </div>
          <button
            className="btn btn--ghost btn--sm"
            onClick={() => {
              profileStore.clearRecent()
              toast('最近播放已清空')
            }}
          >
            清空
          </button>
        </div>
        <div className="set-row">
          <div>
            <div className="set-row__name">清空搜索历史</div>
            <div className="set-row__hint">不影响推荐偏好</div>
          </div>
          <button
            className="btn btn--ghost btn--sm"
            onClick={() => {
              userStore.clearHistory()
              toast('搜索历史已清空')
            }}
          >
            清空
          </button>
        </div>
        <div className="set-row">
          <div>
            <div className="set-row__name">清空曲库缓存</div>
            <div className="set-row__hint">下次打开会重新从服务端下载曲库；不影响个人数据</div>
          </div>
          <button
            className="btn btn--ghost btn--sm"
            onClick={async () => {
              await clearCachedLibrary()
              toast('曲库缓存已清除')
            }}
          >
            清除
          </button>
        </div>
        <div className="set-row">
          <div>
            <div className="set-row__name">清空本机全部数据</div>
            <div className="set-row__hint">
              删除：画像、行为、收藏、歌单、关注、屏蔽、搜索与推荐历史、全部设置。保留：Apple Music 本机连接配置
            </div>
          </div>
          <button
            className="btn btn--ghost btn--sm btn--danger"
            onClick={() =>
              uiStore.openModal({
                type: 'confirm',
                title: '清空本机全部数据？',
                desc: '将删除口味画像、600 条行为记录、收藏、歌单、关注歌手、屏蔽歌手、搜索历史、推荐历史与全部设置（含主题）。\n此操作不可撤销，也不会写入任何「已清空」的日志。\n建议先在上方导出备份。',
                danger: true,
                action: () => {
                  profileStore.reset()
                  clearRecommendations()
                  localStorage.removeItem('echo.user.v1')
                  void clearCachedLibrary()
                  toast('本机数据已清空，将重新进入引导')
                  window.setTimeout(() => location.reload(), 400)
                },
              })
            }
          >
            <IconTrash size={14} /> 清空全部
          </button>
        </div>
      </div>

      <div className="set-section">
        <div className="set-section__title">关于数据</div>
        <div className="set-row">
          <div>
            <div className="set-row__name">数据流向</div>
            <div className="set-row__hint">
              曲库与歌词由服务端代理公开接口获取；推荐计算全部在本机完成；自然语言解析默认本地，选择云端时只发送查询文本。
            </div>
          </div>
          <IconShield size={18} />
        </div>
      </div>

      <div style={{ fontSize: 'calc(11.5px * var(--fs))', color: 'var(--text-4)', lineHeight: 1.8, padding: '4px 2px 20px' }}>
        Echo · 曲库来自 iTunes 与 Apple Music 实时榜单
        {lib ? `（${lib.count} 首 · 更新于 ${new Date(lib.builtAt).toLocaleString('zh-CN')}，每日自动保鲜）` : ''}
        {' '}· 30 秒官方试听 · 歌词来自 LRCLIB · 数据仅存本机浏览器
      </div>
    </div>
  )
}
