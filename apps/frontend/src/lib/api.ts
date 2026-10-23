import type {
  AdminScheduleBatch,
  AdminUser,
  AdminUserUpdate,
  AdminScheduleImportPayload,
  AdminScheduleImportResult,
  AdminSchedulePreview,
  Announcement,
  AnnouncementAdmin,
  AnnouncementPayload,
  AuthSession,
  AuthUser,
  Backup,
  CaptchaChallenge,
  CaptchaResult,
  ConnectedDevice,
  Course,
  CourseBulkResult,
  CourseDraft,
  DeviceHandshakeInfo,
  FeedbackResponse,
  GeneratePlansResult,
  LoginPayload,
  MemoryReport,
  ObsidianApiKeyResult,
  ObsidianNote,
  ObsidianNoteListItem,
  ObsidianSettings,
  ObsidianDistributePayload,
  ObsidianDistributeResult,
  ParseTimetableResult,
  PeriodTime,
  Plan,
  PlanPayload,
  PushConfig,
  PushSchedule,
  PushSchedulePayload,
  PushScheduleView,
  PushSendResult,
  PushStatus,
  PushSubscriptionPayload,
  RecordEntry,
  RecordEntryPayload,
  RegisterPayload,
  ResetPasswordPayload,
  SendCodeResult,
  StatsOverview,
  TimetableSettings,
  VocabularyAnalytics,
  VocabularyDistributePayload,
  VocabularyDistributeResult,
  VocabularyStats,
  VocabularyWord,
  VocabularyWordPayload,
  WiseduCaptcha,
  WordDocParseResult,
  WordFormItem,
} from './types'
import { clearAuth, getToken } from './auth'

const BASE = '/api'

class ApiError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getToken()
  const isForm = options.body instanceof FormData
  const headers = new Headers(options.headers)
  if (token) headers.set('Authorization', `Bearer ${token}`)
  if (!isForm) headers.set('Content-Type', 'application/json')
  const res = await fetch(`${BASE}${path}`, {
    ...options,
    headers,
  })
  if (!res.ok) {
    let detail = res.statusText
    try {
      const body = await res.json()
      detail = body.detail ?? detail
      if (Array.isArray(detail)) {
        detail = detail
          .map((d) => (d && typeof d === 'object' ? d.msg ?? d.message ?? (d.loc ?? []).join(' ') : String(d)))
          .filter(Boolean)
          .join('；')
      } else if (detail && typeof detail === 'object') {
        detail = (detail as { msg?: string; message?: string }).msg ?? (detail as { message?: string }).message ?? '请求参数有误'
      }
    } catch {
      /* ignore */
    }
    if (res.status === 401) clearAuth()
    throw new ApiError(detail, res.status)
  }
  if (res.status === 204) return undefined as T
  return res.json() as Promise<T>
}

function qs(params: Record<string, string | number | undefined>): string {
  const entries = Object.entries(params).filter(([, v]) => v !== undefined && v !== '')
  if (!entries.length) return ''
  return '?' + new URLSearchParams(entries as [string, string][]).toString()
}

/** 下载类接口：成功时拿的是文件流，失败时后端仍然返回 JSON 错误。 */
async function requestBlob(path: string, options: RequestInit = {}): Promise<Blob> {
  const token = getToken()
  const headers = new Headers(options.headers)
  if (token) headers.set('Authorization', `Bearer ${token}`)
  const res = await fetch(`${BASE}${path}`, { ...options, headers })
  if (!res.ok) {
    let detail: unknown = res.statusText
    try {
      const body = await res.json()
      detail = body.detail ?? detail
      if (detail && typeof detail === 'object') {
        const shaped = detail as { msg?: string; message?: string }
        detail = shaped.msg ?? shaped.message ?? '请求失败'
      }
    } catch {
      /* ignore */
    }
    if (res.status === 401) clearAuth()
    throw new ApiError(String(detail), res.status)
  }
  return res.blob()
}

