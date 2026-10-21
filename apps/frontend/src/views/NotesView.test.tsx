import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NotesView } from './NotesView'
import { api } from '../lib/api'
import type { AdminUser, ObsidianNote, ObsidianNoteListItem } from '../lib/types'

vi.mock('../lib/api', () => ({
  api: {
    fetchObsidianNotes: vi.fn(),
    fetchObsidianNote: vi.fn(),
    fetchObsidianSettings: vi.fn(),
    fetchUsers: vi.fn(),
    distributeObsidianNote: vi.fn(),
  },
}))

vi.mock('../lib/auth', () => ({
  getStoredUser: () => ({
    id: 1,
    email: 'admin@example.com',
    name: '管理员',
    is_admin: true,
    is_active: true,
  }),
}))

const mockFetchNotes = vi.mocked(api.fetchObsidianNotes)
const mockFetchNote = vi.mocked(api.fetchObsidianNote)
const mockFetchUsers = vi.mocked(api.fetchUsers)
const mockDistributeNote = vi.mocked(api.distributeObsidianNote)

const MOCK_NOTES: ObsidianNoteListItem[] = [
  { path: '研发/计划.md', title: '计划', updated_at: '2026-10-21T00:00:00' },
  { path: '个人/日记.md', title: '日记', updated_at: '2026-10-21T00:00:00' },
]

const MOCK_NOTE_CONTENT: ObsidianNote = {
  path: '研发/计划.md',
  title: '计划',
  content_html: '<h1>计划内容</h1><p>第一季度规划</p>',
  updated_at: '2026-10-21T00:00:00',
}

const MOCK_USERS: AdminUser[] = [
  { id: 1, email: 'admin@example.com', name: '管理员', is_admin: true, is_active: true, created_at: '2026-01-01' },
  { id: 2, email: 'user2@example.com', name: '李四', is_admin: false, is_active: true, created_at: '2026-01-02' },
  { id: 3, email: 'user3@example.com', name: '王五', is_admin: false, is_active: false, created_at: '2026-01-03' }, // inactive
]

function renderWithClient(ui: React.ReactElement) {
  const qc = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  })
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>)
}

describe('NotesView', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockFetchNotes.mockResolvedValue(MOCK_NOTES)
    mockFetchNote.mockResolvedValue(MOCK_NOTE_CONTENT)
    mockFetchUsers.mockResolvedValue(MOCK_USERS)
  })

  it('普通用户界面不显示「分发笔记」按钮', async () => {
    renderWithClient(<NotesView isAdmin={false} />)

    expect(await screen.findByText('计划内容')).toBeInTheDocument()
    expect(screen.queryByText('分发笔记')).not.toBeInTheDocument()
  })

  it('管理员界面显示「分发笔记」按钮，并可打开分发弹窗', async () => {
    renderWithClient(<NotesView isAdmin={true} />)

    expect(await screen.findByText('计划内容')).toBeInTheDocument()
    const distributeBtns = screen.getAllByText('分发笔记')
    expect(distributeBtns.length).toBeGreaterThan(0)

    // 点击分发笔记
    fireEvent.click(distributeBtns[0])

    // 弹出分发弹窗
    expect(await screen.findByText('分发笔记给其他用户')).toBeInTheDocument()
    expect(screen.getByText('目标笔记：')).toBeInTheDocument()
  })

  it('管理员可以指定某个用户分发笔记，并显示成功反馈', async () => {
    mockDistributeNote.mockResolvedValue({
      ok: true,
      count: 1,
      path: '研发/计划.md',
      dest_path: '研发/计划.md',
      targets: [
        { user_id: 2, name: '李四', email: 'user2@example.com', status: 'created' },
      ],
      message: '已成功将笔记分发给 李四',
    })

    renderWithClient(<NotesView isAdmin={true} />)

    // 等待笔记加载
    expect(await screen.findByText('计划内容')).toBeInTheDocument()

    // 打开分发弹窗
    const distributeBtns = screen.getAllByText('分发笔记')
    fireEvent.click(distributeBtns[0])

    // 用户李四出现（王五停用，不应出现）
    expect(await screen.findByText('李四')).toBeInTheDocument()
    expect(screen.queryByText('王五')).not.toBeInTheDocument()

    // 点击李四一行的「仅选此人」指定李四
    const onlyBtns = screen.getAllByText('仅选此人')
    fireEvent.click(onlyBtns[1]) // 第一个通常是管理员自己，第二个是李四

    expect(screen.getByText('已选 1 人')).toBeInTheDocument()

    // 点击确认分发
    const submitBtn = screen.getByText('确认分发')
    fireEvent.click(submitBtn)

    await waitFor(() => {
      expect(mockDistributeNote).toHaveBeenCalledWith({
        path: '研发/计划.md',
        user_ids: [2],
        target_path: '研发/计划.md',
      })
    })

    expect(await screen.findByText('已成功将笔记分发给 李四')).toBeInTheDocument()
  })
})
