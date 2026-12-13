import type { CSSProperties, ReactNode } from 'react'

interface P {
  size?: number
  style?: CSSProperties
  className?: string
  filled?: boolean
}

function S({
  size = 20,
  style,
  className,
  children,
  fill = 'none',
  strokeWidth = 1.7,
}: P & { children: ReactNode; fill?: string; strokeWidth?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={fill}
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      style={style}
      className={className}
      aria-hidden="true"
    >
      {children}
    </svg>
  )
}

export const IconHome = (p: P) => (
  <S {...p}>
    <path d="M3 10.5 12 3l9 7.5" />
    <path d="M5 9.5V21h5v-6h4v6h5V9.5" />
  </S>
)

export const IconSearch = (p: P) => (
  <S {...p}>
    <circle cx="11" cy="11" r="7" />
    <path d="m20 20-3.8-3.8" />
  </S>
)

export const IconCompass = (p: P) => (
  <S {...p}>
    <circle cx="12" cy="12" r="9" />
    <path d="m15.5 8.5-2 5-5 2 2-5z" />
  </S>
)

export const IconLibrary = (p: P) => (
  <S {...p}>
    <path d="M4 4v16M9 4v16" />
    <path d="m13.5 5 5.5 15" />
  </S>
)

export const IconUser = (p: P) => (
  <S {...p}>
    <circle cx="12" cy="8" r="4" />
    <path d="M4.5 20.5c1.5-3.5 4.2-5 7.5-5s6 1.5 7.5 5" />
  </S>
)

export const IconHeart = ({ filled, ...p }: P) =>
  filled ? (
    <S {...p} fill="currentColor">
      <path
        d="M12 20.5s-8-4.9-8-10.4C4 6.9 6.2 5 8.6 5c1.5 0 2.7.8 3.4 1.9C12.7 5.8 14 5 15.4 5 17.8 5 20 6.9 20 10.1c0 5.5-8 10.4-8 10.4z"
        strokeWidth={0}
      />
    </S>
  ) : (
    <S {...p}>
      <path d="M12 20.5s-8-4.9-8-10.4C4 6.9 6.2 5 8.6 5c1.5 0 2.7.8 3.4 1.9C12.7 5.8 14 5 15.4 5 17.8 5 20 6.9 20 10.1c0 5.5-8 10.4-8 10.4z" />
    </S>
  )

export const IconPlay = ({ size = 20, style, className }: P) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" style={style} className={className} aria-hidden="true">
    <path d="M8 5.5v13a.6.6 0 0 0 .9.5l10.4-6.5a.6.6 0 0 0 0-1L8.9 5a.6.6 0 0 0-.9.5z" />
  </svg>
)

export const IconPause = ({ size = 20, style, className }: P) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" style={style} className={className} aria-hidden="true">
    <rect x="6.5" y="5" width="3.6" height="14" rx="1" />
    <rect x="13.9" y="5" width="3.6" height="14" rx="1" />
  </svg>
)

export const IconNext = ({ size = 20, style, className }: P) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" style={style} className={className} aria-hidden="true">
    <path d="M6 6.2v11.6a.5.5 0 0 0 .8.4l8.2-5.8a.5.5 0 0 0 0-.8L6.8 5.8a.5.5 0 0 0-.8.4z" />
    <rect x="16.4" y="5.5" width="2.2" height="13" rx="0.8" />
  </svg>
)

export const IconPrev = ({ size = 20, style, className }: P) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" style={style} className={className} aria-hidden="true">
    <path d="M18 6.2v11.6a.5.5 0 0 1-.8.4L9 12.4a.5.5 0 0 1 0-.8l8.2-5.8a.5.5 0 0 1 .8.4z" />
    <rect x="5.4" y="5.5" width="2.2" height="13" rx="0.8" />
  </svg>
)

export const IconShuffle = (p: P) => (
  <S {...p}>
    <path d="M3 6h3.5c1.2 0 2.3.6 3 1.6l5 7.8c.7 1 1.8 1.6 3 1.6H21" />
    <path d="M3 18h3.5c1.2 0 2.3-.6 3-1.6l.9-1.4M14.6 8l.9-1.4c.7-1 1.8-1.6 3-1.6H21" />
    <path d="m18.5 2.5 3 2.5-3 2.5M18.5 14.5l3 2.5-3 2.5" />
  </S>
)

