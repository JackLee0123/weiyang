import { useCallback, useEffect, useState } from 'react'
import { LoginPage } from './components/LoginPage'
import { Sidebar } from './components/Sidebar'
import { Modal } from './components/Modal'
import { NotificationsPanel } from './components/NotificationsPanel'
import { BackupPanel } from './components/BackupPanel'
import { DeviceConnectPanel } from './components/DeviceConnectPanel'
import { PushPrompt } from './components/PushPrompt'
import { AnnouncementPopup } from './components/AnnouncementPopup'
import { PlanForm } from './components/PlanForm'
import { FocusFlightOverlay } from './components/FocusFlightOverlay'
import { TodayView } from './views/TodayView'
import { WeiyangView } from './views/WeiyangView'
import { MemoryView } from './views/MemoryView'
import { NotesView } from './views/NotesView'
import { WordsView } from './views/WordsView'
import { CalendarView } from './views/CalendarView'
import { HeatmapView } from './views/HeatmapView'
import { ListView } from './views/ListView'
import { NotificationsView } from './views/NotificationsView'
import { TimetableView } from './views/TimetableView'
import { ChangelogView } from './views/ChangelogView'
import { AdminView } from './views/AdminView'
import { todayISO } from './lib/date'
import { useTheme } from './lib/theme'
import { api } from './lib/api'
import { clearAuth, getStoredUser, getToken, onAuthChange, updateStoredUser, type StoredUser } from './lib/auth'
import type { View } from './lib/types'

function initialView(): View {
  if (typeof window === 'undefined') return 'today'
  if (window.location.pathname.endsWith('/notifications')) return 'notifications'
  if (window.location.hash.includes('notifications')) return 'notifications'
  return 'today'
}

/**
 * 从地址栏里读配对用的连接码。
 * `npm run sync` 会直接打开 `/?code=123456`，这样用户点一下「连接」就行，
 * 不用再把终端里的 6 位码抄一遍。
 */
function readPairCode(): string {
  if (typeof window === 'undefined') return ''
  const params = new URLSearchParams(window.location.search)
  for (const key of ['code', 'pair', 'c']) {
    const value = params.get(key)
    if (value) return value
  }
  return ''
}

export default function App() {
  const [view, setView] = useState<View>(initialView)
  const [date, setDate] = useState(todayISO())
  const [showAddPlan, setShowAddPlan] = useState(false)
  const [showFocus, setShowFocus] = useState(false)
  const [showNotifications, setShowNotifications] = useState(false)
  const [showBackup, setShowBackup] = useState(false)
  const [showDevices, setShowDevices] = useState(false)
  const [pairCode] = useState(readPairCode)
  const [isAuthed, setIsAuthed] = useState(() => typeof window !== 'undefined' && !!getToken())
  const { theme, toggleTheme } = useTheme()
  const [user, setUser] = useState<StoredUser | null>(() => getStoredUser())

  useEffect(() => {
    const sync = () => {
      const authed = !!getToken()
      setUser(getStoredUser())
      setIsAuthed(authed)
    }
    return onAuthChange(sync)
  }, [])

  // 链接里带连接码时自动打开「设备连接」，并清掉地址栏参数，避免刷新时重复触发。
  useEffect(() => {
    if (!pairCode || !isAuthed) return
    setShowDevices(true)
    const url = new URL(window.location.href)
    for (const key of ['code', 'pair', 'c']) url.searchParams.delete(key)
    window.history.replaceState({}, '', url.pathname + url.search + url.hash)
  }, [pairCode, isAuthed])

  useEffect(() => {
    if (!isAuthed) return
    let active = true
    api
      .me()
      .then((me) => {
        if (!active) return
        const stored: StoredUser = {
          id: me.id,
          email: me.email,
          name: me.name,
          is_admin: me.is_admin,
          is_active: me.is_active,
        }
        updateStoredUser(stored)
        setUser(stored)
      })
      .catch(() => undefined)
    return () => {
      active = false
    }
  }, [isAuthed])

  const navigate = (v: View) => {
    if (v === 'today') setDate(todayISO())
    setView(v)
  }

  const openFocus = useCallback(() => setShowFocus(true), [])
  const closeFocus = useCallback(() => setShowFocus(false), [])

  const login = () => {
    setUser(getStoredUser())
    setIsAuthed(true)
  }

  const logout = () => {
    void api.logout().catch(() => undefined)
    clearAuth()
    setIsAuthed(false)
    setView('today')
    setDate(todayISO())
  }

  if (!isAuthed) {
    return <LoginPage theme={theme} onToggleTheme={toggleTheme} onLogin={login} />
  }

  return (
    <div className="flex h-full flex-col md:flex-row">
      <Sidebar
        view={view}
        theme={theme}
        user={user}
        isAdmin={user?.is_admin ?? false}
        onToggleTheme={toggleTheme}
        onNavigate={navigate}
        onAddPlan={() => setShowAddPlan(true)}
        onOpenFocus={openFocus}
        onOpenNotifications={() => setShowNotifications(true)}
        onOpenBackup={() => setShowBackup(true)}
        onOpenDevices={() => setShowDevices(true)}
        onLogout={logout}
      />
      <main className="flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-6xl px-4 py-4 sm:px-6 lg:px-8 lg:py-6">
          <PushPrompt onOpenSettings={() => setShowNotifications(true)} />
          {view === 'today' && <TodayView date={date} onChangeDate={setDate} />}
          {view === 'weiyang' && <WeiyangView />}
          {view === 'memory' && <MemoryView />}
          {view === 'notes' && <NotesView isAdmin={user?.is_admin ?? false} />}
          {view === 'words' && <WordsView isAdmin={user?.is_admin ?? false} />}
          {view === 'calendar' && (
            <CalendarView
              onOpenDay={(d) => {
                setDate(d)
                setView('today')
              }}
            />
          )}
          {view === 'heatmap' && (
            <HeatmapView
              onOpenDay={(d) => {
                setDate(d)
                setView('today')
              }}
            />
          )}
          {view === 'timetable' && <TimetableView />}
          {view === 'list' && <ListView />}
          {view === 'notifications' && (
            <NotificationsView onBack={() => navigate('today')} isAdmin={user?.is_admin ?? false} />
          )}
          {view === 'changelog' && <ChangelogView />}
          {view === 'admin' && user?.is_admin && <AdminView meId={user.id} />}
        </div>
      </main>

      {showAddPlan && (
        <Modal title="新建计划" onClose={() => setShowAddPlan(false)}>
          <PlanForm defaultDate={todayISO()} onClose={() => setShowAddPlan(false)} />
        </Modal>
      )}
      {showFocus && <FocusFlightOverlay onClose={closeFocus} />}
      {showNotifications && (
        <Modal title="通知设置" onClose={() => setShowNotifications(false)}>
          <NotificationsPanel onClose={() => setShowNotifications(false)} />
        </Modal>
      )}
      {showBackup && (
        <Modal title="数据备份" onClose={() => setShowBackup(false)}>
          <BackupPanel onClose={() => setShowBackup(false)} />
        </Modal>
      )}
      {showDevices && (
        <Modal title="设备连接" onClose={() => setShowDevices(false)}>
          <DeviceConnectPanel initialCode={pairCode} />
        </Modal>
      )}

      {/* 管理员公告：打开网站时若有未确认的公告，弹出来一次 */}
      <AnnouncementPopup />
    </div>
  )
}
