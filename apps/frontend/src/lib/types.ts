export type PlanStatus = 'pending' | 'in_progress' | 'done' | 'cancelled'
export type Priority = 'high' | 'medium' | 'low'

export interface Plan {
  id: number
  date: string
  title: string
  description: string
  start_time?: string | null
  end_time?: string | null
  status: PlanStatus
  priority: Priority
  category: string
  images?: string[]
  created_at: string
  updated_at: string
}

export interface PlanPayload {
  date: string
  title: string
  description?: string
  start_time?: string | null
  end_time?: string | null
  status?: PlanStatus
  priority?: Priority
  category?: string
  images?: string[]
}

export interface RecordEntry {
  id: number
  date: string
  title: string
  content: string
  duration_minutes?: number | null
  is_completed: boolean
  category: string
  linked_plan_id?: number | null
  /** manual：自己记的；plan：勾选计划完成后自动生成 */
  source?: 'manual' | 'plan'
  images?: string[]
  done_at?: string | null
  created_at: string
}

export interface RecordEntryPayload {
  date: string
  title: string
  content?: string
  duration_minutes?: number | null
  is_completed?: boolean
  category?: string
  linked_plan_id?: number | null
  images?: string[]
}

export interface StatsDay {
  date: string
  total_plans: number
  done_plans: number
  planned_minutes: number
  records_count: number
  recorded_minutes: number
}

export interface StatsOverview {
  start: string
  end: string
  total_plans: number
  done_plans: number
  cancelled_plans: number
  /** 完成率口径：自己新建的计划（不含课表、不含改道）与「记一笔」 */
  self_plans: number
  self_done_plans: number
  records_count: number
  done_records: number
  completion_rate: number
  planned_minutes: number
  recorded_minutes: number
  by_category: Record<string, number>
  days: StatsDay[]
  consecutive_recording_days: number
}

export interface HeatmapDay {
  date: string
  completed_plans: number
  records_count: number
}

export interface MemoryReport {
  start: string
  end: string
  period_days: number
  records_count: number
  recorded_minutes: number
  active_days: number
  consecutive_recording_days: number
  total_plans: number
  done_plans: number
  unfinished_plans: number
  cancelled_plans: number
  /** 完成率口径：自己新建的计划（不含课表、不含改道）与「记一笔」 */
  self_plans: number
  self_done_plans: number
  done_records: number
  completion_rate: number
  by_category: Record<string, number>
  top_categories: string[]
  busiest_day?: string | null
  unfinished: Plan[]
}

export interface Backup {
  version: number
  exported_at: string
  plans: Plan[]
  records: RecordEntry[]
}

export interface AuthUser {
  id: number
  email: string
  name: string
  is_admin: boolean
  is_active: boolean
}

export interface AuthSession extends AuthUser {
  token: string
  expires_in: number
}

export interface SendCodeResult {
  message: string
  expires_in: number
  cooldown: number
  dev_code?: string | null
}

export interface CaptchaChallenge {
  captcha_id: string
  background: string
  piece: string
  piece_y: number
  piece_width: number
  piece_height: number
  width: number
  height: number
  target_x?: number | null
}

export interface CaptchaResult {
  captcha_token: string
}

export interface FeedbackResponse {
  submitted: boolean
  message: string
}

export interface AdminUser {
  id: number
  email: string
  name: string
  is_admin: boolean
  is_active: boolean
  created_at: string
}

export interface AdminUserUpdate {
  name?: string
  email?: string
  is_admin?: boolean
  is_active?: boolean
  password?: string
}

/** 管理员批量导入日程：解析出来的一行（与后端 AdminScheduleRow 对齐）。 */
export interface AdminScheduleRow {
  date: string
  title: string
  description: string
  start_time: string | null
  end_time: string | null
  category: string
  priority: Priority
  status: PlanStatus
}

export interface AdminSchedulePreview {
  rows: AdminScheduleRow[]
  warnings: string[]
  skipped: number
  columns: Record<string, string>
}

export interface AdminScheduleImportPayload {
  rows: AdminScheduleRow[]
  user_ids?: number[]
  include_self?: boolean
  all_users?: boolean
  skip_duplicates?: boolean
}

export interface AdminScheduleTarget {
  user_id: number
  name: string
  created: number
  skipped_past: number
  skipped_duplicate: number
}

export interface AdminScheduleImportResult {
  created: number
  skipped_past: number
  skipped_duplicate: number
  targets: AdminScheduleTarget[]
  plan_ids: number[]
  batch_id: number | null
}

/** 批量导入历史里某个用户的明细（与后端 AdminScheduleBatchItemOut 对齐）。 */
export interface AdminScheduleBatchItem {
  user_id: number | null
  user_name: string
  created: number
  skipped_past: number
  skipped_duplicate: number
  cancelled: boolean
}

