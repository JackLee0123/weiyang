import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CalendarDays,
  Check,
  CheckCircle2,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  FileText,
  Flame,
  GraduationCap,
  Languages,
  Loader2,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Send,
  Sparkles,
  Square,
  Target,
  Trash2,
  TrendingUp,
  Upload,
  Users,
  Volume2,
  X,
} from '../components/icons'
import { api } from '../lib/api'
import { getStoredUser } from '../lib/auth'
import { todayISO, toISO } from '../lib/date'
import { lemmatizeWord } from '../lib/lemmatizer'
import type {
  AdminUser,
  VocabularyAnalytics,
  VocabularyDistributePayload,
  VocabularyDistributeResult,
  VocabularyStats,
  VocabularyWord,
  VocabularyWordPayload,
  WordDocParsedItem,
  WordFormItem,
} from '../lib/types'
import { VocabularyAnalyticsView } from './VocabularyAnalyticsView'

// ── 纯正高保真真人发音助手（有道词典 API + Web Speech 双通道） ───────
function playAudio(word: string, onStateChange?: (playing: boolean) => void) {
  const clean = word.trim()
  if (!clean) return

  onStateChange?.(true)

  let handled = false
  const finish = () => {
    if (!handled) {
      handled = true
      onStateChange?.(false)
    }
  }

  // 首选：有道词典官方高保真真人发音 API (type=2: 美音, type=1: 英音)
  try {
    const url = `https://dict.youdao.com/dictvoice?audio=${encodeURIComponent(clean)}&type=2`
    const audio = new Audio(url)

    audio.onended = finish
    audio.onerror = () => {
      fallbackSpeechSynthesis(clean, finish)
    }

    const promise = audio.play()
    if (promise !== undefined) {
      promise.catch(() => {
        fallbackSpeechSynthesis(clean, finish)
      })
    }
  } catch {
    fallbackSpeechSynthesis(clean, finish)
  }
}

function fallbackSpeechSynthesis(text: string, onEnd?: () => void) {
  if (typeof window === 'undefined' || !window.speechSynthesis) {
    onEnd?.()
    return
  }
  try {
    window.speechSynthesis.cancel()
    const utterance = new SpeechSynthesisUtterance(text)
    utterance.lang = 'en-US'
    utterance.rate = 0.9
    utterance.onend = () => onEnd?.()
    utterance.onerror = () => onEnd?.()
    window.speechSynthesis.speak(utterance)
  } catch {
    onEnd?.()
  }
}

// ── 单词创建日期解析（转换至用户本地时区，避免深夜时差导致归入昨日） ──
export function formatWordDateKey(isoStr?: string | null): string {
  if (!isoStr) return todayISO()
  try {
    const raw = isoStr.endsWith('Z') || isoStr.includes('+') ? isoStr : isoStr + 'Z'
    const d = new Date(raw)
    if (!isNaN(d.getTime())) {
      return toISO(d)
    }
  } catch {
    // fallback
  }
  return isoStr.slice(0, 10)
}

// ── 日期分组标题格式化 ────────────────────────────────────────────────
function formatDateGroupTitle(isoDateStr: string): string {
  const today = todayISO()
  const d = new Date()
  d.setDate(d.getDate() - 1)
  const yesterday = toISO(d)

  if (isoDateStr === today) {
    return `今天 · ${isoDateStr}`
  } else if (isoDateStr === yesterday) {
    return `昨天 · ${isoDateStr}`
  } else {
    const parts = isoDateStr.split('-')
    if (parts.length === 3) {
      return `${parts[0]}年${parseInt(parts[1], 10)}月${parseInt(parts[2], 10)}日`
    }
    return isoDateStr
  }
}

// ── 单词是否处于艾宾浩斯复习节点判定（统一时区与缺失Z容错） ────────────
export function isWordDueToday(w: VocabularyWord, nowMs = Date.now()): boolean {
  if (w.mastered) return false
  if (!w.next_review_at) return true
  const raw = w.next_review_at.endsWith('Z') || w.next_review_at.includes('+') ? w.next_review_at : w.next_review_at + 'Z'
  const time = new Date(raw).getTime()
  if (isNaN(time)) return true
  return time <= nowMs
}

export const STAGE_NAMES: Record<number, string> = {
  0: '阶段 0 · 初记新学',
  1: '阶段 1 · 24h首轮稳固',
  2: '阶段 2 · 48h深化巩固',
  3: '阶段 3 · 4天周期稳固',
  4: '阶段 4 · 7天中期长效',
  5: '阶段 5 · 15天深度强化',
  6: '阶段 6 · 30天+ 永久牢固',
}

// ── 英译汉备用中文干扰选项库（词库单词较少时兜底保证始终有4个不重复选项） ─
const FALLBACK_ZH_DISTRACTORS = [
  'n. 机会，机遇',
  'adj. 重要的，显著的',
  'v. 维持，保持',
  'n. 挑战，艰巨任务',
  'adj. 明显的，显然的',
  'v. 建立，创立',
  'n. 结构，构造',
  'adj. 传统的，惯例的',
  'v. 包含，涉及',
  'n. 概念，观念',
  'adj. 复杂的，难懂的',
  'v. 评估，评价',
  'n. 影响，效果',
  'adj. 潜在的，可能的',
  'v. 指出，表明',
  'n. 资源，资产',
  'adj. 具体的，明确的',
  'v. 获取，得到',
  'n. 策略，计策',
  'adj. 相应的，相关的',
  'v. 鼓励，促进',
  'n. 目标，目的',
  'adj. 关键的，决定性的',
  'v. 改善，提升',
  'n. 证据，证明',
  'adj. 准确的，精确的',
  'v. 解决，处理',
  'n. 过程，进程',
  'adj. 高效的，有能力的',
  'v. 保护，防护',
]

type TabType = 'all' | 'due' | 'learning' | 'mastered' | 'mistakes'
type QuizMode = 'en_to_zh' | 'zh_to_en' | 'mixed'