export const api = {
  createCaptcha() {
    return request<CaptchaChallenge>('/captcha', { method: 'POST' })
  },
  verifyCaptcha(payload: { captcha_id: string; x: number }) {
    return request<CaptchaResult>('/captcha/verify', { method: 'POST', body: JSON.stringify(payload) })
  },
  sendCode(email: string, captcha_token: string) {
    return request<SendCodeResult>('/auth/send-code', { method: 'POST', body: JSON.stringify({ email, captcha_token }) })
  },
  register(payload: RegisterPayload) {
    return request<AuthSession>('/auth/register', { method: 'POST', body: JSON.stringify(payload) })
  },
  login(payload: LoginPayload) {
    return request<AuthSession>('/auth/login', { method: 'POST', body: JSON.stringify(payload) })
  },
  sendResetCode(email: string, captcha_token: string) {
    return request<SendCodeResult>('/auth/forgot-password', { method: 'POST', body: JSON.stringify({ email, captcha_token }) })
  },
  resetPassword(payload: ResetPasswordPayload) {
    return request<{ message: string }>('/auth/reset-password', { method: 'POST', body: JSON.stringify(payload) })
  },
  logout() {
    return request<void>('/auth/logout', { method: 'POST' })
  },
  me() {
    return request<AuthUser>('/auth/me')
  },

  /** 手环连接：查看某台手环的握手状态（扫码后确认前先看一眼）。 */
  deviceHandshake(code: string) {
    return request<DeviceHandshakeInfo>(`/devices/handshake/${code}`)
  },
  /** 手环连接：确认把这台手环绑定到当前账号。 */
  approveDeviceHandshake(code: string) {
    return request<DeviceHandshakeInfo>(`/devices/handshake/${code}/approve`, { method: 'POST' })
  },
  /** 已连接设备列表（手环 + 浏览器登录）。 */
  fetchDevices() {
    return request<ConnectedDevice[]>('/devices')
  },
  /** 解绑设备（吊销其访问令牌）。 */
  revokeDevice(id: number) {
    return request<void>(`/devices/${id}`, { method: 'DELETE' })
  },
  /** 手环安装包：服务端是否具备打包条件（缺 Node / 依赖 / 签名时给出原因）。 */
  watchAppBuildStatus() {
    return request<{ available: boolean; reason: string }>('/devices/watchapp/status')
  },
  /** 手环安装包：用当前账号的课表在服务端打包，返回 rpk 文件流。 */
  buildWatchApp() {
    return requestBlob('/devices/watchapp/build', { method: 'POST' })
  },

  fetchPlans(params: { start?: string; end?: string; status?: string; category?: string; q?: string } = {}) {
    return request<Plan[]>(`/plans${qs(params)}`)
  },
  fetchUnfinishedPlans() {
    return request<Plan[]>('/plans/unfinished')
  },
  createPlan(payload: PlanPayload) {
    return request<Plan>('/plans', { method: 'POST', body: JSON.stringify(payload) })
  },
  updatePlan(id: number, payload: Partial<PlanPayload>) {
    return request<Plan>(`/plans/${id}`, { method: 'PATCH', body: JSON.stringify(payload) })
  },
  deletePlan(id: number) {
    return request<void>(`/plans/${id}`, { method: 'DELETE' })
  },
  deletePlans(planIds: number[]) {
    return request<{ deleted: number; skipped: number[] }>(`/plans/batch-delete`, {
      method: 'POST',
      body: JSON.stringify({ plan_ids: planIds }),
    })
  },

  fetchRecords(params: { start?: string; end?: string; category?: string; q?: string } = {}) {
    return request<RecordEntry[]>(`/records${qs(params)}`)
  },
  createRecord(payload: RecordEntryPayload) {
    return request<RecordEntry>('/records', { method: 'POST', body: JSON.stringify(payload) })
  },
  updateRecord(id: number, payload: Partial<RecordEntryPayload>) {
    return request<RecordEntry>(`/records/${id}`, { method: 'PATCH', body: JSON.stringify(payload) })
  },
  deleteRecord(id: number) {
    return request<void>(`/records/${id}`, { method: 'DELETE' })
  },

  fetchStats(start: string, end: string) {
    return request<StatsOverview>(`/stats/overview${qs({ start, end })}`)
  },
  fetchMemoryReport(start: string, end: string) {
    return request<MemoryReport>(`/reports/memory${qs({ start, end })}`)
  },

  fetchUsers() {
    return request<AdminUser[]>('/admin/users')
  },
  fetchLatestAnnouncement() {
    return request<Announcement | null>('/announcements/latest')
  },
  acknowledgeAnnouncement(id: number) {
    return request<void>(`/announcements/${id}/read`, { method: 'POST' })
  },
  fetchAnnouncements() {
    return request<AnnouncementAdmin[]>('/announcements')
  },
  createAnnouncement(payload: AnnouncementPayload) {
    return request<AnnouncementAdmin>('/announcements', { method: 'POST', body: JSON.stringify(payload) })
  },
  deleteAnnouncement(id: number) {
    return request<void>(`/announcements/${id}`, { method: 'DELETE' })
  },

  // ---------------- Obsidian 同步 ----------------
  fetchObsidianSettings() {
    return request<ObsidianSettings>('/obsidian/settings')
  },
  regenerateObsidianApiKey() {
    return request<ObsidianApiKeyResult>('/obsidian/settings/api-key', { method: 'POST' })
  },
  setObsidianSyncRoot(sync_root: string) {
    return request<ObsidianSettings>('/obsidian/settings/root', { method: 'PUT', body: JSON.stringify({ sync_root }) })
  },
  fetchObsidianNotes() {
    return request<ObsidianNoteListItem[]>('/obsidian/notes')
  },
  fetchObsidianNote(path: string) {
    return request<ObsidianNote>(`/obsidian/notes/content${qs({ path })}`)
  },
  distributeObsidianNote(payload: ObsidianDistributePayload) {
    return request<ObsidianDistributeResult>('/obsidian/notes/distribute', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },
  updateUser(id: number, payload: AdminUserUpdate) {
    return request<AdminUser>(`/admin/users/${id}`, { method: 'PATCH', body: JSON.stringify(payload) })
  },
  deleteUser(id: number) {
    return request<void>(`/admin/users/${id}`, { method: 'DELETE' })
  },
  previewAdminSchedule(file: File) {
    const form = new FormData()
    form.append('file', file)
    return request<AdminSchedulePreview>('/admin/schedule/preview', { method: 'POST', body: form })
  },
  importAdminSchedule(payload: AdminScheduleImportPayload) {
    return request<AdminScheduleImportResult>('/admin/schedule/import', { method: 'POST', body: JSON.stringify(payload) })
  },
  rollbackAdminSchedule(plan_ids: number[]) {
    return request<{ deleted: number }>('/admin/schedule/rollback', { method: 'POST', body: JSON.stringify({ plan_ids }) })
  },
  fetchAdminScheduleImports() {
    return request<AdminScheduleBatch[]>('/admin/schedule/imports')
  },
  cancelAdminScheduleImport(batchId: number) {
    return request<{ deleted: number }>(`/admin/schedule/imports/${batchId}/cancel`, { method: 'POST' })
  },
  cancelAdminScheduleImportForUser(batchId: number, userId: number) {
    return request<{ deleted: number }>(`/admin/schedule/imports/${batchId}/cancel-user/${userId}`, { method: 'POST' })
  },
  downloadAdminScheduleTemplate() {
    return requestBlob('/admin/schedule/template')
  },
  exportBackup() {
    return request<Backup>('/backup/export', { method: 'POST' })
  },
  importBackup(payload: Backup) {
    return request<{ imported_plans: number; imported_records: number }>('/backup/import', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },

  submitFeedback(payload: { content: string; contact?: string; images: File[] }) {
    const form = new FormData()
    form.append('content', payload.content)
    if (payload.contact) form.append('contact', payload.contact)
    for (const image of payload.images) form.append('images', image)
    return request<FeedbackResponse>('/feedback', { method: 'POST', body: form })
  },

  parseTimetable(payload: { file?: File; raw_text?: string; term?: string }) {
    const form = new FormData()
    if (payload.file) form.append('file', payload.file)
    if (payload.raw_text) form.append('raw_text', payload.raw_text)
    if (payload.term) form.append('term', payload.term)
    return request<ParseTimetableResult>('/timetable/parse', { method: 'POST', body: form })
  },
  fetchWiseduCaptcha(payload: { base_url?: string } = {}) {
    return request<WiseduCaptcha>('/timetable/wisedu/captcha', { method: 'POST', body: JSON.stringify(payload) })
  },
  fetchWiseduTimetable(payload: { username: string; password: string; captcha_token: string; captcha_code?: string; term?: string; base_url?: string }) {
    return request<ParseTimetableResult>('/timetable/wisedu/fetch', { method: 'POST', body: JSON.stringify(payload) })
  },
  saveCourses(payload: { term: string; courses: CourseDraft[]; week1_date?: string; period_times?: PeriodTime[] }) {
    return request<CourseBulkResult>('/timetable/courses', { method: 'POST', body: JSON.stringify(payload) })
  },
  fetchCourses(params: { term?: string } = {}) {
    return request<{ term?: string | null; courses: Course[]; settings: TimetableSettings }>(`/timetable/courses${qs(params)}`)
  },
  deleteCourse(id: number) {
    return request<void>(`/timetable/courses/${id}`, { method: 'DELETE' })
  },
  fetchTimetableSettings() {
    return request<TimetableSettings>('/timetable/settings')
  },
  updateTimetableSettings(payload: Partial<TimetableSettings>) {
    return request<TimetableSettings>('/timetable/settings', { method: 'PATCH', body: JSON.stringify(payload) })
  },
  generatePlans(payload: { term: string; week_start: string }) {
    return request<GeneratePlansResult>('/timetable/generate-plans', { method: 'POST', body: JSON.stringify(payload) })
  },

  pushConfig() {
    return request<PushConfig>('/push/config')
  },
  pushStatus() {
    return request<PushStatus>('/push/status')
  },
  subscribePush(payload: PushSubscriptionPayload) {
    return request<{ id: number; endpoint: string; created_at: string }>('/push/subscribe', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },
  unsubscribePush(payload: { endpoint: string }) {
    return request<void>('/push/unsubscribe', { method: 'POST', body: JSON.stringify(payload) })
  },
  sendTestPush() {
    return request<PushSendResult>('/push/test', { method: 'POST' })
  },
  fetchPushSchedule() {
    return request<PushScheduleView>('/push/schedule')
  },
  updatePushSchedule(payload: PushSchedulePayload) {
    return request<PushSchedule>('/push/schedule', { method: 'PUT', body: JSON.stringify(payload) })
  },

  // ── 背单词（Vocabulary） ───────────────────────────────────────────
  listWords(params: {
    category?: string
    mastered?: boolean
    due_today?: boolean
    mistakes_only?: boolean
    q?: string
  } = {}) {
    const p: Record<string, string | number | undefined> = {
      category: params.category,
      mastered: params.mastered !== undefined ? (params.mastered ? 'true' : 'false') : undefined,
      due_today: params.due_today ? 'true' : undefined,
      mistakes_only: params.mistakes_only ? 'true' : undefined,
      q: params.q,
    }
    return request<VocabularyWord[]>(`/vocabulary${qs(p)}`)
  },
  getWordStats() {
    return request<VocabularyStats>('/vocabulary/stats')
  },
  getWordAnalytics() {
    return request<VocabularyAnalytics>('/vocabulary/analytics')
  },
  getWord(id: number) {
    return request<VocabularyWord>(`/vocabulary/${id}`)
  },
  createWord(payload: VocabularyWordPayload) {
    return request<VocabularyWord>('/vocabulary', { method: 'POST', body: JSON.stringify(payload) })
  },
  createWordsBatch(words: VocabularyWordPayload[]) {
    return request<VocabularyWord[]>('/vocabulary/batch', { method: 'POST', body: JSON.stringify({ words }) })
  },
  updateWord(id: number, payload: Partial<VocabularyWordPayload>) {
    return request<VocabularyWord>(`/vocabulary/${id}`, { method: 'PATCH', body: JSON.stringify(payload) })
  },
  toggleWordMastered(id: number, mastered: boolean) {
    return request<VocabularyWord>(`/vocabulary/${id}/mastered`, {
      method: 'PATCH',
      body: JSON.stringify({ mastered }),
    })
  },
  deleteWord(id: number) {
    return request<void>(`/vocabulary/${id}`, { method: 'DELETE' })
  },
  batchDeleteWords(word_ids: number[]) {
    return request<{ deleted: number }>('/vocabulary/batch-delete', {
      method: 'POST',
      body: JSON.stringify({ word_ids }),
    })
  },
  batchSetWordsMastered(word_ids: number[], mastered: boolean) {
    return request<{ updated: number; mastered: boolean }>('/vocabulary/batch-mastered', {
      method: 'POST',
      body: JSON.stringify({ word_ids, mastered }),
    })
  },
  submitWordReview(word_id: number, result: 'remembered' | 'fuzzy' | 'forgotten' | 'correct' | 'wrong') {
    return request<VocabularyWord>('/vocabulary/review', {
      method: 'POST',
      body: JSON.stringify({ word_id, result }),
    })
  },
  parseWordDoc(file?: File | null, text?: string, category?: string) {
    const form = new FormData()
    if (file) form.append('file', file)
    if (text) form.append('text', text)
    if (category) form.append('category', category)
    return request<WordDocParseResult>('/vocabulary/parse-word-doc', {
      method: 'POST',
      body: form,
    })
  },
  lookupDict(word: string) {
    return request<{
      word: string
      phonetic: string | null
      translation: string
      definition_en: string | null
      example_en: string | null
      example_zh: string | null
      word_forms: WordFormItem[] | null
    }>(`/vocabulary/dict-lookup?word=${encodeURIComponent(word)}`)
  },
  autoEnrichWord(id: number) {
    return request<VocabularyWord>(`/vocabulary/${id}/auto-enrich`, {
      method: 'POST',
    })
  },
  batchAutoEnrich() {
    return request<{ updated: number }>('/vocabulary/batch-auto-enrich', {
      method: 'POST',
    })
  },
  distributeWords(payload: VocabularyDistributePayload) {
    return request<VocabularyDistributeResult>('/vocabulary/distribute', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },
}
