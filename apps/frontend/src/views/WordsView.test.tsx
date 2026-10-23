import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { api } from '../lib/api'
import type { VocabularyAnalytics, VocabularyStats, VocabularyWord } from '../lib/types'
import { WordsView } from './WordsView'

vi.mock('../lib/api', () => ({
  api: {
    listWords: vi.fn(),
    getWordStats: vi.fn(),
    getWordAnalytics: vi.fn(),
    createWord: vi.fn(),
    createWordsBatch: vi.fn(),
    updateWord: vi.fn(),
    toggleWordMastered: vi.fn(),
    deleteWord: vi.fn(),
    batchDeleteWords: vi.fn(),
    batchSetWordsMastered: vi.fn(),
    submitWordReview: vi.fn(),
    parseWordDoc: vi.fn(),
    lookupDict: vi.fn(),
    distributeWords: vi.fn(),
    fetchUsers: vi.fn(),
  },
}))

const mockListWords = vi.mocked(api.listWords)
const mockGetWordStats = vi.mocked(api.getWordStats)
const mockGetWordAnalytics = vi.mocked(api.getWordAnalytics)
const mockToggleWordMastered = vi.mocked(api.toggleWordMastered)
const mockCreateWord = vi.mocked(api.createWord)
const mockCreateWordsBatch = vi.mocked(api.createWordsBatch)
const mockParseWordDoc = vi.mocked(api.parseWordDoc)
const mockLookupDict = vi.mocked(api.lookupDict)
const mockDistributeWords = vi.mocked(api.distributeWords)
const mockFetchUsers = vi.mocked(api.fetchUsers)

const MOCK_WORDS: VocabularyWord[] = [
  {
    id: 1,
    user_id: 1,
    word: 'ephemeral',
    phonetic: '/ɪˈfemərəl/',
    translation: 'adj. 短暂的，瞬息的',
    definition_en: '(adj.) lasting for a markedly brief time',
    word_forms: [{ pos: 'n.', word: 'ephemerality', tran: '短暂性' }],
    category: '考研',
    example_en: 'Fame in the modern world is often ephemeral.',
    example_zh: '现代社会的名声往往是短暂的。',
    mnemonic: 'e(出)+phem(出现)+eral -> 刚出现就没了 -> 短暂的',
    mastered: false,
    mastery_level: 1,
    review_count: 2,
    mistake_count: 0,
    created_at: '2026-10-23T10:00:00Z',
    updated_at: '2026-10-23T10:00:00Z',
  },
  {
    id: 2,
    user_id: 1,
    word: 'resilience',
    phonetic: '/rɪˈzɪliəns/',
    translation: 'n. 韧性，弹力，恢复力',
    category: 'CET-6',
    mastered: true,
    mastery_level: 5,
    review_count: 5,
    mistake_count: 1,
    created_at: '2026-10-23T10:00:00Z',
    updated_at: '2026-10-23T10:00:00Z',
  },
]

const MOCK_STATS: VocabularyStats = {
  total_count: 2,
  mastered_count: 1,
  learning_count: 1,
  due_today_count: 1,
  mistake_count: 1,
  categories: ['考研', 'CET-6'],
}