export function WordsView({
  isAdmin: propIsAdmin,
  initialView = 'home',
}: {
  isAdmin?: boolean
  initialView?: 'home' | 'words' | 'analytics'
} = {}) {
  const storedUser = getStoredUser()
  const isAdmin = Boolean(propIsAdmin ?? storedUser?.is_admin)

  const [words, setWords] = useState<VocabularyWord[]>([])
  const [stats, setStats] = useState<VocabularyStats | null>(null)
  const [loading, setLoading] = useState(true)
  const [tab, setTab] = useState<TabType>('all')
  const [selectedCategory, setSelectedCategory] = useState<string>('all')
  const [searchQuery, setSearchQuery] = useState('')

  // 视图层次切换：'home' (看板首页) vs 'words' (生词本二级详细列表) vs 'analytics' (艾宾浩斯记忆统计)
  const [currentView, setCurrentView] = useState<'home' | 'words' | 'analytics'>(initialView)
  const [analyticsData, setAnalyticsData] = useState<VocabularyAnalytics | null>(null)
  const [loadingAnalytics, setLoadingAnalytics] = useState(false)
  const [analyticsError, setAnalyticsError] = useState<string | null>(null)
  const [stageFilter, setStageFilter] = useState<number | null>(null)

  // 批量模式状态（默认关闭：复选框为掌握状态；开启批量：复选框为多选勾选）
  const [isBatchMode, setIsBatchMode] = useState(false)
  const [selectedIds, setSelectedIds] = useState<number[]>([])
  const [expandedIds, setExpandedIds] = useState<Set<number>>(new Set())
  const [playingWord, setPlayingWord] = useState<string | null>(null)
  const [enrichingId, setEnrichingId] = useState<number | null>(null)

  // 弹窗状态
  const [showAddModal, setShowAddModal] = useState(false)
  const [editingWord, setEditingWord] = useState<VocabularyWord | null>(null)
  const [showBatchModal, setShowBatchModal] = useState(false)
  const [showWordModal, setShowWordModal] = useState(false)
  const [showDistributeModal, setShowDistributeModal] = useState(false)
  const [distributeInitialDate, setDistributeInitialDate] = useState<string | null>(null)
  const [showQuizModal, setShowQuizModal] = useState(false)
  const [showFlashcardModal, setShowFlashcardModal] = useState(false)

  const handleOpenDistribute = (dateKey?: string) => {
    setDistributeInitialDate(dateKey || null)
    setShowDistributeModal(true)
  }

  // 刷新列表与统计
  const loadData = useCallback(async () => {
    try {
      setLoading(true)
      const [wordsData, statsData] = await Promise.all([api.listWords(), api.getWordStats()])
      setWords(wordsData)
      setStats(statsData)
    } catch (err) {
      console.error('加载单词失败', err)
    } finally {
      setLoading(false)
    }
  }, [])

  const loadAnalytics = useCallback(async () => {
    try {
      setLoadingAnalytics(true)
      setAnalyticsError(null)
      const data = await api.getWordAnalytics()
      setAnalyticsData(data)
    } catch (err) {
      console.error('加载艾宾浩斯分析统计失败', err)
      const msg = err instanceof Error ? err.message : '获取艾宾浩斯统计数据失败'
      setAnalyticsError(msg)
    } finally {
      setLoadingAnalytics(false)
    }
  }, [])

  const refreshAll = useCallback(() => {
    void loadData()
    void loadAnalytics()
  }, [loadData, loadAnalytics])

  useEffect(() => {
    void loadData()
    void loadAnalytics()
  }, [loadData, loadAnalytics])

  // 综合统计（前端实时单词池与服务端统计动态同步，保障操作 0 延时与数字 100% 闭环）
  const derivedStats = useMemo(() => {
    if (words.length > 0 || !stats) {
      const total = words.length
      const mastered = words.filter((w) => w.mastered).length
      const learning = total - mastered
      const due = words.filter((w) => isWordDueToday(w)).length
      const mistakes = words.filter((w) => (w.mistake_count ?? 0) > 0).length
      return {
        total_count: total,
        mastered_count: mastered,
        learning_count: learning,
        due_today_count: due,
        mistake_count: mistakes,
        categories: stats?.categories ?? ['默认'],
      }
    }
    return {
      total_count: stats.total_count,
      mastered_count: stats.mastered_count,
      learning_count: stats.learning_count,
      due_today_count: stats.due_today_count,
      mistake_count: stats.mistake_count,
      categories: stats.categories ?? ['默认'],
    }
  }, [stats, words])

  // 过滤后的单词列表
  const filteredWords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return words.filter((w) => {
      // 类别筛选
      if (selectedCategory !== 'all' && w.category !== selectedCategory) return false

      // 艾宾浩斯 7 阶段图表反向钻取筛选（0~5 为复习进行中阶段，6 为熟练掌握阶段）
      if (stageFilter !== null) {
        const lvl = w.mastered ? 6 : Math.min(Math.max(w.mastery_level ?? 0, 0), 5)
        if (lvl !== stageFilter) return false
      }

      // 标签页筛选
      if (tab === 'due') {
        if (!isWordDueToday(w)) return false
      } else if (tab === 'learning') {
        if (w.mastered) return false
      } else if (tab === 'mastered') {
        if (!w.mastered) return false
      } else if (tab === 'mistakes') {
        if (w.mistake_count <= 0) return false
      }

      // 关键词搜索
      if (q) {
        const inWord = w.word.toLowerCase().includes(q)
        const inTrans = w.translation.toLowerCase().includes(q)
        const inEn = w.example_en?.toLowerCase().includes(q) ?? false
        const inZh = w.example_zh?.toLowerCase().includes(q) ?? false
        const inMne = w.mnemonic?.toLowerCase().includes(q) ?? false
        if (!inWord && !inTrans && !inEn && !inZh && !inMne) return false
      }

      return true
    })
  }, [words, tab, selectedCategory, searchQuery, stageFilter])

  // 按日期归类分组（最新录入在最前）
  const groupedWords = useMemo(() => {
    const map = new Map<string, VocabularyWord[]>()

    for (const w of filteredWords) {
      const dateKey = formatWordDateKey(w.created_at)
      const list = map.get(dateKey) ?? []
      list.push(w)
      map.set(dateKey, list)
    }

    const sortedDates = Array.from(map.keys()).sort((a, b) => b.localeCompare(a))

    return sortedDates.map((dateKey) => ({
      dateKey,
      title: formatDateGroupTitle(dateKey),
      words: map.get(dateKey)!,
    }))
  }, [filteredWords])

  // 播放发音
  const handlePlayWord = (word: string) => {
    setPlayingWord(word)
    playAudio(word, (playing) => {
      if (!playing) setPlayingWord(null)
    })
  }

  // 切换掌握状态（非批量模式下的单个复选框点击）
  const toggleMastered = async (word: VocabularyWord) => {
    const nextMastered = !word.mastered
    setWords((prev) =>
      prev.map((item) =>
        item.id === word.id
          ? {
              ...item,
              mastered: nextMastered,
              mastery_level: nextMastered ? 5 : Math.min(item.mastery_level, 4),
            }
          : item,
      ),
    )
    setStats((prev) => {
      if (!prev) return prev
      const delta = nextMastered ? 1 : -1
      return {
        ...prev,
        mastered_count: Math.max(0, prev.mastered_count + delta),
        learning_count: Math.max(0, prev.learning_count - delta),
        due_today_count: nextMastered
          ? Math.max(0, prev.due_today_count - (isWordDueToday(word) ? 1 : 0))
          : prev.due_today_count + 1,
      }
    })
    try {
      await api.toggleWordMastered(word.id, nextMastered)
      void api.getWordStats().then(setStats)
      void loadAnalytics()
    } catch (err) {
      console.error('更新掌握状态失败', err)
      void loadData()
    }
  }

  // 批量模式：单选/反选
  const toggleSelectOne = (id: number) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id]))
  }

  // 批量模式：全选/取消全选
  const toggleSelectAll = () => {
    if (selectedIds.length === filteredWords.length) {
      setSelectedIds([])
    } else {
      setSelectedIds(filteredWords.map((w) => w.id))
    }
  }

  const handleBatchMastered = async (mastered: boolean) => {
    if (!selectedIds.length) return
    try {
      await api.batchSetWordsMastered(selectedIds, mastered)
      setSelectedIds([])
      refreshAll()
    } catch (err) {
      console.error('批量更新掌握状态失败', err)
    }
  }

  const handleBatchDelete = async () => {
    if (!selectedIds.length) return
    if (!window.confirm(`确定要删除选中的 ${selectedIds.length} 个单词吗？此操作无法撤销。`)) return
    try {
      await api.batchDeleteWords(selectedIds)
      setSelectedIds([])
      refreshAll()
    } catch (err) {
      console.error('批量删除失败', err)
    }
  }

  const handleDeleteOne = async (id: number, word: string) => {
    if (!window.confirm(`确定要删除单词 "${word}" 吗？`)) return
    try {
      await api.deleteWord(id)
      setWords((prev) => prev.filter((w) => w.id !== id))
      setSelectedIds((prev) => prev.filter((i) => i !== id))
      void api.getWordStats().then(setStats)
      void loadAnalytics()
    } catch (err) {
      console.error('删除单词失败', err)
    }
  }

  const toggleExpand = (id: number) => {
    setExpandedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const handleEnrichWord = async (id: number) => {
    try {
      setEnrichingId(id)
      const updated = await api.autoEnrichWord(id)
      setWords((prev) => prev.map((w) => (w.id === id ? updated : w)))
    } catch (err) {
      console.error('补全生词信息失败', err)
    } finally {
      setEnrichingId(null)
    }
  }

  return (
    <div className="space-y-6">
      {/* ────────────────────────────────────────────────────────────────
          第 1 层：总览首页（仿百词斩风格，主次分明，大卡片核心功能专区）
         ──────────────────────────────────────────────────────────────── */}
      {currentView === 'home' && (
        <div className="space-y-6">
          {/* 头部与辅助操作区 */}
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="flex items-center gap-2.5">
                <h1 className="text-xl font-bold tracking-tight text-ink dark:text-slate-100 sm:text-2xl">背单词</h1>
                <span className="inline-flex items-center gap-1 rounded-full bg-brand-soft px-2.5 py-0.5 text-xs font-medium text-brand dark:bg-teal-950/60 dark:text-teal-300">
                  <Sparkles size={12} />
                  艾宾浩斯智能记忆
                </span>
              </div>
              <p className="mt-1 text-xs text-ink-muted dark:text-slate-400">
                按日期记录生词 · 汉英互测成果检验 · 智能复习防遗忘
              </p>
            </div>

            {/* 顶部辅助管理工具条（主功能下沉为主舞台卡片，此处仅保留紧凑的管理工具） */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setShowBatchModal(true)}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-2 text-xs font-medium text-ink shadow-sm transition-colors hover:bg-surface-muted dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                title="文本格式批量导入生词"
              >
                <Languages size={14} />
                <span>批量导入</span>
              </button>

              <button
                type="button"
                onClick={() => setShowWordModal(true)}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-amber-300/80 bg-amber-50/60 px-3 py-2 text-xs font-medium text-amber-900 shadow-sm transition-colors hover:bg-amber-100 dark:border-amber-700/60 dark:bg-amber-950/30 dark:text-amber-200 dark:hover:bg-amber-900/40"
                title="上传 Word (.docx) 阅读文档识别黄色高亮生词"
              >
                <FileText size={14} className="text-amber-600 dark:text-amber-400" />
                <span>导入 Word</span>
              </button>

              {isAdmin && (
                <button
                  type="button"
                  onClick={() => handleOpenDistribute()}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-purple-300/80 bg-purple-50/70 px-3 py-2 text-xs font-medium text-purple-900 shadow-sm transition-colors hover:bg-purple-100 dark:border-purple-700/60 dark:bg-purple-950/40 dark:text-purple-200 dark:hover:bg-purple-900/50"
                  title="管理员将单词词库分发给其他指定用户"
                >
                  <Send size={14} className="text-purple-600 dark:text-purple-400" />
                  <span>分发词库</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  setEditingWord(null)
                  setShowAddModal(true)
                }}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-brand px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-brand-deep dark:bg-teal-600 dark:hover:bg-teal-500"
              >
                <Plus size={14} />
                <span>添加生词</span>
              </button>
            </div>
          </div>

          {/* 视图分段选择条 */}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-line/70 pb-3 dark:border-slate-800">
            <div className="w-full sm:w-auto grid grid-cols-2 gap-1 rounded-xl border border-line bg-paper p-1 dark:border-slate-800 dark:bg-slate-900">
              <button
                type="button"
                onClick={() => setCurrentView('words')}
                className="flex items-center justify-center gap-1.5 rounded-lg px-3 sm:px-4 py-2 text-xs font-semibold transition-all text-ink-muted hover:text-ink hover:bg-surface/80 dark:text-slate-400 dark:hover:bg-slate-800"
              >
                <BookOpen size={14} />
                <span>生词本详细列表</span>
                <span className="rounded-full bg-slate-200/70 px-1.5 py-0.2 text-[10px] font-mono text-ink-muted dark:bg-slate-700 dark:text-slate-300">
                  {words.length}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setCurrentView('analytics')
                  void loadAnalytics()
                }}
                className="flex items-center justify-center gap-1.5 rounded-lg px-3 sm:px-4 py-2 text-xs font-semibold transition-all text-ink-muted hover:text-ink hover:bg-surface/80 dark:text-slate-400 dark:hover:bg-slate-800"
              >
                <TrendingUp size={14} />
                <span>艾宾浩斯智能记忆与背词统计</span>
                {derivedStats.due_today_count > 0 && (
                  <span
                    className="rounded-full px-1.5 py-0.2 text-[10px] font-mono font-bold bg-amber-500 text-white animate-pulse"
                    title="今日有艾宾浩斯节点到期待复习单词"
                  >
                    {derivedStats.due_today_count}
                  </span>
                )}
              </button>
            </div>

            {/* 右侧展示纯打卡徽章，避免重复放置跳转链接 */}
            <div className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/10 px-3 py-1 text-xs font-medium text-amber-700 dark:bg-amber-950/40 dark:text-amber-300">
              <Flame size={14} className="text-amber-500 fill-amber-500" />
              <span>已连续打卡 <strong>{analyticsData?.streak_days ?? 1}</strong> 天</span>
            </div>
          </div>

          {/* 记忆看板 4 维指标 */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div
              onClick={() => {
                setTab('all')
                setCurrentView('words')
              }}
              className="cursor-pointer rounded-xl border border-line bg-surface p-3.5 shadow-sm transition-all hover:border-brand/50 hover:shadow-md dark:border-slate-800 dark:bg-slate-900"
              title="点击查看所有生词"
            >
              <p className="text-xs text-ink-muted dark:text-slate-400">词汇总量</p>
              <p className="mt-1.5 text-2xl font-bold tracking-tight text-ink dark:text-slate-100">
                {derivedStats.total_count}
              </p>
              <div className="mt-1 text-[11px] text-ink-faint dark:text-slate-500">累计收录生词 · 点击查看</div>
            </div>

            <div
              onClick={() => {
                setTab('due')
                setCurrentView('words')
              }}
              className="cursor-pointer rounded-xl border border-line bg-surface p-3.5 shadow-sm transition-all hover:border-semantic-warn/50 hover:shadow-md dark:border-slate-800 dark:bg-slate-900"
              title="点击查看待复习生词"
            >
              <div className="flex items-center justify-between">
                <p className="text-xs text-ink-muted dark:text-slate-400">今日待复习</p>
                {derivedStats.due_today_count > 0 && (
                  <span className="inline-block h-2 w-2 rounded-full bg-semantic-warn" />
                )}
              </div>
              <p className="mt-1.5 text-2xl font-bold tracking-tight text-semantic-warn">
                {derivedStats.due_today_count}
              </p>
              <div className="mt-1 text-[11px] text-ink-faint dark:text-slate-500">记忆遗忘曲线节点</div>
            </div>

            <div
              onClick={() => {
                setTab('mastered')
                setCurrentView('words')
              }}
              className="cursor-pointer rounded-xl border border-line bg-surface p-3.5 shadow-sm transition-all hover:border-semantic-ok/50 hover:shadow-md dark:border-slate-800 dark:bg-slate-900"
              title="点击查看已掌握生词"
            >
              <p className="text-xs text-ink-muted dark:text-slate-400">已掌握词汇</p>
              <p className="mt-1.5 text-2xl font-bold tracking-tight text-semantic-ok">
                {derivedStats.mastered_count}
              </p>
              <div className="mt-1 text-[11px] text-ink-faint dark:text-slate-500">已勾选掌握</div>
            </div>

            <div
              onClick={() => {
                setTab('mistakes')
                setCurrentView('words')
              }}
              className="cursor-pointer rounded-xl border border-line bg-surface p-3.5 shadow-sm transition-all hover:border-semantic-danger/50 hover:shadow-md dark:border-slate-800 dark:bg-slate-900"
              title="点击查看错题本"
            >
              <p className="text-xs text-ink-muted dark:text-slate-400">错题重难点</p>
              <p className="mt-1.5 text-2xl font-bold tracking-tight text-semantic-danger">
                {derivedStats.mistake_count}
              </p>
              <div className="mt-1 text-[11px] text-ink-faint dark:text-slate-500">测验易错词积累</div>
            </div>
          </div>

          {/* 百词斩风格核心任务看板 (今日背词与复习任务) */}
          <div className="relative overflow-hidden rounded-2xl border border-brand/20 bg-gradient-to-br from-brand/5 via-surface to-brand-soft/20 p-5 sm:p-7 shadow-sm dark:border-teal-800/40 dark:from-teal-950/30 dark:via-slate-900 dark:to-slate-900">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-1.5">
                <div className="flex items-center gap-2">
                  <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-brand text-white shadow-2xs dark:bg-teal-600">
                    <Target size={16} />
                  </span>
                  <h2 className="text-base font-bold text-ink dark:text-slate-100 sm:text-lg">
                    今日背词与复习任务
                  </h2>
                  {derivedStats.due_today_count > 0 ? (
                    <span className="rounded-full bg-amber-500/15 px-2.5 py-0.5 text-xs font-bold text-amber-600 dark:text-amber-400">
                      待复习 {derivedStats.due_today_count} 词
                    </span>
                  ) : (
                    <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-xs font-bold text-emerald-600 dark:text-emerald-400">
                      今日复习已清空
                    </span>
                  )}
                </div>
                <p className="text-xs text-ink-muted dark:text-slate-400 leading-relaxed max-w-xl">
                  {derivedStats.due_today_count > 0
                    ? `根据艾宾浩斯遗忘曲线，今日有 ${derivedStats.due_today_count} 个单词进入黄金复习节点，立即进入第二页生词列表巩固记忆！`
                    : '太棒了！今日计划内的艾宾浩斯复习任务已全部完成，你可以随时翻看生词本或开启成果测验。'}
                </p>
              </div>

              <button
                type="button"
                onClick={() => {
                  if (derivedStats.due_today_count > 0) {
                    setTab('due')
                  }
                  setCurrentView('words')
                }}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-brand px-5 py-3 text-sm font-bold text-white shadow-md shadow-brand/20 transition-all hover:bg-brand-deep hover:shadow-lg hover:scale-[1.02] active:scale-[0.98] dark:bg-teal-600 dark:hover:bg-teal-500"
              >
                <span>继续学习</span>
                <ArrowRight size={16} />
              </button>
            </div>

            {/* 掌握进度条 */}
            <div className="mt-4 pt-4 border-t border-line/60 dark:border-slate-800">
              <div className="flex items-center justify-between text-xs text-ink-muted dark:text-slate-400 mb-1.5">
                <span>总掌握进度</span>
                <span className="font-semibold text-brand dark:text-teal-400">
                  {derivedStats.total_count ? Math.round(((derivedStats.mastered_count || 0) / derivedStats.total_count) * 100) : 0}%
                  {' '}({derivedStats.mastered_count} / {derivedStats.total_count})
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200/80 dark:bg-slate-800">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-brand to-teal-400 transition-all duration-500"
                  style={{
                    width: `${
                      derivedStats.total_count
                        ? Math.min(100, Math.round(((derivedStats.mastered_count || 0) / derivedStats.total_count) * 100))
                        : 0
                    }%`,
                  }}
                />
              </div>
            </div>
          </div>

          {/* 核心主要功能大卡片专区：闪卡刷词 & 成果检测 */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-5">
            {/* 卡片 1：闪卡刷词 */}
            <div
              onClick={() => {
                if (words.length > 0) setShowFlashcardModal(true)
              }}
              className="group relative flex flex-col justify-between overflow-hidden rounded-2xl border-2 border-indigo-200/80 bg-gradient-to-br from-indigo-50/70 via-surface to-indigo-50/30 p-5 sm:p-6 shadow-sm transition-all hover:border-indigo-400 hover:shadow-md dark:border-indigo-900/60 dark:from-indigo-950/30 dark:via-slate-900 dark:to-slate-900 dark:hover:border-indigo-700 cursor-pointer"
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-md shadow-indigo-600/25 dark:bg-indigo-500">
                    <BookOpen size={24} />
                  </div>
                  <span className="rounded-full border border-indigo-200 bg-indigo-100/70 px-2.5 py-0.5 text-xs font-semibold text-indigo-700 dark:border-indigo-800 dark:bg-indigo-950/80 dark:text-indigo-300">
                    沉浸翻卡
                  </span>
                </div>

                <div>
                  <h3 className="text-lg font-bold text-ink dark:text-slate-100">闪卡刷词</h3>
                  <p className="mt-1 text-xs leading-relaxed text-ink-muted dark:text-slate-400">
                    全屏沉浸式正反面翻卡，融入高保真真人发音与助记技巧，主动回想加深记忆。
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 pt-1 text-[11px] text-indigo-700 dark:text-indigo-300">
                  <span className="rounded-md bg-indigo-100/60 px-2 py-0.5 dark:bg-indigo-950/60">🎙️ 真人发音</span>
                  <span className="rounded-md bg-indigo-100/60 px-2 py-0.5 dark:bg-indigo-950/60">💡 助记口诀</span>
                  <span className="rounded-md bg-indigo-100/60 px-2 py-0.5 dark:bg-indigo-950/60">⌨️ 空格翻转</span>
                </div>
              </div>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  setShowFlashcardModal(true)
                }}
                disabled={words.length === 0}
                className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-bold text-white shadow-sm transition-all hover:bg-indigo-700 hover:shadow-indigo-600/20 active:scale-[0.99] disabled:opacity-50 dark:bg-indigo-600 dark:hover:bg-indigo-500"
              >
                <span>闪卡刷词</span>
                <ArrowRight size={14} />
              </button>
            </div>

            {/* 卡片 2：成果检测 */}
            <div
              onClick={() => {
                if (words.length > 0) setShowQuizModal(true)
              }}
              className="group relative flex flex-col justify-between overflow-hidden rounded-2xl border-2 border-teal-200/80 bg-gradient-to-br from-teal-50/70 via-surface to-teal-50/30 p-5 sm:p-6 shadow-sm transition-all hover:border-teal-400 hover:shadow-md dark:border-teal-900/60 dark:from-teal-950/30 dark:via-slate-900 dark:to-slate-900 dark:hover:border-teal-700 cursor-pointer"
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-brand text-white shadow-md shadow-brand/25 dark:bg-teal-600">
                    <GraduationCap size={24} />
                  </div>
                  <span className="rounded-full border border-teal-200 bg-teal-100/70 px-2.5 py-0.5 text-xs font-semibold text-brand dark:border-teal-800 dark:bg-teal-950/80 dark:text-teal-300">
                    汉英双测
                  </span>
                </div>

                <div>
                  <h3 className="text-lg font-bold text-ink dark:text-slate-100">成果检测</h3>
                  <p className="mt-1 text-xs leading-relaxed text-ink-muted dark:text-slate-400">
                    四选一辨义选择测验与单词拼写默写，自动归纳易错词至错题本，高效查漏补缺。
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 pt-1 text-[11px] text-brand dark:text-teal-300">
                  <span className="rounded-md bg-brand-soft/70 px-2 py-0.5 dark:bg-teal-950/60">📝 英汉互测</span>
                  <span className="rounded-md bg-brand-soft/70 px-2 py-0.5 dark:bg-teal-950/60">🔤 拼写默写</span>
                  <span className="rounded-md bg-brand-soft/70 px-2 py-0.5 dark:bg-teal-950/60">❌ 错题归集</span>
                </div>
              </div>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  setShowQuizModal(true)
                }}
                disabled={words.length === 0}
                className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-brand px-4 py-2.5 text-xs font-bold text-white shadow-sm transition-all hover:bg-brand-deep hover:shadow-brand/20 active:scale-[0.99] disabled:opacity-50 dark:bg-teal-600 dark:hover:bg-teal-500"
              >
                <span>成果检测</span>
                <ArrowRight size={14} />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ────────────────────────────────────────────────────────────────
          第 2 层：生词本详细列表界面（支持点击空白/单词展开释义、零多余按键）
         ──────────────────────────────────────────────────────────────── */}
      {currentView === 'words' && (
        <div className="space-y-4">
          {/* 二级页面顶部导航栏 */}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-line/70 pb-3 dark:border-slate-800">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setCurrentView('home')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink shadow-2xs hover:bg-surface-muted dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
              >
                <ArrowLeft size={14} />
                <span>返回总览首页</span>
              </button>
              <div className="h-4 w-px bg-line dark:bg-slate-800" />
              <h2 className="text-base font-bold text-ink dark:text-slate-100">
                生词本列表
                <span className="ml-1.5 text-xs font-normal text-ink-muted dark:text-slate-400">
                  (共 {words.length} 词)
                </span>
              </h2>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setCurrentView('analytics')
                  void loadAnalytics()
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink shadow-2xs hover:bg-surface-muted dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
              >
                <TrendingUp size={13} className="text-brand dark:text-teal-400" />
                <span>记忆统计</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setEditingWord(null)
                  setShowAddModal(true)
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-brand-deep dark:bg-teal-600"
              >
                <Plus size={13} />
                <span>添加生词</span>
              </button>
            </div>
          </div>

          {/* 艾宾浩斯阶段图表反向钻取筛选状态提示条 */}
          {stageFilter !== null && (
            <div className="flex items-center justify-between rounded-xl border border-brand/30 bg-brand/10 px-4 py-2.5 text-xs text-brand-deep shadow-2xs dark:border-teal-700/50 dark:bg-teal-950/40 dark:text-teal-200">
              <div className="flex items-center gap-2">
                <TrendingUp size={15} className="shrink-0 text-brand dark:text-teal-400" />
                <span>
                  当前按艾宾浩斯阶段筛选：<strong>{STAGE_NAMES[stageFilter] ?? `阶段 ${stageFilter}`}</strong>（匹配 <strong>{filteredWords.length}</strong> 词）
                </span>
              </div>
              <button
                type="button"
                onClick={() => setStageFilter(null)}
                className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-semibold text-brand hover:bg-brand/20 dark:text-teal-300 dark:hover:bg-teal-800/40"
              >
                <span>清除阶段筛选</span>
                <X size={13} />
              </button>
            </div>
          )}

          {/* 筛选过滤与批量切换工具栏 */}
          <div className="space-y-3">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              {/* 状态 Tabs（支持移动端单行横滑，桌面端整齐排列） */}
              <div className="flex items-center gap-1 overflow-x-auto no-scrollbar scroll-smooth rounded-lg border border-line bg-paper p-1 dark:border-slate-800 dark:bg-slate-900">
                <button
                  onClick={() => {
                    setStageFilter(null)
                    setTab('all')
                  }}
                  className={`shrink-0 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                    tab === 'all' && stageFilter === null
                      ? 'bg-surface text-ink shadow-sm dark:bg-slate-800 dark:text-slate-100'
                      : 'text-ink-muted hover:text-ink dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  全部 ({derivedStats.total_count})
                </button>
                <button
                  onClick={() => {
                    setStageFilter(null)
                    setTab('due')
                  }}
                  className={`shrink-0 flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                    tab === 'due' && stageFilter === null
                      ? 'bg-surface text-semantic-warn shadow-sm dark:bg-slate-800'
                      : 'text-ink-muted hover:text-ink dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  <span>待复习</span>
                  {derivedStats.due_today_count > 0 && (
                    <span className="rounded-full bg-semantic-warn/15 px-1.5 py-0.2 text-[10px] font-bold text-semantic-warn">
                      {derivedStats.due_today_count}
                    </span>
                  )}
                </button>
                <button
                  onClick={() => {
                    setStageFilter(null)
                    setTab('learning')
                  }}
                  className={`shrink-0 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                    tab === 'learning' && stageFilter === null
                      ? 'bg-surface text-ink shadow-sm dark:bg-slate-800 dark:text-slate-100'
                      : 'text-ink-muted hover:text-ink dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  学习中 ({derivedStats.learning_count})
                </button>
                <button
                  onClick={() => {
                    setStageFilter(null)
                    setTab('mastered')
                  }}
                  className={`shrink-0 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                    tab === 'mastered' && stageFilter === null
                      ? 'bg-surface text-semantic-ok shadow-sm dark:bg-slate-800'
                      : 'text-ink-muted hover:text-ink dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  已掌握 ({derivedStats.mastered_count})
                </button>
                <button
                  onClick={() => {
                    setStageFilter(null)
                    setTab('mistakes')
                  }}
                  className={`shrink-0 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                    tab === 'mistakes' && stageFilter === null
                      ? 'bg-surface text-semantic-danger shadow-sm dark:bg-slate-800'
                      : 'text-ink-muted hover:text-ink dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  错题本 ({derivedStats.mistake_count})
                </button>
              </div>

              {/* 右侧：全部分类 + 【批量处理按键】 + 搜索框 */}
              <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                <div className="flex items-center gap-2 w-full sm:w-auto">
                  <select
                    value={selectedCategory}
                    onChange={(e) => setSelectedCategory(e.target.value)}
                    className="flex-1 sm:flex-initial rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs text-ink shadow-sm focus:border-brand focus:outline-none dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
                  >
                    <option value="all">全部分类</option>
                    {derivedStats.categories.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>

                  <button
                    type="button"
                    onClick={() => {
                      setIsBatchMode((prev) => {
                        const next = !prev
                        if (!next) setSelectedIds([])
                        return next
                      })
                    }}
                    className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                      isBatchMode
                        ? 'border-brand bg-brand text-white shadow-sm dark:bg-teal-600'
                        : 'border-line bg-surface text-ink hover:bg-surface-muted dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200'
                    }`}
                    title={isBatchMode ? '退出批量处理模式' : '进入批量处理，将复选框切换为多选操作'}
                  >
                    <CheckSquare size={13} />
                    <span>{isBatchMode ? '退出批量' : '批量处理'}</span>
                  </button>
                </div>

                <div className="relative w-full sm:w-56">
                  <Search
                    size={14}
                    className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-faint dark:text-slate-500"
                  />
                  <input
                    type="text"
                    placeholder="搜索单词 / 中文释义 / 助记..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="w-full rounded-lg border border-line bg-surface py-1.5 pl-8 pr-3 text-xs text-ink placeholder:text-ink-faint focus:border-brand focus:outline-none dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
                  />
                  {searchQuery && (
                    <button
                      onClick={() => setSearchQuery('')}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-ink-faint hover:text-ink dark:hover:text-slate-300"
                    >
                      <X size={12} />
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* 批量处理工具条 */}
            {isBatchMode && (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 rounded-xl border border-brand/25 bg-brand-soft/70 p-3 sm:px-4 sm:py-2.5 text-xs text-brand animate-in fade-in dark:border-teal-800/50 dark:bg-teal-950/50 dark:text-teal-200">
                <div className="flex items-center justify-between sm:justify-start gap-3 w-full sm:w-auto">
                  <button
                    type="button"
                    onClick={toggleSelectAll}
                    className="flex items-center gap-1.5 font-medium hover:opacity-80"
                  >
                    {selectedIds.length > 0 && selectedIds.length === filteredWords.length ? (
                      <CheckSquare size={15} />
                    ) : (
                      <Square size={15} />
                    )}
                    <span>全选当前 ({filteredWords.length})</span>
                  </button>
                  <span className="text-[11px] text-ink-muted dark:text-slate-400">
                    已选中 <strong className="text-brand dark:text-teal-300">{selectedIds.length}</strong> 个单词
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-1.5 w-full sm:w-auto sm:flex sm:flex-wrap sm:items-center sm:gap-2">
                  <button
                    type="button"
                    disabled={selectedIds.length === 0}
                    onClick={() => setShowQuizModal(true)}
                    className="rounded-lg border border-brand/30 bg-surface px-2.5 py-1.5 sm:px-3 sm:py-1 text-center font-medium text-brand hover:bg-surface-muted disabled:opacity-40 dark:bg-slate-900 dark:text-teal-300 text-2xs sm:text-xs"
                  >
                    针对所选测验
                  </button>
                  <button
                    type="button"
                    disabled={selectedIds.length === 0}
                    onClick={() => void handleBatchMastered(true)}
                    className="rounded-lg border border-brand/30 bg-surface px-2.5 py-1.5 sm:px-3 sm:py-1 text-center font-medium text-brand hover:bg-surface-muted disabled:opacity-40 dark:bg-slate-900 dark:text-teal-300 text-2xs sm:text-xs"
                  >
                    标记已掌握
                  </button>
                  <button
                    type="button"
                    disabled={selectedIds.length === 0}
                    onClick={() => void handleBatchMastered(false)}
                    className="rounded-lg border border-brand/30 bg-surface px-2.5 py-1.5 sm:px-3 sm:py-1 text-center font-medium text-brand hover:bg-surface-muted disabled:opacity-40 dark:bg-slate-900 dark:text-teal-300 text-2xs sm:text-xs"
                  >
                    设为学习中
                  </button>
                  <button
                    type="button"
                    disabled={selectedIds.length === 0}
                    onClick={() => void handleBatchDelete()}
                    className="rounded-lg border border-semantic-danger/30 bg-surface px-2.5 py-1.5 sm:px-3 sm:py-1 text-center font-medium text-semantic-danger hover:bg-semantic-danger/10 disabled:opacity-40 dark:bg-slate-900 text-2xs sm:text-xs"
                  >
                    批量删除
                  </button>
                  {isAdmin && (
                    <button
                      type="button"
                      disabled={selectedIds.length === 0}
                      onClick={() => handleOpenDistribute()}
                      className="rounded-lg border border-purple-400/50 bg-purple-50 px-2.5 py-1.5 sm:px-3 sm:py-1 text-center font-medium text-purple-700 hover:bg-purple-100 disabled:opacity-40 dark:bg-purple-950/40 dark:text-purple-300 dark:hover:bg-purple-900/50 text-2xs sm:text-xs"
                      title="管理员将所选单词分发给指定用户"
                    >
                      分发所选 ({selectedIds.length})
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setIsBatchMode(false)
                      setSelectedIds([])
                    }}
                    className={`${isAdmin ? 'col-span-1' : 'col-span-2'} sm:col-span-1 rounded-lg bg-brand/10 px-2.5 py-1.5 sm:py-1 text-center text-2xs sm:text-[11px] font-semibold text-brand hover:bg-brand/20 dark:text-teal-300`}
                  >
                    退出批量
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* 单词列表区（按日期归类） */}
          {loading ? (
            <div className="flex h-60 items-center justify-center">
              <Loader2 size={24} className="animate-spin text-ink-faint" />
            </div>
          ) : filteredWords.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-line bg-surface p-12 text-center dark:border-slate-800 dark:bg-slate-900">
              <BookOpen size={36} className="mx-auto text-ink-faint dark:text-slate-600" />
              <p className="mt-3 text-sm font-medium text-ink dark:text-slate-200">
                {words.length === 0 ? '生词本还是空的，快来添加单词吧！' : '没有符合筛选条件的单词'}
              </p>
              <p className="mt-1 text-xs text-ink-muted dark:text-slate-400">
                随时添加你不认识的英文生词，并开启成果测验与智能复习。
              </p>
              <div className="mt-5 flex justify-center gap-2">
                <button
                  onClick={() => {
                    setEditingWord(null)
                    setShowAddModal(true)
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-3.5 py-2 text-xs font-medium text-white shadow-sm hover:bg-brand-deep dark:bg-teal-600"
                >
                  <Plus size={14} />
                  添加生词
                </button>
                <button
                  onClick={() => setShowBatchModal(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3.5 py-2 text-xs font-medium text-ink hover:bg-surface-muted dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
                >
                  批量导入
                </button>
                <button
                  onClick={() => setShowWordModal(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300/80 bg-amber-50/60 px-3.5 py-2 text-xs font-medium text-amber-900 shadow-sm hover:bg-amber-100 dark:border-amber-700/60 dark:bg-amber-950/30 dark:text-amber-200"
                >
                  <FileText size={14} className="text-amber-600 dark:text-amber-400" />
                  导入 Word
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-6">
              {/* 按日期分组渲染 */}
              {groupedWords.map((group) => (
                <div key={group.dateKey} className="space-y-2">
                  {/* 日期分类标题栏（去除多余的分发按钮，由顶栏统一调度） */}
                  <div className="flex flex-wrap items-center justify-between gap-1.5 px-1 text-xs font-semibold text-ink-muted dark:text-slate-400">
                    <div className="flex items-center gap-1.5">
                      <CalendarDays size={14} className="text-brand dark:text-teal-300" />
                      <span className="text-ink dark:text-slate-200">{group.title}</span>
                      <span className="rounded-full bg-surface-muted px-2 py-0.2 text-[10px] font-normal text-ink-soft dark:bg-slate-800">
                        {group.words.length} 词
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] text-ink-faint">
                        {isBatchMode ? '批量选择中' : '点击单词或卡片任意处展开释义'}
                      </span>
                    </div>
                  </div>

                  {/* 当日单词卡片列表 */}
                  <div className="divide-y divide-line rounded-xl border border-line bg-surface shadow-sm dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
                    {group.words.map((item) => {
                      const isSelected = selectedIds.includes(item.id)
                      const isExpanded = expandedIds.has(item.id)
                      const isAudioPlaying = playingWord === item.word

                      return (
                        <div
                          key={item.id}
                          className={`group transition-colors ${
                            item.mastered && !isBatchMode
                              ? 'bg-surface/60 opacity-90'
                              : isSelected && isBatchMode
                                ? 'bg-brand-soft/30 dark:bg-teal-950/30'
                                : 'hover:bg-surface-muted/40'
                          }`}
                        >
                          {/* 卡片行整体支持点击展开释义 */}
                          <div
                            onClick={() => toggleExpand(item.id)}
                            className="flex flex-col gap-2 p-3.5 sm:flex-row sm:items-center sm:justify-between cursor-pointer"
                            title="点击展开释义与例句"
                          >
                            {/* 左侧：单一复选框 + 单词 + 发音 + 释义 */}
                            <div className="flex items-start gap-3">
                              {/* 复选框：阻止事件冒泡 */}
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  if (isBatchMode) {
                                    toggleSelectOne(item.id)
                                  } else {
                                    void toggleMastered(item)
                                  }
                                }}
                                className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded border transition-colors ${
                                  isBatchMode
                                    ? isSelected
                                      ? 'border-brand bg-brand text-white dark:bg-teal-600'
                                      : 'border-line hover:border-brand dark:border-slate-700'
                                    : item.mastered
                                      ? 'border-semantic-ok bg-semantic-ok text-white'
                                      : 'border-line hover:border-brand dark:border-slate-700'
                                }`}
                                title={
                                  isBatchMode
                                    ? isSelected
                                      ? '点击取消选择'
                                      : '点击勾选此项'
                                    : item.mastered
                                      ? '点击设为学习中'
                                      : '点击勾选为已掌握'
                                }
                              >
                                {isBatchMode
                                  ? isSelected && <Check size={12} strokeWidth={2.5} />
                                  : item.mastered && <Check size={12} strokeWidth={2.5} />}
                              </button>

                              <div className="space-y-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  {/* 单词文本点击同样支持展开 */}
                                  <span
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      toggleExpand(item.id)
                                    }}
                                    className={`text-base font-bold tracking-tight transition-colors cursor-pointer ${
                                      item.mastered && !isBatchMode
                                        ? 'text-ink-muted line-through dark:text-slate-500'
                                        : 'text-ink dark:text-slate-100'
                                    }`}
                                  >
                                    {item.word}
                                  </span>

                                  {/* 真人发音朗读按钮 */}
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      handlePlayWord(item.word)
                                    }}
                                    className={`rounded p-1 transition-colors ${
                                      isAudioPlaying
                                        ? 'bg-brand text-white dark:bg-teal-500'
                                        : 'text-ink-muted hover:bg-brand-soft hover:text-brand dark:hover:bg-teal-950 dark:hover:text-teal-300'
                                    }`}
                                    title="真人发音朗读"
                                  >
                                    <Volume2 size={14} className={isAudioPlaying ? 'animate-pulse' : ''} />
                                  </button>

                                  {/* 音标 */}
                                  {item.phonetic && (
                                    <span className="font-mono text-xs text-ink-muted dark:text-slate-400">
                                      {item.phonetic}
                                    </span>
                                  )}

                                  {/* 分类标签 */}
                                  <span className="rounded bg-surface-muted px-1.5 py-0.5 text-[11px] font-medium text-ink-soft dark:bg-slate-800 dark:text-slate-300">
                                    {item.category}
                                  </span>

                                  {/* 艾宾浩斯复习状态 */}
                                  {item.mastered ? (
                                    <span className="inline-flex items-center gap-1 rounded bg-semantic-ok/10 px-1.5 py-0.5 text-[10px] font-medium text-semantic-ok">
                                      <CheckCircle2 size={11} />
                                      已掌握
                                    </span>
                                  ) : (
                                    <span className="inline-flex items-center gap-1 rounded bg-brand-soft/70 px-1.5 py-0.5 text-[10px] font-medium text-brand dark:bg-teal-950/70 dark:text-teal-300">
                                      阶段 {item.mastery_level}/5
                                      {item.review_count > 0 && ` · 练过${item.review_count}次`}
                                    </span>
                                  )}

                                  {/* 错词标记 */}
                                  {item.mistake_count > 0 && (
                                    <span className="rounded bg-semantic-danger/10 px-1.5 py-0.5 text-[10px] font-medium text-semantic-danger">
                                      错 {item.mistake_count} 次
                                    </span>
                                  )}
                                </div>

                                {/* 中文释义 */}
                                <p className="text-xs text-ink-soft dark:text-slate-300">{item.translation}</p>
                              </div>
                            </div>

                            {/* 右侧：展开详情 + 编辑 + 删除 */}
                            <div className="flex items-center gap-1 pl-8 sm:pl-0">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  toggleExpand(item.id)
                                }}
                                className="whitespace-nowrap shrink-0 flex items-center gap-1 rounded px-2 py-1 text-xs text-ink-muted hover:bg-surface-muted hover:text-ink dark:text-slate-400 dark:hover:bg-slate-800"
                              >
                                <span>{isExpanded ? '收起详情' : '释义与例句'}</span>
                                {isExpanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                              </button>

                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  setEditingWord(item)
                                  setShowAddModal(true)
                                }}
                                className="rounded p-1.5 text-ink-muted hover:bg-surface-muted hover:text-ink dark:hover:bg-slate-800"
                                title="编辑"
                              >
                                <Pencil size={13} />
                              </button>

                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  void handleDeleteOne(item.id, item.word)
                                }}
                                className="rounded p-1.5 text-ink-muted hover:bg-semantic-danger/10 hover:text-semantic-danger dark:hover:bg-red-950/40"
                                title="删除"
                              >
                                <Trash2 size={13} />
                              </button>
                            </div>
                          </div>

                          {/* 展开区域：英英释义 & 例句中文意思 */}
                          {isExpanded && (
                            <div
                              onClick={(e) => e.stopPropagation()}
                              className="border-t border-line/60 bg-paper/60 px-3.5 sm:px-9 py-3 text-xs text-ink-soft dark:border-slate-800/60 dark:bg-slate-800/40"
                            >
                              <div className="space-y-2.5">
                                {/* 1. 英英释义 */}
                                {item.definition_en ? (
                                  <div className="flex items-start gap-2">
                                    <span className="shrink-0 rounded bg-indigo-50 px-1.5 py-0.5 text-[11px] font-semibold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
                                      英英释义
                                    </span>
                                    <p className="pt-0.5 leading-relaxed text-ink dark:text-slate-200">
                                      {item.definition_en}
                                    </p>
                                  </div>
                                ) : null}

                                {/* 2. 常见词性转化 */}
                                {item.word_forms && item.word_forms.length > 0 ? (
                                  <div className="flex items-start gap-2">
                                    <span className="shrink-0 rounded bg-blue-50 px-1.5 py-0.5 text-[11px] font-semibold text-blue-700 dark:bg-blue-950/60 dark:text-blue-300">
                                      词性转化
                                    </span>
                                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                                      {item.word_forms.map((wf, wfIdx) => (
                                        <span
                                          key={wfIdx}
                                          className="inline-flex items-center gap-1 rounded-md border border-line/80 bg-surface px-2 py-0.5 text-xs text-ink shadow-2xs dark:border-slate-800 dark:bg-slate-800"
                                        >
                                          <span className="font-mono text-[10px] font-semibold text-brand dark:text-teal-300">
                                            {wf.pos}
                                          </span>
                                          <span className="font-semibold text-ink dark:text-slate-100">{wf.word}</span>
                                          <span className="text-[11px] text-ink-muted dark:text-slate-400">({wf.tran})</span>
                                        </span>
                                      ))}
                                    </div>
                                  </div>
                                ) : null}

                                {/* 3. 例句与中文意思 */}
                                {item.example_en ? (
                                  <div className="space-y-1">
                                    <div className="flex items-start gap-2">
                                      <span className="shrink-0 rounded bg-emerald-50 px-1.5 py-0.5 text-[11px] font-semibold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                                        例句
                                      </span>
                                      <div className="flex-1 pt-0.5">
                                        <p className="font-medium leading-relaxed text-ink dark:text-slate-100">
                                          {item.example_en}
                                        </p>
                                        {item.example_zh && (
                                          <p className="mt-1 text-ink-muted dark:text-slate-400">
                                            <span className="font-medium text-ink-soft dark:text-slate-300">中文：</span>
                                            {item.example_zh}
                                          </p>
                                        )}
                                      </div>
                                    </div>
                                  </div>
                                ) : null}

                                {/* 3. 自定义助记 */}
                                {item.mnemonic && !item.mnemonic.startsWith('Word 笔记:') && (
                                  <div className="flex items-start gap-2 pt-0.5">
                                    <span className="shrink-0 rounded bg-amber-50 px-1.5 py-0.5 text-[11px] font-medium text-amber-700 dark:bg-amber-950/50 dark:text-amber-300">
                                      💡 助记技巧
                                    </span>
                                    <span className="pt-0.5 text-ink-muted dark:text-slate-300">{item.mnemonic}</span>
                                  </div>
                                )}

                                {/* 4. 自动补全 */}
                                {(!item.definition_en || !item.example_zh || !item.word_forms || item.word_forms.length === 0) && (
                                  <div className="pt-1">
                                    <button
                                      type="button"
                                      onClick={() => void handleEnrichWord(item.id)}
                                      disabled={enrichingId === item.id}
                                      className="inline-flex items-center gap-1 rounded-md bg-brand/10 px-2.5 py-1 text-[11px] font-medium text-brand hover:bg-brand/20 disabled:opacity-50 dark:bg-teal-900/40 dark:text-teal-300"
                                    >
                                      {enrichingId === item.id ? (
                                        <Loader2 size={12} className="animate-spin" />
                                      ) : (
                                        <Sparkles size={12} />
                                      )}
                                      自动补全释义、例句与常见词性转化
                                    </button>
                                  </div>
                                )}
                              </div>
                            </div>
                          )}
                        </div>
                      )
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ────────────────────────────────────────────────────────────────
          第 3 层：艾宾浩斯智能记忆与背词统计界面
         ──────────────────────────────────────────────────────────────── */}
      {currentView === 'analytics' && (
        <div className="space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-line/70 pb-3 dark:border-slate-800">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setCurrentView('home')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink shadow-2xs hover:bg-surface-muted dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
              >
                <ArrowLeft size={14} />
                <span>返回总览首页</span>
              </button>
              <div className="h-4 w-px bg-line dark:bg-slate-800" />
              <h2 className="text-base font-bold text-ink dark:text-slate-100">
                艾宾浩斯智能记忆与背词统计
              </h2>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setCurrentView('words')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink shadow-2xs hover:bg-surface-muted dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
              >
                <BookOpen size={13} />
                <span>生词本列表</span>
              </button>
              <button
                type="button"
                onClick={() => void loadAnalytics()}
                disabled={loadingAnalytics}
                className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-1.5 text-xs text-ink-muted hover:text-ink dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400"
              >
                <RotateCcw size={12} className={loadingAnalytics ? 'animate-spin' : ''} />
                <span>刷新图表</span>
              </button>
            </div>
          </div>

          {loadingAnalytics && !analyticsData ? (
            <div className="flex h-64 flex-col items-center justify-center gap-3">
              <Loader2 className="animate-spin text-brand dark:text-teal-400" size={32} />
              <p className="text-xs text-ink-muted dark:text-slate-400">正在生成艾宾浩斯记忆模型与天数统计图表...</p>
            </div>
          ) : analyticsError && !analyticsData ? (
            <div className="flex h-64 flex-col items-center justify-center gap-3 rounded-2xl border border-rose-200 bg-rose-50/50 p-6 text-center dark:border-rose-900/60 dark:bg-rose-950/20">
              <p className="text-sm font-semibold text-rose-700 dark:text-rose-400">
                数据加载未完成或请求超时
              </p>
              <p className="text-xs text-ink-muted dark:text-slate-400 max-w-sm">
                {analyticsError}
              </p>
              <button
                type="button"
                onClick={() => void loadAnalytics()}
                disabled={loadingAnalytics}
                className="mt-2 inline-flex items-center gap-2 rounded-xl bg-brand px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-brand-deep dark:bg-teal-600"
              >
                <RotateCcw size={14} className={loadingAnalytics ? 'animate-spin' : ''} />
                <span>重新加载数据与图表</span>
              </button>
            </div>
          ) : analyticsData ? (
            <VocabularyAnalyticsView
              data={analyticsData}
              onStartReview={() => setShowQuizModal(true)}
              onFilterStageWords={(stage) => {
                setStageFilter(stage)
                setTab('all')
                setCurrentView('words')
              }}
            />
          ) : (
            <div className="flex h-64 flex-col items-center justify-center gap-3 rounded-2xl border border-line bg-surface p-6 text-center dark:border-slate-800 dark:bg-slate-900">
              <p className="text-xs text-ink-muted dark:text-slate-400">正在准备艾宾浩斯记忆模型数据...</p>
              <button
                type="button"
                onClick={() => void loadAnalytics()}
                className="inline-flex items-center gap-2 rounded-xl bg-brand px-4 py-2 text-xs font-semibold text-white hover:bg-brand-deep"
              >
                <RotateCcw size={14} />
                <span>立即加载统计图表</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* 弹窗 1：添加 / 编辑单词 */}
      {showAddModal && (
        <WordEditModal
          initial={editingWord}
          categories={derivedStats.categories}
          onClose={() => {
            setShowAddModal(false)
            setEditingWord(null)
          }}
          onSaved={() => {
            setShowAddModal(false)
            setEditingWord(null)
            refreshAll()
          }}
        />
      )}

      {/* 弹窗 2：批量导入生词 */}
      {showBatchModal && (
        <BatchImportModal
          categories={derivedStats.categories}
          onClose={() => setShowBatchModal(false)}
          onImported={() => {
            setShowBatchModal(false)
            refreshAll()
          }}
        />
      )}

      {/* 弹窗 2.5：Word 文档黄色高亮生词导入 */}
      {showWordModal && (
        <WordImportModal
          categories={derivedStats.categories}
          onClose={() => setShowWordModal(false)}
          onImported={() => {
            setShowWordModal(false)
            refreshAll()
          }}
          onPlayAudio={handlePlayWord}
        />
      )}

      {/* 弹窗 3：成果检测测验模块（英译汉 + 汉译英拼写默写） */}
      {showQuizModal && (
        <QuizModal
          allWords={words}
          selectedWords={words.filter((w) => selectedIds.includes(w.id))}
          dueWords={words.filter((w) => isWordDueToday(w))}
          mistakeWords={words.filter((w) => w.mistake_count > 0)}
          onClose={() => {
            setShowQuizModal(false)
            refreshAll()
          }}
        />
      )}

      {/* 弹窗 4：闪卡刷词沉浸模式 */}
      {showFlashcardModal && (
        <FlashcardModal
          words={filteredWords.length > 0 ? filteredWords : words}
          onClose={() => {
            setShowFlashcardModal(false)
            refreshAll()
          }}
        />
      )}

      {/* 弹窗 5：管理员分发单词词库给其他指定用户 */}
      {showDistributeModal && (
        <DistributeVocabularyModal
          words={words}
          selectedWordIds={selectedIds}
          categories={derivedStats.categories}
          initialDate={distributeInitialDate}
          onClose={() => {
            setShowDistributeModal(false)
            setDistributeInitialDate(null)
          }}
          onSuccess={() => {
            refreshAll()
          }}
        />
      )}
    </div>
  )
}

// ──────────────────────────────────────────────────────────────────────
// 子组件：管理员分发单词词库给其他指定用户弹窗
// ──────────────────────────────────────────────────────────────────────
function DistributeVocabularyModal({
  words,
  selectedWordIds,
  categories,
  initialDate,
  onClose,
  onSuccess,
}: {
  words: VocabularyWord[]
  selectedWordIds: number[]
  categories: string[]
  initialDate?: string | null
  onClose: () => void
  onSuccess: () => void
}) {
  const me = getStoredUser()
  const [users, setUsers] = useState<AdminUser[]>([])
  const [loadingUsers, setLoadingUsers] = useState(true)

  // 按日期归类列表
  const availableDates = useMemo(() => {
    const map = new Map<string, number>()
    for (const w of words) {
      const dk = formatWordDateKey(w.created_at)
      map.set(dk, (map.get(dk) || 0) + 1)
    }
    const dates = Array.from(map.keys()).sort((a, b) => b.localeCompare(a))
    return dates.map((dk) => ({
      dateKey: dk,
      title: formatDateGroupTitle(dk),
      count: map.get(dk) || 0,
    }))
  }, [words])

  const [mode, setMode] = useState<'date' | 'selected' | 'all' | 'category'>(() => {
    if (initialDate) return 'date'
    if (selectedWordIds.length > 0) return 'selected'
    return availableDates.length > 0 ? 'date' : 'all'
  })
  const [filterDate, setFilterDate] = useState<string>(() => {
    if (initialDate) return initialDate
    if (availableDates.length > 0) return availableDates[0].dateKey
    return todayISO()
  })
  const [filterCat, setFilterCat] = useState<string>(categories[0] || '默认')
  const [targetCategory, setTargetCategory] = useState('')
  const [overwriteExisting, setOverwriteExisting] = useState(false)

  const [selectedUserIds, setSelectedUserIds] = useState<number[]>([])
  const [searchUser, setSearchUser] = useState('')

  const [submitting, setSubmitting] = useState(false)
  const [result, setResult] = useState<VocabularyDistributeResult | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    if (initialDate) {
      setFilterDate(initialDate)
      setMode('date')
    }
  }, [initialDate])

  useEffect(() => {
    let active = true
    setLoadingUsers(true)
    api.fetchUsers()
      .then((data) => {
        if (active) setUsers(data || [])
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : '获取用户列表失败')
      })
      .finally(() => {
        if (active) setLoadingUsers(false)
      })
    return () => {
      active = false
    }
  }, [])

  const activeUsers = useMemo(() => {
    return users.filter((u) => u.is_active && u.id !== me?.id)
  }, [users, me?.id])

  const filteredUsers = useMemo(() => {
    const q = searchUser.trim().toLowerCase()
    if (!q) return activeUsers
    return activeUsers.filter(
      (u) => u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q)
    )
  }, [activeUsers, searchUser])

  const wordsToDistribute = useMemo(() => {
    if (mode === 'selected') {
      return words.filter((w) => selectedWordIds.includes(w.id))
    }
    if (mode === 'date') {
      return words.filter((w) => {
        const dk = formatWordDateKey(w.created_at)
        return dk === filterDate
      })
    }
    if (mode === 'category') {
      return words.filter((w) => w.category === filterCat)
    }
    return words
  }, [mode, words, selectedWordIds, filterDate, filterCat])

  const toggleUser = (uid: number) => {
    setSelectedUserIds((prev) =>
      prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid]
    )
  }

  const handleSelectAllUsers = () => {
    setSelectedUserIds(filteredUsers.map((u) => u.id))
  }

  const handleClearUsers = () => {
    setSelectedUserIds([])
  }

  const handleDistribute = async () => {
    if (wordsToDistribute.length === 0) {
      setError('当前所选范围内没有可分发的单词')
      return
    }
    if (selectedUserIds.length === 0) {
      setError('请至少勾选一个分发目标用户')
      return
    }

    try {
      setSubmitting(true)
      setError('')
      const payload: VocabularyDistributePayload = {
        user_ids: selectedUserIds,
        word_ids: mode === 'selected' ? selectedWordIds : undefined,
        date_filter: mode === 'date' ? filterDate : undefined,
        category_filter: mode === 'category' ? filterCat : undefined,
        target_category: targetCategory.trim() || undefined,
        overwrite_existing: overwriteExisting,
      }
      const res = await api.distributeWords(payload)
      setResult(res)
      onSuccess()
    } catch (err) {
      setError(err instanceof Error ? err.message : '分发词库失败，请重试')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-2 sm:p-4 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="flex max-h-[92vh] w-full max-w-2xl flex-col rounded-2xl border border-line bg-surface shadow-2xl overflow-hidden dark:border-slate-800 dark:bg-slate-900">
        {/* 标题栏 */}
        <div className="flex items-center justify-between border-b border-line px-4 sm:px-6 py-3.5 sm:py-4 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="rounded-lg bg-purple-100 p-2 text-purple-700 dark:bg-purple-950/70 dark:text-purple-300">
              <Send size={18} />
            </div>
            <div>
              <h2 className="text-sm sm:text-base font-bold text-ink dark:text-slate-100">
                管理员词库分发
              </h2>
              <p className="text-[11px] sm:text-xs text-ink-muted dark:text-slate-400">
                将指定生词或整个分类词库一键同步至其他学员账号
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-ink-muted hover:bg-surface-muted hover:text-ink dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X size={18} />
          </button>
        </div>

        {/* 主体滚动区 */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-4 sm:py-5 space-y-4 sm:space-y-5 text-xs">
          {result ? (
            /* 分发成功成果展示 */
            <div className="space-y-4">
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/80 p-4 text-emerald-800 dark:border-emerald-800/60 dark:bg-emerald-950/30 dark:text-emerald-200">
                <div className="flex items-center gap-2">
                  <CheckCircle2 size={18} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <p className="font-semibold text-sm">词库分发完成</p>
                </div>
                <p className="mt-1.5 text-xs text-emerald-700 dark:text-emerald-300 leading-relaxed">
                  {result.message}
                </p>
              </div>

              {/* 核心指标卡片（移动端2x2网格，平板/桌面端4列横排） */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-2.5 text-center">
                <div className="rounded-lg border border-line bg-paper/60 p-2.5 dark:border-slate-800 dark:bg-slate-800/40">
                  <span className="text-[11px] text-ink-muted dark:text-slate-400">分发词数</span>
                  <p className="mt-1 text-lg font-bold font-mono text-ink dark:text-slate-100">
                    {result.source_words_count}
                  </p>
                </div>
                <div className="rounded-lg border border-line bg-paper/60 p-2.5 dark:border-slate-800 dark:bg-slate-800/40">
                  <span className="text-[11px] text-ink-muted dark:text-slate-400">接收用户</span>
                  <p className="mt-1 text-lg font-bold font-mono text-ink dark:text-slate-100">
                    {result.targets_count}
                  </p>
                </div>
                <div className="rounded-lg border border-line bg-paper/60 p-2.5 dark:border-slate-800 dark:bg-slate-800/40">
                  <span className="text-[11px] text-emerald-600 dark:text-emerald-400">总新增词数</span>
                  <p className="mt-1 text-lg font-bold font-mono text-emerald-600 dark:text-emerald-400">
                    +{result.total_created}
                  </p>
                </div>
                <div className="rounded-lg border border-line bg-paper/60 p-2.5 dark:border-slate-800 dark:bg-slate-800/40">
                  <span className="text-[11px] text-amber-600 dark:text-amber-400">跳过已有</span>
                  <p className="mt-1 text-lg font-bold font-mono text-amber-600 dark:text-amber-400">
                    {result.total_skipped}
                  </p>
                </div>
              </div>

              {/* 接收用户明细清单 */}
              <div className="space-y-1.5">
                <p className="font-semibold text-ink dark:text-slate-200">目标用户分发明细：</p>
                <div className="max-h-48 overflow-y-auto rounded-xl border border-line divide-y divide-line/60 bg-paper/40 dark:border-slate-800 dark:divide-slate-800 dark:bg-slate-800/20">
                  {result.targets.map((t) => (
                    <div key={t.user_id} className="flex items-center justify-between p-3 text-xs">
                      <div>
                        <span className="font-medium text-ink dark:text-slate-200">{t.name}</span>
                        <span className="ml-2 text-[11px] text-ink-muted dark:text-slate-400 font-mono">
                          {t.email}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 text-[11px] font-mono">
                        {t.created_count > 0 && (
                          <span className="rounded bg-emerald-50 px-1.5 py-0.5 font-semibold text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
                            新增 {t.created_count}
                          </span>
                        )}
                        {t.updated_count > 0 && (
                          <span className="rounded bg-blue-50 px-1.5 py-0.5 font-semibold text-blue-700 dark:bg-blue-950 dark:text-blue-300">
                            更新 {t.updated_count}
                          </span>
                        )}
                        {t.skipped_count > 0 && (
                          <span className="rounded bg-amber-50 px-1.5 py-0.5 font-medium text-amber-700 dark:bg-amber-950 dark:text-amber-300">
                            跳过 {t.skipped_count}
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            /* 分发配置表单 */
            <>
              {error && (
                <div className="flex items-center gap-2 rounded-xl bg-semantic-danger/10 p-3 text-xs text-semantic-danger">
                  <AlertTriangle size={15} className="shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              {/* 1. 分发生词范围选择 */}
              <div className="space-y-2">
                <label className="font-semibold text-ink dark:text-slate-200 flex items-center justify-between">
                  <span>1. 选择要分发的生词范围</span>
                  <span className="text-[11px] font-normal text-ink-muted dark:text-slate-400">
                    当前待分发：<strong className="text-brand dark:text-teal-400 font-bold">{wordsToDistribute.length}</strong> 个生词
                  </span>
                </label>
                <div
                  className={`grid gap-2 ${
                    selectedWordIds.length > 0 ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-1 sm:grid-cols-3'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setMode('date')}
                    className={`flex flex-col items-start rounded-xl border p-3 text-left transition-all ${
                      mode === 'date'
                        ? 'border-brand bg-brand-soft/50 shadow-2xs dark:border-teal-600 dark:bg-teal-950/40'
                        : 'border-line bg-paper/40 hover:bg-surface dark:border-slate-800'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 font-bold text-ink dark:text-slate-200">
                      <CalendarDays size={14} className="text-brand dark:text-teal-400" />
                      <span>按录入日期</span>
                    </div>
                    <span className="text-[11px] text-ink-muted dark:text-slate-400 mt-0.5">
                      {availableDates.length > 0 ? `${availableDates.length} 个日期可选` : '按每日生词分发'}
                    </span>
                  </button>

                  {selectedWordIds.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setMode('selected')}
                      className={`flex flex-col items-start rounded-xl border p-3 text-left transition-all ${
                        mode === 'selected'
                          ? 'border-brand bg-brand-soft/50 shadow-2xs dark:border-teal-600 dark:bg-teal-950/40'
                          : 'border-line bg-paper/40 hover:bg-surface dark:border-slate-800'
                      }`}
                    >
                      <span className="font-bold text-ink dark:text-slate-200">当前选中的生词</span>
                      <span className="text-[11px] text-ink-muted dark:text-slate-400 mt-0.5">
                        {selectedWordIds.length} 个单词
                      </span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setMode('all')}
                    className={`flex flex-col items-start rounded-xl border p-3 text-left transition-all ${
                      mode === 'all'
                        ? 'border-brand bg-brand-soft/50 shadow-2xs dark:border-teal-600 dark:bg-teal-950/40'
                        : 'border-line bg-paper/40 hover:bg-surface dark:border-slate-800'
                    }`}
                  >
                    <span className="font-bold text-ink dark:text-slate-200">全部生词词库</span>
                    <span className="text-[11px] text-ink-muted dark:text-slate-400 mt-0.5">
                      全库共 {words.length} 词
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setMode('category')}
                    className={`flex flex-col items-start rounded-xl border p-3 text-left transition-all ${
                      mode === 'category'
                        ? 'border-brand bg-brand-soft/50 shadow-2xs dark:border-teal-600 dark:bg-teal-950/40'
                        : 'border-line bg-paper/40 hover:bg-surface dark:border-slate-800'
                    }`}
                  >
                    <span className="font-bold text-ink dark:text-slate-200">按分类分发</span>
                    <span className="text-[11px] text-ink-muted dark:text-slate-400 mt-0.5">
                      选择指定分类
                    </span>
                  </button>
                </div>

                {/* 按日期分发时的选择与快捷标签 */}
                {mode === 'date' && (
                  <div className="rounded-xl border border-line bg-surface-muted/40 p-3 space-y-2 dark:border-slate-800 dark:bg-slate-800/30">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-ink-muted font-medium">选择分发日期：</span>
                        <select
                          value={filterDate}
                          onChange={(e) => setFilterDate(e.target.value)}
                          className="rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-mono text-ink outline-none focus:border-brand dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                        >
                          {availableDates.map((d) => (
                            <option key={d.dateKey} value={d.dateKey}>
                              {d.title} ({d.dateKey}) — 共 {d.count} 词
                            </option>
                          ))}
                        </select>
                      </div>
                      <span className="text-[11px] text-ink-faint">
                        该日生词：<strong className="text-brand dark:text-teal-400">{wordsToDistribute.length}</strong> 词
                      </span>
                    </div>

                    {availableDates.length > 1 && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-1">
                        <span className="text-[10px] text-ink-muted">快捷切换：</span>
                        {availableDates.slice(0, 5).map((d) => (
                          <button
                            key={d.dateKey}
                            type="button"
                            onClick={() => setFilterDate(d.dateKey)}
                            className={`rounded-md px-2 py-0.5 text-2xs font-mono transition-colors ${
                              filterDate === d.dateKey
                                ? 'bg-brand text-white font-semibold dark:bg-teal-600'
                                : 'bg-surface border border-line/60 text-ink-muted hover:border-brand/40 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-300'
                            }`}
                          >
                            {d.dateKey} ({d.count})
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {mode === 'category' && (
                  <div className="flex items-center gap-2 pt-1.5">
                    <span className="text-ink-muted">指定分类：</span>
                    <select
                      value={filterCat}
                      onChange={(e) => setFilterCat(e.target.value)}
                      className="rounded-lg border border-line bg-surface px-3 py-1.5 text-xs text-ink outline-none focus:border-brand dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                    >
                      {categories.map((c) => (
                        <option key={c} value={c}>
                          {c} ({words.filter((w) => w.category === c).length} 词)
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {/* 代表生词小标签预览 */}
                {wordsToDistribute.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-line/60 bg-paper/30 p-2.5 dark:border-slate-800 dark:bg-slate-800/30">
                    <span className="text-[10px] text-ink-muted dark:text-slate-500 font-medium">预览：</span>
                    {wordsToDistribute.slice(0, 8).map((w) => (
                      <span
                        key={w.id}
                        className="rounded bg-surface px-1.5 py-0.5 font-mono text-[10px] text-ink-soft border border-line/60 dark:bg-slate-900 dark:text-slate-300 dark:border-slate-700"
                      >
                        {w.word}
                      </span>
                    ))}
                    {wordsToDistribute.length > 8 && (
                      <span className="text-[10px] text-ink-muted font-mono">
                        +{wordsToDistribute.length - 8} 词...
                      </span>
                    )}
                  </div>
                )}
              </div>

              {/* 2. 目标分类设置 & 冲突选项 */}
              <div className="space-y-3 rounded-xl border border-line bg-paper/40 p-3.5 dark:border-slate-800 dark:bg-slate-800/30">
                <div className="space-y-1.5">
                  <label className="font-semibold text-ink dark:text-slate-200">
                    2. 接收用户词库分类（可选）
                  </label>
                  <input
                    type="text"
                    value={targetCategory}
                    onChange={(e) => setTargetCategory(e.target.value)}
                    placeholder="留空则保持单词原有分类；也可填入统一新分类（如：考研核心词库）"
                    className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-xs text-ink placeholder:text-ink-faint outline-none focus:border-brand dark:border-slate-700 dark:bg-slate-850 dark:text-slate-200"
                  />
                </div>

                <div className="pt-1">
                  <label className="flex items-center gap-2 cursor-pointer text-ink dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={overwriteExisting}
                      onChange={(e) => setOverwriteExisting(e.target.checked)}
                      className="h-4 w-4 rounded border-line text-brand focus:ring-brand dark:border-slate-700"
                    />
                    <span className="font-medium text-xs">
                      覆盖更新目标用户已有同名生词的释义与例句
                    </span>
                  </label>
                  <p className="mt-0.5 pl-6 text-[11px] text-ink-muted dark:text-slate-400">
                    默认不勾选：仅添加目标用户词库中尚不存在的生词，不破坏用户已有的背诵记忆进度与个人笔记。
                  </p>
                </div>
              </div>

              {/* 3. 选择接收目标用户 */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="font-semibold text-ink dark:text-slate-200 flex items-center gap-2">
                    <Users size={14} className="text-brand dark:text-teal-400" />
                    <span>3. 选择接收目标用户</span>
                    {selectedUserIds.length > 0 && (
                      <span className="rounded-full bg-brand/10 px-2 py-0.2 text-[10px] font-bold text-brand dark:bg-teal-950 dark:text-teal-300">
                        已选 {selectedUserIds.length} 位用户
                      </span>
                    )}
                  </label>
                  <div className="flex items-center gap-2 text-2xs">
                    <button
                      type="button"
                      onClick={handleSelectAllUsers}
                      className="text-brand hover:underline dark:text-teal-400"
                    >
                      全选当前
                    </button>
                    <span className="text-line">|</span>
                    <button
                      type="button"
                      onClick={handleClearUsers}
                      className="text-ink-muted hover:text-ink dark:text-slate-400"
                    >
                      清空选择
                    </button>
                  </div>
                </div>

                {/* 搜索框 */}
                <div className="relative">
                  <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-faint" />
                  <input
                    type="text"
                    value={searchUser}
                    onChange={(e) => setSearchUser(e.target.value)}
                    placeholder="搜索接收用户姓名或邮箱..."
                    className="w-full rounded-lg border border-line bg-surface py-2 pl-8 pr-3 text-xs text-ink placeholder:text-ink-faint outline-none focus:border-brand dark:border-slate-700 dark:bg-slate-850 dark:text-slate-200"
                  />
                </div>

                {/* 用户勾选列表 */}
                <div className="max-h-48 overflow-y-auto rounded-xl border border-line divide-y divide-line/60 bg-surface dark:border-slate-800 dark:divide-slate-800 dark:bg-slate-850">
                  {loadingUsers ? (
                    <div className="flex h-28 items-center justify-center gap-2 text-ink-muted">
                      <Loader2 size={16} className="animate-spin text-brand" />
                      <span>正在加载用户名单...</span>
                    </div>
                  ) : filteredUsers.length === 0 ? (
                    <div className="py-8 text-center text-ink-muted">
                      未找到可选的目标用户
                    </div>
                  ) : (
                    filteredUsers.map((u) => {
                      const isSelected = selectedUserIds.includes(u.id)
                      return (
                        <div
                          key={u.id}
                          onClick={() => toggleUser(u.id)}
                          className={`flex items-center justify-between p-3 cursor-pointer transition-colors ${
                            isSelected
                              ? 'bg-brand-soft/40 dark:bg-teal-950/40'
                              : 'hover:bg-surface-muted/60 dark:hover:bg-slate-800/60'
                          }`}
                        >
                          <div className="flex items-center gap-3">
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => {}}
                              className="h-4 w-4 rounded border-line text-brand focus:ring-brand"
                            />
                            <div>
                              <div className="flex items-center gap-2">
                                <span className="font-semibold text-ink dark:text-slate-100">{u.name}</span>
                                {u.is_admin && (
                                  <span className="rounded bg-purple-100 px-1.5 py-0.2 text-[9px] font-bold text-purple-700 dark:bg-purple-950 dark:text-purple-300">
                                    管理员
                                  </span>
                                )}
                              </div>
                              <span className="text-[11px] text-ink-muted dark:text-slate-400 font-mono">
                                {u.email}
                              </span>
                            </div>
                          </div>

                          <div className="text-[11px] text-ink-faint dark:text-slate-500 font-mono">
                            用户 #{u.id}
                          </div>
                        </div>
                      )
                    })
                  )}
                </div>
              </div>
            </>
          )}
        </div>

        {/* 底部按钮栏 */}
        <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2 sm:gap-2.5 border-t border-line px-4 sm:px-6 py-3.5 sm:py-4 dark:border-slate-800">
          {result ? (
            <button
              type="button"
              onClick={onClose}
              className="w-full sm:w-auto rounded-xl bg-brand px-5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-brand-deep dark:bg-teal-600"
            >
              完成并关闭
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={onClose}
                className="w-full sm:w-auto rounded-xl border border-line bg-surface px-4 py-2 text-xs font-medium text-ink hover:bg-surface-muted dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
              >
                取消
              </button>
              <button
                type="button"
                disabled={submitting || selectedUserIds.length === 0 || wordsToDistribute.length === 0}
                onClick={() => void handleDistribute()}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl bg-brand px-5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-brand-deep disabled:opacity-40 dark:bg-teal-600 dark:hover:bg-teal-500"
              >
                {submitting ? (
                  <>
                    <Loader2 size={14} className="animate-spin" />
                    <span>正在分发中...</span>
                  </>
                ) : (
                  <>
                    <Send size={14} />
                    <span>
                      确认分发给 {selectedUserIds.length} 位用户 ({wordsToDistribute.length} 词)
                    </span>
                  </>
                )}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

// ──────────────────────────────────────────────────────────────────────
// 子组件：添加 / 编辑生词表单弹窗
// ──────────────────────────────────────────────────────────────────────
function WordEditModal({
  initial,
  categories,
  onClose,
  onSaved,
}: {
  initial: VocabularyWord | null
  categories: string[]
  onClose: () => void
  onSaved: () => void
}) {
  const [word, setWord] = useState(initial?.word ?? '')
  const [phonetic, setPhonetic] = useState(initial?.phonetic ?? '')
  const [translation, setTranslation] = useState(initial?.translation ?? '')
  const [definitionEn, setDefinitionEn] = useState(initial?.definition_en ?? '')
  const [wordForms, setWordForms] = useState<WordFormItem[] | null>(initial?.word_forms ?? null)
  const [category, setCategory] = useState(initial?.category ?? '默认')
  const [newCat, setNewCat] = useState('')
  const [mnemonic, setMnemonic] = useState(initial?.mnemonic ?? '')
  const [exampleEn, setExampleEn] = useState(initial?.example_en ?? '')
  const [exampleZh, setExampleZh] = useState(initial?.example_zh ?? '')
  const [saving, setSaving] = useState(false)
  const [lookingUp, setLookingUp] = useState(false)
  const [error, setError] = useState('')

  const handleLookup = async () => {
    const raw = word.trim()
    if (!raw) return
    const w = lemmatizeWord(raw)
    if (w !== raw) {
      setWord(w)
    }
    try {
      setLookingUp(true)
      const res = await api.lookupDict(w)
      if (res.phonetic) {
        setPhonetic(res.phonetic)
      }
      if (res.translation && res.translation !== '暂无释义') {
        setTranslation(res.translation)
      }
      if (res.definition_en) {
        setDefinitionEn(res.definition_en)
      }
      if (res.word_forms) {
        setWordForms(res.word_forms)
      }
      if (res.example_en) {
        setExampleEn(res.example_en)
      }
      if (res.example_zh) {
        setExampleZh(res.example_zh)
      }
    } catch (e) {
      console.error('查词失败', e)
    } finally {
      setLookingUp(false)
    }
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!word.trim()) {
      setError('请输入英文单词')
      return
    }
    if (!translation.trim()) {
      setError('请输入中文释义')
      return
    }

    const rawWord = word.trim()
    const cleanWord = initial ? rawWord : lemmatizeWord(rawWord)
    const cat = (newCat.trim() || category.trim() || '默认').trim()
    const payload: VocabularyWordPayload = {
      word: cleanWord,
      phonetic: phonetic.trim() || null,
      translation: translation.trim(),
      definition_en: definitionEn.trim() || null,
      word_forms: wordForms,
      category: cat,
      mnemonic: mnemonic.trim() || null,
      example_en: exampleEn.trim() || null,
      example_zh: exampleZh.trim() || null,
    }

    try {
      setSaving(true)
      setError('')
      if (initial) {
        await api.updateWord(initial.id, payload)
      } else {
        await api.createWord(payload)
      }
      onSaved()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : '保存失败，请检查输入')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-2 sm:p-4 backdrop-blur-sm">
      <div className="flex max-h-[92vh] w-full max-w-lg flex-col rounded-2xl border border-line bg-surface p-4 sm:p-6 shadow-xl overflow-hidden dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between border-b border-line pb-3 dark:border-slate-800">
          <h2 className="text-base font-bold text-ink dark:text-slate-100">
            {initial ? '编辑生词' : '添加生词'}
          </h2>
          <button onClick={onClose} className="text-ink-muted hover:text-ink dark:hover:text-slate-200">
            <X size={16} />
          </button>
        </div>

        <form onSubmit={handleSave} className="flex-1 overflow-y-auto pr-1 mt-4 space-y-3.5">
          {error && (
            <div className="rounded-lg bg-semantic-danger/10 p-2.5 text-xs text-semantic-danger">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <div className="flex items-center justify-between">
                <label className="block text-xs font-medium text-ink-soft dark:text-slate-300">
                  英文单词 <span className="text-semantic-danger">*</span>
                </label>
                <button
                  type="button"
                  onClick={() => void handleLookup()}
                  disabled={lookingUp || !word.trim()}
                  className="inline-flex items-center gap-1 text-[11px] text-brand hover:underline disabled:opacity-40 dark:text-teal-400"
                  title="联网自动查询音标与带词性的高频释义"
                >
                  {lookingUp ? <Loader2 size={11} className="animate-spin" /> : <Sparkles size={11} />}
                  查词释义
                </button>
              </div>
              <input
                type="text"
                required
                autoFocus
                placeholder="如 ubiquitous"
                value={word}
                onChange={(e) => setWord(e.target.value)}
                onBlur={() => {
                  if (!initial && word.trim()) {
                    setWord(lemmatizeWord(word.trim()))
                  }
                }}
                className="mt-1 w-full rounded-lg border border-line bg-surface px-3 py-1.5 text-xs text-ink focus:border-brand focus:outline-none dark:border-slate-800 dark:bg-slate-800 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-ink-soft dark:text-slate-300">音标 (可选)</label>
              <input
                type="text"
                placeholder="如 /juːˈbɪkwɪtəs/"
                value={phonetic}
                onChange={(e) => setPhonetic(e.target.value)}
                className="mt-1 w-full rounded-lg border border-line bg-surface px-3 py-1.5 font-mono text-xs text-ink focus:border-brand focus:outline-none dark:border-slate-800 dark:bg-slate-800 dark:text-slate-100"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-ink-soft dark:text-slate-300">
              中文释义 <span className="text-semantic-danger">*</span>
            </label>
            <input
              type="text"
              required
              placeholder="如 adj. 无处不在的，普遍存在的"
              value={translation}
              onChange={(e) => setTranslation(e.target.value)}
              className="mt-1 w-full rounded-lg border border-line bg-surface px-3 py-1.5 text-xs text-ink focus:border-brand focus:outline-none dark:border-slate-800 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-ink-soft dark:text-slate-300">
              英英释义 (可选)
            </label>
            <input
              type="text"
              placeholder="如 (adj.) being present everywhere at once"
              value={definitionEn}
              onChange={(e) => setDefinitionEn(e.target.value)}
              className="mt-1 w-full rounded-lg border border-line bg-surface px-3 py-1.5 text-xs text-ink focus:border-brand focus:outline-none dark:border-slate-800 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>

          {wordForms && wordForms.length > 0 && (
            <div>
              <label className="block text-xs font-medium text-ink-soft dark:text-slate-300">
                常见词性转化 (自动匹配)
              </label>
              <div className="mt-1 flex flex-wrap gap-1.5 rounded-lg border border-line bg-surface-muted/40 p-2 dark:border-slate-800 dark:bg-slate-800/40">
                {wordForms.map((wf, idx) => (
                  <span
                    key={idx}
                    className="inline-flex items-center gap-1 rounded bg-surface px-2 py-0.5 text-xs text-ink shadow-2xs dark:bg-slate-800"
                  >
                    <span className="font-mono text-[10px] font-semibold text-brand dark:text-teal-300">{wf.pos}</span>
                    <span className="font-semibold text-ink dark:text-slate-100">{wf.word}</span>
                    <span className="text-[11px] text-ink-muted dark:text-slate-400">({wf.tran})</span>
                  </span>
                ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-ink-soft dark:text-slate-300">分类 / 词库标签</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="mt-1 w-full rounded-lg border border-line bg-surface px-3 py-1.5 text-xs text-ink focus:border-brand focus:outline-none dark:border-slate-800 dark:bg-slate-800 dark:text-slate-100"
              >
                {Array.from(new Set([...categories, '默认', 'CET-4', 'CET-6', '考研', '雅思', '托福', '专业日常'])).map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-ink-soft dark:text-slate-300">新增自定义分类</label>
              <input
                type="text"
                placeholder="填写自定义分类名称"
                value={newCat}
                onChange={(e) => setNewCat(e.target.value)}
                className="mt-1 w-full rounded-lg border border-line bg-surface px-3 py-1.5 text-xs text-ink focus:border-brand focus:outline-none dark:border-slate-800 dark:bg-slate-800 dark:text-slate-100"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-ink-soft dark:text-slate-300">
              💡 助记技巧 / 谐音 / 词根联想 (有助于记忆)
            </label>
            <input
              type="text"
              placeholder="如 ubi(到处) + quit(走) + ous -> 到处走的 -> 无处不在的"
              value={mnemonic}
              onChange={(e) => setMnemonic(e.target.value)}
              className="mt-1 w-full rounded-lg border border-line bg-surface px-3 py-1.5 text-xs text-ink focus:border-brand focus:outline-none dark:border-slate-800 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-ink-soft dark:text-slate-300">英文例句 (可选)</label>
            <textarea
              rows={2}
              placeholder="如 Smartphones have become ubiquitous in daily life."
              value={exampleEn}
              onChange={(e) => setExampleEn(e.target.value)}
              className="mt-1 w-full rounded-lg border border-line bg-surface px-3 py-1.5 text-xs text-ink focus:border-brand focus:outline-none dark:border-slate-800 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-ink-soft dark:text-slate-300">例句中文翻译 (可选)</label>
            <input
              type="text"
              placeholder="如 智能手机在日常生活中已变得无处不在。"
              value={exampleZh}
              onChange={(e) => setExampleZh(e.target.value)}
              className="mt-1 w-full rounded-lg border border-line bg-surface px-3 py-1.5 text-xs text-ink focus:border-brand focus:outline-none dark:border-slate-800 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-3">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-line px-4 py-2 text-xs font-medium text-ink hover:bg-surface-muted dark:border-slate-800 dark:text-slate-300"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-4 py-2 text-xs font-medium text-white shadow-sm hover:bg-brand-deep disabled:opacity-50 dark:bg-teal-600"
            >
              {saving && <Loader2 size={13} className="animate-spin" />}
              保存
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

// ──────────────────────────────────────────────────────────────────────
// 子组件：批量导入生词弹窗
// ──────────────────────────────────────────────────────────────────────
function BatchImportModal({
  categories,
  onClose,
  onImported,
}: {
  categories: string[]
  onClose: () => void
  onImported: () => void
}) {
  const [rawText, setRawText] = useState('')
  const [category, setCategory] = useState('默认')
  const [importing, setImporting] = useState(false)
  const [error, setError] = useState('')

  const parsedWords = useMemo(() => {
    const lines = rawText.split('\n')
    const list: VocabularyWordPayload[] = []

    for (const rawLine of lines) {
      const line = rawLine.trim()
      if (!line) continue

      let word = ''
      let phonetic: string | null = null
      let translation = ''

      const phoneticMatch = line.match(/\/(.*?)\//)
      let remaining = line
      if (phoneticMatch) {
        phonetic = `/${phoneticMatch[1]}/`
        remaining = line.replace(phoneticMatch[0], ' ')
      }

      if (remaining.includes('\t')) {
        const parts = remaining.split('\t')
        word = parts[0].trim()
        translation = parts.slice(1).join(' ').trim()
      } else if (remaining.includes('---')) {
        const parts = remaining.split('---')
        word = parts[0].trim()
        translation = parts.slice(1).join(' ').trim()
      } else if (remaining.includes(' - ')) {
        const parts = remaining.split(' - ')
        word = parts[0].trim()
        translation = parts.slice(1).join(' ').trim()
      } else {
        const spaceIdx = remaining.search(/\s+/)
        if (spaceIdx > 0) {
          word = remaining.substring(0, spaceIdx).trim()
          translation = remaining.substring(spaceIdx).trim()
        } else {
          word = remaining
          translation = '待补充释义'
        }
      }

      if (word) {
        const lemma = lemmatizeWord(word)
        list.push({
          word: lemma,
          phonetic,
          translation: translation || '待补充释义',
          category,
        })
      }
    }
    return list
  }, [rawText, category])

  const handleImport = async () => {
    if (!parsedWords.length) {
      setError('没有解析出有效单词，请检查输入格式')
      return
    }

    try {
      setImporting(true)
      setError('')
      await api.createWordsBatch(parsedWords)
      onImported()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : '批量导入失败')
    } finally {
      setImporting(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-2 sm:p-4 backdrop-blur-sm">
      <div className="flex max-h-[92vh] w-full max-w-lg flex-col rounded-2xl border border-line bg-surface p-4 sm:p-6 shadow-xl overflow-hidden dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between border-b border-line pb-3 dark:border-slate-800">
          <h2 className="text-base font-bold text-ink dark:text-slate-100">批量导入生词</h2>
          <button onClick={onClose} className="text-ink-muted hover:text-ink dark:hover:text-slate-200">
            <X size={16} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto pr-1 mt-4 space-y-3">
          {error && (
            <div className="rounded-lg bg-semantic-danger/10 p-2.5 text-xs text-semantic-danger">
              {error}
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-ink-soft dark:text-slate-300">
              指定导入分类
            </label>
            <input
              type="text"
              list="batch-categories-list"
              placeholder="如 考研核心词 / 四级真题 / 默认"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="mt-1 w-full rounded-lg border border-line bg-surface px-3 py-1.5 text-xs text-ink focus:border-brand focus:outline-none dark:border-slate-800 dark:bg-slate-800 dark:text-slate-100"
            />
            <datalist id="batch-categories-list">
              {categories.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </div>

          <div>
            <div className="flex items-center justify-between">
              <label className="block text-xs font-medium text-ink-soft dark:text-slate-300">
                粘贴单词文本（每行一条）
              </label>
              <span className="text-[11px] text-ink-muted dark:text-slate-400">
                支持：<code className="font-mono">word 释义</code> 或 <code className="font-mono">word /音标/ 释义</code>
              </span>
            </div>
            <textarea
              rows={8}
              placeholder={`resilience /rɪˈzɪliəns/ n. 韧性，弹力\nconspicuous adj. 显眼的，引人注目的\ninevitable 不可避免的`}
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-line bg-surface p-3 font-mono text-xs text-ink focus:border-brand focus:outline-none dark:border-slate-800 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>

          <div className="rounded-lg bg-surface-muted/70 p-2.5 text-xs text-ink-soft dark:bg-slate-800/60 dark:text-slate-300">
            已成功识别 <span className="font-bold text-brand dark:text-teal-300">{parsedWords.length}</span> 个单词。
            {parsedWords.length > 0 && (
              <span className="ml-1 text-ink-muted">
                (首词: {parsedWords[0].word} → {parsedWords[0].translation})
              </span>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              onClick={onClose}
              className="rounded-lg border border-line px-4 py-2 text-xs font-medium text-ink hover:bg-surface-muted dark:border-slate-800 dark:text-slate-300"
            >
              取消
            </button>
            <button
              onClick={() => void handleImport()}
              disabled={importing || parsedWords.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-4 py-2 text-xs font-medium text-white shadow-sm hover:bg-brand-deep disabled:opacity-50 dark:bg-teal-600"
            >
              {importing && <Loader2 size={13} className="animate-spin" />}
              立即导入 {parsedWords.length > 0 ? `(${parsedWords.length})` : ''}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

// ──────────────────────────────────────────────────────────────────────
// 子组件：Word (.docx) 阅读文档高亮生词导入弹窗
// ──────────────────────────────────────────────────────────────────────
function WordImportModal({
  categories,
  onClose,
  onImported,
  onPlayAudio,
}: {
  categories: string[]
  onClose: () => void
  onImported: () => void
  onPlayAudio?: (word: string) => void
}) {
  const [activeTab, setActiveTab] = useState<'upload' | 'paste'>('upload')
  const [file, setFile] = useState<File | null>(null)
  const [rawText, setRawText] = useState('')
  const [category, setCategory] = useState('阅读积累')
  const [isParsing, setIsParsing] = useState(false)
  const [isImporting, setIsImporting] = useState(false)
  const [error, setError] = useState('')
  const [parsedWords, setParsedWords] = useState<WordDocParsedItem[]>([])
  const [isDragging, setIsDragging] = useState(false)

  const handleStartParse = async () => {
    setError('')
    if (activeTab === 'upload' && !file) {
      setError('请选择或拖拽包含黄色高亮生词的 Word (.docx) 文件')
      return
    }
    if (activeTab === 'paste' && !rawText.trim()) {
      setError('请粘贴包含黄色高亮标记或富文本的阅读内容')
      return
    }

    try {
      setIsParsing(true)
      const res = await api.parseWordDoc(
        activeTab === 'upload' ? file : null,
        activeTab === 'paste' ? rawText : undefined,
        category.trim() || '阅读积累',
      )
      if (!res.words || res.words.length === 0) {
        setError('未在文档中识别到黄色高亮标注的生词，请确认 Word 中的高亮颜色为黄色')
      } else {
        setParsedWords(res.words.map((w) => ({ ...w, word: lemmatizeWord(w.word), selected: true })))
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : '解析 Word 文档失败')
    } finally {
      setIsParsing(false)
    }
  }

  const toggleSelectOne = (idx: number) => {
    setParsedWords((prev) =>
      prev.map((item, i) => (i === idx ? { ...item, selected: !item.selected } : item)),
    )
  }

  const toggleSelectAll = (select: boolean) => {
    setParsedWords((prev) => prev.map((item) => ({ ...item, selected: select })))
  }

  const updateItemTranslation = (idx: number, trans: string) => {
    setParsedWords((prev) =>
      prev.map((item, i) => (i === idx ? { ...item, translation: trans } : item)),
    )
  }

  const deleteItem = (idx: number) => {
    setParsedWords((prev) => prev.filter((_, i) => i !== idx))
  }

  const handleConfirmImport = async () => {
    const toImport = parsedWords.filter((w) => w.selected)
    if (toImport.length === 0) {
      setError('请至少勾选一个要导入的生词')
      return
    }

    try {
      setIsImporting(true)
      setError('')
      const payload: VocabularyWordPayload[] = toImport.map((item) => ({
        word: item.word,
        phonetic: item.phonetic,
        translation: item.translation,
        definition_en: item.definition_en,
        word_forms: item.word_forms,
        category: item.category || category || '阅读积累',
        example_en: item.example_en,
        example_zh: item.example_zh,
        mnemonic: null,
      }))
      await api.createWordsBatch(payload)
      onImported()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : '批量导入生词库失败')
    } finally {
      setIsImporting(false)
    }
  }

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault()
    setIsDragging(false)
    const droppedFile = e.dataTransfer.files?.[0]
    if (droppedFile) {
      if (droppedFile.name.toLowerCase().endsWith('.docx')) {
        setFile(droppedFile)
        setError('')
      } else {
        setError('仅支持 .docx 格式的 Microsoft Word 文档')
      }
    }
  }

  const selectedCount = parsedWords.filter((w) => w.selected).length

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-2 sm:p-4 backdrop-blur-sm">
      <div
        className={`w-full max-h-[92vh] flex flex-col rounded-2xl border border-line bg-surface shadow-2xl transition-all overflow-hidden dark:border-slate-800 dark:bg-slate-900 ${
          parsedWords.length > 0 ? 'max-w-3xl' : 'max-w-lg'
        }`}
      >
        {/* 顶部标题栏 */}
        <div className="flex items-center justify-between border-b border-line px-4 sm:px-6 py-3 sm:py-4 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-500/10 text-amber-600 dark:text-amber-400">
              <FileText size={18} />
            </div>
            <div>
              <h2 className="text-xs sm:text-sm font-bold text-ink dark:text-slate-100">
                Word 阅读生词导入（黄色高亮识别）
              </h2>
              <p className="text-[10px] sm:text-[11px] text-ink-muted dark:text-slate-400">
                自动提取 Word 阅读题中黄色高亮生词、保留文章语境，并智能联网匹配带词性的高频释义
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1 text-ink-muted hover:bg-surface-muted hover:text-ink dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X size={16} />
          </button>
        </div>

        {/* 错误提示 */}
        {error && (
          <div className="mx-4 sm:mx-6 mt-3 rounded-lg bg-semantic-danger/10 p-2.5 text-xs text-semantic-danger">
            {error}
          </div>
        )}

        {/* 主体区域 */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-3.5 sm:py-4">
          {parsedWords.length === 0 ? (
            <div className="space-y-4">
              {/* 导入模式切换 Tab */}
              <div className="flex rounded-lg border border-line bg-surface-muted/50 p-1 text-xs dark:border-slate-800 dark:bg-slate-800/40">
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('upload')
                    setError('')
                  }}
                  className={`flex-1 rounded-md py-1.5 font-medium transition-colors ${
                    activeTab === 'upload'
                      ? 'bg-surface text-ink shadow-sm dark:bg-slate-800 dark:text-slate-100'
                      : 'text-ink-muted hover:text-ink dark:text-slate-400'
                  }`}
                >
                  上传 Word 文档 (.docx)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('paste')
                    setError('')
                  }}
                  className={`flex-1 rounded-md py-1.5 font-medium transition-colors ${
                    activeTab === 'paste'
                      ? 'bg-surface text-ink shadow-sm dark:bg-slate-800 dark:text-slate-100'
                      : 'text-ink-muted hover:text-ink dark:text-slate-400'
                  }`}
                >
                  直接粘贴富文本 / 高亮文字
                </button>
              </div>

              {/* 上传 Tab */}
              {activeTab === 'upload' && (
                <div>
                  <div
                    onDragOver={(e) => {
                      e.preventDefault()
                      setIsDragging(true)
                    }}
                    onDragLeave={() => setIsDragging(false)}
                    onDrop={handleDrop}
                    className={`relative flex flex-col items-center justify-center rounded-xl border-2 border-dashed p-6 text-center transition-colors ${
                      isDragging
                        ? 'border-brand bg-brand/5 dark:border-teal-400 dark:bg-teal-950/20'
                        : 'border-line hover:border-brand/50 dark:border-slate-800'
                    }`}
                  >
                    <input
                      type="file"
                      accept=".docx"
                      onChange={(e) => {
                        const f = e.target.files?.[0]
                        if (f) {
                          setFile(f)
                          setError('')
                        }
                      }}
                      className="absolute inset-0 cursor-pointer opacity-0"
                    />
                    <div className="flex h-12 w-12 items-center justify-center rounded-full bg-surface-muted dark:bg-slate-800">
                      <Upload size={22} className="text-ink-muted dark:text-slate-400" />
                    </div>
                    {file ? (
                      <div className="mt-3">
                        <p className="text-xs font-semibold text-brand dark:text-teal-300">
                          已选择：{file.name}
                        </p>
                        <p className="text-[11px] text-ink-muted dark:text-slate-400">
                          大小：{(file.size / 1024).toFixed(1)} KB · 点击或重新拖拽可更换
                        </p>
                      </div>
                    ) : (
                      <div className="mt-3">
                        <p className="text-xs font-medium text-ink dark:text-slate-200">
                          点击选择或将阅读题 Word 文档拖到此处
                        </p>
                        <p className="mt-1 text-[11px] text-ink-muted dark:text-slate-400">
                          支持 .docx 文件 · 自动扫描文本突出显示颜色为黄色（Yellow）的生词
                        </p>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* 粘贴 Tab */}
              {activeTab === 'paste' && (
                <div>
                  <div className="flex items-center justify-between">
                    <label className="block text-xs font-medium text-ink-soft dark:text-slate-300">
                      从 Word 复制富文本并在此粘贴 (Ctrl+V)
                    </label>
                    <span className="text-[11px] text-ink-muted">
                      也支持 Markdown <code className="font-mono text-amber-600">==标黄生词==</code>
                    </span>
                  </div>
                  <textarea
                    rows={7}
                    placeholder="在 Word 中按 Ctrl+C 复制包含黄色高亮标记的段落，直接在此处按 Ctrl+V 粘贴..."
                    value={rawText}
                    onChange={(e) => setRawText(e.target.value)}
                    className="mt-1.5 w-full rounded-lg border border-line bg-surface p-3 text-xs text-ink placeholder:text-ink-faint focus:border-brand focus:outline-none dark:border-slate-800 dark:bg-slate-800 dark:text-slate-100"
                  />
                </div>
              )}

              {/* 分类指定 */}
              <div>
                <label className="block text-xs font-medium text-ink-soft dark:text-slate-300">
                  归属词库分类
                </label>
                <input
                  type="text"
                  list="word-doc-categories"
                  placeholder="如 阅读积累 / 考研阅读 / 真题生词"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-line bg-surface px-3 py-1.5 text-xs text-ink focus:border-brand focus:outline-none dark:border-slate-800 dark:bg-slate-800 dark:text-slate-100"
                />
                <datalist id="word-doc-categories">
                  {categories.map((c) => (
                    <option key={c} value={c} />
                  ))}
                  <option value="阅读积累" />
                  <option value="考研核心" />
                  <option value="六级真题" />
                </datalist>
              </div>

              {/* 使用指南说明 */}
              <div className="rounded-xl border border-amber-200/60 bg-amber-50/50 p-3 text-[11px] leading-relaxed text-amber-900 dark:border-amber-900/40 dark:bg-amber-950/20 dark:text-amber-200">
                <p className="font-semibold text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                  <Sparkles size={13} />
                  标黄生词提取与词性释义匹配说明：
                </p>
                <ul className="mt-1 list-disc space-y-1 pl-4 text-ink-soft dark:text-slate-300">
                  <li>
                    在 Word 中做阅读理解题时，使用工具栏「<strong>文本突出显示颜色</strong>」选择<strong>黄色</strong>标出不认识的生词。
                  </li>
                  <li>
                    系统会自动截取单词所在的<strong>整句阅读语境</strong>并保存为原例句，助你加深场景记忆。
                  </li>
                  <li>
                    若你在高亮后附带手写了中文备注（如 <code className="rounded bg-amber-100 px-1 py-0.5 dark:bg-amber-900/60 font-mono">ubiquitous (无处不在)</code>），系统将优先参考你的标注，并结合词典高频词性（<code className="font-mono">n. / v. / adj. / adv.</code>）规范整合。
                  </li>
                </ul>
              </div>
            </div>
          ) : (
            /* 解析成功后的交互预览与微调确认列表 */
            <div className="space-y-3">
              {/* 汇总与批量操作条 */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-surface-muted/60 p-2.5 dark:bg-slate-800/50">
                <div className="flex items-center gap-2 text-xs">
                  <CheckCircle2 size={16} className="text-emerald-500" />
                  <span className="font-semibold text-ink dark:text-slate-200">
                    成功识别 {parsedWords.length} 个标黄生词
                  </span>
                  <span className="text-ink-muted dark:text-slate-400">
                    (已勾选 {selectedCount} 个)
                  </span>
                </div>

                <div className="flex items-center gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => toggleSelectAll(selectedCount !== parsedWords.length)}
                    className="font-medium text-brand hover:underline dark:text-teal-300"
                  >
                    {selectedCount === parsedWords.length ? '取消全选' : '全部勾选'}
                  </button>
                  <span className="text-line dark:text-slate-700">|</span>
                  <button
                    type="button"
                    onClick={() => {
                      setParsedWords([])
                      setError('')
                    }}
                    className="text-ink-muted hover:text-ink dark:hover:text-slate-200"
                  >
                    重新上传
                  </button>
                </div>
              </div>

              {/* 单词列表 */}
              <div className="max-h-[50vh] divide-y divide-line overflow-y-auto rounded-xl border border-line bg-surface dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
                {parsedWords.map((item, idx) => (
                  <div
                    key={`${item.word}-${idx}`}
                    className={`p-3 transition-colors ${
                      item.selected ? 'bg-surface dark:bg-slate-900' : 'bg-surface-muted/30 opacity-60 dark:bg-slate-950/40'
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      {/* 复选框 */}
                      <button
                        type="button"
                        onClick={() => toggleSelectOne(idx)}
                        className="mt-1 text-ink-muted hover:text-brand dark:hover:text-teal-300"
                      >
                        {item.selected ? (
                          <CheckSquare size={16} className="text-brand dark:text-teal-400" />
                        ) : (
                          <Square size={16} />
                        )}
                      </button>

                      <div className="flex-1 space-y-1.5">
                        {/* 单词 + 音标 + 发音 */}
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold text-ink dark:text-slate-100">
                            {item.word}
                          </span>
                          {item.phonetic && (
                            <span className="font-mono text-xs text-ink-muted dark:text-slate-400">
                              /{item.phonetic}/
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => onPlayAudio?.(item.word)}
                            className="rounded-full p-1 text-ink-faint transition-colors hover:bg-surface-muted hover:text-brand dark:hover:bg-slate-800 dark:hover:text-teal-300"
                            title="播放美音真人发音"
                          >
                            <Volume2 size={13} />
                          </button>
                          {item.user_note && (
                            <span className="rounded bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 dark:text-amber-300">
                              📝 原文批注: {item.user_note}
                            </span>
                          )}
                        </div>

                        {/* 中文释义（带词性，支持用户直接微调修改） */}
                        <div>
                          <label className="text-[10px] text-ink-muted dark:text-slate-500">
                            带词性释义（可直接修改）：
                          </label>
                          <input
                            type="text"
                            value={item.translation}
                            onChange={(e) => updateItemTranslation(idx, e.target.value)}
                            className="mt-0.5 w-full rounded border border-line bg-surface px-2.5 py-1 text-xs text-ink focus:border-brand focus:outline-none dark:border-slate-800 dark:bg-slate-800 dark:text-slate-100"
                          />
                        </div>

                        {/* 英英释义 */}
                        {item.definition_en && (
                          <div className="flex items-start gap-1.5 text-[11px] text-ink-soft dark:text-slate-300">
                            <span className="shrink-0 rounded bg-indigo-50 px-1 py-0.2 text-[10px] font-semibold text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300">
                              英英释义
                            </span>
                            <span className="pt-0.2">{item.definition_en}</span>
                          </div>
                        )}

                        {/* 常见词性转化 */}
                        {item.word_forms && item.word_forms.length > 0 && (
                          <div className="flex items-start gap-1.5 text-[11px] text-ink-soft dark:text-slate-300">
                            <span className="shrink-0 rounded bg-blue-50 px-1 py-0.2 text-[10px] font-semibold text-blue-700 dark:bg-blue-950/50 dark:text-blue-300">
                              词性转化
                            </span>
                            <div className="flex flex-wrap items-center gap-1 pt-0.5">
                              {item.word_forms.map((wf, wfIdx) => (
                                <span
                                  key={wfIdx}
                                  className="inline-flex items-center gap-0.5 rounded border border-line bg-surface px-1.5 py-0.2 text-[11px] dark:border-slate-800 dark:bg-slate-800"
                                >
                                  <span className="font-mono text-[10px] font-semibold text-brand dark:text-teal-300">
                                    {wf.pos}
                                  </span>
                                  <span className="font-medium text-ink dark:text-slate-100">{wf.word}</span>
                                  <span className="text-[10px] text-ink-muted dark:text-slate-400">({wf.tran})</span>
                                </span>
                              ))}
                            </div>
                          </div>
                        )}

                        {/* 权威例句与中文意思 */}
                        {item.example_en && (
                          <div className="rounded bg-surface-muted/60 p-2 text-[11px] text-ink-muted dark:bg-slate-800/50 dark:text-slate-400">
                            <p className="font-medium text-ink dark:text-slate-200">
                              <span className="font-semibold text-emerald-700 dark:text-emerald-400">📖 例句：</span>
                              {item.example_en}
                            </p>
                            {item.example_zh && (
                              <p className="mt-0.5 text-ink-muted dark:text-slate-400">
                                中文：{item.example_zh}
                              </p>
                            )}
                          </div>
                        )}

                        {/* 阅读文章中的原上下文原句 */}
                        {item.reading_context && item.reading_context !== item.example_en && (
                          <div className="rounded bg-amber-50/40 p-2 text-[11px] text-amber-900/80 dark:bg-amber-950/30 dark:text-amber-300/80">
                            <span className="font-semibold text-amber-800 dark:text-amber-300">
                              📰 阅读出处语境：
                            </span>{' '}
                            {item.reading_context}
                          </div>
                        )}
                      </div>

                      {/* 删除此条 */}
                      <button
                        type="button"
                        onClick={() => deleteItem(idx)}
                        className="rounded p-1 text-ink-faint hover:bg-semantic-danger/10 hover:text-semantic-danger"
                        title="排除此单词"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* 底部按键栏 */}
        <div className="flex items-center justify-between border-t border-line px-4 sm:px-6 py-3 sm:py-3.5 dark:border-slate-800">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-line px-3.5 sm:px-4 py-2 text-xs font-medium text-ink hover:bg-surface-muted dark:border-slate-800 dark:text-slate-300"
          >
            取消
          </button>

          {parsedWords.length === 0 ? (
            <button
              type="button"
              onClick={() => void handleStartParse()}
              disabled={isParsing || (activeTab === 'upload' && !file) || (activeTab === 'paste' && !rawText.trim())}
              className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-3.5 sm:px-4 py-2 text-xs font-medium text-white shadow-sm hover:bg-brand-deep disabled:opacity-50 dark:bg-teal-600"
            >
              {isParsing && <Loader2 size={13} className="animate-spin" />}
              {isParsing ? '正在识别与查词...' : '开始识别标黄生词'}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void handleConfirmImport()}
              disabled={isImporting || selectedCount === 0}
              className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-3.5 sm:px-4 py-2 text-xs font-medium text-white shadow-sm hover:bg-brand-deep disabled:opacity-50 dark:bg-teal-600"
            >
              {isImporting && <Loader2 size={13} className="animate-spin" />}
              确认导入生词库 ({selectedCount})
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

// ──────────────────────────────────────────────────────────────────────
// 子组件：成果检测模块（英译汉4选1 + 汉译英拼写默写）
// ──────────────────────────────────────────────────────────────────────
interface QuizQuestion {
  word: VocabularyWord
  direction: 'en_to_zh' | 'zh_to_en'
  options: string[] // 英译汉下的4个中文选项
  correctOption: string
}

function QuizModal({
  allWords,
  selectedWords,
  dueWords,
  mistakeWords,
  onClose,
}: {
  allWords: VocabularyWord[]
  selectedWords: VocabularyWord[]
  dueWords: VocabularyWord[]
  mistakeWords: VocabularyWord[]
  onClose: () => void
}) {
  const [step, setStep] = useState<'config' | 'testing' | 'summary'>('config')
  const [scope, setScope] = useState<'all' | 'selected' | 'due' | 'mistakes'>(
    selectedWords.length > 0 ? 'selected' : dueWords.length > 0 ? 'due' : 'all',
  )
  const [mode, setMode] = useState<QuizMode>('mixed')
  const [questionCount, setQuestionCount] = useState<number>(10)

  // 题目与进度
  const [questions, setQuestions] = useState<QuizQuestion[]>([])
  const [currentIndex, setCurrentIndex] = useState(0)
  const [selectedAnswer, setSelectedAnswer] = useState<string | null>(null)
  const [spellingInput, setSpellingInput] = useState('')
  const [showFeedback, setShowFeedback] = useState(false)
  const [isCorrect, setIsCorrect] = useState(false)
  const [revealedHint, setRevealedHint] = useState(false)

  // 结算数据
  const [results, setResults] = useState<{ question: QuizQuestion; correct: boolean; userAnswer: string }[]>([])

  // 开始测试
  const startQuiz = (overrideWords?: VocabularyWord[]) => {
    let pool: VocabularyWord[] = overrideWords ?? []
    if (!overrideWords) {
      if (scope === 'selected' && selectedWords.length > 0) pool = selectedWords
      else if (scope === 'due' && dueWords.length > 0) pool = dueWords
      else if (scope === 'mistakes' && mistakeWords.length > 0) pool = mistakeWords
      else pool = allWords
    }

    if (!pool.length) return

    // 随机打乱并截取指定题量
    const shuffled = [...pool].sort(() => Math.random() - 0.5)
    const picked = shuffled.slice(0, Math.min(questionCount, shuffled.length))

    // 为每个单词生成题目
    const generated: QuizQuestion[] = picked.map((item, idx) => {
      let direction: 'en_to_zh' | 'zh_to_en' = 'en_to_zh'
      if (mode === 'en_to_zh') direction = 'en_to_zh'
      else if (mode === 'zh_to_en') direction = 'zh_to_en'
      else direction = idx % 2 === 0 ? 'en_to_zh' : 'zh_to_en'

      const correctOption = item.translation

      // 针对英译汉构建确保4个不重复的选项
      const optionsSet = new Set<string>([correctOption])

      // 优先从词库其他单词抽取真实释义
      const otherWords = allWords.filter((w) => w.id !== item.id && w.translation !== correctOption)
      for (const other of otherWords.sort(() => Math.random() - 0.5)) {
        optionsSet.add(other.translation)
        if (optionsSet.size >= 4) break
      }

      // 如果词库总数少于4个（如用户刚添加1~3个单词），从备用干扰项库补足4个
      if (optionsSet.size < 4) {
        const fallbackCandidates = [...FALLBACK_ZH_DISTRACTORS].sort(() => Math.random() - 0.5)
        for (const candidate of fallbackCandidates) {
          if (!optionsSet.has(candidate) && candidate !== correctOption) {
            optionsSet.add(candidate)
            if (optionsSet.size >= 4) break
          }
        }
      }

      const options = Array.from(optionsSet).sort(() => Math.random() - 0.5)

      return {
        word: item,
        direction,
        options,
        correctOption,
      }
    })

    setQuestions(generated)
    setCurrentIndex(0)
    setSelectedAnswer(null)
    setSpellingInput('')
    setShowFeedback(false)
    setRevealedHint(false)
    setResults([])
    setStep('testing')

    // 如果首题是英译汉，自动播放发音
    if (generated[0]?.direction === 'en_to_zh') {
      playAudio(generated[0].word.word)
    }
  }

  const currentQ = questions[currentIndex]

  // 提交英译汉选择题选项
  const handleSelectOption = (opt: string) => {
    if (showFeedback) return
    setSelectedAnswer(opt)
    const correct = opt.trim().toLowerCase() === currentQ.correctOption.trim().toLowerCase()
    setIsCorrect(correct)
    setShowFeedback(true)

    // 朗读发音以加深听觉记忆
    playAudio(currentQ.word.word)

    void api.submitWordReview(currentQ.word.id, correct ? 'correct' : 'wrong')
    setResults((prev) => [...prev, { question: currentQ, correct, userAnswer: opt }])
  }

  // 提交汉译英拼写默写答案（用户要求：汉译英只保留拼写默写输入）
  const handleSpellingSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault()
    if (showFeedback) return
    const input = spellingInput.trim()
    if (!input) return

    setSelectedAnswer(input)
    const correct = input.toLowerCase() === currentQ.word.word.trim().toLowerCase()
    setIsCorrect(correct)
    setShowFeedback(true)

    // 朗读发音
    playAudio(currentQ.word.word)

    void api.submitWordReview(currentQ.word.id, correct ? 'correct' : 'wrong')
    setResults((prev) => [...prev, { question: currentQ, correct, userAnswer: input }])
  }

  // 放弃汉译英拼写（记不清，直接看答案）
  const handleGiveUpSpelling = () => {
    if (showFeedback) return
    setSelectedAnswer('（记不清，已看答案）')
    setIsCorrect(false)
    setShowFeedback(true)

    // 朗读发音以加深印象
    playAudio(currentQ.word.word)

    void api.submitWordReview(currentQ.word.id, 'wrong')
    setResults((prev) => [...prev, { question: currentQ, correct: false, userAnswer: '（已看答案）' }])
  }

  // 键盘快捷键监听
  useEffect(() => {
    if (step !== 'testing') return
    const onKeyDown = (e: KeyboardEvent) => {
      // 当处于汉译英输入框打字且未提交反馈时，不拦截按键
      if (currentQ?.direction === 'zh_to_en' && !showFeedback) {
        return
      }

      if (showFeedback) {
        if (e.key === 'Enter' || e.code === 'Space') {
          e.preventDefault()
          handleNext()
        }
        return
      }

      if (currentQ?.direction === 'en_to_zh') {
        if (e.key >= '1' && e.key <= '4') {
          const idx = parseInt(e.key, 10) - 1
          if (currentQ.options[idx]) {
            e.preventDefault()
            handleSelectOption(currentQ.options[idx])
          }
        }
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [step, currentQ, showFeedback, currentIndex, questions.length])

  // 下一题
  const handleNext = () => {
    if (currentIndex + 1 < questions.length) {
      const nextIndex = currentIndex + 1
      setCurrentIndex(nextIndex)
      setSelectedAnswer(null)
      setSpellingInput('')
      setShowFeedback(false)
      setRevealedHint(false)
      if (questions[nextIndex]?.direction === 'en_to_zh') {
        playAudio(questions[nextIndex].word.word)
      }
    } else {
      setStep('summary')
    }
  }

  // 重练错题
  const handleRetryMistakes = () => {
    const wrongWords = results.filter((r) => !r.correct).map((r) => r.question.word)
    if (wrongWords.length > 0) {
      startQuiz(wrongWords)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-2 sm:p-4 backdrop-blur-sm">
      <div className="flex max-h-[92vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        {/* 标题栏 */}
        <div className="flex items-center justify-between border-b border-line px-4 sm:px-6 py-3.5 sm:py-4 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <GraduationCap size={18} className="text-brand dark:text-teal-300" />
            <h2 className="text-sm sm:text-base font-bold text-ink dark:text-slate-100">
              {step === 'config' && '成果自测设置'}
              {step === 'testing' && `成果检测 (第 ${currentIndex + 1} / ${questions.length} 题)`}
              {step === 'summary' && '检测成果报告'}
            </h2>
          </div>
          <button onClick={onClose} className="text-ink-muted hover:text-ink dark:hover:text-slate-200">
            <X size={16} />
          </button>
        </div>

        {/* 阶段 1：测验配置 */}
        {step === 'config' && (
          <div className="space-y-4 p-4 sm:p-6 overflow-y-auto">
            <div>
              <label className="block text-xs font-medium text-ink-soft dark:text-slate-300">
                测验出题范围
              </label>
              <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => setScope('due')}
                  disabled={dueWords.length === 0}
                  className={`rounded-lg border p-3 text-left transition-all ${
                    scope === 'due'
                      ? 'border-brand bg-brand-soft text-brand dark:border-teal-500 dark:bg-teal-950/60 dark:text-teal-200'
                      : 'border-line text-ink hover:bg-surface-muted disabled:opacity-40 dark:border-slate-800 dark:text-slate-300'
                  }`}
                >
                  <p className="font-semibold">今日待复习 ({dueWords.length})</p>
                  <p className="mt-0.5 text-[11px] opacity-75">根据遗忘曲线待巩固生词</p>
                </button>

                <button
                  type="button"
                  onClick={() => setScope('selected')}
                  disabled={selectedWords.length === 0}
                  className={`rounded-lg border p-3 text-left transition-all ${
                    scope === 'selected'
                      ? 'border-brand bg-brand-soft text-brand dark:border-teal-500 dark:bg-teal-950/60 dark:text-teal-200'
                      : 'border-line text-ink hover:bg-surface-muted disabled:opacity-40 dark:border-slate-800 dark:text-slate-300'
                  }`}
                >
                  <p className="font-semibold">已勾选单词 ({selectedWords.length})</p>
                  <p className="mt-0.5 text-[11px] opacity-75">列表中手动选取的针对生词</p>
                </button>

                <button
                  type="button"
                  onClick={() => setScope('mistakes')}
                  disabled={mistakeWords.length === 0}
                  className={`rounded-lg border p-3 text-left transition-all ${
                    scope === 'mistakes'
                      ? 'border-brand bg-brand-soft text-brand dark:border-teal-500 dark:bg-teal-950/60 dark:text-teal-200'
                      : 'border-line text-ink hover:bg-surface-muted disabled:opacity-40 dark:border-slate-800 dark:text-slate-300'
                  }`}
                >
                  <p className="font-semibold">错题弱项词库 ({mistakeWords.length})</p>
                  <p className="mt-0.5 text-[11px] opacity-75">重难点易错单词强化练习</p>
                </button>

                <button
                  type="button"
                  onClick={() => setScope('all')}
                  className={`rounded-lg border p-3 text-left transition-all ${
                    scope === 'all'
                      ? 'border-brand bg-brand-soft text-brand dark:border-teal-500 dark:bg-teal-950/60 dark:text-teal-200'
                      : 'border-line text-ink hover:bg-surface-muted dark:border-slate-800 dark:text-slate-300'
                  }`}
                >
                  <p className="font-semibold">全部生词 ({allWords.length})</p>
                  <p className="mt-0.5 text-[11px] opacity-75">在所有已录入单词中抽查</p>
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-ink-soft dark:text-slate-300">
                题型选择
              </label>
              <div className="mt-2 grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => setMode('en_to_zh')}
                  className={`rounded-lg border p-3 text-center transition-all ${
                    mode === 'en_to_zh'
                      ? 'border-brand bg-brand-soft font-semibold text-brand dark:border-teal-500 dark:bg-teal-950/60 dark:text-teal-200'
                      : 'border-line text-ink hover:bg-surface-muted dark:border-slate-800 dark:text-slate-300'
                  }`}
                >
                  英译汉 (选择释义)
                </button>
                <button
                  type="button"
                  onClick={() => setMode('zh_to_en')}
                  className={`rounded-lg border p-3 text-center transition-all ${
                    mode === 'zh_to_en'
                      ? 'border-brand bg-brand-soft font-semibold text-brand dark:border-teal-500 dark:bg-teal-950/60 dark:text-teal-200'
                      : 'border-line text-ink hover:bg-surface-muted dark:border-slate-800 dark:text-slate-300'
                  }`}
                >
                  汉译英 (拼写默写)
                </button>
                <button
                  type="button"
                  onClick={() => setMode('mixed')}
                  className={`rounded-lg border p-3 text-center transition-all ${
                    mode === 'mixed'
                      ? 'border-brand bg-brand-soft font-semibold text-brand dark:border-teal-500 dark:bg-teal-950/60 dark:text-teal-200'
                      : 'border-line text-ink hover:bg-surface-muted dark:border-slate-800 dark:text-slate-300'
                  }`}
                >
                  综合交替混测
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-ink-soft dark:text-slate-300">
                本轮测验题量
              </label>
              <div className="mt-2 flex gap-2">
                {[5, 10, 20, 50].map((num) => (
                  <button
                    key={num}
                    type="button"
                    onClick={() => setQuestionCount(num)}
                    className={`rounded-lg border px-3.5 py-1.5 text-xs font-medium transition-colors ${
                      questionCount === num
                        ? 'border-brand bg-brand text-white'
                        : 'border-line text-ink hover:bg-surface-muted dark:border-slate-800 dark:text-slate-300'
                    }`}
                  >
                    {num} 题
                  </button>
                ))}
              </div>
            </div>

            <div className="pt-3">
              <button
                type="button"
                onClick={() => startQuiz()}
                className="w-full rounded-xl bg-brand py-2.5 text-xs font-semibold text-white shadow-md hover:bg-brand-deep dark:bg-teal-600 dark:hover:bg-teal-500"
              >
                开始测验
              </button>
            </div>
          </div>
        )}

        {/* 阶段 2：正在答题 */}
        {step === 'testing' && currentQ && (
          <div className="flex flex-1 flex-col overflow-y-auto p-4 sm:p-6">
            {/* 进度条 */}
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-line dark:bg-slate-800">
              <div
                className="h-full bg-brand transition-all duration-300 dark:bg-teal-500"
                style={{ width: `${((currentIndex + 1) / questions.length) * 100}%` }}
              />
            </div>

            {/* 题目展示区 */}
            <div className="mt-6 flex flex-col items-center justify-center rounded-2xl bg-paper/80 py-8 text-center dark:bg-slate-800/60">
              <span className="rounded-full bg-surface-muted px-2.5 py-0.5 text-[11px] font-medium text-ink-muted dark:bg-slate-700 dark:text-slate-300">
                {currentQ.direction === 'en_to_zh' ? '英译汉：请选择正确释义' : '汉译英：请根据释义拼写默写英文单词'}
              </span>

              {currentQ.direction === 'en_to_zh' ? (
                <div className="mt-3 flex items-center gap-2">
                  <h3 className="text-3xl font-extrabold tracking-tight text-ink dark:text-slate-100">
                    {currentQ.word.word}
                  </h3>
                  <button
                    onClick={() => playAudio(currentQ.word.word)}
                    className="rounded-full p-2 text-ink-muted hover:bg-surface hover:text-brand dark:hover:bg-slate-700"
                    title="朗读"
                  >
                    <Volume2 size={20} />
                  </button>
                </div>
              ) : (
                <div className="mt-3">
                  <h3 className="text-2xl font-bold tracking-tight text-ink dark:text-slate-100">
                    {currentQ.word.translation}
                  </h3>
                  {revealedHint && (
                    <p className="mt-1 font-mono text-xs text-brand dark:text-teal-300">
                      提示首字母：{currentQ.word.word.charAt(0).toUpperCase()}... (共 {currentQ.word.word.length} 字母)
                    </p>
                  )}
                </div>
              )}

              {currentQ.direction === 'en_to_zh' && currentQ.word.phonetic && (
                <p className="mt-1 font-mono text-xs text-ink-muted dark:text-slate-400">
                  {currentQ.word.phonetic}
                </p>
              )}
            </div>

            {/* 作答区：英译汉为4选1，汉译英只保留拼写默写输入（用户要求） */}
            <div className="mt-6">
              {currentQ.direction === 'zh_to_en' ? (
                /* 汉译英：拼写默写输入 */
                <form onSubmit={handleSpellingSubmit} className="space-y-3">
                  <div className="flex gap-2">
                    <input
                      type="text"
                      autoFocus
                      disabled={showFeedback}
                      placeholder="在此键入英文单词拼写（按回车提交）..."
                      value={spellingInput}
                      onChange={(e) => setSpellingInput(e.target.value)}
                      className="flex-1 rounded-xl border border-line bg-surface px-4 py-2.5 font-mono text-sm text-ink focus:border-brand focus:outline-none dark:border-slate-800 dark:bg-slate-800 dark:text-slate-100"
                    />
                    {!showFeedback && (
                      <button
                        type="submit"
                        className="rounded-xl bg-brand px-5 py-2.5 text-xs font-semibold text-white hover:bg-brand-deep dark:bg-teal-600"
                      >
                        确认
                      </button>
                    )}
                  </div>
                  {!showFeedback && (
                    <div className="flex items-center gap-3">
                      {!revealedHint && (
                        <button
                          type="button"
                          onClick={() => setRevealedHint(true)}
                          className="text-[11px] text-ink-muted underline hover:text-brand dark:hover:text-teal-300"
                        >
                          💡 卡壳了？点此查看首字母提示
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={handleGiveUpSpelling}
                        className="text-[11px] text-semantic-danger/80 hover:text-semantic-danger underline"
                      >
                        🏳️ 记不清了，看答案
                      </button>
                    </div>
                  )}
                </form>
              ) : (
                /* 英译汉：4个中文选项（即使词库只有1个词也会兜底生成4个选项） */
                <div className="grid grid-cols-1 gap-2.5">
                  {currentQ.options.map((opt, i) => {
                    let btnStyle = 'border-line bg-surface hover:bg-surface-muted dark:border-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700'
                    if (showFeedback) {
                      if (opt === currentQ.correctOption) {
                        btnStyle = 'border-semantic-ok bg-semantic-ok/10 text-semantic-ok font-semibold dark:bg-green-950/30'
                      } else if (opt === selectedAnswer && !isCorrect) {
                        btnStyle = 'border-semantic-danger bg-semantic-danger/10 text-semantic-danger dark:bg-red-950/30'
                      } else {
                        btnStyle = 'border-line opacity-50 dark:border-slate-800'
                      }
                    }

                    return (
                      <button
                        key={i}
                        type="button"
                        disabled={showFeedback}
                        onClick={() => handleSelectOption(opt)}
                        className={`flex items-center justify-between rounded-xl border px-4 py-3 text-left text-xs transition-all ${btnStyle}`}
                      >
                        <span className="text-ink dark:text-slate-200">{opt}</span>
                        <span className="font-mono text-[10px] text-ink-faint">[{i + 1}]</span>
                      </button>
                    )
                  })}
                </div>
              )}
            </div>

            {/* 即时反馈提示与记忆辅助卡 */}
            {showFeedback && (
              <div
                className={`mt-4 rounded-xl border p-4 text-xs animate-in fade-in ${
                  isCorrect
                    ? 'border-semantic-ok/30 bg-semantic-ok/10 text-semantic-ok'
                    : 'border-semantic-danger/30 bg-semantic-danger/10 text-semantic-danger'
                }`}
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 font-bold">
                    {isCorrect ? (
                      <>
                        <CheckCircle2 size={16} />
                        <span>回答正确！记忆稳固度 +1</span>
                      </>
                    ) : (
                      <>
                        <AlertTriangle size={16} />
                        <span>回答有误，已自动记入错词本</span>
                      </>
                    )}
                  </div>
                  <button
                    onClick={handleNext}
                    className="inline-flex items-center gap-1 rounded-lg bg-brand px-3.5 py-1.5 font-medium text-white shadow-sm hover:bg-brand-deep dark:bg-teal-600"
                  >
                    <span>{currentIndex + 1 < questions.length ? '下一题' : '查看结算报告'}</span>
                    <ArrowRight size={13} />
                  </button>
                </div>

                <div className="mt-2.5 space-y-1 text-ink dark:text-slate-200">
                  <p>
                    <span className="font-semibold">正确单词：</span>
                    <span className="font-bold">{currentQ.word.word}</span>
                    {currentQ.word.phonetic && ` (${currentQ.word.phonetic})`}
                    {' → '}
                    <span>{currentQ.word.translation}</span>
                  </p>
                  {currentQ.word.mnemonic && (
                    <p className="text-ink-soft dark:text-slate-300">
                      💡 <span className="font-medium">助记法：</span>
                      {currentQ.word.mnemonic}
                    </p>
                  )}
                  {currentQ.word.example_en && (
                    <p className="italic text-ink-muted dark:text-slate-400">
                      “{currentQ.word.example_en}”
                    </p>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {/* 阶段 3：结算报告 */}
        {step === 'summary' && (
          <div className="flex flex-1 flex-col overflow-y-auto p-4 sm:p-6">
            <div className="rounded-2xl border border-line bg-paper/60 p-4 sm:p-6 text-center dark:border-slate-800 dark:bg-slate-800/40">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-brand-soft text-brand dark:bg-teal-950 dark:text-teal-300">
                <GraduationCap size={28} />
              </div>
              <h3 className="mt-3 text-lg sm:text-xl font-bold text-ink dark:text-slate-100">自测检测完成</h3>
              <p className="mt-1 text-xs text-ink-muted dark:text-slate-400">
                艾宾浩斯复习算法已根据你的成果自动调度下一次强化节点
              </p>

              <div className="mt-5 grid grid-cols-3 gap-2">
                <div className="rounded-xl border border-line bg-surface p-2.5 dark:border-slate-800 dark:bg-slate-900">
                  <p className="text-[11px] text-ink-muted">测试题量</p>
                  <p className="mt-1 text-base sm:text-lg font-bold text-ink dark:text-slate-100">
                    {results.length}
                  </p>
                </div>
                <div className="rounded-xl border border-line bg-surface p-2.5 dark:border-slate-800 dark:bg-slate-900">
                  <p className="text-[11px] text-ink-muted">正确答对</p>
                  <p className="mt-1 text-base sm:text-lg font-bold text-semantic-ok">
                    {results.filter((r) => r.correct).length}
                  </p>
                </div>
                <div className="rounded-xl border border-line bg-surface p-2.5 dark:border-slate-800 dark:bg-slate-900">
                  <p className="text-[11px] text-ink-muted">正确率</p>
                  <p className="mt-1 text-base sm:text-lg font-bold text-brand dark:text-teal-300">
                    {results.length
                      ? `${Math.round((results.filter((r) => r.correct).length / results.length) * 100)}%`
                      : '0%'}
                  </p>
                </div>
              </div>
            </div>

            {/* 明细清单 */}
            <div className="mt-5 flex-1 space-y-2 overflow-y-auto">
              <h4 className="text-xs font-semibold text-ink-soft dark:text-slate-300">题目明细与答题情况</h4>
              <div className="divide-y divide-line rounded-xl border border-line bg-surface dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
                {results.map((item, idx) => (
                  <div key={idx} className="flex items-center justify-between p-3 text-xs">
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-ink dark:text-slate-100">
                          {item.question.word.word}
                        </span>
                        <span className="text-ink-muted">{item.question.word.translation}</span>
                      </div>
                      {!item.correct && (
                        <p className="text-[11px] text-semantic-danger">
                          你的回答: {item.userAnswer}
                        </p>
                      )}
                    </div>
                    <div>
                      {item.correct ? (
                        <span className="inline-flex items-center gap-1 font-medium text-semantic-ok">
                          <Check size={14} /> 正确
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 font-medium text-semantic-danger">
                          <X size={14} /> 错误
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* 底部操作 */}
            <div className="mt-5 flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2 border-t border-line pt-4 dark:border-slate-800">
              {results.some((r) => !r.correct) && (
                <button
                  type="button"
                  onClick={handleRetryMistakes}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 rounded-lg border border-brand/30 bg-surface px-4 py-2 text-xs font-semibold text-brand shadow-sm hover:bg-surface-muted dark:bg-slate-900 dark:text-teal-300"
                >
                  <RotateCcw size={13} />
                  立即重练本次错题 ({results.filter((r) => !r.correct).length})
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="w-full sm:w-auto rounded-lg bg-brand px-5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-brand-deep dark:bg-teal-600"
              >
                完成退出
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

// ──────────────────────────────────────────────────────────────────────
// 子组件：沉浸式闪卡刷词模式
// ──────────────────────────────────────────────────────────────────────
function FlashcardModal({
  words,
  onClose,
}: {
  words: VocabularyWord[]
  onClose: () => void
}) {
  const [index, setIndex] = useState(0)
  const [isFlipped, setIsFlipped] = useState(false)
  const current = words[index]

  const handleNext = (result?: 'remembered' | 'fuzzy' | 'forgotten') => {
    if (result && current) {
      void api.submitWordReview(current.id, result)
    }

    if (index + 1 < words.length) {
      setIndex(index + 1)
      setIsFlipped(false)
    } else {
      onClose()
    }
  }

  const handlePrev = () => {
    if (index > 0) {
      setIndex(index - 1)
      setIsFlipped(false)
    }
  }

  // 翻转卡片
  const toggleFlip = () => {
    setIsFlipped((prev) => !prev)
    if (!isFlipped && current) {
      playAudio(current.word)
    }
  }

  // 键盘快捷键监听
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        e.preventDefault()
        toggleFlip()
      } else if (e.key === '1') {
        handleNext('forgotten')
      } else if (e.key === '2') {
        handleNext('fuzzy')
      } else if (e.key === '3') {
        handleNext('remembered')
      } else if (e.key === 'ArrowLeft') {
        handlePrev()
      } else if (e.key === 'ArrowRight') {
        handleNext()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [isFlipped, index, current])

  if (!current) return null

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-2 sm:p-4 backdrop-blur-md">
      <div className="flex h-[88vh] max-h-[540px] w-full max-w-lg flex-col rounded-3xl border border-line bg-surface p-4 sm:p-6 shadow-2xl overflow-hidden dark:border-slate-800 dark:bg-slate-900">
        {/* 顶部栏 */}
        <div className="flex items-center justify-between text-xs text-ink-muted dark:text-slate-400">
          <div className="flex items-center gap-1.5 font-medium">
            <BookOpen size={15} className="text-brand dark:text-teal-300" />
            <span>闪卡刷词 · 第 {index + 1} / {words.length} 张</span>
          </div>
          <button onClick={onClose} className="rounded-full p-1 hover:bg-surface-muted dark:hover:bg-slate-800">
            <X size={16} />
          </button>
        </div>

        {/* 进度条 */}
        <div className="mt-3 h-1 w-full overflow-hidden rounded-full bg-line dark:bg-slate-800">
          <div
            className="h-full bg-brand transition-all duration-200 dark:bg-teal-500"
            style={{ width: `${((index + 1) / words.length) * 100}%` }}
          />
        </div>

        {/* 翻转卡片主体 */}
        <div
          onClick={toggleFlip}
          className="mt-4 flex flex-1 cursor-pointer flex-col items-center justify-center rounded-2xl border border-line bg-paper/70 p-4 sm:p-6 text-center transition-all hover:bg-paper dark:border-slate-800 dark:bg-slate-800/40 dark:hover:bg-slate-800/60"
        >
          {!isFlipped ? (
            // 卡片正面：英文单词 + 音标 + 朗读
            <div className="space-y-3">
              <span className="rounded-full bg-surface px-2.5 py-0.5 text-[11px] font-medium text-ink-muted shadow-sm dark:bg-slate-700">
                {current.category}
              </span>
              <h3 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-ink dark:text-slate-100">
                {current.word}
              </h3>
              {current.phonetic && (
                <p className="font-mono text-xs sm:text-sm text-ink-muted dark:text-slate-400">
                  {current.phonetic}
                </p>
              )}
              <div className="pt-2">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation()
                    playAudio(current.word)
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-1.5 text-xs text-ink shadow-sm hover:bg-surface-muted dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  <Volume2 size={14} className="text-brand dark:text-teal-300" />
                  朗读
                </button>
              </div>
              <p className="pt-3 sm:pt-4 text-[11px] text-ink-faint">点击或按空格键翻转查看释义</p>
            </div>
          ) : (
            // 卡片背面：中文释义 + 助记 + 例句
            <div className="space-y-2.5 sm:space-y-3">
              <span className="rounded-full bg-brand-soft px-2.5 py-0.5 text-[11px] font-medium text-brand dark:bg-teal-950 dark:text-teal-300">
                中文释义
              </span>
              <h4 className="text-xl sm:text-2xl font-bold text-ink dark:text-slate-100">
                {current.translation}
              </h4>
              {current.mnemonic && (
                <div className="rounded-lg bg-surface p-2.5 text-xs text-ink-soft shadow-sm dark:bg-slate-800 dark:text-slate-300">
                  💡 <span className="font-medium text-brand dark:text-teal-300">助记：</span>
                  {current.mnemonic}
                </div>
              )}
              {current.example_en && (
                <div className="space-y-0.5 text-left text-xs">
                  <p className="italic text-ink dark:text-slate-200">“{current.example_en}”</p>
                  {current.example_zh && (
                    <p className="text-ink-muted dark:text-slate-400">{current.example_zh}</p>
                  )}
                </div>
              )}
              <p className="pt-1 sm:pt-2 text-[11px] text-ink-faint">再次点击翻回正面</p>
            </div>
          )}
        </div>

        {/* 底部记忆评级操作栏（移动端文字精炼，桌面端完整快捷键） */}
        <div className="mt-4 flex items-center justify-between gap-1.5 sm:gap-2">
          <button
            onClick={() => handleNext('forgotten')}
            className="flex-1 rounded-xl border border-semantic-danger/30 bg-semantic-danger/10 py-2 sm:py-2.5 px-1 text-center text-2xs sm:text-xs font-semibold text-semantic-danger transition-colors hover:bg-semantic-danger/20 dark:bg-red-950/30"
          >
            <span className="hidden sm:inline">🔴 记错了 / 没记住 [1]</span>
            <span className="sm:hidden">🔴 没记住</span>
          </button>
          <button
            onClick={() => handleNext('fuzzy')}
            className="flex-1 rounded-xl border border-semantic-warn/30 bg-semantic-warn/10 py-2 sm:py-2.5 px-1 text-center text-2xs sm:text-xs font-semibold text-semantic-warn transition-colors hover:bg-semantic-warn/20 dark:bg-amber-950/30"
          >
            <span className="hidden sm:inline">🟡 模糊模糊 [2]</span>
            <span className="sm:hidden">🟡 模糊</span>
          </button>
          <button
            onClick={() => handleNext('remembered')}
            className="flex-1 rounded-xl border border-semantic-ok/30 bg-semantic-ok/10 py-2 sm:py-2.5 px-1 text-center text-2xs sm:text-xs font-semibold text-semantic-ok transition-colors hover:bg-semantic-ok/20 dark:bg-green-950/30"
          >
            <span className="hidden sm:inline">🟢 牢牢记住 [3]</span>
            <span className="sm:hidden">🟢 记住了</span>
          </button>
        </div>
      </div>
    </div>
  )
}
