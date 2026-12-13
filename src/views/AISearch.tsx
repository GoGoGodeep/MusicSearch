/**
 * AI 搜索：自然语言音乐发现
 * ---------------------------------------------------------------
 * 「意图解析 → 结构化条件 → 真实曲库检索 → 画像排序 → 可播放歌单」
 * - 解析优先本地规则（无模型密钥也可用），可选服务端模型（只发送查询文本）。
 * - 参考曲目必须能被本地目录解析；找不到就明确提示，不生成相似结果。
 * - 每个条件都是可见、可删除的筛选项；追问只改提到的部分，支持撤销与重置。
 * - 严格条件无法确认时给出「元数据不足」提示与放宽项；零结果如实说明。
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import type { Catalog } from '../lib/catalog'
import type { Track } from '../lib/types'
import { useUser, userStore } from '../lib/userstore'
import { useProfile, toast } from '../lib/hooks'
import { makeCtx } from '../lib/reco'
import { parseQuery, refineQuery, chipsOf, removeChip, hasAnyCondition, emptyQuery } from '../lib/nlq'
import type { NLQuery } from '../lib/nlq'
import { runNLSearch } from '../lib/nlsearch'
import type { NLOutcome, RelaxOption } from '../lib/nlsearch'
import { nlCapability, parseRemote } from '../lib/api'
import type { NLCapability } from '../lib/api'
import { playAll, playTrack, toggleLike } from '../lib/playback'
import { artwork, genreLabel } from '../lib/genres'
import { toSimplified } from '../lib/simplify'
import { href, navigate } from '../lib/router'
import { recordRecommendation } from '../lib/recohistory'
import { confirmSave } from '../lib/privacy'
import { TrackTable, ListActions } from '../components/Lists'
import { Empty } from '../components/States'
import {
  IconSparkle,
  IconSearch,
  IconPlay,
  IconClose,
  IconRefresh,
  IconHeart,
  IconShield,
  IconPlus,
  IconChevronDown,
  IconDisc,
} from '../components/Icons'

const EXAMPLES = [
  '晚上一个人开车，有一点孤独但不要太悲伤',
  '类似 Hotel California 的吉他独奏',
  '适合写代码，不要人声，节奏不要太快',
  '类似陶喆早期风格的华语 R&B，尽量小众',
]

const REFINEMENTS = ['再安静一点', '换成纯音乐', '多一些吉他', '不要重复歌手', '再冷门一点']

/** 解析状态：本地 / 模型 */
type ParseMode = 'local' | 'cloud'

interface Step {
  query: NLQuery
  /** 这一轮用户输入的原文 */
  text: string
  changes: string[]
}