export const IconRepeat = (p: P) => (
  <S {...p}>
    <path d="M17 2.5 20.5 6 17 9.5" />
    <path d="M3.5 11V9a3 3 0 0 1 3-3h14" />
    <path d="M7 21.5 3.5 18 7 14.5" />
    <path d="M20.5 13v2a3 3 0 0 1-3 3h-14" />
  </S>
)

export const IconRepeatOne = (p: P) => (
  <S {...p}>
    <path d="M17 2.5 20.5 6 17 9.5" />
    <path d="M3.5 11V9a3 3 0 0 1 3-3h14" />
    <path d="M7 21.5 3.5 18 7 14.5" />
    <path d="M20.5 13v2a3 3 0 0 1-3 3h-14" />
    <path d="M11.5 10.5 13 9.5v5" strokeWidth={1.6} />
  </S>
)

export const IconVolume = ({ level = 1, ...p }: P & { level?: number }) => (
  <S {...p}>
    <path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z" />
    {level > 0.05 && <path d="M15 9.5a3.5 3.5 0 0 1 0 5" />}
    {level > 0.55 && <path d="M17.5 7a7 7 0 0 1 0 10" />}
  </S>
)

export const IconMute = (p: P) => (
  <S {...p}>
    <path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z" />
    <path d="m16 9.5 5 5M21 9.5l-5 5" />
  </S>
)

export const IconQueue = (p: P) => (
  <S {...p}>
    <path d="M4 6h16M4 11h16M4 16h7" />
    <path d="M15.5 15v5.2a.4.4 0 0 0 .6.35l4-2.6a.4.4 0 0 0 0-.7l-4-2.6a.4.4 0 0 0-.6.35z" fill="currentColor" strokeWidth={0} />
  </S>
)

export const IconMic = (p: P) => (
  <S {...p}>
    <rect x="9" y="3" width="6" height="11" rx="3" />
    <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7" />
  </S>
)

export const IconDevices = (p: P) => (
  <S {...p}>
    <rect x="2.5" y="5" width="13" height="9" rx="1.5" />
    <path d="M6 17.5h6M9 14v3.5" />
    <rect x="17" y="9" width="4.5" height="9" rx="1.2" />
  </S>
)

export const IconPlus = (p: P) => (
  <S {...p}>
    <path d="M12 5v14M5 12h14" />
  </S>
)

export const IconMore = (p: P) => (
  <S {...p} fill="currentColor">
    <circle cx="5" cy="12" r="1.6" strokeWidth={0} />
    <circle cx="12" cy="12" r="1.6" strokeWidth={0} />
    <circle cx="19" cy="12" r="1.6" strokeWidth={0} />
  </S>
)

export const IconClose = (p: P) => (
  <S {...p}>
    <path d="m6 6 12 12M18 6 6 18" />
  </S>
)

export const IconChevronDown = (p: P) => (
  <S {...p}>
    <path d="m6 9.5 6 6 6-6" />
  </S>
)

export const IconChevronLeft = (p: P) => (
  <S {...p}>
    <path d="m14.5 6-6 6 6 6" />
  </S>
)

export const IconChevronRight = (p: P) => (
  <S {...p}>
    <path d="m9.5 6 6 6-6 6" />
  </S>
)

export const IconUpload = (p: P) => (
  <S {...p}>
    <path d="M12 15V3.5M7.5 8 12 3.5 16.5 8" />
    <path d="M4.5 18.5v1a1.5 1.5 0 0 0 1.5 1.5h12a1.5 1.5 0 0 0 1.5-1.5v-1" />
  </S>
)

export const IconDownload = (p: P) => (
  <S {...p}>
    <path d="M12 3.5V15M7.5 10.5 12 15l4.5-4.5" />
    <path d="M4.5 18.5v1a1.5 1.5 0 0 0 1.5 1.5h12a1.5 1.5 0 0 0 1.5-1.5v-1" />
  </S>
)

export const IconCheck = (p: P) => (
  <S {...p}>
    <path d="m5 12.5 4.5 4.5L19 7.5" />
  </S>
)

export const IconClock = (p: P) => (
  <S {...p}>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7v5l3.5 2" />
  </S>
)

