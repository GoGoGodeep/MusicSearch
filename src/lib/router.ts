import { useSyncExternalStore } from 'react'

export type Route =
  | { name: 'home' }
  | { name: 'explore'; genre?: string }
  | { name: 'radio' }
  | { name: 'persona' }
  | { name: 'liked' }
  | { name: 'recent' }
  | { name: 'artists' }
  | { name: 'playlists' }
  | { name: 'playlist'; id: string }
  | { name: 'profile' }
  | { name: 'settings' }
  | { name: 'search'; q: string }
  /** AI 搜索：自然语言发现 */
  | { name: 'ai'; q: string }
  /** 偏好设置：edit=true 表示从设置页重新进入，需要回显既有选择 */
  | { name: 'prefs'; edit: boolean }

function decodeSeg(s: string) {
  try {
    return decodeURIComponent(s)
  } catch {
    return s
  }
}

export function parseHash(hash: string = window.location.hash): Route {
  const raw = hash.replace(/^#\/?/, '')
  const [pathPart, queryPart = ''] = raw.split('?')
  const seg = pathPart.split('/').filter(Boolean).map(decodeSeg)
  let params = new URLSearchParams()
  try {
    params = new URLSearchParams(queryPart)
  } catch {
    /* 非法查询串按空处理 */
  }

  switch (seg[0]) {
    case 'explore':
      return { name: 'explore', genre: params.get('genre') || undefined }
    case 'radio':
      return { name: 'radio' }
    case 'playlists':
      return { name: 'playlists' }
    case 'playlist':
      return seg[1] ? { name: 'playlist', id: seg[1] } : { name: 'playlists' }
    case 'profile':
      return { name: 'profile' }
    case 'liked':
      return { name: 'liked' }
    case 'recent':
      return { name: 'recent' }
    case 'artists':
      return { name: 'artists' }
    case 'settings':
      return { name: 'settings' }
    case 'persona':
      return { name: 'persona' }
    case 'search':
      return { name: 'search', q: params.get('q') || seg[1] || '' }
    case 'ai':
      return { name: 'ai', q: params.get('q') || '' }
    case 'prefs':
      return { name: 'prefs', edit: params.get('edit') !== '0' }
    default:
      return { name: 'home' }
  }
}

export const href = {
  home: '#/home',
  explore: (genre?: string) => (genre ? `#/explore?genre=${encodeURIComponent(genre)}` : '#/explore'),
  radio: '#/radio',
  playlists: '#/playlists',
  playlist: (id: string) => `#/playlist/${encodeURIComponent(id)}`,
  profile: '#/profile',
  liked: '#/liked',
  recent: '#/recent',
  artists: '#/artists',
  settings: '#/settings',
  persona: '#/persona',
  search: (q: string) => `#/search?q=${encodeURIComponent(q)}`,
  ai: (q = '') => (q ? `#/ai?q=${encodeURIComponent(q)}` : '#/ai'),
  prefs: (edit = true) => `#/prefs?edit=${edit ? 1 : 0}`,
}

export function navigate(path: string) {
  if (window.location.hash !== path) window.location.hash = path
}

let current: Route = parseHash()
window.addEventListener('hashchange', () => {
  current = parseHash()
})

function subscribe(cb: () => void) {
  window.addEventListener('hashchange', cb)
  return () => window.removeEventListener('hashchange', cb)
}

export const useRoute = () => useSyncExternalStore(subscribe, () => current)

/** 侧栏高亮：子路由归到父级入口 */
export function navIdOf(route: Route): string {
  switch (route.name) {
    case 'playlist':
      return 'playlists'
    case 'search':
    case 'ai':
      return 'search'
    case 'prefs':
      return 'settings'
    default:
      return route.name
  }
}