const MOCK_ANALYTICS: VocabularyAnalytics = {
  streak_days: 7,
  total_active_days: 15,
  total_words: 22,
  mastered_words: 4,
  learning_words: 18,
  due_today_words: 2,
  today_learned_count: 3,
  memory_health_score: 92,
  retention_rate_avg: 86.4,
  daily_trends: [
    { date: '2026-10-23', day_label: '10/23', new_words: 2, reviewed_words: 1, cumulative_words: 22 },
  ],
  ebbinghaus_stages: [
    { stage: 0, name: '阶段 0 · 初记新学', interval_desc: '新收录', count: 17, percentage: 77.3, retention_estimate: 35.0, sample_words: ['dilemma'] },
    { stage: 1, name: '阶段 1 · 24h首轮稳固', interval_desc: '24小时', count: 1, percentage: 4.5, retention_estimate: 58.0, sample_words: ['stretch'] },
    { stage: 2, name: '阶段 2 · 48h深化巩固', interval_desc: '48小时', count: 0, percentage: 0, retention_estimate: 72.0, sample_words: [] },
    { stage: 3, name: '阶段 3 · 4天周期稳固', interval_desc: '4天', count: 0, percentage: 0, retention_estimate: 82.0, sample_words: [] },
    { stage: 4, name: '阶段 4 · 7天中期长效', interval_desc: '7天', count: 0, percentage: 0, retention_estimate: 89.0, sample_words: [] },
    { stage: 5, name: '阶段 5 · 15天深度强化', interval_desc: '15天', count: 0, percentage: 0, retention_estimate: 95.0, sample_words: [] },
    { stage: 6, name: '阶段 6 · 30天+ 永久牢固', interval_desc: '30天+', count: 4, percentage: 18.2, retention_estimate: 99.0, sample_words: ['budget'] },
  ],
  upcoming_reviews: [
    { date: '2026-10-23', day_name: '今天', count: 2, is_today: true },
    { date: '2026-10-24', day_name: '明天', count: 3, is_today: false },
  ],
  activity_heatmap: [
    { date: '2026-10-23', count: 3, level: 2 },
  ],
}

