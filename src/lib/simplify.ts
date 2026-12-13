/**
 * 展示层繁简转换
 * ---------------------------------------------------------------
 * 曲库、实时搜索与 Apple Music 导入的曲名 / 艺人 / 专辑 / 流派来自
 * iTunes 台港商店，原始数据是繁体。这里只在渲染时转成简体，
 * 不改动数据本身：歌词查询、Apple Music 写回歌单仍用原名，避免降低匹配率。
 *
 * 含假名的日文文本原样返回，避免把日文歌词里的汉字改写掉。
 */
import * as OpenCC from 'opencc-js/t2cn'

const t2s = OpenCC.Converter({ from: 't', to: 'cn' })

/** 需要转换才值得进缓存：含汉字（不含假名） */
const NEEDS = /[\u3400-\u9fff\uf900-\ufaff]/
const KANA = /[\u3040-\u30ff]/

const cache = new Map<string, string>()

export function toSimplified(text: string | undefined | null): string {
  const raw = text == null ? '' : String(text)
  if (!raw || !NEEDS.test(raw) || KANA.test(raw)) return raw
  let v = cache.get(raw)
  if (v === undefined) {
    v = t2s(raw)
    if (cache.size > 20000) cache.clear()
    cache.set(raw, v)
  }
  return v
}
