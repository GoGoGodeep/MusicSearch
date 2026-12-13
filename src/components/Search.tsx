/**
 * 全局搜索
 * ---------------------------------------------------------------
 * 顶栏搜索浮层：联想（歌曲 / 歌手 / 专辑 / 流派）、搜索历史、分类结果。
 * 搜索结果为曲库内真实条目；曲库内样本不足时可显式触发 iTunes 实时搜索，
 * 实时结果会标注来源，不与曲库条目混为一谈。
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import type { Catalog } from '../lib/catalog'
import type { Track } from '../lib/types'
import { searchCatalog } from '../lib/catalog'
import { searchTracks } from '../lib/api'
import { useUser, userStore } from '../lib/userstore'
import { uiStore, useUI } from '../lib/ui'
import { toast } from '../lib/hooks'
import { playTrack } from '../lib/playback'
import { artwork, genreLabel, isSelectableGenre } from '../lib/genres'
import { toSimplified } from '../lib/simplify'
import { href, navigate } from '../lib/router'
import { TrackTable, ListActions } from './Lists'
import { AlbumCard, Section } from './Cards'
import { Empty } from './States'
import { IconSearch, IconClose, IconPlay, IconHeart, IconSparkle, IconDisc, IconUser } from './Icons'

const TRACK_TABS = [
  { id: 'all', label: '全部' },
  { id: 'tracks', label: '歌曲' },
  { id: 'artists', label: '歌手' },
  { id: 'albums', label: '专辑' },
  { id: 'genres', label: '流派' },
] as const

type TabId = (typeof TRACK_TABS)[number]['id']

/* ── 顶栏搜索浮层 ─────────────────────────────────────── */
export function SearchOverlay({ cat }: { cat: Catalog | null }) {
  const ui = useUI()
  const user = useUser()
  const [q, setQ] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!ui.search) return
    setQ('')
    const id = window.setTimeout(() => inputRef.current?.focus(), 40)
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') uiStore.closeSearch()
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.clearTimeout(id)
      window.removeEventListener('keydown', onKey)
    }
  }, [ui.search])

  const results = useMemo(
    () => (q.trim() && cat ? searchCatalog(cat, q, user.playlists) : null),
    [cat, q, user.playlists]
  )

  const hotGenres = useMemo(() => {
    const m = new Map<string, { count: number; art: string }>()
    if (!cat) return []
    for (const t of cat.tracks) {
      if (!t.cg) continue
      const cur = m.get(t.cg)
      if (cur) cur.count++
      else m.set(t.cg, { count: 1, art: t.art })
    }
    return [...m.entries()]
      .filter(([g]) => isSelectableGenre(g))
      .sort((a, b) => b[1].count - a[1].count)
      .slice(0, 8)
      .map(([genre, v]) => ({ genre, ...v }))
  }, [cat])

  if (!ui.search || !cat) return null

  const submit = (term = q) => {
    const t = term.trim()
    if (!t) return
    userStore.addHistory(t)
    uiStore.closeSearch()
    navigate(href.search(t))
  }

  const openArtist = (name: string) => {
    const artist = cat.artistMap.get(name)
    if (!artist) return
    uiStore.closeSearch()
    uiStore.openModal({
      type: 'collection',
      title: artist.name,
      desc: `${artist.tracks.length} 首 · ${artist.genres.map(genreLabel).join('、')}`,
      tracks: artist.top.length >= 5 ? artist.top : artist.tracks.slice(0, 20),
      source: '歌手热门曲目',
    })
  }

  const tracks = results?.tracks.slice(0, 6) ?? []

  return (
    <div className="searchoverlay" onPointerDown={(e) => e.target === e.currentTarget && uiStore.closeSearch()}>
      <div className="searchpanel" role="dialog" aria-modal="true" aria-label="全局搜索">
        <div className="searchpanel__bar">
          <IconSearch size={18} />
          <input
            ref={inputRef}
            value={q}
            placeholder="搜索歌曲、歌手、专辑、流派"
            aria-label="全局搜索"
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') submit()
            }}
          />
          <button className="searchpanel__esc" onClick={() => uiStore.closeSearch()} aria-label="关闭搜索">
            <IconClose size={15} />
          </button>
        </div>

        <div className="searchpanel__body">
          {!q.trim() ? (
            <>
              {user.history.length ? (
                <div className="searchpanel__block">
                  <div className="searchpanel__label">
                    最近搜索
                    <button
                      className="linkbtn"
                      onClick={() => {
                        userStore.clearHistory()
                        toast('已清空搜索历史')
                      }}
                    >
                      清空
                    </button>
                  </div>
                  <div className="searchchips">
                    {user.history.map((h) => (
                      <button key={h} className="searchchip" onClick={() => submit(h)}>
                        {toSimplified(h)}
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}

              <div className="searchpanel__block">
                <div className="searchpanel__label">按流派进入</div>
                <div className="searchgenres">
                  {hotGenres.map((g) => (
                    <button
                      key={g.genre}
                      className="searchgenre"
                      onClick={() => {
                        uiStore.closeSearch()
                        navigate(href.explore(g.genre))
                      }}
                    >
                      <img src={artwork(g.art, 80)} alt="" loading="lazy" />
                      <span>{genreLabel(g.genre)}</span>
                      <span className="searchgenre__count">{g.count}</span>
                    </button>
                  ))}
                </div>
              </div>
            </>
          ) : (
            <>
              {tracks.length ? (
                <div className="searchpanel__block">
                  <div className="searchpanel__label">歌曲</div>
                  {tracks.map((t) => (
                    <button
                      key={t.id}
                      className="searchhit"
                      onClick={() => {
                        playTrack(t, results?.tracks ?? [t], 'search')
                        uiStore.closeSearch()
                      }}
                    >
                      <img src={artwork(t.art, 80)} alt="" loading="lazy" />
                      <span className="searchhit__texts">
                        <span className="searchhit__title">{toSimplified(t.t)}</span>
                        <span className="searchhit__meta">
                          {toSimplified(t.ar)} · {toSimplified(t.al || '—')}
                        </span>
                      </span>
                      <IconPlay size={14} />
                    </button>
                  ))}
                </div>
              ) : null}

              {results?.artists.length ? (
                <div className="searchpanel__block">
                  <div className="searchpanel__label">歌手</div>
                  <div className="searchartists">
                    {results.artists.slice(0, 6).map((a) => (
                      <button key={a.name} className="searchartist" onClick={() => openArtist(a.name)}>
                        <img src={artwork(a.art, 120)} alt="" loading="lazy" />
                        <span>{toSimplified(a.name)}</span>
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}

              {results?.albums.length ? (
                <div className="searchpanel__block">
                  <div className="searchpanel__label">专辑</div>
                  <div className="searchalbums">
                    {results.albums.slice(0, 4).map((al) => (
                      <button
                        key={al.key}
                        className="searchalbum"
                        onClick={() => {
                          uiStore.closeSearch()
                          uiStore.openModal({
                            type: 'collection',
                            title: al.name,
                            desc: `${al.artist} · ${al.year || '—'} · ${al.tracks.length} 首`,
                            tracks: al.tracks,
                          })
                        }}
                      >
                        <img src={artwork(al.art, 120)} alt="" loading="lazy" />
                        <span className="searchalbum__name">{toSimplified(al.name)}</span>
                        <span className="searchalbum__meta">{toSimplified(al.artist)}</span>
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}

              {results?.genres.length ? (
                <div className="searchpanel__block">
                  <div className="searchpanel__label">流派</div>
                  <div className="searchchips">
                    {results.genres.map((g) => (
                      <button
                        key={g.genre}
                        className="searchchip"
                        onClick={() => {
                          uiStore.closeSearch()
                          navigate(href.explore(g.genre))
                        }}
                      >
                        {g.label} · {g.count}
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}

              {!tracks.length && !results?.artists.length && !results?.albums.length && !results?.genres.length ? (
                <div className="searchpanel__empty">曲库里没有匹配「{toSimplified(q)}」的条目，可回车查看完整搜索。</div>
              ) : null}
            </>
          )}
        </div>

        <div className="searchpanel__foot">
          <button
            className="linkbtn searchpanel__ai"
            onClick={() => {
              uiStore.closeSearch()
              navigate(href.ai(q.trim()))
            }}
          >
            <IconSparkle size={13} /> 用一句话描述你想听的
          </button>
          <span>回车查看完整结果</span>
          <button className="linkbtn" onClick={() => submit()}>
            搜索「{toSimplified(q || '')}」
          </button>
        </div>
      </div>
    </div>
  )
}

/* ── 搜索页 ───────────────────────────────────────────── */
export function SearchView({ cat, q }: { cat: Catalog; q: string }) {
  const user = useUser()
  const [term, setTerm] = useState(q)
  const [tab, setTab] = useState<TabId>('all')
  const [live, setLive] = useState<Track[]>([])
  const [liveState, setLiveState] = useState<'idle' | 'loading' | 'error'>('idle')
  /** 取消过期查询：只接受最后一次发起的在线结果，避免旧结果覆盖新关键词 */
  const liveSeq = useRef(0)

  useEffect(() => {
    setTerm(q)
    setLive([])
    setLiveState('idle')
    liveSeq.current++
  }, [q])

  const results = useMemo(
    () => (term.trim() ? searchCatalog(cat, term, user.playlists) : null),
    [cat, term, user.playlists]
  )

  const localTracks = results?.tracks ?? []
  const allTracks = useMemo(() => {
    const seen = new Set(localTracks.map((t) => t.id))
    return [...localTracks, ...live.filter((t) => !seen.has(t.id))]
  }, [localTracks, live])

  const doLive = async () => {
    if (!term.trim() || liveState === 'loading') return
    const seq = ++liveSeq.current
    setLiveState('loading')
    try {
      const list = await searchTracks(term, 24)
      if (seq !== liveSeq.current) return
      setLive(list)
      setLiveState('idle')
      toast(list.length ? `iTunes 实时搜索返回 ${list.length} 首` : 'iTunes 实时搜索没有结果')
    } catch {
      if (seq !== liveSeq.current) return
      setLiveState('error')
      toast('在线搜索暂时不可用，已保留曲库结果')
    }
  }

  const submit = (next = term) => {
    const t = next.trim()
    if (!t) return
    userStore.addHistory(t)
    navigate(href.search(t))
  }

  const counts = {
    all: allTracks.length + (results?.artists.length || 0) + (results?.albums.length || 0) + (results?.genres.length || 0),
    tracks: allTracks.length,
    artists: results?.artists.length || 0,
    albums: results?.albums.length || 0,
    genres: results?.genres.length || 0,
  }

  const openArtist = (name: string) => {
    const artist = cat.artistMap.get(name)
    if (!artist) return
    uiStore.openModal({
      type: 'collection',
      title: artist.name,
      desc: `${artist.tracks.length} 首 · ${artist.genres.map(genreLabel).join('、')}`,
      tracks: artist.top.length >= 5 ? artist.top : artist.tracks.slice(0, 20),
      source: '歌手热门曲目',
    })
  }

  const needLive = term.trim().length >= 2 && localTracks.length + (results?.artists.length || 0) < 3

  return (
    <div className="view__inner">
      <header className="pagehead">
        <div>
          <div className="pagehead__eyebrow">搜索</div>
          <h1 className="pagehead__title">{term ? `「${toSimplified(term)}」` : '搜索'}</h1>
          <p className="pagehead__desc">覆盖歌曲、歌手、专辑与流派。曲库内先匹配，匹配不足时可显式调用在线搜索。</p>
        </div>
      </header>

      <button className="searchpage__ai" onClick={() => navigate(href.ai(term))}>
        <span className="searchpage__aiicon"><IconSparkle size={18} /></span>
        <span className="searchpage__aitexts">
          <span className="searchpage__aititle">AI 搜索 · 用一句话描述你想听的</span>
          <span className="searchpage__aidesc">例如「晚上一个人开车，有一点孤独但不要太悲伤」「类似 Hotel California 的吉他独奏」</span>
        </span>
        <span className="searchpage__aigo">试试 →</span>
      </button>

      <div className="searchpage__bar">
        <label className="searchbox">
          <IconSearch size={17} />
          <input
            value={term}
            onChange={(e) => setTerm(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && submit()}
            placeholder="搜索歌曲、歌手、专辑、流派"
            aria-label="搜索"
          />
          {term ? (
            <button
              className="searchbox__clear"
              aria-label="清空"
              onClick={() => {
                setTerm('')
                setLive([])
              }}
            >
              <IconClose size={14} />
            </button>
          ) : null}
        </label>
        <div className="searchpage__tabs">
          {TRACK_TABS.map((t) => (
            <button
              key={t.id}
              className={`searchtab${tab === t.id ? ' searchtab--on' : ''}`}
              onClick={() => setTab(t.id)}
            >
              {t.label}
              <span className="searchtab__count">{counts[t.id]}</span>
            </button>
          ))}
        </div>
      </div>

      {!term.trim() ? (
        <Empty
          icon={<IconSearch size={34} />}
          title="输入关键词开始搜索"
          desc="可以搜索歌名、歌手、专辑，也可以直接输入流派名，例如「爵士」「华语流行」。"
          action={
            user.history.length ? (
              <div className="searchchips" style={{ justifyContent: 'center' }}>
                {user.history.slice(0, 6).map((h) => (
                  <button key={h} className="searchchip" onClick={() => submit(h)}>
                    {toSimplified(h)}
                  </button>
                ))}
              </div>
            ) : null
          }
        />
      ) : null}

      {term.trim() && tab === 'all' ? (
        <>
          {results?.artists.length ? (
            <Section title="歌手" desc="曲库内的艺人，点击查看热门曲目">
              <div className="artistgrid">
                {results.artists.slice(0, 6).map((a) => (
                  <button key={a.name} className="artistcard" onClick={() => openArtist(a.name)}>
                    <span className="artistcard__art">
                      <img src={artwork(a.art, 240)} alt="" loading="lazy" />
                    </span>
                    <span className="artistcard__name">{toSimplified(a.name)}</span>
                    <span className="artistcard__meta">{a.tracks.length} 首 · {genreLabel(a.genres[0] || '')}</span>
                  </button>
                ))}
              </div>
            </Section>
          ) : null}

          <Section
            title="歌曲"
            desc={allTracks.length ? `曲库内 ${localTracks.length} 首${live.length ? ` · 在线 ${live.length} 首` : ''}` : undefined}
            action={allTracks.length ? <ListActions tracks={allTracks.slice(0, 30)} compact /> : null}
          >
            <TrackTable tracks={allTracks.slice(0, 12)} queue={allTracks} src="search" />
          </Section>

          {results?.albums.length ? (
            <Section title="专辑" desc="按专辑聚合的曲库条目">
              <div className="shelf">
                {results.albums.slice(0, 6).map((al) => (
                  <AlbumCard key={al.key} album={al} />
                ))}
              </div>
            </Section>
          ) : null}

          {results?.genres.length ? (
            <Section title="流派" desc="点击进入流派探索，按听感排序">
              <div className="genrecards">
                {results.genres.map((g) => (
                  <button key={g.genre} className="genrecard" onClick={() => navigate(href.explore(g.genre))}>
                    <span className="genrecard__art">
                      <img src={artwork(g.art, 160)} alt="" loading="lazy" />
                    </span>
                    <span className="genrecard__texts">
                      <span className="genrecard__name">{g.label}</span>
                      <span className="genrecard__meta">{g.count} 首</span>
                    </span>
                  </button>
                ))}
              </div>
            </Section>
          ) : null}

          {!counts.all ? (
            <div className="searchpage__none">
              <div>曲库里没有匹配结果。</div>
              <button className="btn btn--ghost btn--sm" onClick={doLive} disabled={liveState === 'loading'}>
                <IconSparkle size={13} /> {liveState === 'loading' ? '正在搜索 iTunes…' : '用 iTunes 实时搜索'}
              </button>
              {liveState === 'error' ? <span className="searchpage__err">在线搜索不可用</span> : null}
            </div>
          ) : null}
        </>
      ) : null}

      {term.trim() && tab === 'tracks' ? (
        <>
          <ListActions tracks={allTracks} extra={<span className="listactions__note">{allTracks.length} 首</span>} />
          <TrackTable tracks={allTracks} queue={allTracks} src="search" />
          {needLive ? (
            <div className="searchpage__liveline">
              <span>曲库匹配较少，可以从 iTunes 实时补一批结果（同样为 30 秒试听）。</span>
              <button className="btn btn--ghost btn--sm" onClick={doLive} disabled={liveState === 'loading'}>
                {liveState === 'loading' ? '搜索中…' : '在线补齐'}
              </button>
              {liveState === 'error' ? <span className="searchpage__err">在线搜索不可用</span> : null}
            </div>
          ) : null}
        </>
      ) : null}

      {term.trim() && tab === 'artists' ? (
        results?.artists.length ? (
          <div className="artistgrid">
            {results.artists.map((a) => (
              <button key={a.name} className="artistcard" onClick={() => openArtist(a.name)}>
                <span className="artistcard__art">
                  <img src={artwork(a.art, 240)} alt="" loading="lazy" />
                </span>
                <span className="artistcard__name">{toSimplified(a.name)}</span>
                <span className="artistcard__meta">{a.tracks.length} 首</span>
              </button>
            ))}
          </div>
        ) : (
          <Empty icon={<IconUser size={32} />} title="没有匹配的歌手" desc="试试只输入名字的一部分，或用英文名搜索。" />
        )
      ) : null}

      {term.trim() && tab === 'albums' ? (
        results?.albums.length ? (
          <div className="shelf">
            {results.albums.map((al) => (
              <AlbumCard key={al.key} album={al} />
            ))}
          </div>
        ) : (
          <Empty icon={<IconDisc size={32} />} title="没有匹配的专辑" desc="专辑按歌手与专辑名聚合，可换一个关键词。" />
        )
      ) : null}

      {term.trim() && tab === 'genres' ? (
        results?.genres.length ? (
          <div className="genrecards">
            {results.genres.map((g) => (
              <button key={g.genre} className="genrecard" onClick={() => navigate(href.explore(g.genre))}>
                <span className="genrecard__art">
                  <img src={artwork(g.art, 160)} alt="" loading="lazy" />
                </span>
                <span className="genrecard__texts">
                  <span className="genrecard__name">{g.label}</span>
                  <span className="genrecard__meta">{g.count} 首</span>
                </span>
              </button>
            ))}
          </div>
        ) : (
          <Empty icon={<IconHeart size={32} />} title="没有匹配的流派" desc="流派按归一化名称匹配，例如「爵士」「电子」「华语流行」。" />
        )
      ) : null}
    </div>
  )
}
