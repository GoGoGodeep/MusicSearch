import { useEffect, useMemo, useState } from 'react'
import type { Library, ScoredTrack, TasteVector } from '../lib/types'
import type { Catalog } from '../lib/catalog'
import { describePersona, libraryAverages } from '../lib/engine'
import {
  WINDOW_LABEL,
  behaviourStats,
  makeCtx,
  previewRecommendations,
  previewSummary,
  reasonBasisOf,
  representativeArtists,
  representativeTracks,
  windowInsight,
  windowStart,
  windowSummary,
} from '../lib/reco'
import type { PersonaWindow } from '../lib/reco'
import {
  diffSnapshots,
  loadSnapshots,
  maybeAutoSnapshot,
  monthSummary,
  saveSnapshot,
  snapshotLabel,
  weeklyTrack,
} from '../lib/snapshots'
import type { PersonaSnapshot } from '../lib/snapshots'
import { useProfile, usePlayer, toast } from '../lib/hooks'
import { profileStore } from '../lib/profile'
import { useUser } from '../lib/userstore'
import { uiStore } from '../lib/ui'
import { genreLabel } from '../lib/genres'
import { toSimplified } from '../lib/simplify'
import { playAll, playTrack } from '../lib/playback'
import { href, navigate } from '../lib/router'
import {
  ActivityGrid,
  ArtistRanking,
  BehaviourStats,
  DistributionBars,
  ExplorationMeter,
  GenreDonut,
  GenrePreferenceBars,
  HourBars,
  MusicProfileCard,
  PreferenceSlider,
  TasteAxisChart,
  TasteRadar,
  TrendChart,
} from '../components/Taste'
import { PersonaPoster } from '../components/Poster'
import { RecommendationReason, SongCard } from '../components/Cards'
import {
  IconSparkle,
  IconTrash,
  IconRefresh,
  IconCheck,
  IconClose,
  IconWave,
} from '../components/Icons'

interface Props {
  lib: Library
  cat: Catalog
}

const AXIS_MEANING: Record<string, string> = {
  e: '能量：安静 ↔ 激烈。越高越接近高刺激、强推进的声音。',
  v: '明亮：忧郁 ↔ 明快。越高越偏好明亮的旋律与正面的情绪色彩。',
  a: '质地：电子 ↔ 原声。越高越偏好原声编制，越低越偏好合成器质感。',
  d: '律动：自由 ↔ 强拍。越高越偏好稳定强拍与适合点头的节奏。',
}

interface Draft {
  novelty: number
  mainstream: number
  spread: number
}

const WINDOWS: PersonaWindow[] = ['7d', '30d', 'all']

