import { useEffect, useRef, useState } from 'react'
import { useUser, userStore } from '../lib/userstore'
import { useProfile, toast } from '../lib/hooks'
import { profileStore } from '../lib/profile'
import { getCachedLibrary } from '../lib/api'
import { formatBytes } from '../lib/localdb'
import { uiStore } from '../lib/ui'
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
 * 地址与令牌只存在本机浏览器，不会进入听感档案的导出文件。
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
            {cfg
              ? `已连接 ${shortHost(cfg.url)}`
              : '云端版本需连回本机，才能读写「音乐」App 歌单'}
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
            终端会打印隧道地址与访问令牌，粘贴到下面。令牌等同于操作本机音乐资料库的凭证，请勿分享。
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
              <button
                className="btn btn--primary btn--sm"
                disabled={busy || !url.trim() || !token.trim()}
                onClick={save}
              >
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
              <div
                style={{
                  fontSize: 'calc(12px * var(--fs))',
                  color: msg.ok ? 'var(--accent)' : 'var(--danger)',
                  lineHeight: 1.6,
                }}
              >
                {msg.text}
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </>
  )
}

export function Settings() {
  const user = useUser()
  const storage = userStore.storageInfo()
  const profile = useProfile()
  const s = user.settings
  const fileRef = useRef<HTMLInputElement>(null)
  const avatarRef = useRef<HTMLInputElement>(null)
  const lib = getCachedLibrary()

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

  const exportProfile = () => {
    const blob = new Blob([profileStore.exportJSON()], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `echo-profile-${new Date().toISOString().slice(0, 10)}.json`
    a.click()
    URL.revokeObjectURL(url)
    toast('档案已导出')
  }

  const importProfile = (file: File) => {
    const reader = new FileReader()
    reader.onload = () => {
      try {
        profileStore.importJSON(String(reader.result))
        toast('档案已导入')
      } catch {
        toast('导入失败：文件格式不正确')
      }
    }
    reader.readAsText(file)
  }

  return (
    <div className="view__inner" style={{ maxWidth: 860 }}>
      <div className="pagehead">
        <div>
          <div className="pagehead__eyebrow">SETTINGS</div>
          <h1 className="pagehead__title">设置</h1>
        </div>
      </div>

      <div className="set-section">
        <div className="set-section__title">个人资料</div>
        <div className="set-section__desc">
          仅保存在本机，不会上传服务器
        </div>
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
        <div className="set-section__title">播放</div>
        <div className="set-row">
          <div>
            <div className="set-row__name">自动续播</div>
            <div className="set-row__hint">队列播完后，自动推荐听感相似的歌曲</div>
          </div>
          <Switch on={s.autoplay} onChange={(v) => userStore.setSettings({ autoplay: v })} />
        </div>
        <div className="set-row">
          <div>
            <div className="set-row__name">私密会话</div>
            <div className="set-row__hint">开启后，播放行为不再计入听感画像</div>
          </div>
          <Switch on={s.privateSession} onChange={(v) => userStore.setSettings({ privateSession: v })} />
        </div>
      </div>

      <div className="set-section">
        <div className="set-section__title">外观</div>
        <div className="set-row">
          <div>
            <div className="set-row__name">主题</div>
            <div className="set-row__hint">深色为默认沉浸式主题</div>
          </div>
          <Seg
            value={s.theme}
            options={[
              { id: 'dark', label: '深色' },
              { id: 'light', label: '浅色' },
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
              { id: 'green', label: '经典绿' },
              { id: 'magenta', label: '紫红' },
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
        <div className="set-section__title">隐私与数据</div>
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
            <div className="set-row__name">导出听感档案</div>
            <div className="set-row__hint">JSON 格式，可用于换设备迁移</div>
          </div>
          <button className="btn btn--ghost btn--sm" onClick={exportProfile}><IconDownload size={14} /> 导出</button>
        </div>
        <div className="set-row">
          <div>
            <div className="set-row__name">导入听感档案</div>
            <div className="set-row__hint">当前已累积 {profile.events.length} 条行为记录</div>
          </div>
          <button className="btn btn--ghost btn--sm" onClick={() => fileRef.current?.click()}>导入</button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json"
            style={{ display: 'none' }}
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) importProfile(f)
              e.target.value = ''
            }}
          />
        </div>
        <div className="set-row">
          <div>
            <div className="set-row__name">重置全部数据</div>
            <div className="set-row__hint">清空口味档案与收藏，重新进入引导</div>
          </div>
          <button
            className="btn btn--ghost btn--sm btn--danger"
            onClick={() =>
              uiStore.openModal({
                type: 'confirm',
                title: '重置全部数据？',
                desc: '口味档案、收藏与播放记录将被清空，此操作不可撤销。',
                danger: true,
                action: () => {
                  profileStore.reset()
                  toast('已重置，将重新进入引导')
                },
              })
            }
          >
            <IconTrash size={14} /> 重置
          </button>
        </div>

        <div className="set-row">
          <div>
            <div className="set-row__name">清空本机数据</div>
            <div className="set-row__hint">删除本机全部歌单、收藏与设置，并重新进入引导</div>
          </div>
          <button
            className="btn btn--ghost btn--sm btn--danger"
            onClick={() =>
              uiStore.openModal({
                type: 'confirm',
                title: '清空本机数据？',
                desc: '将清空口味档案、歌单、收藏与设置，此操作不可撤销。',
                danger: true,
                action: () => {
                  profileStore.reset()
                  localStorage.removeItem('echo.user.v1')
                  toast('本机数据已清空，将重新进入引导')
                  location.reload()
                },
              })
            }
          >
            <IconTrash size={14} /> 清空
          </button>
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
