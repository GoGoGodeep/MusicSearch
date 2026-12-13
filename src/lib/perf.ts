/**
 * 性能观测
 * ---------------------------------------------------------------
 * 只记录真实发生的阶段耗时（performance.now），不做推测。
 * 浏览器控制台与自动化脚本都可以读取 window.__echoPerf.report()，
 * 因此改造前后的对比使用同一份定义。
 */
const marks = new Map<string, number>()

export function mark(name: string) {
  if (typeof performance === 'undefined') return
  if (!marks.has(name)) marks.set(name, performance.now())
}

/** 强制覆盖时间点（例如「曲库已就绪」可能在缓存与网络两条路径上重复触发） */
export function markAt(name: string) {
  if (typeof performance === 'undefined') return
  marks.set(name, performance.now())
}

export function measure(from: string, to: string): number | null {
  const a = marks.get(from)
  const b = marks.get(to)
  if (a == null || b == null) return null
  return Math.round(b - a)
}

export interface PerfReport {
  marks: { name: string; at: number }[]
  spans: { name: string; ms: number }[]
  /** 浏览器原生指标（若可用） */
  paint: { fcp?: number; load?: number }
}

export function perfReport(): PerfReport {
  const spans: { name: string; ms: number }[] = []
  const pair = (label: string, a: string, b: string) => {
    const ms = measure(a, b)
    if (ms != null) spans.push({ name: label, ms })
  }
  pair('首屏骨架', 'boot:start', 'shell:painted')
  pair('缓存曲库命中', 'boot:start', 'lib:cache')
  pair('网络曲库就绪', 'boot:start', 'lib:ready')
  pair('目录构建', 'lib:ready', 'catalog:ready')
  pair('首页可交互', 'boot:start', 'home:ready')

  const paintEntries = typeof performance !== 'undefined' ? performance.getEntriesByType('paint') : []
  const fcp = paintEntries.find((p) => p.name === 'first-contentful-paint')
  const nav = typeof performance !== 'undefined' ? (performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined) : undefined

  return {
    marks: [...marks.entries()].map(([name, at]) => ({ name, at: Math.round(at) })),
    spans,
    paint: { fcp: fcp ? Math.round(fcp.startTime) : undefined, load: nav?.loadEventEnd ? Math.round(nav.loadEventEnd) : undefined },
  }
}

declare global {
  interface Window {
    __echoPerf?: {
      marks: Map<string, number>
      report: () => PerfReport
      table: () => void
    }
  }
}

if (typeof window !== 'undefined') {
  window.__echoPerf = {
    marks,
    report: perfReport,
    table: () => {
      const r = perfReport()
      // eslint-disable-next-line no-console
      console.table(r.spans.map((s) => ({ 阶段: s.name, 毫秒: s.ms })))
      return r
    },
  }
}