export function AISearch({ cat, initial }: { cat: Catalog; initial?: string }) {
  const profile = useProfile()
  const user = useUser()
  const [cap, setCap] = useState<NLCapability | null>(null)
  const [mode, setMode] = useState<ParseMode>('local')
  const [input, setInput] = useState(initial || '')
  const [steps, setSteps] = useState<Step[]>([])
  const [parseNote, setParseNote] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const consumedInitial = useRef(false)

  const query = steps.length ? steps[steps.length - 1].query : emptyQuery()

  const recentTracks = useMemo(
    () => profile.recent.map((id) => cat.byId.get(id)).filter((t): t is Track => !!t),
    [profile.recent, cat]
  )
  const ctx = useMemo(() => makeCtx(profile, recentTracks, user.blockedArtists, cat), [profile, recentTracks, user.blockedArtists, cat])

  useEffect(() => {
    void nlCapability().then((c) => {
      setCap(c)
      if (!c.available) setMode('local')
    })
  }, [])

  // 隐私模式强制本地解析：不把查询发送到服务端
  useEffect(() => {
    if (userStore.getSnapshot().settings.privateSession) setMode('local')
  }, [user.settings.privateSession])

  // 从搜索页带过来的初始查询
  useEffect(() => {
    if (!initial || consumedInitial.current) return
    consumedInitial.current = true
    void run(initial, 'replace')
  }, [initial])

  const outcome: NLOutcome | null = useMemo(() => {
    if (!steps.length || !hasAnyCondition(query)) return null
    return runNLSearch(cat, query, profile.taste, ctx, { seed: 20261213, limit: 24 })
  }, [cat, query, profile.taste, ctx, steps.length])

  // 记录一次真实的自然语言检索（隐私模式下不写）
  useEffect(() => {
    if (!outcome || !outcome.items.length) return
    if (userStore.getSnapshot().settings.privateSession) return
    recordRecommendation({
      kind: 'nl',
      label: `AI 搜索 · ${input || query.raw}`,
      tracks: outcome.items.map((i) => i.track),
    })
  }, [outcome, input, query.raw])

  const items = outcome?.items ?? []

  async function parse(text: string): Promise<Step | null> {
    const t = text.trim()
    if (!t) return null
    const local = parseQuery(t)
    if (mode === 'cloud' && cap?.available) {
      try {
        const remote = await parseRemote(t)
        // 模型只提供条件，仍以本地规则补齐参考项与排除项，避免漏项
        const merged: NLQuery = {
          ...local.query,
          ...remote.query,
          refs: remote.query.refs.length ? remote.query.refs : local.query.refs,
          excludeTexts: [...new Set([...local.query.excludeTexts, ...remote.query.excludeTexts])],
          keywords: [...new Set([...local.query.keywords, ...remote.query.keywords])].slice(0, 6),
          raw: t,
        }
        return { query: merged, text: t, changes: local.changes }
      } catch (e: any) {
        setParseNote(`模型解析失败（${e?.message || '未知原因'}），已用本地规则解析`)
      }
    }
    return { query: local.query, text: t, changes: local.changes }
  }

  async function run(text: string, action: 'replace' | 'refine' = 'replace') {
    if (busy) return
    setBusy(true)
    setParseNote(null)
    try {
      const t = text.trim()
      if (!t) return
      if (action === 'refine' && steps.length) {
        const r = refineQuery(query, t)
        if (!r.changes.length) {
          setParseNote('没听懂这次的调整，可以换一种说法，或直接删除上方筛选项')
          return
        }
        setSteps((prev) => [...prev, { query: r.query, text: t, changes: r.changes }])
        toast(r.changes.join('，'))
        setInput('')
        return
      }
      const step = await parse(t)
      if (!step) return
      setSteps([step])
      setInput('')
      if (!step.changes.length) setParseNote(null)
    } finally {
      setBusy(false)
      window.setTimeout(() => inputRef.current?.focus(), 20)
    }
  }

  const undo = () => {
    if (steps.length <= 1) {
      setSteps([])
      setInput('')
      return
    }
    setSteps((prev) => prev.slice(0, -1))
    toast('已撤销上一轮调整')
  }

  const reset = () => {
    setSteps([])
    setInput('')
    setParseNote(null)
    toast('已重置全部条件')
  }

  const applyRelax = (r: RelaxOption) => {
    setSteps((prev) => [...prev, { query: r.query, text: `放宽：${r.label}`, changes: [r.label] }])
    toast(r.label)
  }

  const removeCondition = (key: string) => {
    setSteps((prev) => {
      const last = prev[prev.length - 1]
      return [...prev, { query: removeChip(last.query, key), text: `删除条件`, changes: ['删除一个条件'] }]
    })
  }

  const savePlaylist = () => {
    if (!items.length) return
    const name = input || (steps[0]?.text ?? 'AI 搜索')
    confirmSave('playlist', '保存为歌单', () => {
      const pl = userStore.createPlaylist(
        `AI 搜索 · ${toSimplified(name).slice(0, 16)}`,
        `由自然语言条件生成：${chipsOf(query).map((c) => c.label).join(' · ')}`,
        items.map((i) => i.track)
      )
      toast(`已保存歌单「${pl.name}」`)
    })
  }

  const chips = chipsOf(query)

  return (
    <div className="view__inner ai">
      <header className="pagehead ai__head">
        <div>
          <div className="pagehead__eyebrow">AI 搜索</div>
          <h1 className="pagehead__title">用一句话描述你想听的</h1>
          <p className="pagehead__desc">
            解析流派、情绪、场景、语言、年代、编制、节奏、参考曲目与探索倾向，再在真实曲库里检索并排序。
            不含模型密钥时使用本地词典与规则解析。
          </p>
        </div>
      </header>

      <div className="ai__bar">
        <label className="ai__input">
          <IconSparkle size={17} />
          <input
            ref={inputRef}
            value={input}
            placeholder="例如：深夜开车，孤独但不要太悲伤"
            aria-label="用自然语言描述想听的音乐"
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void (steps.length ? run(input, 'refine') : run(input, 'replace'))
            }}
          />
          {input ? (
            <button className="ai__clear" aria-label="清空输入" onClick={() => setInput('')}>
              <IconClose size={14} />
            </button>
          ) : null}
        </label>
        <button
          className="btn btn--primary"
          disabled={busy || !input.trim()}
          onClick={() => void (steps.length ? run(input, 'refine') : run(input, 'replace'))}
        >
          {busy ? '解析中…' : steps.length ? '继续调整' : '搜索'}
        </button>
      </div>

      <div className="ai__meta">
        <div className="ai__mode">
          <span className="ai__modetitle">解析方式</span>
          <button
            className={`chip${mode === 'local' ? ' chip--on' : ''}`}
            onClick={() => setMode('local')}
            aria-pressed={mode === 'local'}
          >
            本地规则
          </button>
          <button
            className={`chip${mode === 'cloud' ? ' chip--on' : ''}`}
            disabled={!cap?.available || user.settings.privateSession}
            onClick={() => setMode('cloud')}
            title={
              user.settings.privateSession
                ? '隐私模式下固定使用本地解析'
                : cap?.available
                  ? '把查询文本发送到服务端模型解析'
                  : '服务端未配置模型密钥'
            }
            aria-pressed={mode === 'cloud'}
          >
            云端模型{cap?.available ? `（${cap.model}）` : '（不可用）'}
          </button>
          <span className="ai__modehint">
            <IconShield size={13} /> 只发送你的这句话，不上传画像、播放历史或曲库
          </span>
        </div>
        {!steps.length ? (
          <div className="ai__examples">
            {EXAMPLES.map((e) => (
              <button key={e} className="searchchip" onClick={() => { setInput(e); void run(e, 'replace') }}>
                {e}
              </button>
            ))}
          </div>
        ) : null}
      </div>

      {parseNote ? <div className="ai__note">{parseNote}</div> : null}

      {steps.length ? (
        <div className="ai__conditions">
          <div className="ai__condlabel">
            已解析条件
            <span className="ai__condhint">
              {chips.length} 项 · 第 {steps.length} 轮
            </span>
            <span className="ai__condactions">
              <button className="linkbtn" onClick={undo} disabled={!steps.length}>
                撤销
              </button>
              <button className="linkbtn" onClick={reset}>
                重置
              </button>
            </span>
          </div>
          <div className="ai__chips">
            {chips.length ? (
              chips.map((c) => (
                <button
                  key={c.key}
                  className={`ai__chip${c.kind === 'strict' ? ' ai__chip--strict' : ''}`}
                  onClick={() => removeCondition(c.key)}
                  title="点击删除这个条件"
                >
                  {c.label}
                  <IconClose size={12} />
                </button>
              ))
            ) : (
              <span className="ai__condhint">没有可用条件，换一种描述试试。</span>
            )}
          </div>
          {steps[steps.length - 1].changes.length ? (
            <div className="ai__changes">本轮调整：{steps[steps.length - 1].changes.join('，')}</div>
          ) : null}
          {steps.length ? (
            <div className="ai__refinements">
              <span className="ai__condhint">继续调整</span>
              {REFINEMENTS.map((r) => (
                <button key={r} className="chip" onClick={() => void run(r, 'refine')}>
                  {r}
                </button>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}

      {outcome?.analysis.unresolved.length ? (
        <div className="ai__warn ai__warn--ref">
          <div className="ai__warntitle">参考项没有解析到真实曲目</div>
          {outcome.analysis.unresolved.map((u) => (
            <div key={u.text} className="ai__refmiss">
              <div>
                曲库里没有「{toSimplified(u.text)}」，因此不会生成「类似它」的结果。
              </div>
              {u.candidates && u.candidates.length ? (
                <div className="ai__refpick">
                  <span className="ai__condhint">换成：</span>
                  {u.candidates.slice(0, 3).map((c) =>
                    c.track ? (
                      <button
                        key={c.track.id}
                        className="chip"
                        onClick={() => {
                          setSteps((prev) => {
                            const last = prev[prev.length - 1]
                            const next: NLQuery = { ...last.query, refs: [{ text: c.track!.t }], raw: `${last.query.raw}` }
                            return [...prev, { query: next, text: `参考曲改为 ${c.track!.t}`, changes: ['重新指定参考曲'] }]
                          })
                        }}
                      >
                        {c.label}
                      </button>
                    ) : null
                  )}
                </div>
              ) : (
                <div className="ai__condhint">可以换一首更常见的参考曲，或改成描述风格与编制。</div>
              )}
            </div>
          ))}
        </div>
      ) : null}

      {outcome?.analysis.warnings.length ? (
        <div className="ai__warn">
          {outcome.analysis.warnings.map((w, i) => (
            <div key={w.code + i} className="ai__warnrow">
              <span>{w.text}</span>
              {w.relax ? (
                <button className="btn btn--ghost btn--sm" onClick={() => applyRelax(w.relax!)}>
                  放宽：{w.relax.label}
                </button>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}

      {outcome ? (
        outcome.items.length ? (
          <>
            <div className="ai__basis">
              <div className="ai__basisrow">
                <span>候选池 → 参与排序</span>
                <strong>
                  {outcome.analysis.poolSize} 首 → {outcome.analysis.scoredSize} 首
                </strong>
              </div>
              <div className="ai__basisrow">
                <span>排序依据</span>
                <strong>六特征加权（长期 / 声学 / 场景 / 近期 / 新鲜 / 探索）+ 显式条件调整</strong>
              </div>
              {outcome.analysis.refTrack ? (
                <div className="ai__basisrow">
                  <span>参考曲目</span>
                  <strong>
                    {toSimplified(outcome.analysis.refTrack.t)} · {toSimplified(outcome.analysis.refTrack.ar)}
                  </strong>
                </div>
              ) : null}
              {outcome.analysis.refArtist ? (
                <div className="ai__basisrow">
                  <span>参考艺人</span>
                  <strong>{toSimplified(outcome.analysis.refArtist)}</strong>
                </div>
              ) : null}
              {outcome.analysis.instrumentalConfirmable ? (
                <div className="ai__basisrow">
                  <span>可确认器乐</span>
                  <strong>{outcome.analysis.instrumentalConfirmable} 首（按流派与标签）</strong>
                </div>
              ) : null}
            </div>

            <div className="ai__resulthead">
              <div>
                <div className="ai__resulttitle">为你找到 {outcome.items.length} 首</div>
                <div className="ai__resulthint">全部来自本地曲库，均可 30 秒试听；歌手默认最多 2 首</div>
              </div>
              <div className="ai__resultactions">
                <button className="btn btn--primary btn--sm" onClick={() => playAll(outcome.items.map((i) => i.track), false, 'search')}>
                  <IconPlay size={13} /> 播放全部
                </button>
                <button className="btn btn--ghost btn--sm" onClick={savePlaylist}>
                  <IconPlus size={13} /> 存为歌单
                </button>
                <button className="btn btn--ghost btn--sm" onClick={() => { toggleLike(outcome.items[0].track); toast('已加入收藏') }}>
                  <IconHeart size={13} /> 收藏第一首
                </button>
              </div>
            </div>

            <TrackTable tracks={outcome.items.map((i) => i.track)} queue={outcome.items.map((i) => i.track)} src="search" />

            <div className="ai__reasons">
              {outcome.items.slice(0, 8).map((i) => (
                <div key={i.track.id} className="ai__reasonrow">
                  <button className="ai__reasonart" onClick={() => playTrack(i.track, outcome.items.map((x) => x.track), 'search')}>
                    <img src={artwork(i.track.art, 96)} alt="" loading="lazy" />
                  </button>
                  <div className="ai__reasontexts">
                    <div className="ai__reasontitle">{toSimplified(i.track.t)}</div>
                    <div className="ai__reasonmeta">
                      {toSimplified(i.track.ar)} · {genreLabel(i.track.cg || i.track.g)} · {i.track.y || '—'}
                    </div>
                  </div>
                  <div className="ai__reasonwhy">{i.reason ? toSimplified(i.reason) : '综合匹配'}</div>
                </div>
              ))}
            </div>
          </>
        ) : (
          <Empty
            icon={<IconSearch size={32} />}
            title="没有同时满足这些条件的曲目"
            desc={`当前条件在曲库 ${cat.tracks.length} 首候选里没有命中。可以删除无人声、年代等严格条件，或放宽探索程度；不会用不存在的歌曲补位。`}
            action={
              <div style={{ display: 'flex', gap: 8, justifyContent: 'center', flexWrap: 'wrap' }}>
                <button className="btn btn--ghost btn--sm" onClick={undo} disabled={!steps.length}>
                  <IconRefresh size={13} /> 撤销上一轮
                </button>
                <button className="btn btn--ghost btn--sm" onClick={reset}>
                  重置条件
                </button>
                <button className="btn btn--ghost btn--sm" onClick={() => navigate(href.search(input || ''))}>
                  改用普通搜索
                </button>
              </div>
            }
          />
        )
      ) : (
        <div className="ai__intro">
          <div className="ai__introcard">
            <IconSparkle size={20} />
            <div>
              <div className="ai__introtitle">能解析什么</div>
              <div className="ai__introdesc">
                场景（深夜 / 开车 / 写代码 / 运动）、情绪强度（孤独但不要太悲伤）、语言地区、年代、编制（吉他 / 钢琴 / 无人声）、
                节奏、参考曲目与艺人、探索倾向（尽量小众）、排除项（不要周杰伦）。
              </div>
            </div>
          </div>
          <div className="ai__introcard">
            <IconShield size={20} />
            <div>
              <div className="ai__introtitle">边界清楚</div>
              <div className="ai__introdesc">
                {cat.tracks.length} 首曲库都带 30 秒试听，但没有逐曲人声/乐器标注；这类条件会标注「按流派推断」并提示元数据不足，
                而不是假装确定。参考曲目必须能在曲库里解析到。
              </div>
            </div>
          </div>
          <div className="ai__introcard">
            <IconDisc size={20} />
            <div>
              <div className="ai__introtitle">结果可核对</div>
              <div className="ai__introdesc">
                每条结果都给出命中依据（参考曲相似度、流派、年代、能量、编制倾向），候选池数量与可确认器乐数量一并在上方展示。
              </div>
            </div>
          </div>
        </div>
      )}
      <div className="ai__foot">
        <button className="linkbtn" onClick={() => navigate(href.search(''))}>
          普通搜索（歌名 / 歌手 / 专辑）→
        </button>
      </div>
    </div>
  )
}