describe('WordsView', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    window.HTMLMediaElement.prototype.play = vi.fn().mockImplementation(() => Promise.resolve())
    window.HTMLMediaElement.prototype.pause = vi.fn()
    mockListWords.mockResolvedValue(MOCK_WORDS)
    mockGetWordStats.mockResolvedValue(MOCK_STATS)
    mockGetWordAnalytics.mockResolvedValue(MOCK_ANALYTICS)
    mockFetchUsers.mockResolvedValue([
      { id: 2, name: 'Alice', email: 'alice@example.com', is_admin: false, is_active: true, created_at: '2026-10-01' },
      { id: 3, name: 'Bob', email: 'bob@example.com', is_admin: false, is_active: true, created_at: '2026-10-02' },
    ])
    mockDistributeWords.mockResolvedValue({
      ok: true,
      source_words_count: 2,
      targets_count: 2,
      total_created: 4,
      total_updated: 0,
      total_skipped: 0,
      targets: [
        { user_id: 2, name: 'Alice', email: 'alice@example.com', created_count: 2, updated_count: 0, skipped_count: 0 },
        { user_id: 3, name: 'Bob', email: 'bob@example.com', created_count: 2, updated_count: 0, skipped_count: 0 },
      ],
      message: '已成功分发给 Alice、Bob',
    })
  })

  it('renders header, stats dashboard and Baicizhan hero card on Layer 1, then enters Layer 2 on 继续学习', async () => {
    render(<WordsView />)

    expect(screen.getByText('背单词')).toBeInTheDocument()
    expect(screen.getByText('艾宾浩斯智能记忆')).toBeInTheDocument()

    // Layer 1 Dashboard Stats
    expect(screen.getByText('词汇总量')).toBeInTheDocument()
    expect(screen.getByText('今日待复习')).toBeInTheDocument()
    expect(screen.getByText('已掌握词汇')).toBeInTheDocument()
    expect(screen.getByText('错题重难点')).toBeInTheDocument()

    // Baicizhan-styled Hero Card
    expect(screen.getByText('今日背词与复习任务')).toBeInTheDocument()
    expect(screen.getByText('继续学习')).toBeInTheDocument()

    // On Layer 1 (图1), word list items are not rendered yet
    expect(screen.queryByText('ephemeral')).not.toBeInTheDocument()

    // Click "继续学习" to enter Layer 2 (图2)
    fireEvent.click(screen.getByRole('button', { name: /继续学习/ }))

    // Layer 2 is now shown with back button and word cards
    await waitFor(() => {
      expect(screen.getByText('返回总览首页')).toBeInTheDocument()
      expect(screen.getByText('ephemeral')).toBeInTheDocument()
      expect(screen.getByText('adj. 短暂的，瞬息的')).toBeInTheDocument()
      expect(screen.getByText('resilience')).toBeInTheDocument()
    })

    // Click "返回总览首页" to navigate back to Layer 1
    fireEvent.click(screen.getByText('返回总览首页'))
    expect(screen.getByText('今日背词与复习任务')).toBeInTheDocument()
    expect(screen.queryByText('ephemeral')).not.toBeInTheDocument()
  })

  it('supports toggling mastered checkbox', async () => {
    mockToggleWordMastered.mockResolvedValue({
      ...MOCK_WORDS[0],
      mastered: true,
      mastery_level: 5,
    })

    render(<WordsView initialView="words" />)

    await waitFor(() => {
      expect(screen.getByText('ephemeral')).toBeInTheDocument()
    })

    // Click checkbox to toggle mastered
    const checkbox = screen.getByTitle('点击勾选为已掌握')
    fireEvent.click(checkbox)

    await waitFor(() => {
      expect(mockToggleWordMastered).toHaveBeenCalledWith(1, true)
    })
  })

  it('opens add word modal and creates a new word', async () => {
    mockCreateWord.mockResolvedValue({
      id: 3,
      user_id: 1,
      word: 'lucid',
      translation: 'adj. 清晰的',
      category: '默认',
      mastered: false,
      mastery_level: 0,
      review_count: 0,
      mistake_count: 0,
      created_at: '2026-10-23T10:00:00Z',
      updated_at: '2026-10-23T10:00:00Z',
    })

    render(<WordsView />)

    const addButtons = screen.getAllByRole('button', { name: /添加生词/ })
    fireEvent.click(addButtons[0])

    expect(screen.getByPlaceholderText('如 ubiquitous')).toBeInTheDocument()
    expect(screen.getByPlaceholderText('如 adj. 无处不在的，普遍存在的')).toBeInTheDocument()

    fireEvent.change(screen.getByPlaceholderText('如 ubiquitous'), {
      target: { value: 'lucid' },
    })
    fireEvent.change(screen.getByPlaceholderText('如 adj. 无处不在的，普遍存在的'), {
      target: { value: 'adj. 清晰的' },
    })

    fireEvent.click(screen.getByRole('button', { name: '保存' }))

    await waitFor(() => {
      expect(mockCreateWord).toHaveBeenCalledWith(
        expect.objectContaining({
          word: 'lucid',
          translation: 'adj. 清晰的',
        }),
      )
    })
  })

  it('opens the quiz modal with 英译汉 and 汉译英 modes', async () => {
    render(<WordsView />)

    await waitFor(() => {
      expect(screen.getAllByText('成果检测').length).toBeGreaterThan(0)
    })

    fireEvent.click(screen.getAllByText('成果检测')[0])

    expect(screen.getByText('成果自测设置')).toBeInTheDocument()
    expect(screen.getByText(/英译汉/)).toBeInTheDocument()
    expect(screen.getByText(/汉译英/)).toBeInTheDocument()
    expect(screen.getByText('综合交替混测')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '开始测验' })).toBeInTheDocument()
  })

  it('opens batch import modal', async () => {
    render(<WordsView />)

    await waitFor(() => {
      expect(screen.getByText('批量导入')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByText('批量导入'))

    expect(screen.getByText('批量导入生词')).toBeInTheDocument()
    expect(screen.getByText(/粘贴单词文本/)).toBeInTheDocument()
    expect(screen.getByPlaceholderText(/resilience/)).toBeInTheDocument()
  })

  it('groups words by date and toggles batch mode', async () => {
    render(<WordsView initialView="words" />)

    await waitFor(() => {
      expect(screen.getByText('ephemeral')).toBeInTheDocument()
    })

    // Check date group header exists
    expect(screen.getByText(/2026-10-23/)).toBeInTheDocument()

    // Find and click the "批量处理" button next to categories
    const batchBtn = screen.getByRole('button', { name: '批量处理' })
    expect(batchBtn).toBeInTheDocument()
    fireEvent.click(batchBtn)

    // Should now show "退出批量" and the batch toolbar
    expect(screen.getAllByRole('button', { name: '退出批量' }).length).toBeGreaterThan(0)
    expect(screen.getByText(/全选当前/)).toBeInTheDocument()

    // Clicking the word's single checkbox in batch mode selects it
    const itemCheckbox = screen.getAllByTitle('点击勾选此项')[0]
    fireEvent.click(itemCheckbox)

    expect(screen.getByText(/已选中/)).toBeInTheDocument()
  })

  it('guarantees 4 choices in 英译汉 even when library has only 1 word', async () => {
    mockListWords.mockResolvedValue([MOCK_WORDS[0]]) // Only 1 word
    render(<WordsView />)

    await waitFor(() => {
      expect(screen.getAllByText('成果检测').length).toBeGreaterThan(0)
    })

    fireEvent.click(screen.getAllByText('成果检测')[0])
    fireEvent.click(screen.getByRole('button', { name: /英译汉/ }))
    fireEvent.click(screen.getByRole('button', { name: '开始测验' }))

    // Question should be testing ephemeral, and should have 4 choice buttons
    expect(screen.getByRole('heading', { level: 3, name: 'ephemeral' })).toBeInTheDocument()
    expect(screen.getByText('[1]')).toBeInTheDocument()
    expect(screen.getByText('[2]')).toBeInTheDocument()
    expect(screen.getByText('[3]')).toBeInTheDocument()
    expect(screen.getByText('[4]')).toBeInTheDocument()
  })

  it('supports importing yellow-highlighted words from Word and creating batch', async () => {
    mockParseWordDoc.mockResolvedValue({
      count: 1,
      words: [
        {
          word: 'ubiquitous',
          phonetic: 'juːˈbɪkwɪtəs',
          translation: 'adj. 普遍存在的；无处不在的 (我的标注: 无处不在)',
          category: '阅读积累',
          example_en: 'The modern world is ubiquitous in smart technology.',
          user_note: '无处不在',
          selected: true,
        },
      ],
    })
    mockCreateWordsBatch.mockResolvedValue([])

    render(<WordsView />)

    await waitFor(() => {
      expect(screen.getAllByText('导入 Word').length).toBeGreaterThan(0)
    })

    // Click 导入 Word
    fireEvent.click(screen.getAllByText('导入 Word')[0])

    // Should open the Word Import Modal
    expect(screen.getByText('Word 阅读生词导入（黄色高亮识别）')).toBeInTheDocument()
    expect(screen.getByText('上传 Word 文档 (.docx)')).toBeInTheDocument()

    // Switch to paste tab
    fireEvent.click(screen.getByText('直接粘贴富文本 / 高亮文字'))
    const textarea = screen.getByPlaceholderText(/在 Word 中按 Ctrl\+C 复制/)
    fireEvent.change(textarea, {
      target: { value: 'The modern world is ==ubiquitous (无处不在)==' },
    })

    // Click 开始识别标黄生词
    fireEvent.click(screen.getByText('开始识别标黄生词'))

    await waitFor(() => {
      expect(mockParseWordDoc).toHaveBeenCalled()
      expect(screen.getByText('成功识别 1 个标黄生词')).toBeInTheDocument()
      expect(screen.getByText('ubiquitous')).toBeInTheDocument()
      expect(screen.getByText(/📝 原文批注: 无处不在/)).toBeInTheDocument()
      expect(screen.getByText(/The modern world is ubiquitous/)).toBeInTheDocument()
    })

    // Confirm import
    const confirmBtn = screen.getByText(/确认导入生词库 \(1\)/)
    fireEvent.click(confirmBtn)

    await waitFor(() => {
      expect(mockCreateWordsBatch).toHaveBeenCalledWith([
        expect.objectContaining({
          word: 'ubiquitous',
          phonetic: 'juːˈbɪkwɪtəs',
          translation: 'adj. 普遍存在的；无处不在的 (我的标注: 无处不在)',
          category: '阅读积累',
          example_en: 'The modern world is ubiquitous in smart technology.',
        }),
      ])
    })
  })

  it('supports automatic dictionary lookup when adding a word', async () => {
    mockLookupDict.mockResolvedValue({
      word: 'pervasive',
      phonetic: 'pərˈveɪsɪv',
      translation: 'adj. 遍及的，弥漫的',
      definition_en: '(adj.) spreading widely throughout an area or group of people',
      example_en: 'Ageism is pervasive and entrenched in our society.',
      example_zh: '年龄歧视在我们的社会中普遍存在且根深蒂固。',
      word_forms: [
        { pos: 'adv.', word: 'pervasively', tran: '无处不在地' },
        { pos: 'n.', word: 'pervasiveness', tran: '无处不在' },
      ],
    })

    render(<WordsView />)

    await waitFor(() => {
      expect(screen.getAllByText('添加生词').length).toBeGreaterThan(0)
    })

    fireEvent.click(screen.getAllByText('添加生词')[0])

    expect(screen.getByRole('heading', { level: 2, name: '添加生词' })).toBeInTheDocument()
    const wordInput = screen.getByPlaceholderText(/如 ubiquitous/)
    fireEvent.change(wordInput, { target: { value: 'pervasive' } })

    const lookupBtn = screen.getByRole('button', { name: /查词释义/ })
    fireEvent.click(lookupBtn)

    await waitFor(() => {
      expect(mockLookupDict).toHaveBeenCalledWith('pervasive')
      expect(screen.getByDisplayValue('pərˈveɪsɪv')).toBeInTheDocument()
      expect(screen.getByDisplayValue('adj. 遍及的，弥漫的')).toBeInTheDocument()
    })
  })

  it('displays English definition and example with Chinese translation when expanded', async () => {
    render(<WordsView initialView="words" />)

    await waitFor(() => {
      expect(screen.getByText('ephemeral')).toBeInTheDocument()
    })

    // Click "释义与例句" button on ephemeral
    const expandBtns = screen.getAllByRole('button', { name: /释义与例句/ })
    fireEvent.click(expandBtns[0])

    // Should show English-English definition badge & text
    expect(screen.getByText('英英释义')).toBeInTheDocument()
    expect(screen.getByText('(adj.) lasting for a markedly brief time')).toBeInTheDocument()

    // Should show common word forms
    expect(screen.getByText('词性转化')).toBeInTheDocument()
    expect(screen.getByText('ephemerality')).toBeInTheDocument()
    expect(screen.getByText(/(短暂性)/)).toBeInTheDocument()

    // Should show Example sentence and Chinese translation
    expect(screen.getByText('例句')).toBeInTheDocument()
    expect(screen.getByText('Fame in the modern world is often ephemeral.')).toBeInTheDocument()
    expect(screen.getByText(/现代社会的名声往往是短暂的/)).toBeInTheDocument()
  })

  it('toggles expansion when clicking on the word itself', async () => {
    render(<WordsView initialView="words" />)

    await waitFor(() => {
      expect(screen.getByText('ephemeral')).toBeInTheDocument()
    })

    // Click directly on the word "ephemeral"
    fireEvent.click(screen.getByText('ephemeral'))

    // Should expand definition & examples
    expect(screen.getByText('英英释义')).toBeInTheDocument()
    expect(screen.getByText('(adj.) lasting for a markedly brief time')).toBeInTheDocument()

    // Click again to collapse
    fireEvent.click(screen.getByText('ephemeral'))
    expect(screen.queryByText('英英释义')).not.toBeInTheDocument()
  })

  it('toggles expansion when clicking on the blank area of the word card', async () => {
    render(<WordsView initialView="words" />)

    await waitFor(() => {
      expect(screen.getByText('ephemeral')).toBeInTheDocument()
    })

    // Click on the card row container (blank space)
    const cardRows = screen.getAllByTitle('点击展开释义与例句')
    fireEvent.click(cardRows[0])

    // Should expand
    expect(screen.getByText('英英释义')).toBeInTheDocument()

    // Click again on the card row
    fireEvent.click(cardRows[0])
    expect(screen.queryByText('英英释义')).not.toBeInTheDocument()
  })

  it('lemmatizes words when batch importing raw text', async () => {
    render(<WordsView />)

    await waitFor(() => {
      expect(screen.getAllByText('批量导入').length).toBeGreaterThan(0)
    })

    fireEvent.click(screen.getAllByText('批量导入')[0])

    expect(screen.getByRole('heading', { level: 2, name: '批量导入生词' })).toBeInTheDocument()
    const textarea = screen.getByPlaceholderText(/resilience/)
    fireEvent.change(textarea, {
      target: {
        value: 'collaborating 合作\nstudies 学习\nwent /went/ 过去',
      },
    })

    // Check preview
    expect(screen.getByText(/首词: collaborate → 合作/)).toBeInTheDocument()

    const importBtn = screen.getByRole('button', { name: /立即导入 \(3\)/ })
    fireEvent.click(importBtn)

    await waitFor(() => {
      expect(mockCreateWordsBatch).toHaveBeenCalledWith([
        expect.objectContaining({ word: 'collaborate', translation: '合作' }),
        expect.objectContaining({ word: 'study', translation: '学习' }),
        expect.objectContaining({ word: 'go', translation: '过去' }),
      ])
    })
  })

  it('switches to Ebbinghaus smart memory and learning streak analytics view', async () => {
    render(<WordsView />)

    // Click the analytics tab from Layer 1
    const analyticsTabBtn = screen.getByRole('button', { name: /艾宾浩斯智能记忆与背词统计/ })
    fireEvent.click(analyticsTabBtn)

    await waitFor(() => {
      expect(mockGetWordAnalytics).toHaveBeenCalled()
      expect(screen.getByText(/艾宾浩斯智能记忆曲线/)).toBeInTheDocument()
      expect(screen.getByText(/60天坚持打卡足迹墙/)).toBeInTheDocument()
      expect(screen.getByText(/艾宾浩斯 7 阶段词库留存分布/)).toBeInTheDocument()
      expect(screen.getByText(/未来 7 天智能复习节奏预测/)).toBeInTheDocument()
      expect(screen.getByText(/连续 7\+ 天/)).toBeInTheDocument()
    })
  })

  it('shows friendly retry fallback when analytics fails to load', async () => {
    mockGetWordAnalytics.mockRejectedValue(new Error('Network error 500'))
    render(<WordsView />)

    const analyticsTabBtn = screen.getByRole('button', { name: /艾宾浩斯智能记忆与背词统计/ })
    fireEvent.click(analyticsTabBtn)

    await waitFor(() => {
      expect(screen.getByText('数据加载未完成或请求超时')).toBeInTheDocument()
      expect(screen.getByText('Network error 500')).toBeInTheDocument()
      expect(screen.getByText('重新加载数据与图表')).toBeInTheDocument()
    })

    // Now recover on retry
    mockGetWordAnalytics.mockResolvedValue(MOCK_ANALYTICS)
    const retryBtn = screen.getByText('重新加载数据与图表')
    fireEvent.click(retryBtn)

    await waitFor(() => {
      expect(screen.getByText(/艾宾浩斯智能记忆曲线/)).toBeInTheDocument()
    })
  })

  it('supports admin vocabulary distribution to other users', async () => {
    render(<WordsView isAdmin={true} />)

    // Admin should see unified "分发词库" button in top bar
    const distBtn = screen.getByRole('button', { name: /分发词库/ })
    expect(distBtn).toBeInTheDocument()
    fireEvent.click(distBtn)

    // Modal opens
    await waitFor(() => {
      expect(screen.getByText('管理员词库分发')).toBeInTheDocument()
      expect(screen.getByText('Alice')).toBeInTheDocument()
      expect(screen.getByText('Bob')).toBeInTheDocument()
    })

    // Click "全选当前"
    const selectAllBtn = screen.getByText('全选当前')
    fireEvent.click(selectAllBtn)

    // Submit distribution
    const confirmBtn = screen.getByRole('button', { name: /确认分发给/ })
    fireEvent.click(confirmBtn)

    await waitFor(() => {
      expect(mockDistributeWords).toHaveBeenCalledWith(
        expect.objectContaining({
          user_ids: [2, 3],
        })
      )
      expect(screen.getByText('词库分发完成')).toBeInTheDocument()
      expect(screen.getByText('已成功分发给 Alice、Bob')).toBeInTheDocument()
    })
  })

  it('supports admin vocabulary distribution filtered by date group', async () => {
    render(<WordsView isAdmin={true} />)

    // Wait for initial data to load
    await waitFor(() => {
      expect(screen.getByText('今日背词与复习任务')).toBeInTheDocument()
    })

    // Unified "分发词库" button in top bar (only displayed once, no duplicate date group button)
    const distBtn = screen.getByRole('button', { name: /分发词库/ })
    expect(distBtn).toBeInTheDocument()
    fireEvent.click(distBtn)

    // Modal opens in date mode by default
    await waitFor(() => {
      expect(screen.getByText('管理员词库分发')).toBeInTheDocument()
      expect(screen.getByText('按录入日期')).toBeInTheDocument()
    })

    // Click "按录入日期" button to ensure date mode
    fireEvent.click(screen.getByRole('button', { name: /按录入日期/ }))

    // Click "全选当前" target users
    const selectAllBtn = screen.getByText('全选当前')
    fireEvent.click(selectAllBtn)

    // Confirm distribution
    const confirmBtn = screen.getByRole('button', { name: /确认分发给/ })
    fireEvent.click(confirmBtn)

    await waitFor(() => {
      expect(mockDistributeWords).toHaveBeenCalledWith(
        expect.objectContaining({
          user_ids: [2, 3],
          date_filter: '2026-10-23',
        })
      )
    })
  })

  it('drills down from analytics stage to words list with stage filter banner', async () => {
    render(<WordsView />)

    // Go to analytics view
    const analyticsTabBtn = screen.getByRole('button', { name: /艾宾浩斯智能记忆与背词统计/ })
    fireEvent.click(analyticsTabBtn)

    await waitFor(() => {
      expect(screen.getByText('阶段 1 · 24h首轮稳固')).toBeInTheDocument()
    })

    // Click on Stage 1 in the 7-stage ladder
    fireEvent.click(screen.getByText('阶段 1 · 24h首轮稳固'))

    // Should switch to words view (Layer 2) and display the stage filter banner
    await waitFor(() => {
      expect(screen.getByText(/当前按艾宾浩斯阶段筛选/)).toBeInTheDocument()
      expect(screen.getByText(/阶段 1 · 24h首轮稳固/)).toBeInTheDocument()
      expect(screen.getByText('清除阶段筛选')).toBeInTheDocument()
    })

    // Click clear stage filter
    fireEvent.click(screen.getByText('清除阶段筛选'))

    await waitFor(() => {
      expect(screen.queryByText(/当前按艾宾浩斯阶段筛选/)).not.toBeInTheDocument()
    })
  })
})