export const IconTrash = (p: P) => (
  <S {...p}>
    <path d="M4.5 6.5h15M9.5 6V4.5a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1V6" />
    <path d="M6.5 6.5 7.5 20a1.5 1.5 0 0 0 1.5 1.4h6a1.5 1.5 0 0 0 1.5-1.4l1-13.5" />
    <path d="M10 10.5v6.5M14 10.5v6.5" />
  </S>
)

export const IconGrip = (p: P) => (
  <S {...p} fill="currentColor">
    <circle cx="9" cy="6" r="1.4" strokeWidth={0} />
    <circle cx="15" cy="6" r="1.4" strokeWidth={0} />
    <circle cx="9" cy="12" r="1.4" strokeWidth={0} />
    <circle cx="15" cy="12" r="1.4" strokeWidth={0} />
    <circle cx="9" cy="18" r="1.4" strokeWidth={0} />
    <circle cx="15" cy="18" r="1.4" strokeWidth={0} />
  </S>
)

export const IconEdit = (p: P) => (
  <S {...p}>
    <path d="M4 20h4L19.5 8.5a2.1 2.1 0 0 0-3-3L5 17z" />
    <path d="m13.5 6.5 3 3" />
  </S>
)

export const IconShare = (p: P) => (
  <S {...p}>
    <circle cx="6" cy="12" r="2.5" />
    <circle cx="17.5" cy="5.5" r="2.5" />
    <circle cx="17.5" cy="18.5" r="2.5" />
    <path d="m8.3 10.8 7-4M8.3 13.2l7 4" />
  </S>
)

export const IconSettings = (p: P) => (
  <S {...p}>
    <circle cx="12" cy="12" r="3" />
    <path d="M19 12a7 7 0 0 0-.14-1.4l2-1.55-2-3.46-2.36.95A7 7 0 0 0 14.06 5L13.7 2.5h-3.4L9.94 5a7 7 0 0 0-2.44 1.4l-2.36-.95-2 3.46 2 1.55a7 7 0 0 0 0 2.8l-2 1.55 2 3.46 2.36-.95a7 7 0 0 0 2.44 1.4l.36 2.5h3.4l.36-2.5a7 7 0 0 0 2.44-1.4l2.36.95 2-3.46-2-1.55c.1-.45.14-.92.14-1.4z" />
  </S>
)

export const IconSparkle = (p: P) => (
  <S {...p}>
    <path d="M12 3.5 13.8 9l5.7 1.8-5.7 1.8L12 18.5l-1.8-5.9L4.5 10.8 10.2 9z" />
    <path d="M19 16.5 19.7 19l2.3.7-2.3.7-.7 2.3-.7-2.3-2.3-.7 2.3-.7z" strokeWidth={1.2} />
  </S>
)

export const IconRefresh = (p: P) => (
  <S {...p}>
    <path d="M20 12a8 8 0 1 1-2.34-5.66" />
    <path d="M20 3.5V7h-3.5" />
  </S>
)

export const IconGrid = (p: P) => (
  <S {...p}>
    <rect x="4" y="4" width="7" height="7" rx="1.5" />
    <rect x="13" y="4" width="7" height="7" rx="1.5" />
    <rect x="4" y="13" width="7" height="7" rx="1.5" />
    <rect x="13" y="13" width="7" height="7" rx="1.5" />
  </S>
)

export const IconList = (p: P) => (
  <S {...p}>
    <path d="M8 6h12M8 12h12M8 18h12" />
    <circle cx="4" cy="6" r="1" fill="currentColor" strokeWidth={0} />
    <circle cx="4" cy="12" r="1" fill="currentColor" strokeWidth={0} />
    <circle cx="4" cy="18" r="1" fill="currentColor" strokeWidth={0} />
  </S>
)

export const IconPanelLeft = (p: P) => (
  <S {...p}>
    <rect x="3.5" y="4.5" width="17" height="15" rx="2.5" />
    <path d="M9.5 4.5v15" />
    <path d="M6.2 9.2h.6M6.2 12h.6M6.2 14.8h.6" />
  </S>
)

export const IconNote = (p: P) => (
  <S {...p}>
    <path d="M9 18V5.5l10-2V16" />
    <circle cx="6.5" cy="18" r="2.5" />
    <circle cx="16.5" cy="16" r="2.5" />
  </S>
)

export const IconDisc = (p: P) => (
  <S {...p}>
    <circle cx="12" cy="12" r="9" />
    <circle cx="12" cy="12" r="2.5" />
  </S>
)