/** 一次批量导入的历史记录（与后端 AdminScheduleBatchOut 对齐）。 */
export interface AdminScheduleBatch {
  id: number
  created_at: string
  date_start: string | null
  date_end: string | null
  rows_count: number
  created_count: number
  skipped_past: number
  skipped_duplicate: number
  remaining_plans: number
  items: AdminScheduleBatchItem[]
}

export interface RegisterPayload {
  name: string
  email: string
  password: string
  code: string
  captcha_token: string
}

export interface LoginPayload {
  email: string
  password: string
  captcha_token: string
}

export interface ResetPasswordPayload {
  email: string
  code: string
  password: string
  captcha_token: string
}

export interface PeriodTime {
  start: string
  end: string
}

export interface Course {
  id: number
  term: string
  name: string
  code?: string | null
  teacher?: string | null
  location?: string | null
  day_of_week: number
  start_period: number
  end_period: number
  week_mask?: string | null
  week_label?: string | null
  credit?: number | null
  course_type?: string | null
  created_at: string
}

export interface CourseDraft {
  term: string
  name: string
  code?: string | null
  teacher?: string | null
  location?: string | null
  day_of_week: number
  start_period: number
  end_period: number
  week_mask?: string | null
  week_label?: string | null
  credit?: number | null
  course_type?: string | null
}

export interface TimetableSettings {
  active_term: string
  week1_date?: string | null
  period_times: PeriodTime[]
}

export interface ParseTimetableResult {
  term?: string | null
  courses: CourseDraft[]
  warnings: string[]
}

export interface WiseduCaptcha {
  captcha_token: string
  image: string
}

export interface CourseBulkResult {
  term: string
  saved: number
}

export interface GeneratePlansResult {
  created: number
  skipped_past: number
  skipped_duplicate: number
}

export interface PushConfig {
  server_supported: boolean
  public_key: string
}

export interface PushStatus {
  server_supported: boolean
  subscriptions: number
  public_key: string
}

export interface PushSubscriptionPayload {
  endpoint: string
  keys: { p256dh: string; auth: string }
  user_agent?: string
}

export interface PushSendResult {
  success: number
  failed: number
}

export type PushScheduleRecurrence = 'daily' | 'weekly' | 'monthly' | 'yearly'

export interface PushSchedulePayload {
  enabled: boolean
  recurrence: PushScheduleRecurrence
  times: string[]
  days_of_week: number[]
  day_of_month: number[]
  month?: number | null
  day?: number | null
  batch_days: number
}

export interface PushSchedule extends PushSchedulePayload {
  id: number
  last_fired_at?: string | null
  created_at: string
  updated_at: string
}

export interface PushScheduleView {
  exists: boolean
  schedule?: PushSchedule | null
  next_fire?: string | null
  preview?: string | null
}

export interface PushNotification {
  id?: number | string
  title: string
  body?: string
  url?: string
  icon?: string
  ts: number
}

/** 管理员广播的公告：每个人下次打开网站时弹一次，确认后不再弹。 */
export interface Announcement {
  id: number
  title: string
  body: string
  level: string
  created_at: string
}

export interface AnnouncementAdmin extends Announcement {
  created_by_name?: string | null
  read_count: number
  user_count: number
}

export interface AnnouncementPayload {
  title: string
  body?: string
  level?: 'info' | 'important'
}

/** 手环扫码连接的状态机：pending → approved → claimed。 */
export type DeviceHandshakeStatus = 'pending' | 'approved' | 'claimed' | 'expired'

export interface DeviceHandshakeInfo {
  code: string
  device_label: string
  status: DeviceHandshakeStatus
  expires_in: number
}

/** 已连接设备（后端一条访问令牌对应一条记录）。 */
export interface ConnectedDevice {
  id: number
  device_kind: string
  device_label?: string | null
  created_at: string
  expires_at: string
  is_current: boolean
}

export type View = 'today' | 'weiyang' | 'calendar' | 'list' | 'heatmap' | 'memory' | 'timetable' | 'notifications' | 'changelog' | 'admin' | 'notes'

/** Obsidian 同步过来的笔记（网页端按富文本展示）。 */
export interface ObsidianSettings {
  has_api_key: boolean
  api_key_created_at?: string | null
  sync_root: string
  note_count: number
}

export interface ObsidianApiKeyResult {
  api_key: string
  created_at: string
}

export interface ObsidianNoteListItem {
  path: string
  title: string
  updated_at: string
}

export interface ObsidianNote {
  path: string
  title: string
  content_html: string
  updated_at: string
}


export interface ObsidianDistributePayload {
  path: string
  user_ids?: number[]
  user_id?: number
  target_path?: string
}

export interface ObsidianDistributeTarget {
  user_id: number
  name: string
  email: string
  status: 'created' | 'updated'
}

export interface ObsidianDistributeResult {
  ok: boolean
  count: number
  path: string
  dest_path: string
  targets: ObsidianDistributeTarget[]
  message: string
}
