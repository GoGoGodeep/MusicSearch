import { useSyncExternalStore } from 'react'

export type Route =
  | { name: 'home' }
  | { name: 'playlists' }
  | { name: 'playlist'; id: string }
  | { name: 'profile' }
  | { name: 'settings' }
  | { name: 'persona' }

export function parseHash(hash: string = window.location.hash): Route {
  const raw = hash.replace(/^#\/?/, '')
  const [pathPart] = raw.split('?')
  const seg = pathPart.split('/').filter(Boolean).map((s) => {
    try {
      return decodeURIComponent(s)
    } catch {
      return s
    }
  })
  switch (seg[0]) {
    case 'playlists':
      return { name: 'playlists' }
    case 'playlist':
      return seg[1] ? { name: 'playlist', id: seg[1] } : { name: 'playlists' }
    case 'profile':
      return { name: 'profile' }
    case 'settings':
      return { name: 'settings' }
    case 'persona':
      return { name: 'persona' }
    default:
      return { name: 'home' }
  }
}

export const href = {
  home: '#/home',
  playlists: '#/playlists',
  playlist: (id: string) => `#/playlist/${encodeURIComponent(id)}`,
  profile: '#/profile',
  settings: '#/settings',
  persona: '#/persona',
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