export const IconWave = (p: P) => (
  <S {...p} strokeWidth={2}>
    <path d="M4 10v4M8 7v10M12 4v16M16 7v10M20 10v4" />
  </S>
)

export const IconRadio = (p: P) => (
  <S {...p}>
    <circle cx="12" cy="12" r="2" />
    <path d="M7.8 7.8a6 6 0 0 0 0 8.4M16.2 7.8a6 6 0 0 1 0 8.4" />
    <path d="M5 5a10 10 0 0 0 0 14M19 5a10 10 0 0 1 0 14" />
  </S>
)

export const IconMoon = (p: P) => (
  <S {...p}>
    <path d="M20 13.5A8 8 0 0 1 10.5 4 8 8 0 1 0 20 13.5z" />
  </S>
)

export const IconSun = (p: P) => (
  <S {...p}>
    <circle cx="12" cy="12" r="4" />
    <path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5 5l1.4 1.4M17.6 17.6 19 19M19 5l-1.4 1.4M6.4 17.6 5 19" />
  </S>
)

export const IconMonitor = (p: P) => (
  <S {...p}>
    <rect x="3" y="4.5" width="18" height="12.5" rx="1.5" />
    <path d="M8.5 20.5h7M12 17v3.5" />
  </S>
)

export const IconShield = (p: P) => (
  <S {...p}>
    <path d="M12 3 5 5.8v5.4c0 4.4 3 8 7 9.8 4-1.8 7-5.4 7-9.8V5.8z" />
    <path d="m9 11.8 2.2 2.2L15.5 9.5" />
  </S>
)

export const IconFlame = (p: P) => (
  <S {...p}>
    <path d="M12 21c3.9 0 6.5-2.6 6.5-6.2 0-2.5-1.4-4.6-2.8-6.2-.6 1-1.3 1.7-2.2 2.2C13.2 8 12.5 5 9.5 3c.3 2.6-.8 4-2.2 5.6-1.3 1.5-2.3 3.3-2.3 5.7C5 18.4 8.1 21 12 21z" />
  </S>
)

export const IconArrowUpRight = (p: P) => (
  <S {...p}>
    <path d="M7 17 17 7M9 7h8v8" />
  </S>
)

export const IconLogout = (p: P) => (
  <S {...p}>
    <path d="M14 4.5H6.5A1.5 1.5 0 0 0 5 6v12a1.5 1.5 0 0 0 1.5 1.5H14" />
    <path d="M10 12h10.5M17 8.5l3.5 3.5-3.5 3.5" />
  </S>
)

export const IconSpeaker = (p: P) => (
  <S {...p}>
    <rect x="6" y="2.5" width="12" height="19" rx="2" />
    <circle cx="12" cy="14.5" r="3.5" />
    <circle cx="12" cy="6.5" r="1.2" />
  </S>
)

export const IconPhone = (p: P) => (
  <S {...p}>
    <rect x="7" y="2.5" width="10" height="19" rx="2" />
    <path d="M11 18.5h2" />
  </S>
)

/** Apple 标志（实心） */
export const IconApple = ({ size = 20, style, className }: P) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" style={style} className={className} aria-hidden="true">
    <path d="M17.05 20.28c-.98.95-2.05.8-3.08.35-1.09-.46-2.09-.48-3.24 0-1.44.62-2.2.44-3.06-.35C2.79 15.25 3.51 7.59 9.05 7.31c1.35.07 2.29.74 3.08.8 1.18-.24 2.31-.93 3.57-.84 1.51.12 2.65.72 3.4 1.8-3.12 1.87-2.38 5.98.48 7.13-.57 1.5-1.31 2.99-2.54 4.09l.01-.01zM12.03 7.25c-.15-2.23 1.66-4.07 3.74-4.25.29 2.58-2.34 4.5-3.74 4.25z" />
  </svg>
)

export const IconCloud = (p: P) => (
  <S {...p}>
    <path d="M17.5 19a4.5 4.5 0 0 0 .42-8.98 6 6 0 0 0-11.7 1.62A3.5 3.5 0 0 0 6.5 19h11z" />
  </S>
)

/** 播放中的跳动均衡器 */
export function Equalizer({ paused }: { paused?: boolean }) {
  return (
    <span className={`eq${paused ? ' eq--paused' : ''}`}>
      <span />
      <span />
      <span />
    </span>
  )
}