export function Persona({ lib, cat }: Props) {
  const profile = useProfile()
  const user = useUser()
  const ps = usePlayer()

  const [win, setWin] = useState<PersonaWindow>('30d')
  const [snaps, setSnaps] = useState<PersonaSnapshot[]>(() => loadSnapshots())

  /** 人格判定使用全部时间的长期画像，避免窗口切换让人格来回跳 */
  const persona = useMemo(
    () => describePersona(profile.taste, profile.events.length),
    [profile.taste, profile.events.length]
  )
  const avg = useMemo(() => libraryAverages(lib.tracks), [lib.tracks])

  const resolve = (id: number) => cat.byId.get(id)
  const since = windowStart(win)
  const insight = useMemo(
    () => windowInsight(profile, resolve, win),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [profile, win, cat]
  )

  const reps = useMemo(() => representativeTracks(profile, cat, 3, since), [profile, cat, since])
  const artists = useMemo(() => representativeArtists(profile, cat, 4, since), [profile, cat, since])
  const stats = useMemo(
    () => behaviourStats(profile, resolve, since),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [profile, since, cat]
  )

  const recentTracks = useMemo(
    () => profile.recent.map((id) => cat.byId.get(id)).filter((t): t is NonNullable<typeof t> => !!t),
    [profile.recent, cat]
  )
  const ctx = useMemo(
    () => makeCtx(profile, recentTracks, user.blockedArtists, cat),
    [profile, recentTracks, user.blockedArtists, cat]
  )

  /** 流派分布优先用窗口内的真实行为；没有行为时回退到首次勾选 */
  const genreItems = useMemo(() => {
    const byGenre = Object.entries(insight.agg.byGenre).sort((a, b) => b[1] - a[1])
    if (byGenre.length) {
      const total = byGenre.reduce((s, [, v]) => s + v, 0) || 1
      return byGenre.slice(0, 8).map(([genre, weight]) => ({ genre, weight: weight / total }))
    }
    const tasteGenres = Object.entries(profile.taste.genres).sort((a, b) => b[1] - a[1])
    const total = tasteGenres.reduce((s, [, v]) => s + v, 0) || 1
    return tasteGenres.slice(0, 8).map(([genre, weight]) => ({ genre, weight: weight / total }))
  }, [insight, profile.taste.genres])

  const hasRecords = insight.events > 0
  /** 「全部时间」无法区分首次与复访，展示近 30 天口径并在说明里注明 */
  const exploreValue = insight.exploration ?? insight.exploration30

  // 首次进入或超过 20 小时自动记录一条快照（只在有行为时）
  useEffect(() => {
    const snap = maybeAutoSnapshot(profile, cat)
    if (snap) setSnaps(loadSnapshots())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile.updatedAt])

  const diff = snaps.length >= 2 ? diffSnapshots(snaps[snaps.length - 2], snaps[snaps.length - 1]) : null
  const week = useMemo(() => weeklyTrack(profile, cat), [profile, cat])
  const month = useMemo(() => monthSummary(profile, cat), [profile, cat])

  // ── 偏好调节（草稿态，确认后才写入档案）
  const stored: Draft = {
    novelty: Math.round(profile.taste.novelty * 100),
    mainstream: Math.round(profile.taste.mainstream * 100),
    spread: Math.round(((profile.taste.spread - 0.14) / 0.34) * 100),
  }
  const [draft, setDraft] = useState<Draft>(stored)
  const [dirty, setDirty] = useState(false)
  const [preview, setPreview] = useState<ScoredTrack[] | null>(null)

  useEffect(() => {
    if (!dirty) setDraft(stored)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile.taste.novelty, profile.taste.mainstream, profile.taste.spread, dirty])

  const draftTaste: TasteVector = useMemo(
    () => ({
      ...profile.taste,
      novelty: draft.novelty / 100,
      mainstream: draft.mainstream / 100,
      spread: 0.14 + (draft.spread / 100) * 0.34,
    }),
    [profile.taste, draft]
  )

  const change = (patch: Partial<Draft>) => {
    setDraft((d) => ({ ...d, ...patch }))
    setDirty(true)
    setPreview(null)
  }

  const runPreview = () => {
    const items = previewRecommendations(cat, draftTaste, ctx, 5)
    if (!items.length) {
      toast('当前参数下没有可用推荐，试试放宽宽容度')
      return
    }
    setPreview(items)
  }

  const apply = () => {
    profileStore.patchTaste({
      novelty: draft.novelty / 100,
      mainstream: draft.mainstream / 100,
      spread: 0.14 + (draft.spread / 100) * 0.34,
    })
    setDirty(false)
    setPreview(null)
    toast('推荐参数已应用，下一批推荐会使用新设置')
  }

  const discard = () => {
    setDraft(stored)
    setDirty(false)
    setPreview(null)
  }

  const previewQueue = preview?.map((p) => p.track) ?? []
  const previewStats = preview?.length ? previewSummary(preview, draftTaste, profile.taste, ctx, profile.playCount) : null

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

  const takeSnapshot = () => {
    const snap = saveSnapshot(profile, cat, true)
    if (!snap) {
      toast('还没有行为记录，暂不生成快照')
      return
    }
    setSnaps(loadSnapshots())
    toast('已记录当前画像快照')
  }

  const posterData = {
    persona,
    genres: genreItems.slice(0, 4).map((g) => ({ name: g.genre, weight: g.weight })),
    artists: artists.map((a) => a.name),
    topTrack: reps[0] ? { t: reps[0].t, ar: reps[0].ar } : week ? { t: week.t, ar: week.ar } : undefined,
    languages: insight.languages.map((l) => ({ label: l.label, share: l.share })),
    eras: insight.eras.map((e) => ({ era: e.era, share: e.share })),
    exploration: exploreValue ?? 0,
    windowLabel: WINDOW_LABEL[win],
    plays: insight.plays,
    likes: insight.likes,
  }

  return (
    <div className="view__inner">
      <header className="pagehead">
        <div>
          <div className="pagehead__eyebrow">口味档案</div>
          <h1 className="pagehead__title">你的听感画像</h1>
          <p className="pagehead__desc">
            人格与四轴来自长期画像，其余图表按所选时间窗重算。所有数据只保存在当前浏览器，不上传服务端。
          </p>
          <div className="pagehead__meta">
            <span>{profile.events.length} 条行为记录</span>
            <span className="pagehead__sep" />
            <span>{persona.initial ? '初步画像 · 样本仍在累积' : '画像已较稳定'}</span>
            <span className="pagehead__sep" />
            <span>{Object.keys(profile.taste.genres).length} 个流派维度</span>
          </div>
        </div>
        <div className="pagehead__actions">
          <div className="winswitch" role="tablist" aria-label="统计时间窗">
            {WINDOWS.map((w) => (
              <button
                key={w}
                role="tab"
                aria-selected={win === w}
                className={`winswitch__btn${win === w ? ' winswitch__btn--on' : ''}`}
                onClick={() => setWin(w)}
                data-qa={`window-${w}`}
              >
                {WINDOW_LABEL[w]}
              </button>
            ))}
          </div>
          <button className="btn btn--ghost btn--sm" onClick={exportProfile}>
            导出档案
          </button>
          <button
            className="btn btn--ghost btn--sm"
            onClick={() =>
              uiStore.openModal({
                type: 'confirm',
                title: '清空口味档案？',
                desc: '此操作不可撤销，清空后将重新进入引导。画像快照不会被删除。',
                danger: true,
                action: () => {
                  profileStore.reset()
                  toast('档案已清空，将重新进入引导')
                },
              })
            }
          >
            <IconTrash size={13} /> 重置
          </button>
        </div>
      </header>

      <MusicProfileCard
        persona={persona}
        reps={reps}
        artists={artists}
        selected={ps.current?.id}
        windowLabel={`${WINDOW_LABEL[win]}代表作品`}
        footer={
          <div className="mprofile__footerrow">
            <span>
              主要流派：
              {persona.topGenres.length
                ? persona.topGenres.map((g) => genreLabel(g.name)).join('、')
                : '尚未形成稳定偏好'}
            </span>
            <button className="linkbtn" onClick={() => navigate(href.home)}>
              用这张画像看新推荐 →
            </button>
          </div>
        }
      />

      {!hasRecords ? (
        <div className="growth">
          <IconSparkle size={15} />
          <div>
            <strong>{WINDOW_LABEL[win]}还没有行为记录。</strong>
            播放、收藏、跳过都会写入本机行为日志；记录满 20 条后人格会从「初步画像」转为稳定画像。
          </div>
          <button className="btn btn--ghost btn--sm" onClick={() => navigate(href.home)}>
            去首页听几首
          </button>
        </div>
      ) : null}

      <div className="twocol">
        <section className="cardpanel">
          <div className="cardpanel__head">
            <h3 className="cardpanel__title">听感四轴</h3>
            <span className="cardpanel__note">长期画像 · 雷达看形状，条形看与曲库均值的偏离</span>
          </div>
          <div className="vizrow">
            <TasteRadar axes={persona.axes} averages={avg} />
            <TasteAxisChart axes={persona.axes} averages={avg} />
          </div>
          <div className="axishints">
            {persona.axes.map((ax) => (
              <div className="axishint" key={ax.key}>
                <span className="axishint__dot" />
                {AXIS_MEANING[ax.key]}
              </div>
            ))}
          </div>
        </section>

        <section className="cardpanel">
          <div className="cardpanel__head">
            <h3 className="cardpanel__title">流派分布</h3>
            <span className="cardpanel__note">
              {hasRecords ? `${WINDOW_LABEL[win]} · 按行为权重归一` : '首次勾选的显式偏好'}
            </span>
          </div>
          {genreItems.length ? <GenreDonut items={genreItems.map((g) => ({ genre: g.genre, weight: g.weight }))} /> : null}
          <GenrePreferenceBars
            items={genreItems.map((g) => ({ genre: g.genre, weight: g.weight }))}
            emptyHint="暂无流派偏好。播放、收藏几首曲目后，这里会逐渐建立分布。"
          />
          <div className="cardpanel__foot">
            {hasRecords
              ? `${WINDOW_LABEL[win]}内共 ${insight.agg.artists} 位歌手，${insight.languages.length} 种语言。`
              : `曲库共 ${lib.tracks.length} 首；尚无行为记录时只展示首次勾选的流派。`}
          </div>
        </section>
      </div>

      <div className="twocol">
        <section className="cardpanel">
          <div className="cardpanel__head">
            <h3 className="cardpanel__title">语言与年代</h3>
            <span className="cardpanel__note">{WINDOW_LABEL[win]} · 来自曲目元数据与行为权重</span>
          </div>
          <div className="subhead">语言</div>
          <DistributionBars
            items={insight.languages.map((l) => ({ label: l.label, share: l.share }))}
            emptyHint="该时间窗内没有可统计的语言分布。"
          />
          <div className="subhead">年代</div>
          <DistributionBars
            items={insight.eras.map((e) => ({ label: `${e.era}s`, share: e.share }))}
            emptyHint="该时间窗内没有可统计的年代分布。"
          />
        </section>

        <section className="cardpanel">
          <div className="cardpanel__head">
            <h3 className="cardpanel__title">歌手排行</h3>
            <span className="cardpanel__note">{WINDOW_LABEL[win]} · 收藏 +5 / 试听完成 +1 加权</span>
          </div>
          <ArtistRanking
            items={insight.artists.map((a) => ({
              name: a.name,
              weight: a.weight,
              share: a.share,
              art: cat.artistMap.get(a.name)?.art || cat.artistMap.get(a.key)?.art,
            }))}
          />
        </section>
      </div>

      <div className="twocol twocol--wide">
        <div className="stack">
          <section className="cardpanel">
            <div className="cardpanel__head">
              <h3 className="cardpanel__title">行为统计</h3>
              <span className="cardpanel__note">{WINDOW_LABEL[win]} · 全部来自本地行为日志</span>
            </div>
            <BehaviourStats stats={stats} />
            <div className="cardpanel__foot">
              收藏 +5、加入歌单 +4、主动重播与搜索后播放各 +3、试听完成与相似点击各 +1、5 秒内跳过 −2、
              不喜欢 −5 并过滤。自动续播与网络失败不计入。
            </div>
          </section>

          <section className="cardpanel">
            <div className="cardpanel__head">
              <h3 className="cardpanel__title">收听时段</h3>
              <span className="cardpanel__note">{WINDOW_LABEL[win]} · 按播放开始的小时统计</span>
            </div>
            <HourBars hours={insight.hours} />
          </section>

          <section className="cardpanel">
            <div className="cardpanel__head">
              <h3 className="cardpanel__title">播放与收藏趋势</h3>
              <span className="cardpanel__note">按天聚合 · 没有记录的日子不画点</span>
            </div>
            <TrendChart days={win === 'all' ? lastDays(insight.byDay, 30) : insight.byDay} />
          </section>

          <section className="cardpanel">
            <div className="cardpanel__head">
              <h3 className="cardpanel__title">近 28 天听歌活跃度</h3>
              <span className="cardpanel__note">每格一天，颜色越深行为越多</span>
            </div>
            <ActivityGrid events={profile.events} />
          </section>
        </div>

        <div className="stack">
          <section className="cardpanel">
            <div className="cardpanel__head">
              <h3 className="cardpanel__title">探索比例</h3>
              <span className="cardpanel__note">{WINDOW_LABEL[win]} · 首次出现的艺人占比</span>
            </div>
            <ExplorationMeter
              value={exploreValue}
              hint={
                insight.exploration === null
                  ? `全部时间无法判断「首次出现」；当前显示近 30 天口径。${windowSummary(insight)}`
                  : windowSummary(insight)
              }
            />
            <div className="recentbits">
              <div className="recentbits__label">近期兴趣（72 小时半衰期）</div>
              {insight.recent.events ? (
                <div className="recentbits__row">
                  {Object.entries(insight.recent.genres)
                    .sort((a, b) => b[1] - a[1])
                    .slice(0, 3)
                    .map(([g]) => (
                      <span className="chip chip--xs" key={g}>
                        {genreLabel(g)}
                      </span>
                    ))}
                  <span className="recentbits__meta">
                    证据 {insight.recent.events} 条 · 强度 {Math.round(insight.recent.strength * 100)}
                  </span>
                </div>
              ) : (
                <div className="recentbits__meta">近 14 天没有正向行为，推荐暂不使用短期兴趣。</div>
              )}
            </div>
            <div className="cardpanel__foot">
              探索比例 = 窗口内首次出现（更早记录里没有）的艺人数 ÷ 窗口内艺人数；
              「全部时间」窗口下改用近 30 天口径。
            </div>
          </section>

          <section className="cardpanel">
            <div className="cardpanel__head">
              <h3 className="cardpanel__title">画像快照</h3>
              <span className="cardpanel__note">带时间与算法版本 · 只存画像数值</span>
            </div>
            <div className="snaprow">
              <button className="btn btn--ghost btn--sm" onClick={takeSnapshot} data-qa="snapshot-save">
                <IconCheck size={13} /> 记录当前快照
              </button>
              <span className="snaprow__meta">
                {snaps.length ? `已有 ${snaps.length} 条 · 最近 ${snapshotLabel(snaps[snaps.length - 1].at)}` : '尚无快照'}
              </span>
            </div>

            {diff ? (
              <div className="snapdiff">
                <div className="snapdiff__grid">
                  <div className="snapdiff__cell">
                    <span>人格变化</span>
                    <strong>{diff.personaChange ? `${diff.personaChange.from} → ${diff.personaChange.to}` : '未变化'}</strong>
                  </div>
                  <div className="snapdiff__cell">
                    <span>新增兴趣</span>
                    <strong>{diff.newGenres.length ? diff.newGenres.map((g) => genreLabel(g)).join('、') : '无新增流派'}</strong>
                  </div>
                  <div className="snapdiff__cell">
                    <span>变化最大</span>
                    <strong>
                      {diff.topGain
                        ? `${genreLabel(diff.topGain.genre)} ${diff.topGain.delta > 0 ? '+' : ''}${diff.topGain.delta} pt`
                        : '无明显变化'}
                    </strong>
                  </div>
                  <div className="snapdiff__cell">
                    <span>新歌手</span>
                    <strong>{diff.newArtists.length ? diff.newArtists.map(toSimplified).join('、') : '无'}</strong>
                  </div>
                  <div className="snapdiff__cell">
                    <span>播放 / 收藏</span>
                    <strong>
                      {diff.playsDelta >= 0 ? '+' : ''}
                      {diff.playsDelta} / {diff.likesDelta >= 0 ? '+' : ''}
                      {diff.likesDelta}
                    </strong>
                  </div>
                  <div className="snapdiff__cell">
                    <span>探索比例</span>
                    <strong>
                      {diff.explorationDelta >= 0 ? '+' : ''}
                      {diff.explorationDelta} pt
                    </strong>
                  </div>
                </div>
                <div className="snapdiff__foot">
                  对比 {snapshotLabel(diff.from.at)}（{diff.from.version}）→ {snapshotLabel(diff.to.at)}（{diff.to.version}）
                  {diff.from.version !== diff.to.version ? ' · 跨算法版本，数值口径已变化' : ''}
                </div>
              </div>
            ) : (
              <div className="cardpanel__foot">
                记录两条以上快照后，这里会显示新增流派、变化最大的流派、新歌手与人格变化。没有历史时不补造趋势。
              </div>
            )}

            {snaps.length ? (
              <div className="snaplist">
                {snaps
                  .slice(-4)
                  .reverse()
                  .map((s) => (
                    <div className="snaplist__row" key={s.at}>
                      <span className="snaplist__dot" style={{ background: s.personaColor }} />
                      <span className="snaplist__time">{snapshotLabel(s.at)}</span>
                      <span className="snaplist__name">{s.personaName}</span>
                      <span className="snaplist__meta">
                        能量 {Math.round(s.axes.e * 100)} · 探索 {s.exploration}%
                      </span>
                      <span className="snaplist__ver">{s.version}</span>
                    </div>
                  ))}
              </div>
            ) : null}
          </section>

          <section className="cardpanel">
            <div className="cardpanel__head">
              <h3 className="cardpanel__title">近期回顾</h3>
              <span className="cardpanel__note">有记录才算，按真实事件聚合</span>
            </div>
            <div className="recap">
              <div className="recap__row">
                <span>本周代表曲</span>
                <strong>{week ? `${toSimplified(week.t)} · ${toSimplified(week.ar)}` : '本周暂无播放'}</strong>
              </div>
              {month ? (
                <>
                  <div className="recap__row">
                    <span>月度总结</span>
                    <strong>
                      近 30 天 {month.plays} 次播放、{month.likes} 次收藏，{month.newArtists} 位新歌手
                    </strong>
                  </div>
                  <div className="recap__row">
                    <span>主导流派</span>
                    <strong>
                      {month.topGenre ? `${genreLabel(month.topGenre)}（${month.topGenreShare}%）` : '暂无'}
                    </strong>
                  </div>
                  <div className="recap__row">
                    <span>与前 30 天相比</span>
                    <strong>
                      播放 {month.playsDelta >= 0 ? '+' : ''}
                      {month.playsDelta} · 收藏 {month.likesDelta >= 0 ? '+' : ''}
                      {month.likesDelta} · 新歌手 {month.newArtistDelta >= 0 ? '+' : ''}
                      {month.newArtistDelta}
                    </strong>
                  </div>
                </>
              ) : (
                <div className="recap__empty">近 30 天还没有足够记录，暂不生成月度总结。</div>
              )}
            </div>
          </section>

          <section className="cardpanel">
            <div className="cardpanel__head">
              <h3 className="cardpanel__title">人格海报</h3>
              <span className="cardpanel__note">本地生成 · 不含账号信息</span>
            </div>
            <PersonaPoster data={posterData} />
          </section>
        </div>
      </div>

      <section className="cardpanel cardpanel--pref">
        <div className="cardpanel__head">
          <h3 className="cardpanel__title">推荐偏好</h3>
          <span
            className={`cardpanel__flag${dirty ? ' cardpanel__flag--dirty' : ''}`}
            title={profile.prefs ? '参数已锁定，播放与收藏不会再把它学回去' : undefined}
          >
            {dirty ? '有未应用的改动' : profile.prefs ? '已锁定 · 生效中' : '与当前推荐一致'}
          </span>
        </div>
        <p className="cardpanel__lead">
          这三项是推荐引擎的输入参数，不是统计结果。拖动后先预览，确认才会影响下一批推荐；应用后参数会锁定，不再被后续播放与收藏学回去。
        </p>
        <div className="prefs">
          <PreferenceSlider
            label="求新程度"
            value={draft.novelty}
            onChange={(v) => change({ novelty: v })}
            lowLabel="熟悉优先"
            highLabel="陌生优先"
            desc="调高会更多推荐陌生艺人与未涉足流派，也会降低对已听曲目的重复推荐。"
          />
          <PreferenceSlider
            label="主流倾向"
            value={draft.mainstream}
            onChange={(v) => change({ mainstream: v })}
            lowLabel="偏爱小众"
            highLabel="偏爱热单"
            desc="与曲目的主流度对齐：越高越靠近热榜作品，越低越偏向低频好曲。"
          />
          <PreferenceSlider
            label="口味宽容度"
            value={draft.spread}
            onChange={(v) => change({ spread: v })}
            lowLabel="严格要求"
            highLabel="开放尝试"
            desc="四轴高斯核的带宽：越小越只推荐听感高度重合的曲目，越大越愿意接受偏离。"
          />
        </div>

        <div className="prefactions">
          <button className="btn btn--ghost btn--sm" onClick={discard} disabled={!dirty}>
            <IconClose size={13} /> 还原
          </button>
          <button className="btn btn--ghost btn--sm" onClick={runPreview} disabled={!dirty}>
            <IconRefresh size={13} /> 预览推荐效果
          </button>
          <button className="btn btn--primary btn--sm" onClick={apply} disabled={!dirty}>
            <IconCheck size={14} /> 应用设置
          </button>
          {profile.prefs && !dirty ? (
            <button
              className="btn btn--ghost btn--sm"
              onClick={() => {
                profileStore.clearPrefs()
                toast('已恢复由行为自动拟合推荐参数')
              }}
            >
              恢复自动
            </button>
          ) : null}
        </div>

        {preview ? (
          <div className="prefpreview">
            <div className="prefpreview__head">
              <div>
                <div className="prefpreview__title">
                  <IconSparkle size={13} /> 预览：新参数下的前 {preview.length} 首
                </div>
                <div className="prefpreview__meta">
                  {previewStats
                    ? `陌生曲目 ${previewStats.unfamiliar}/${preview.length} · 陌生艺人 ${previewStats.newArtists}/${preview.length} · 未涉足流派 ${previewStats.newGenres}/${preview.length} · 平均主流度 ${previewStats.avgPop} · 听感贴合 ${previewStats.fit}（当前口味下 ${previewStats.baseFit}）`
                    : ''}
                </div>
              </div>
              <button className="btn btn--ghost btn--sm" onClick={() => playAll(previewQueue)}>
                试听这批
              </button>
            </div>
            <div className="prefpreview__grid">
              {preview.map((item) => (
                <SongCard
                  key={item.track.id}
                  track={item.track}
                  queue={previewQueue}
                  size="sm"
                  meta={`${toSimplified(item.track.ar)} · ${genreLabel(item.track.cg)}`}
                />
              ))}
            </div>
            {preview[0] ? (
              <div className="prefpreview__why">
                <RecommendationReason
                  text={reasonBasisOf(preview[0], draftTaste, ctx).detail}
                  basis={reasonBasisOf(preview[0], draftTaste, ctx).basis}
                />
              </div>
            ) : null}
            <div className="prefpreview__hint">
              预览不写入档案。确认后这批参数会立刻用于首页、歌单推荐与自动续播。
            </div>
          </div>
        ) : (
          <div className="prefpreview__idle">
            <IconWave size={14} />
            调整任意滑块后，可先预览同一套参数会选出哪些曲目，再决定是否应用。
          </div>
        )}
      </section>
    </div>
  )
}

/** 全部时间窗口的趋势只展示最近 30 个有记录的日子，避免横轴过长 */
function lastDays(days: { day: string; plays: number; likes: number; skips: number }[], n: number) {
  return days.slice(-n)
}
