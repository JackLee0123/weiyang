import { useState, useMemo } from 'react'
import {
  Activity,
  Brain,
  Calendar,
  Clock,
  Flame,
  GraduationCap,
  RotateCcw,
  ShieldCheck,
  Target,
  TrendingUp,
} from '../components/icons'
import type { VocabularyAnalytics } from '../lib/types'

interface Props {
  data: VocabularyAnalytics
  onStartReview?: () => void
  onFilterStageWords?: (stage: number) => void
}

export function VocabularyAnalyticsView({ data, onStartReview, onFilterStageWords }: Props) {
  const [activeTrendRange, setActiveTrendRange] = useState<'14d' | '7d'>('14d')
  const [hoveredTrendIdx, setHoveredTrendIdx] = useState<number | null>(null)
  const [hoveredHeatmapDate, setHoveredHeatmapDate] = useState<string | null>(null)
  const [hoveredCurveNode, setHoveredCurveNode] = useState<number | null>(null)

  const stages = useMemo(() => data?.ebbinghaus_stages || [], [data?.ebbinghaus_stages])
  const heatmap = useMemo(() => data?.activity_heatmap || [], [data?.activity_heatmap])
  const upcoming = useMemo(() => data?.upcoming_reviews || [], [data?.upcoming_reviews])

  // 坚持天数成就称号与励志标语
  const streakAchievement = useMemo(() => {
    const s = data?.streak_days ?? 0
    if (s >= 30) {
      return {
        title: '🏆 词汇大师 · 坚持的奇迹',
        badge: '连续 30+ 天',
        desc: '卓越的毅力已化为长效记忆，词汇网络坚不可摧！',
        color: 'text-amber-600 dark:text-amber-400',
        bg: 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800/60',
      }
    }
    if (s >= 14) {
      return {
        title: '⚡ 势如破竹 · 两周毅力达人',
        badge: '连续 14+ 天',
        desc: '记忆突触已高度稳固，艾宾浩斯效应正在全面显现！',
        color: 'text-purple-600 dark:text-purple-400',
        bg: 'bg-purple-50 dark:bg-purple-950/40 border-purple-200 dark:border-purple-800/60',
      }
    }
    if (s >= 7) {
      return {
        title: '🔥 渐入佳境 · 一周打卡达人',
        badge: '连续 7+ 天',
        desc: '已经迈过最初的遗忘陡坡，记忆正在向长期储存迁移。',
        color: 'text-brand dark:text-teal-400',
        bg: 'bg-brand/10 dark:bg-teal-950/40 border-brand/20 dark:border-teal-800/60',
      }
    }
    if (s >= 3) {
      return {
        title: '🌱 初露锋芒 · 稳步前行',
        badge: '连续 3+ 天',
        desc: '保持这个节奏！科学表明前 7 天的规律复习最具突破意义。',
        color: 'text-emerald-600 dark:text-emerald-400',
        bg: 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800/60',
      }
    }
    return {
      title: '🚀 开启蜕变 · 迈出第一步',
      badge: '今日启程',
      desc: '日拱一卒，功不唐捐。艾宾浩斯智能算法将为你的每一次记忆护航。',
      color: 'text-blue-600 dark:text-blue-400',
      bg: 'bg-blue-50 dark:bg-blue-950/40 border-blue-200 dark:border-blue-800/60',
    }
  }, [data?.streak_days])

  // 趋势图展示数据
  const displayTrends = useMemo(() => {
    const rawTrends = data?.daily_trends || []
    if (activeTrendRange === '7d') {
      return rawTrends.slice(-7)
    }
    return rawTrends
  }, [data?.daily_trends, activeTrendRange])

  // 计算趋势图坐标与最大值
  const trendMax = useMemo(() => {
    let m = 5
    for (const d of displayTrends) {
      if ((d?.new_words ?? 0) > m) m = d.new_words
      if ((d?.reviewed_words ?? 0) > m) m = d.reviewed_words
    }
    return Math.ceil(m * 1.25)
  }, [displayTrends])

  const cumMax = useMemo(() => {
    let m = data?.total_words || 10
    for (const d of displayTrends) {
      if ((d?.cumulative_words ?? 0) > m) m = d.cumulative_words
    }
    return Math.max(m, 10)
  }, [displayTrends, data?.total_words])

  // 艾宾浩斯节点定义
  const ebbinghausCurveNodes = [
    { day: 0, label: '初次背诵', natural: 100, reviewed: 100, stage: 0, desc: '初始记忆建立，大脑突触刚形成连接' },
    { day: 1, label: '第1天 (24h)', natural: 33.7, reviewed: 100, stage: 1, desc: '第1次关键复习：截断66%最急剧的自然遗忘' },
    { day: 2, label: '第2天 (48h)', natural: 27.8, reviewed: 100, stage: 2, desc: '第2次复习：由短期浅层记忆向中期过渡' },
    { day: 4, label: '第4天', natural: 24.5, reviewed: 100, stage: 3, desc: '第3次复习：突触联结稳固，抗干扰能力大增' },
    { day: 7, label: '第7天 (1周)', natural: 23.0, reviewed: 100, stage: 4, desc: '第4次复习：一周稳固节点，记忆留存率达89%' },
    { day: 15, label: '第15天 (半月)', natural: 21.8, reviewed: 100, stage: 5, desc: '第5次复习：深度半永久长时记忆形成' },
    { day: 30, label: '第30天 (1月+)', natural: 21.1, reviewed: 99, stage: 6, desc: '长效终身记忆阶段：成为永久语料库' },
  ]

  return (
    <div className="space-y-6">
      {/* 1. 励志与连续打卡成就横幅 */}
      <div className={`relative overflow-hidden rounded-2xl border p-4 sm:p-5 shadow-2xs transition-all ${streakAchievement.bg}`}>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2">
              <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${streakAchievement.color}`}>
                <Flame size={14} className="fill-current animate-pulse" />
                {streakAchievement.badge}
              </span>
              <h2 className="text-base sm:text-lg font-bold text-ink dark:text-slate-100">{streakAchievement.title}</h2>
            </div>
            <p className="text-xs text-ink-muted dark:text-slate-300 max-w-xl leading-relaxed">
              {streakAchievement.desc}
            </p>
          </div>

          {/* 右侧：立即开启今日智能复习 CTA */}
          {data.due_today_words > 0 && onStartReview && (
            <div className="shrink-0 w-full sm:w-auto">
              <button
                type="button"
                onClick={onStartReview}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl bg-brand px-4 py-2.5 text-xs font-semibold text-white shadow-md transition-all hover:bg-brand-deep hover:shadow-lg active:scale-95 dark:bg-teal-600 dark:hover:bg-teal-500"
              >
                <GraduationCap size={16} />
                <span>立即复习今日到期 ({data.due_today_words} 词)</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* 2. 核心量化看板指标（坚持天数、背词量、艾宾浩斯负荷、记忆稳固度） */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {/* 指标1：坚持打卡天数 */}
        <div className="rounded-xl border border-line bg-surface p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between text-xs text-ink-muted dark:text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <Flame size={14} className="text-amber-500" />
              坚持打卡
            </span>
            <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 dark:bg-amber-950/60 dark:text-amber-300">
              连续 {data.streak_days} 天
            </span>
          </div>
          <div className="mt-2.5 flex items-baseline gap-1.5">
            <span className="text-3xl font-extrabold tracking-tight text-ink dark:text-slate-100 font-mono">
              {data.streak_days}
            </span>
            <span className="text-xs font-medium text-ink-muted dark:text-slate-400">天</span>
          </div>
          <p className="mt-1 text-[11px] text-ink-muted dark:text-slate-500">
            累计学习打卡 <strong className="text-ink dark:text-slate-300 font-mono">{data.total_active_days}</strong> 天
          </p>
        </div>

        {/* 指标2：累计收录词汇量 */}
        <div className="rounded-xl border border-line bg-surface p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between text-xs text-ink-muted dark:text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <Brain size={14} className="text-brand dark:text-teal-400" />
              词库总量
            </span>
            <span className="rounded bg-teal-50 px-1.5 py-0.5 text-[10px] font-medium text-teal-700 dark:bg-teal-950/60 dark:text-teal-300">
              今日活跃 {data.today_learned_count}
            </span>
          </div>
          <div className="mt-2.5 flex items-baseline gap-1.5">
            <span className="text-3xl font-extrabold tracking-tight text-brand dark:text-teal-400 font-mono">
              {data.total_words}
            </span>
            <span className="text-xs font-medium text-ink-muted dark:text-slate-400">词</span>
          </div>
          <p className="mt-1 text-[11px] text-ink-muted dark:text-slate-500">
            永久掌握 <strong className="text-semantic-ok font-mono">{data.mastered_words}</strong> 词 · 记忆中{' '}
            <strong className="text-ink dark:text-slate-300 font-mono">{data.learning_words}</strong>
          </p>
        </div>

        {/* 指标3：艾宾浩斯复习任务 */}
        <div className="rounded-xl border border-line bg-surface p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between text-xs text-ink-muted dark:text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <RotateCcw size={14} className="text-amber-500" />
              今日到期
            </span>
            {data.due_today_words > 0 ? (
              <span className="inline-flex items-center gap-1 rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700 dark:bg-amber-950/60 dark:text-amber-300">
                <span className="h-1.5 w-1.5 rounded-full bg-amber-500 animate-pulse" />
                需复习
              </span>
            ) : (
              <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                已达标
              </span>
            )}
          </div>
          <div className="mt-2.5 flex items-baseline gap-1.5">
            <span
              className={`text-3xl font-extrabold tracking-tight font-mono ${
                data.due_today_words > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-semantic-ok'
              }`}
            >
              {data.due_today_words}
            </span>
            <span className="text-xs font-medium text-ink-muted dark:text-slate-400">词</span>
          </div>
          <p className="mt-1 text-[11px] text-ink-muted dark:text-slate-500">
            {data.due_today_words > 0 ? '到达遗忘临界，建议立即复习' : '今日复习任务已全部清零'}
          </p>
        </div>

        {/* 指标4：记忆稳固度健康分 */}
        <div className="rounded-xl border border-line bg-surface p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between text-xs text-ink-muted dark:text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck size={14} className="text-emerald-500" />
              记忆稳固度
            </span>
            <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
              留存 {data.retention_rate_avg}%
            </span>
          </div>
          <div className="mt-2.5 flex items-baseline gap-1.5">
            <span className="text-3xl font-extrabold tracking-tight text-emerald-600 dark:text-emerald-400 font-mono">
              {data.memory_health_score}
            </span>
            <span className="text-xs font-medium text-ink-muted dark:text-slate-400">/ 100</span>
          </div>
          <p className="mt-1 text-[11px] text-ink-muted dark:text-slate-500">
            基于艾宾浩斯抗遗忘权重计算
          </p>
        </div>
      </div>

      {/* 3. 艾宾浩斯记忆遗忘曲线 vs 智能周期加固曲线对比图 */}
      <div className="rounded-2xl border border-line bg-surface p-4 sm:p-5 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between border-b border-line/60 pb-3.5 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <div className="rounded-lg bg-brand/10 p-1.5 text-brand dark:bg-teal-950/60 dark:text-teal-300">
              <TrendingUp size={16} />
            </div>
            <div>
              <h3 className="text-sm font-bold text-ink dark:text-slate-100">
                艾宾浩斯智能记忆曲线（遗忘 vs 周期加固对比）
              </h3>
              <p className="text-[11px] text-ink-muted dark:text-slate-400">
                经过系统 6 轮黄金周期节点智能复习，将生词从极速遗忘拉入永久牢固长时记忆
              </p>
            </div>
          </div>

          {/* 图例 */}
          <div className="flex items-center gap-4 text-xs">
            <div className="flex items-center gap-1.5">
              <span className="h-0.5 w-4 bg-emerald-500" />
              <span className="text-ink-soft dark:text-slate-300 text-[11px]">周期复习加固线（持续近100%）</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="h-0.5 w-4 border-b-2 border-dashed border-rose-400" />
              <span className="text-ink-muted dark:text-slate-400 text-[11px]">无复习自然遗忘线（跌至21%）</span>
            </div>
          </div>
        </div>

        {/* 交互式 SVG 双曲线图 */}
        <div className="relative mt-4 pt-2">
          <div className="flex sm:hidden items-center justify-end text-[10px] text-ink-muted gap-1 pb-1.5">
            <span className="inline-flex items-center gap-1 rounded bg-surface-muted px-2 py-0.5 text-ink-soft dark:bg-slate-800">
              👈 左右滑动查看完整周期曲线 👉
            </span>
          </div>
          <div className="w-full overflow-x-auto no-scrollbar scroll-smooth">
            <svg viewBox="0 0 720 220" className="w-full min-w-[620px] h-52 overflow-visible">
              <defs>
                {/* 强化曲线渐变背景 */}
                <linearGradient id="reviewedAreaGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#10b981" stopOpacity="0.25" />
                  <stop offset="100%" stopColor="#10b981" stopOpacity="0.01" />
                </linearGradient>
                {/* 自然遗忘渐变背景 */}
                <linearGradient id="naturalAreaGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#f43f5e" stopOpacity="0.12" />
                  <stop offset="100%" stopColor="#f43f5e" stopOpacity="0.00" />
                </linearGradient>
              </defs>

              {/* 背景参考线与百分比刻度 */}
              {[100, 75, 50, 25].map((pct) => {
                const y = 180 - (pct / 100) * 150
                return (
                  <g key={pct}>
                    <line x1="45" y1={y} x2="700" y2={y} stroke="currentColor" className="text-line/60 dark:text-slate-800/80" strokeDasharray="3 3" />
                    <text x="35" y={y + 3} textAnchor="end" className="text-[10px] fill-slate-400 font-mono">
                      {pct}%
                    </text>
                  </g>
                )
              })}

              {/* X 轴刻度线 */}
              <line x1="45" y1="180" x2="700" y2="180" stroke="currentColor" className="text-line dark:text-slate-700" strokeWidth="1" />

              {/* 自然遗忘区域与折线 */}
              <path
                d="M 50 30 Q 80 120, 140 135 T 240 145 T 380 150 T 520 152 T 680 154 L 680 180 L 50 180 Z"
                fill="url(#naturalAreaGrad)"
              />
              <path
                d="M 50 30 Q 80 120, 140 135 T 240 145 T 380 150 T 520 152 T 680 154"
                fill="none"
                stroke="#f43f5e"
                strokeWidth="2"
                strokeDasharray="4 3"
                className="opacity-80"
              />

              {/* 周期复习加固强化曲线（在复习节点弹回100%，曲线越来越平稳） */}
              <path
                d="M 50 30 
                   Q 90 90, 140 130 
                   L 140 30 
                   Q 185 80, 240 100 
                   L 240 30 
                   Q 310 65, 380 75 
                   L 380 30 
                   Q 450 55, 520 62 
                   L 520 30 
                   Q 600 42, 680 46 
                   L 680 180 L 50 180 Z"
                fill="url(#reviewedAreaGrad)"
              />
              <path
                d="M 50 30 
                   Q 90 90, 140 130 
                   L 140 30 
                   Q 185 80, 240 100 
                   L 240 30 
                   Q 310 65, 380 75 
                   L 380 30 
                   Q 450 55, 520 62 
                   L 520 30 
                   Q 600 42, 680 46"
                fill="none"
                stroke="#10b981"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />

              {/* 7 个复习节点标记圈与 X 轴文本 */}
              {[
                { x: 50, day: '0', label: '初次学', count: stages[0]?.count ?? 0, stage: 0 },
                { x: 140, day: '1天', label: '第1次复习', count: stages[1]?.count ?? 0, stage: 1 },
                { x: 240, day: '2天', label: '第2次复习', count: stages[2]?.count ?? 0, stage: 2 },
                { x: 380, day: '4天', label: '第3次复习', count: stages[3]?.count ?? 0, stage: 3 },
                { x: 520, day: '7天', label: '第4次复习', count: stages[4]?.count ?? 0, stage: 4 },
                { x: 600, day: '15天', label: '第5次复习', count: stages[5]?.count ?? 0, stage: 5 },
                { x: 680, day: '30天+', label: '永久记忆', count: stages[6]?.count ?? 0, stage: 6 },
              ].map((node, idx) => {
                const isHovered = hoveredCurveNode === idx
                return (
                  <g
                    key={idx}
                    className="cursor-pointer transition-transform"
                    onMouseEnter={() => setHoveredCurveNode(idx)}
                    onMouseLeave={() => setHoveredCurveNode(null)}
                    onClick={() => onFilterStageWords && onFilterStageWords(node.stage)}
                  >
                    {/* X 轴标签 */}
                    <text x={node.x} y="200" textAnchor="middle" className="text-[11px] font-medium fill-slate-700 dark:fill-slate-300">
                      {node.day}
                    </text>
                    <text x={node.x} y="214" textAnchor="middle" className="text-[9px] fill-slate-400">
                      {node.label}
                    </text>

                    {/* 节点气泡：显示该节点包含的单词数 */}
                    <circle
                      cx={node.x}
                      cy="30"
                      r={isHovered ? 7 : 5}
                      fill="#10b981"
                      stroke="#ffffff"
                      strokeWidth="2"
                      className="transition-all"
                    />
                    {node.count > 0 && (
                      <g>
                        <rect
                          x={node.x - 16}
                          y="10"
                          width="32"
                          height="15"
                          rx="4"
                          fill="#0f766e"
                          className="opacity-95"
                        />
                        <text
                          x={node.x}
                          y="21"
                          textAnchor="middle"
                          className="text-[9px] font-bold fill-white font-mono"
                        >
                          {node.count}词
                        </text>
                      </g>
                    )}
                  </g>
                )
              })}
            </svg>
          </div>

          {/* 节点悬浮卡片 */}
          {hoveredCurveNode !== null && ebbinghausCurveNodes[hoveredCurveNode] && (
            <div className="mt-2 rounded-xl border border-brand/30 bg-brand-soft/80 p-3 text-xs text-ink transition-all dark:border-teal-800 dark:bg-teal-950/70 dark:text-slate-200">
              <div className="flex items-center justify-between">
                <span className="font-bold text-brand dark:text-teal-300">
                  {ebbinghausCurveNodes[hoveredCurveNode].label} · 艾宾浩斯记忆机制
                </span>
                <span className="font-mono text-[11px] text-ink-muted">
                  当前处于该阶段词汇：<strong>{stages[hoveredCurveNode]?.count ?? 0}</strong> 词
                </span>
              </div>
              <p className="mt-1 text-ink-soft dark:text-slate-300">
                {ebbinghausCurveNodes[hoveredCurveNode].desc}
              </p>
            </div>
          )}
        </div>
      </div>

      {/* 4. 背单词量趋势图 & 坚持打卡足迹网格（双列并排） */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* 左侧：每日背单词与复习量趋势柱状图 */}
        <div className="rounded-2xl border border-line bg-surface p-4 sm:p-5 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between border-b border-line/60 pb-3 dark:border-slate-800">
            <div className="flex items-center gap-2">
              <div className="rounded-lg bg-teal-50 p-1.5 text-teal-600 dark:bg-teal-950/60 dark:text-teal-300">
                <Activity size={15} />
              </div>
              <div>
                <h3 className="text-sm font-bold text-ink dark:text-slate-100">每日背词量与复习趋势</h3>
                <p className="text-[11px] text-ink-muted dark:text-slate-400">
                  每日新学与周期复习量堆叠对比
                </p>
              </div>
            </div>

            {/* 7天 / 14天范围切换 */}
            <div className="flex items-center rounded-lg border border-line bg-paper p-0.5 text-[11px] font-medium dark:border-slate-800 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setActiveTrendRange('7d')}
                className={`rounded px-2 py-0.5 transition-colors ${
                  activeTrendRange === '7d'
                    ? 'bg-surface text-ink shadow-2xs dark:bg-slate-700 dark:text-slate-100'
                    : 'text-ink-muted hover:text-ink dark:text-slate-400'
                }`}
              >
                近7天
              </button>
              <button
                type="button"
                onClick={() => setActiveTrendRange('14d')}
                className={`rounded px-2 py-0.5 transition-colors ${
                  activeTrendRange === '14d'
                    ? 'bg-surface text-ink shadow-2xs dark:bg-slate-700 dark:text-slate-100'
                    : 'text-ink-muted hover:text-ink dark:text-slate-400'
                }`}
              >
                近14天
              </button>
            </div>
          </div>

          {/* 柱状与累计趋势图 */}
          <div className="mt-4">
            <div className="flex items-center justify-between text-[11px] text-ink-muted pb-1">
              <div className="flex items-center gap-3">
                <span className="flex items-center gap-1">
                  <span className="h-2.5 w-2.5 rounded-xs bg-teal-500" />
                  新学生词
                </span>
                <span className="flex items-center gap-1">
                  <span className="h-2.5 w-2.5 rounded-xs bg-amber-500" />
                  周期复习
                </span>
                <span className="flex items-center gap-1">
                  <span className="h-0.5 w-3 bg-brand" />
                  累计词汇
                </span>
              </div>
              <span className="font-mono">单位：词</span>
            </div>

            <div className="relative mt-2 h-44 w-full">
              {/* SVG 柱状与折线渲染 */}
              <svg viewBox="0 0 480 160" className="h-full w-full overflow-visible">
                {/* 水平网格线 */}
                {[0, 0.5, 1].map((ratio) => {
                  const y = 140 - ratio * 120
                  return (
                    <line
                      key={ratio}
                      x1="0"
                      y1={y}
                      x2="480"
                      y2={y}
                      stroke="currentColor"
                      className="text-line/60 dark:text-slate-800"
                      strokeDasharray="2 2"
                    />
                  )
                })}

                {/* 每日柱形 */}
                {displayTrends.map((d, idx) => {
                  const colWidth = 480 / displayTrends.length
                  const barWidth = Math.max(12, colWidth * 0.45)
                  const x = idx * colWidth + (colWidth - barWidth) / 2

                  const newH = (d.new_words / trendMax) * 110
                  const revH = (d.reviewed_words / trendMax) * 110
                  const totalH = Math.min(120, newH + revH)

                  const isHovered = hoveredTrendIdx === idx

                  return (
                    <g
                      key={d.date}
                      className="cursor-pointer transition-opacity"
                      onMouseEnter={() => setHoveredTrendIdx(idx)}
                      onMouseLeave={() => setHoveredTrendIdx(null)}
                    >
                      {/* 背景轻微高亮条 */}
                      {isHovered && (
                        <rect
                          x={idx * colWidth}
                          y="10"
                          width={colWidth}
                          height="135"
                          fill="currentColor"
                          className="text-brand/5 dark:text-teal-400/10"
                          rx="4"
                        />
                      )}

                      {/* 复习柱 */}
                      {revH > 0 && (
                        <rect
                          x={x}
                          y={140 - totalH}
                          width={barWidth}
                          height={revH}
                          rx="2"
                          fill="#f59e0b"
                          className="transition-all"
                        />
                      )}

                      {/* 新词柱 */}
                      {newH > 0 && (
                        <rect
                          x={x}
                          y={140 - newH}
                          width={barWidth}
                          height={newH}
                          rx="2"
                          fill="#0d9488"
                          className="transition-all"
                        />
                      )}

                      {/* 空状态占位小底点 */}
                      {totalH === 0 && (
                        <rect
                          x={x}
                          y="138"
                          width={barWidth}
                          height="2"
                          rx="1"
                          fill="currentColor"
                          className="text-slate-300 dark:text-slate-700"
                        />
                      )}

                      {/* X 轴日期文本 */}
                      <text
                        x={idx * colWidth + colWidth / 2}
                        y="155"
                        textAnchor="middle"
                        className={`text-[9px] font-mono ${
                          isHovered
                            ? 'font-bold fill-brand dark:fill-teal-300'
                            : 'fill-slate-400 dark:fill-slate-500'
                        }`}
                      >
                        {d.day_label}
                      </text>
                    </g>
                  )
                })}

                {/* 累计词汇量平滑折线 */}
                {displayTrends.length > 1 && (
                  <path
                    d={displayTrends
                      .map((d, idx) => {
                        const colWidth = 480 / displayTrends.length
                        const x = idx * colWidth + colWidth / 2
                        const y = 140 - (d.cumulative_words / cumMax) * 115
                        return `${idx === 0 ? 'M' : 'L'} ${x} ${y}`
                      })
                      .join(' ')}
                    fill="none"
                    stroke="#14b8a6"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="opacity-75"
                  />
                )}
              </svg>
            </div>

            {/* 趋势图 Hover 信息卡 */}
            {hoveredTrendIdx !== null && displayTrends[hoveredTrendIdx] && (
              <div className="mt-2 flex items-center justify-between rounded-lg bg-paper px-3 py-1.5 text-xs text-ink dark:bg-slate-800 dark:text-slate-200">
                <span className="font-semibold text-brand dark:text-teal-300">
                  {displayTrends[hoveredTrendIdx].date}
                </span>
                <div className="flex items-center gap-3 font-mono text-[11px]">
                  <span>新学: +{displayTrends[hoveredTrendIdx].new_words}</span>
                  <span>复习: {displayTrends[hoveredTrendIdx].reviewed_words}</span>
                  <span className="font-bold">累计: {displayTrends[hoveredTrendIdx].cumulative_words} 词</span>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* 右侧：60天坚持打卡足迹墙 (Activity Heatmap) */}
        <div className="rounded-2xl border border-line bg-surface p-4 sm:p-5 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between border-b border-line/60 pb-3 dark:border-slate-800">
            <div className="flex items-center gap-2">
              <div className="rounded-lg bg-amber-50 p-1.5 text-amber-600 dark:bg-amber-950/60 dark:text-amber-300">
                <Calendar size={15} />
              </div>
              <div>
                <h3 className="text-sm font-bold text-ink dark:text-slate-100">60天坚持打卡足迹墙</h3>
                <p className="text-[11px] text-ink-muted dark:text-slate-400">
                  点滴积累，每一格都是抗遗忘的坚实证明
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 text-[11px] text-ink-muted">
              <span>少</span>
              <span className="h-2.5 w-2.5 rounded-xs bg-slate-100 dark:bg-slate-800" />
              <span className="h-2.5 w-2.5 rounded-xs bg-teal-200 dark:bg-teal-950" />
              <span className="h-2.5 w-2.5 rounded-xs bg-teal-400 dark:bg-teal-700" />
              <span className="h-2.5 w-2.5 rounded-xs bg-teal-600 dark:bg-teal-500" />
              <span className="h-2.5 w-2.5 rounded-xs bg-teal-800 dark:bg-teal-300" />
              <span>多</span>
            </div>
          </div>

          {/* 打卡网格 */}
          <div className="mt-4">
            <div className="grid grid-flow-col grid-rows-7 gap-1.5 overflow-x-auto no-scrollbar py-1">
              {heatmap.map((cell) => {
                const colors = [
                  'bg-slate-100 hover:ring-slate-300 dark:bg-slate-800/80 dark:hover:ring-slate-600',
                  'bg-teal-200 hover:ring-teal-400 dark:bg-teal-900/60 dark:hover:ring-teal-500',
                  'bg-teal-400 hover:ring-teal-500 dark:bg-teal-700 dark:hover:ring-teal-400',
                  'bg-teal-600 hover:ring-teal-700 dark:bg-teal-500 dark:hover:ring-teal-300',
                  'bg-teal-800 hover:ring-teal-900 dark:bg-teal-300 dark:hover:ring-teal-100',
                ]
                return (
                  <button
                    key={cell.date}
                    type="button"
                    onMouseEnter={() => setHoveredHeatmapDate(cell.date)}
                    onMouseLeave={() => setHoveredHeatmapDate(null)}
                    title={`${cell.date}: 学习/复习 ${cell.count} 个单词`}
                    className={`h-3 w-3 rounded-xs transition-all hover:scale-125 hover:ring-2 focus:outline-none ${
                      colors[cell.level] || colors[0]
                    }`}
                  />
                )
              })}
            </div>

            {/* 打卡信息浮层 */}
            <div className="mt-3 flex items-center justify-between rounded-lg bg-paper px-3 py-1.5 text-xs text-ink dark:bg-slate-800 dark:text-slate-200">
              {hoveredHeatmapDate ? (
                <>
                  <span className="font-semibold text-brand dark:text-teal-300">{hoveredHeatmapDate}</span>
                  <span className="font-mono text-[11px]">
                    活跃量：{heatmap.find((c) => c.date === hoveredHeatmapDate)?.count || 0} 个单词
                  </span>
                </>
              ) : (
                <>
                  <span className="text-[11px] text-ink-muted">连续打卡动力</span>
                  <span className="text-[11px] text-ink font-medium">
                    🔥 已连续坚持 <strong className="font-bold text-amber-600 font-mono">{data?.streak_days ?? 1}</strong> 天！请继续保持！
                  </span>
                </>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* 5. 艾宾浩斯 7 阶段记忆分布阶梯 (7-Stage Funnel) */}
      <div className="rounded-2xl border border-line bg-surface p-4 sm:p-5 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between border-b border-line/60 pb-3 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <div className="rounded-lg bg-indigo-50 p-1.5 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-300">
              <Target size={15} />
            </div>
            <div>
              <h3 className="text-sm font-bold text-ink dark:text-slate-100">
                艾宾浩斯 7 阶段词库留存分布（阶梯漏斗）
              </h3>
              <p className="text-[11px] text-ink-muted dark:text-slate-400">
                词汇在记忆周期的分布情况，随着周期复习步步进阶至永久长时记忆
              </p>
            </div>
          </div>

          <span className="rounded-full bg-brand/10 px-2.5 py-0.5 text-xs font-semibold text-brand dark:bg-teal-950 dark:text-teal-300">
            词库平均稳固度：{data.retention_rate_avg}%
          </span>
        </div>

        {/* 阶段阶梯列表 */}
        <div className="mt-4 space-y-3">
          {stages.map((st) => {
            const isMastered = st.stage === 6
            const isFresh = st.stage === 0
            return (
              <div
                key={st.stage}
                onClick={() => onFilterStageWords && onFilterStageWords(st.stage)}
                className="group relative flex flex-col gap-2 rounded-xl border border-line/70 bg-paper/50 p-3 transition-all hover:border-brand/40 hover:bg-surface hover:shadow-sm cursor-pointer dark:border-slate-800 dark:bg-slate-800/40 dark:hover:bg-slate-800"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    {/* 阶段微标 */}
                    <span
                      className={`inline-flex h-6 w-6 items-center justify-center rounded-lg text-xs font-bold font-mono ${
                        isMastered
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                          : isFresh
                          ? 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300'
                          : 'bg-brand/15 text-brand dark:bg-teal-950 dark:text-teal-300'
                      }`}
                    >
                      L{st.stage}
                    </span>

                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-ink dark:text-slate-100">{st.name}</span>
                        <span className="text-[11px] text-ink-muted dark:text-slate-400">
                          ({st.interval_desc})
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-3">
                    <span className="text-[11px] font-mono text-ink-muted">
                      保持率预估：<strong className="text-emerald-600 dark:text-emerald-400 font-bold">{st.retention_estimate}%</strong>
                    </span>
                    <span className="rounded-md bg-surface px-2 py-0.5 text-xs font-bold font-mono text-ink border border-line/60 dark:bg-slate-900 dark:text-slate-200 dark:border-slate-700">
                      {st.count} 词 ({st.percentage}%)
                    </span>
                  </div>
                </div>

                {/* 阶段进度条 */}
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-700">
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${
                      isMastered ? 'bg-emerald-500' : isFresh ? 'bg-rose-400' : 'bg-brand dark:bg-teal-400'
                    }`}
                    style={{ width: `${Math.max(2, st.percentage)}%` }}
                  />
                </div>

                {/* 阶段包含的代表单词徽章药丸 */}
                {st.sample_words && st.sample_words.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <span className="text-[10px] text-ink-muted dark:text-slate-400">代表生词：</span>
                    {st.sample_words.map((w, wIdx) => (
                      <span
                        key={wIdx}
                        className="rounded bg-surface px-1.5 py-0.2 text-[10px] font-medium font-mono text-ink-soft border border-line/60 dark:bg-slate-900 dark:text-slate-300 dark:border-slate-700"
                      >
                        {w}
                      </span>
                    ))}
                    {st.count > st.sample_words.length && (
                      <span className="text-[10px] text-ink-muted">+{st.count - st.sample_words.length} 词...</span>
                    )}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </div>

      {/* 6. 未来 7 天艾宾浩斯复习预测 (Upcoming Reviews Forecast) */}
      <div className="rounded-2xl border border-line bg-surface p-4 sm:p-5 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between border-b border-line/60 pb-3 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <div className="rounded-lg bg-purple-50 p-1.5 text-purple-600 dark:bg-purple-950/60 dark:text-purple-300">
              <Clock size={15} />
            </div>
            <div>
              <h3 className="text-sm font-bold text-ink dark:text-slate-100">未来 7 天智能复习节奏预测</h3>
              <p className="text-[11px] text-ink-muted dark:text-slate-400">
                艾宾浩斯引擎推算的未来每日复习负荷，平稳复习不扎堆
              </p>
            </div>
          </div>
        </div>

        {/* 7 天卡片栅格（手机端2列对称排布最后一张通栏居中，平板4列，桌面7列平铺） */}
        <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7 [&>*:last-child]:col-span-2 sm:[&>*:last-child]:col-span-1">
          {upcoming.map((r) => {
            const hasDue = (r?.count ?? 0) > 0
            const dayText = (r?.day_name || '').split(' ')[0] || r?.date || ''
            const dateText = (r?.date || '').slice(5)
            return (
              <div
                key={r.date}
                className={`relative flex flex-col items-center justify-center rounded-xl border p-3 text-center transition-all ${
                  r.is_today
                    ? 'border-brand bg-brand-soft/70 shadow-2xs dark:border-teal-700 dark:bg-teal-950/50'
                    : 'border-line/70 bg-paper/40 hover:bg-surface dark:border-slate-800 dark:bg-slate-800/40'
                }`}
              >
                {r.is_today && (
                  <span className="absolute -top-2 rounded-full bg-brand px-2 py-0.2 text-[9px] font-bold text-white uppercase dark:bg-teal-600">
                    TODAY
                  </span>
                )}
                <span className="text-[11px] font-medium text-ink-muted dark:text-slate-400">
                  {dayText}
                </span>
                <span className="text-[10px] text-ink-faint dark:text-slate-500 font-mono">
                  {dateText}
                </span>

                <div className="my-1.5">
                  <span
                    className={`text-xl font-extrabold font-mono ${
                      r.is_today && hasDue
                        ? 'text-brand dark:text-teal-300'
                        : hasDue
                        ? 'text-ink dark:text-slate-100'
                        : 'text-ink-muted/60 dark:text-slate-600'
                    }`}
                  >
                    {r.count}
                  </span>
                  <span className="text-[10px] ml-0.5 text-ink-muted">词</span>
                </div>

                <span
                  className={`rounded px-1.5 py-0.2 text-[9px] font-medium ${
                    hasDue
                      ? 'bg-amber-50 text-amber-700 dark:bg-amber-950 dark:text-amber-300'
                      : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                  }`}
                >
                  {hasDue ? '待复习' : '轻松无忧'}
                </span>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
