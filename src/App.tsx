import {
  Bell,
  BookOpen,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  Circle,
  Cloud,
  CloudOff,
  Download,
  Edit3,
  ExternalLink,
  History,
  ListChecks,
  LogIn,
  LogOut,
  Menu,
  Search,
  Trash2,
  Plus,
  Settings,
  ShieldCheck,
  Sparkles,
  RefreshCw,
  Wifi,
  WifiOff,
} from "lucide-react";
import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { getCurrentProfile, signInWithGoogle, signOut, type AuthProfile } from "./lib/authService";
import { dateKeyFromIso, formatDateKey, formatFriendlyDate, formatShortDate, formatTime, toReminderIso } from "./lib/date";
import {
  getNotificationPermission,
  isBackgroundPushConfigured,
  notifyDueTasks,
  requestNotificationPermission,
  subscribeToBackgroundPush,
  supportsBackgroundWebPush,
} from "./lib/reminders";
import { goalJournalStore } from "./lib/storeSingleton";
import { clearAppShellCache } from "./lib/serviceWorker";
import { createSupabaseSyncClient } from "./lib/supabaseSyncClient";
import { syncCloudData } from "./lib/syncService";
import { type GoalTask, type HistoryEvent, type JournalEntry } from "./lib/types";

type View = "today" | "journal" | "reminders" | "history" | "settings";

const todayKey = formatDateKey();

function useOnlineStatus() {
  const [online, setOnline] = useState(() => navigator.onLine);

  useEffect(() => {
    const markOnline = () => setOnline(true);
    const markOffline = () => setOnline(false);
    window.addEventListener("online", markOnline);
    window.addEventListener("offline", markOffline);
    return () => {
      window.removeEventListener("online", markOnline);
      window.removeEventListener("offline", markOffline);
    };
  }, []);

  return online;
}

export function App() {
  const [view, setView] = useState<View>("today");
  const [tasks, setTasks] = useState<GoalTask[]>([]);
  const [history, setHistory] = useState<HistoryEvent[]>([]);
  const [journalEntries, setJournalEntries] = useState<JournalEntry[]>([]);
  const [journalEntry, setJournalEntry] = useState<JournalEntry | undefined>();
  const [journalBody, setJournalBody] = useState("");
  const [journalMood, setJournalMood] = useState("focused");
  const [taskTitle, setTaskTitle] = useState("");
  const [taskNotes, setTaskNotes] = useState("");
  const [taskDate, setTaskDate] = useState(todayKey);
  const [reminderTime, setReminderTime] = useState("");
  const [taskTag, setTaskTag] = useState("Personal");
  const [repeatRule, setRepeatRule] = useState("");
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [selectedDate, setSelectedDate] = useState(todayKey);
  const [journalSearch, setJournalSearch] = useState("");
  const [profile, setProfile] = useState<AuthProfile | null>(null);
  const [pendingCount, setPendingCount] = useState(0);
  const [syncMessage, setSyncMessage] = useState("Cloud sync is primary. This device keeps a backup when Wi-Fi drops.");
  const [notificationStatus, setNotificationStatus] = useState(() => getNotificationPermission());
  const [notificationMessage, setNotificationMessage] = useState(
    "Reminders can notify while the app is open. Closed-app iPhone alerts require Web Push setup.",
  );
  const [backgroundPushStatus, setBackgroundPushStatus] = useState(() => {
    if (!supportsBackgroundWebPush()) return "not available";
    return isBackgroundPushConfigured() ? "ready to enable" : "needs VAPID key";
  });
  const [authError, setAuthError] = useState("");
  const [isSyncing, setIsSyncing] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const online = useOnlineStatus();

  const activeTasks = useMemo(() => tasks.filter((task) => task.status === "active"), [tasks]);
  const dueReminders = useMemo(
    () => activeTasks.filter((task) => task.reminderAt && task.reminderAt <= new Date().toISOString()),
    [activeTasks],
  );
  const upcomingReminders = useMemo(
    () => activeTasks.filter((task) => task.reminderAt).sort((a, b) => (a.reminderAt ?? "").localeCompare(b.reminderAt ?? "")),
    [activeTasks],
  );
  const scheduledReminderTime = taskDate > todayKey && !reminderTime ? "09:00" : reminderTime;

  const refresh = useCallback(async () => {
    const [allTasks, allHistory, entry, entries, pending] = await Promise.all([
      goalJournalStore.listTasks(),
      goalJournalStore.listHistoryEvents(),
      goalJournalStore.getJournalEntry(selectedDate),
      goalJournalStore.listJournalEntries(),
      goalJournalStore.listPendingSyncRecords(),
    ]);
    setTasks(allTasks);
    setHistory(allHistory);
    setJournalEntry(entry);
    setJournalEntries(entries);
    setJournalBody(entry?.body ?? "");
    setJournalMood(entry?.mood ?? "focused");
    setPendingCount(pending.filter((item) => item.record.ownerId).length);
  }, [selectedDate]);

  const syncNow = useCallback(async () => {
    if (!profile) {
      setSyncMessage("Sign in with Google to sync this device to Supabase.");
      return;
    }
    if (!online) {
      setSyncMessage("Backup mode: changes are saved on this device and will sync when you reconnect.");
      return;
    }
    const client = createSupabaseSyncClient();
    if (!client) {
      setSyncMessage("Cloud sync is not configured in this build. Changes are staying on this device.");
      return;
    }
    setIsSyncing(true);
    try {
      const result = await syncCloudData(goalJournalStore, client, profile.id);
      setSyncMessage(
        result.failed
          ? `${result.pushed} pushed, ${result.pulled} pulled, ${result.failed} sync step(s) need another try.`
          : `${result.pushed} pushed and ${result.pulled} pulled from cloud.`,
      );
      await refresh();
    } finally {
      setIsSyncing(false);
    }
  }, [online, profile, refresh]);

  useEffect(() => {
    getCurrentProfile().then(async (currentProfile) => {
      setProfile(currentProfile);
      if (currentProfile) {
        await goalJournalStore.migrateGuestData(currentProfile.id);
      }
      await refresh();
    });
  }, [refresh]);

  useEffect(() => {
    if (online && profile) void syncNow();
  }, [online, profile, syncNow]);

  useEffect(() => {
    if (!profile) return;
    const timer = window.setInterval(() => {
      if (navigator.onLine) void syncNow();
    }, 45_000);
    return () => window.clearInterval(timer);
  }, [profile, syncNow]);

  useEffect(() => {
    const timer = window.setInterval(async () => {
      const due = await goalJournalStore.listDueReminders(new Date().toISOString());
      await notifyDueTasks(due);
    }, 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const addTask = async (event: FormEvent) => {
    event.preventDefault();
    if (!taskTitle.trim()) return;
    await goalJournalStore.createTask({
      title: taskTitle,
      notes: taskNotes,
      reminderAt: toReminderIso(taskDate, scheduledReminderTime),
      tag: taskTag,
      repeatRule: repeatRule || null,
      ownerId: profile?.id ?? null,
    });
    setTaskTitle("");
    setTaskNotes("");
    setTaskDate(todayKey);
    setReminderTime("");
    setTaskTag("Personal");
    setRepeatRule("");
    setSyncMessage(profile ? "Task saved and queued for cloud sync." : "Task saved on this device. Sign in to sync.");
    await refresh();
    if (profile && online) void syncNow();
  };

  const startEditTask = (task: GoalTask) => {
    setEditingTaskId(task.id);
    setTaskTitle(task.title);
    setTaskNotes(task.notes);
    setTaskTag(task.tag ?? "Personal");
    setRepeatRule(task.repeatRule ?? "");
    setTaskDate(dateKeyFromIso(task.reminderAt));
    setReminderTime(task.reminderAt ? task.reminderAt.slice(11, 16) : "");
    setView("today");
  };

  const saveTaskEdit = async (event: FormEvent) => {
    event.preventDefault();
    if (!editingTaskId || !taskTitle.trim()) return;
    await goalJournalStore.updateTask(editingTaskId, {
      title: taskTitle,
      notes: taskNotes,
      tag: taskTag,
      repeatRule: repeatRule || null,
      reminderAt: toReminderIso(taskDate, scheduledReminderTime),
    });
    setEditingTaskId(null);
    setTaskTitle("");
    setTaskNotes("");
    setTaskDate(todayKey);
    setReminderTime("");
    setTaskTag("Personal");
    setRepeatRule("");
    setSyncMessage("Task updated and queued for sync.");
    await refresh();
    if (profile && online) void syncNow();
  };

  const deleteTask = async (taskId: string) => {
    await goalJournalStore.deleteTask(taskId);
    setSyncMessage("Task archived and queued for sync.");
    await refresh();
    if (profile && online) void syncNow();
  };

  const snoozeTask = async (taskId: string, minutes: number) => {
    await goalJournalStore.snoozeTask(taskId, minutes);
    setSyncMessage(`Reminder snoozed ${minutes < 60 ? `${minutes} min` : "1 hour"}.`);
    await refresh();
    if (profile && online) void syncNow();
  };

  const completeTask = async (taskId: string) => {
    await goalJournalStore.completeTask(taskId);
    setSyncMessage("Completed task moved into History.");
    await refresh();
    if (profile && online) void syncNow();
  };

  const saveJournal = async () => {
    await goalJournalStore.upsertJournalEntry({
      date: selectedDate,
      body: journalBody,
      linkedTaskIds: activeTasks.map((task) => task.id),
      mood: journalMood,
      ownerId: profile?.id ?? null,
    });
    setSyncMessage(profile ? "Journal saved and queued for cloud sync." : "Journal saved on this device. Sign in to sync.");
    await refresh();
    if (profile && online) void syncNow();
  };

  const connectGoogle = async () => {
    setAuthError("");
    try {
      await signInWithGoogle();
    } catch (error) {
      setAuthError(error instanceof Error ? error.message : "Google sign-in could not start.");
    }
  };

  const disconnect = async () => {
    await signOut();
    setProfile(null);
    setSyncMessage("Signed out. New changes remain local until you sign in again.");
  };

  const enableNotifications = async () => {
    const permission = await requestNotificationPermission();
    setNotificationStatus(permission);
    if (permission === "granted") {
      let pushMessage = "";
      if (profile) {
        const pushResult = await subscribeToBackgroundPush(profile.id);
        setBackgroundPushStatus(pushResult.ok ? "registered" : "needs setup");
        pushMessage = ` ${pushResult.message}`;
      } else if (supportsBackgroundWebPush()) {
        setBackgroundPushStatus(isBackgroundPushConfigured() ? "sign in required" : "needs VAPID key");
        pushMessage = " Sign in with Google to register this device for closed-app alerts.";
      }
      setNotificationMessage(`Notifications are on. Due reminders will also stay visible inside the app.${pushMessage}`);
      await notifyDueTasks([{ id: "notification-test", title: "Notifications enabled", notes: "", tag: null, repeatRule: null, ownerId: profile?.id ?? null, reminderAt: null, status: "active", completedAt: null, updatedAt: new Date().toISOString(), deletedAt: null, syncState: "synced" }]);
    } else if (permission === "denied") {
      setNotificationMessage("Notifications are blocked in the browser. In-app reminder alerts will keep working.");
      setBackgroundPushStatus("blocked");
    } else if (permission === "unsupported") {
      setNotificationMessage("This browser does not support Notification permission, so reminders stay in-app.");
      setBackgroundPushStatus("not available");
    } else {
      setNotificationMessage("Notification permission was not granted yet. You can try again from browser site settings.");
    }
  };

  const refreshAppShell = async () => {
    setSyncMessage("Refreshing the app shell...");
    await clearAppShellCache();
    window.location.reload();
  };

  const clearDeviceBackup = async () => {
    const confirmed = window.confirm(
      "Clear the local backup on this device? Cloud data stays in Supabase, but unsynced local-only changes on this phone or browser will be removed.",
    );
    if (!confirmed) return;
    await goalJournalStore.reset();
    setTasks([]);
    setHistory([]);
    setJournalEntries([]);
    setJournalEntry(undefined);
    setJournalBody("");
    setPendingCount(0);
    setSyncMessage("This device backup was cleared. Sync now to pull your cloud data back down.");
    if (profile && online) void syncNow();
  };

  const changeJournalDate = async (offset: number) => {
    const date = new Date(`${selectedDate}T00:00:00`);
    date.setDate(date.getDate() + offset);
    setSelectedDate(formatDateKey(date));
  };

  const changeTaskDate = (value: string) => {
    setTaskDate(value);
    if (value > todayKey && !reminderTime) {
      setReminderTime("09:00");
    }
  };

  const exportData = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      tasks,
      journalEntries,
      history,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `goal-journal-export-${todayKey}.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="app-shell">
      <aside className={`sidebar ${menuOpen ? "open" : ""}`} aria-label="Primary navigation">
        <div className="brand">
          <div className="brand-mark">
            <Check size={18} />
          </div>
          <div>
            <strong>Goal Journal</strong>
            <span>Cloud planner</span>
          </div>
          <button className="mobile-menu-close" type="button" onClick={() => setMenuOpen(false)} aria-label="Close menu">
            <ChevronLeft size={18} />
          </button>
        </div>

        <nav className="nav-list">
          <NavButton active={view === "today"} icon={<ListChecks size={18} />} label="Timeline" onClick={() => { setView("today"); setMenuOpen(false); }} />
          <NavButton active={view === "journal"} icon={<BookOpen size={18} />} label="Journal" onClick={() => { setView("journal"); setMenuOpen(false); }} />
          <NavButton active={view === "reminders"} icon={<Bell size={18} />} label="Reminders" onClick={() => { setView("reminders"); setMenuOpen(false); }} />
          <NavButton active={view === "history"} icon={<History size={18} />} label="History" onClick={() => { setView("history"); setMenuOpen(false); }} />
          <NavButton active={view === "settings"} icon={<Settings size={18} />} label="Settings" onClick={() => { setView("settings"); setMenuOpen(false); }} />
        </nav>

        <div className="sidebar-card">
          <span className="eyebrow">Sync</span>
          <div className="status-row">
            {online ? <Wifi size={16} /> : <WifiOff size={16} />}
            <span>{online ? "Cloud online" : "Backup mode"}</span>
          </div>
          <div className="status-row">
            {profile ? <Cloud size={16} /> : <CloudOff size={16} />}
            <span>{profile ? `${pendingCount} queued` : "Guest mode"}</span>
          </div>
        </div>
      </aside>
      {menuOpen ? <button className="menu-scrim" type="button" aria-label="Close menu" onClick={() => setMenuOpen(false)} /> : null}

      <main className="workspace">
        <header className="topbar">
          <button className="mobile-menu-button" type="button" onClick={() => setMenuOpen(true)} aria-label="Open menu">
            <Menu size={19} />
          </button>
          <div>
            <p className="date-line">{formatFriendlyDate(todayKey)}</p>
            <h1>{viewTitle(view)}</h1>
          </div>
          <div className="account-area">
            {profile ? (
              <>
                <span className="account-chip">{profile.name || profile.email || "Cloud sync on"}</span>
                <button className="icon-button" type="button" onClick={disconnect} aria-label="Sign out">
                  <LogOut size={18} />
                </button>
              </>
            ) : (
              <button className="secondary-button" type="button" onClick={connectGoogle}>
                <LogIn size={17} />
                Google sign-in
              </button>
            )}
          </div>
        </header>

        <div className="sync-banner" role="status">
          <span>{online ? "Cloud online" : "Backup mode"}</span>
          <p>{syncMessage}</p>
          <button type="button" onClick={syncNow}>
            {isSyncing ? "Syncing..." : "Sync now"}
          </button>
        </div>
        {authError ? <div className="warning-banner">{authError}</div> : null}

        {view === "today" && (
          <TimelineDashboard
            activeTasks={activeTasks}
            addTask={addTask}
            completeTask={completeTask}
            dueReminders={dueReminders}
            journalBody={journalBody}
            journalEntry={journalEntry}
            journalMood={journalMood}
            reminderTime={reminderTime}
            taskDate={taskDate}
            saveJournal={saveJournal}
            saveTaskEdit={saveTaskEdit}
            editingTaskId={editingTaskId}
            cancelEdit={() => {
              setEditingTaskId(null);
              setTaskTitle("");
              setTaskNotes("");
              setTaskDate(todayKey);
              setReminderTime("");
              setTaskTag("Personal");
              setRepeatRule("");
            }}
            setJournalBody={setJournalBody}
            setJournalMood={setJournalMood}
            setReminderTime={setReminderTime}
            setTaskDate={changeTaskDate}
            setRepeatRule={setRepeatRule}
            setTaskTag={setTaskTag}
            setTaskNotes={setTaskNotes}
            setTaskTitle={setTaskTitle}
            deleteTask={deleteTask}
            snoozeTask={snoozeTask}
            startEditTask={startEditTask}
            taskNotes={taskNotes}
            taskTitle={taskTitle}
            taskTag={taskTag}
            repeatRule={repeatRule}
            upcomingReminders={upcomingReminders}
            openReminders={() => setView("reminders")}
            openHistory={() => setView("history")}
            historyCount={history.length}
          />
        )}

        {view === "journal" && (
          <JournalPanel
            activeTasks={activeTasks}
            journalBody={journalBody}
            journalEntry={journalEntry}
            journalEntries={journalEntries}
            journalMood={journalMood}
            journalSearch={journalSearch}
            selectedDate={selectedDate}
            changeJournalDate={changeJournalDate}
            saveJournal={saveJournal}
            setJournalBody={setJournalBody}
            setJournalMood={setJournalMood}
            setJournalSearch={setJournalSearch}
            wide
          />
        )}

        {view === "reminders" && (
          <section className="panel wide-panel">
            <div className="panel-header">
              <div>
                <span className="eyebrow">Reminder queue</span>
                <h2>Upcoming and due</h2>
              </div>
              <button className="secondary-button" type="button" onClick={enableNotifications}>
                <Bell size={17} />
                Enable notifications
              </button>
            </div>
            <p className="muted">
              Browser permission: <strong>{notificationStatus}</strong>. {notificationMessage}
            </p>
            <div className="task-list">
              {upcomingReminders.length ? (
                upcomingReminders.map((task) => (
                  <TaskRow key={task.id} task={task} completeTask={completeTask} due={dueReminders.some((due) => due.id === task.id)} />
                ))
              ) : (
                <EmptyState text="No reminders yet. Add one from Today." />
              )}
            </div>
          </section>
        )}

        {view === "history" && (
          <section className="panel wide-panel">
            <div className="panel-header">
              <div>
                <span className="eyebrow">Saved history</span>
                <h2>Completed work</h2>
              </div>
              <span className="count-pill">{history.length} done</span>
            </div>
            <div className="history-list">
              {history.length ? (
                history.map((event) => (
                  <article key={event.id} className="history-item">
                    <div className="history-check">
                      <Check size={16} />
                    </div>
                    <div>
                      <strong>{event.title}</strong>
                      <p>{event.notes || "Completed task"}</p>
                    </div>
                    <time>{formatTime(event.completedAt)}</time>
                  </article>
                ))
              ) : (
                <EmptyState text="Completed tasks will live here after they leave Today." />
              )}
            </div>
          </section>
        )}

        {view === "settings" && (
          <section className="settings-grid">
            <div className="panel">
              <span className="eyebrow">Account</span>
              <h2>{profile ? "Signed in" : "Google sign-in"}</h2>
              <p className="muted">
                {profile
                  ? "Your journal, tasks, reminders, and history sync across devices when this browser is online."
                  : "Sign in to make Supabase the source of truth. If Wi-Fi drops, changes wait safely on this device."}
              </p>
              {profile ? <ProfileCard profile={profile} /> : null}
              <button className="primary-button" type="button" onClick={profile ? disconnect : connectGoogle}>
                {profile ? <LogOut size={17} /> : <LogIn size={17} />}
                {profile ? "Sign out" : "Sign in with Google"}
              </button>
            </div>
            <div className="panel">
              <span className="eyebrow">Reminders</span>
              <h2>Notification fallback</h2>
              <p className="muted">
                iPhone Home Screen apps use Web Push for alerts after the app is closed. Enable notifications while signed in to register
                this device; the Cloudflare sender handles due reminders after setup.
              </p>
              <button className="secondary-button" type="button" onClick={enableNotifications}>
                <Bell size={17} />
                Enable notifications
              </button>
              <button className="secondary-button" type="button" onClick={refreshAppShell}>
                <RefreshCw size={17} />
                Update app
              </button>
              <button className="secondary-button danger-button" type="button" onClick={clearDeviceBackup}>
                <Trash2 size={17} />
                Clear device backup
              </button>
              <button className="secondary-button" type="button" onClick={exportData}>
                <Download size={17} />
                Export data
              </button>
              <a className="secondary-link-button" href="/privacy.html" target="_blank" rel="noreferrer">
                <ExternalLink size={17} />
                Privacy
              </a>
              <dl className="details-list">
                <div>
                  <dt>Active tasks</dt>
                  <dd>{activeTasks.length}</dd>
                </div>
                <div>
                  <dt>History events</dt>
                  <dd>{history.length}</dd>
                </div>
                <div>
                  <dt>Queued cloud writes</dt>
                  <dd>{pendingCount}</dd>
                </div>
                <div>
                  <dt>Notifications</dt>
                  <dd>{notificationStatus}</dd>
                </div>
                <div>
                  <dt>Background push</dt>
                  <dd>{backgroundPushStatus}</dd>
                </div>
              </dl>
            </div>
          </section>
        )}
      </main>
    </div>
  );
}

function viewTitle(view: View) {
  return {
    today: "Timeline",
    journal: "Journal",
    reminders: "Reminders",
    history: "History",
    settings: "Settings",
  }[view];
}

function formatReminderLabel(iso: string | null) {
  if (!iso) return "Anytime";
  const dateLabel = dateKeyFromIso(iso) === todayKey ? "Today" : formatShortDate(iso);
  return `${dateLabel}, ${formatTime(iso)}`;
}

function NavButton({
  active,
  icon,
  label,
  onClick,
}: {
  active: boolean;
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
}) {
  return (
    <button className={`nav-button ${active ? "active" : ""}`} type="button" onClick={onClick}>
      {icon}
      {label}
    </button>
  );
}

function ProfileCard({ profile }: { profile: AuthProfile }) {
  return (
    <div className="profile-card">
      {profile.avatarUrl ? <img src={profile.avatarUrl} alt="" /> : <div className="profile-avatar">{profile.email?.[0] ?? "G"}</div>}
      <div>
        <strong>{profile.name || "Google account"}</strong>
        <span>{profile.email}</span>
      </div>
      <ShieldCheck size={18} />
    </div>
  );
}

function TimelineDashboard({
  activeTasks,
  addTask,
  cancelEdit,
  completeTask,
  deleteTask,
  dueReminders,
  editingTaskId,
  historyCount,
  journalBody,
  journalEntry,
  journalMood,
  openHistory,
  openReminders,
  reminderTime,
  repeatRule,
  saveJournal,
  saveTaskEdit,
  setJournalBody,
  setJournalMood,
  setReminderTime,
  setTaskDate,
  setRepeatRule,
  setTaskTag,
  setTaskNotes,
  setTaskTitle,
  snoozeTask,
  startEditTask,
  taskNotes,
  taskDate,
  taskTag,
  taskTitle,
  upcomingReminders,
}: {
  activeTasks: GoalTask[];
  addTask: (event: FormEvent) => void;
  cancelEdit: () => void;
  completeTask: (taskId: string) => void;
  deleteTask: (taskId: string) => void;
  dueReminders: GoalTask[];
  editingTaskId: string | null;
  historyCount: number;
  journalBody: string;
  journalEntry: JournalEntry | undefined;
  journalMood: string;
  openHistory: () => void;
  openReminders: () => void;
  reminderTime: string;
  repeatRule: string;
  saveJournal: () => void;
  saveTaskEdit: (event: FormEvent) => void;
  setJournalBody: (value: string) => void;
  setJournalMood: (value: string) => void;
  setReminderTime: (value: string) => void;
  setTaskDate: (value: string) => void;
  setRepeatRule: (value: string) => void;
  setTaskTag: (value: string) => void;
  setTaskNotes: (value: string) => void;
  setTaskTitle: (value: string) => void;
  snoozeTask: (taskId: string, minutes: number) => void;
  startEditTask: (task: GoalTask) => void;
  taskNotes: string;
  taskDate: string;
  taskTag: string;
  taskTitle: string;
  upcomingReminders: GoalTask[];
}) {
  return (
    <section className="timeline-layout">
      <div className="timeline-main">
        <div className="day-control">
          <button className="icon-button" type="button" aria-label="Previous day" disabled>
            <ChevronLeft size={17} />
          </button>
          <div>
            <span className="eyebrow">Planner</span>
            <strong>{formatFriendlyDate(todayKey)}</strong>
          </div>
          <button className="secondary-button today-button" type="button">
            <CalendarDays size={16} />
            Today
          </button>
          <button className="icon-button" type="button" aria-label="Next day" disabled>
            <ChevronRight size={17} />
          </button>
        </div>

        <ReminderStrip reminders={upcomingReminders.slice(0, 3)} dueReminders={dueReminders} onOpen={openReminders} />

        <div className="timeline-hero">
          <div>
            <span className="eyebrow">Today planner</span>
            <h2>Time-block the work, then journal the day.</h2>
          </div>
          <button className="secondary-button" type="button" onClick={openReminders}>
            <Bell size={17} />
            {dueReminders.length ? `${dueReminders.length} due` : "Reminders"}
          </button>
        </div>

        <form className="quick-add timeline-add enhanced" onSubmit={editingTaskId ? saveTaskEdit : addTask}>
          <label>
            <span>Task</span>
            <input value={taskTitle} onChange={(event) => setTaskTitle(event.target.value)} placeholder="Add a goal or task" />
          </label>
          <label>
            <span>Notes</span>
            <input value={taskNotes} onChange={(event) => setTaskNotes(event.target.value)} placeholder="Context, place, next step" />
          </label>
          <label>
            <span>Date</span>
            <input type="date" value={taskDate} onChange={(event) => setTaskDate(event.target.value)} />
          </label>
          <label>
            <span>Time</span>
            <input type="time" value={reminderTime} onChange={(event) => setReminderTime(event.target.value)} />
          </label>
          <label>
            <span>Tag</span>
            <select value={taskTag} onChange={(event) => setTaskTag(event.target.value)}>
              <option>Personal</option>
              <option>Work</option>
              <option>Health</option>
              <option>School</option>
              <option>Finance</option>
            </select>
          </label>
          <label>
            <span>Repeat</span>
            <select value={repeatRule} onChange={(event) => setRepeatRule(event.target.value)}>
              <option value="">None</option>
              <option value="daily">Daily</option>
              <option value="weekdays">Weekdays</option>
              <option value="weekly">Weekly</option>
            </select>
          </label>
          <button className="primary-button" type="submit">
            {editingTaskId ? <Edit3 size={17} /> : <Plus size={17} />}
            {editingTaskId ? "Save task" : "Add task"}
          </button>
          {editingTaskId ? (
            <button className="secondary-button" type="button" onClick={cancelEdit}>
              Cancel
            </button>
          ) : null}
        </form>

        <TaskTimeline
          activeTasks={activeTasks}
          completeTask={completeTask}
          deleteTask={deleteTask}
          dueReminders={dueReminders}
          snoozeTask={snoozeTask}
          startEditTask={startEditTask}
        />

        <button className="history-cta" type="button" onClick={openHistory}>
          <span className="history-cta-icon">
            <History size={22} />
          </span>
          <span>
            <strong>View History</strong>
            <small>{historyCount ? `${historyCount} completed item${historyCount === 1 ? "" : "s"} saved` : "Completed tasks and past entries live here"}</small>
          </span>
          <ChevronRight size={19} />
        </button>
      </div>

      <aside className="timeline-side">
        <JournalPanel
          activeTasks={activeTasks}
          journalBody={journalBody}
          journalEntry={journalEntry}
          journalMood={journalMood}
          saveJournal={saveJournal}
          setJournalBody={setJournalBody}
          setJournalMood={setJournalMood}
        />
        <ReminderStrip reminders={upcomingReminders.slice(0, 4)} dueReminders={dueReminders} onOpen={openReminders} compact />
      </aside>
    </section>
  );
}

function TaskTimeline({
  activeTasks,
  completeTask,
  deleteTask,
  dueReminders,
  snoozeTask,
  startEditTask,
}: {
  activeTasks: GoalTask[];
  completeTask: (taskId: string) => void;
  deleteTask: (taskId: string) => void;
  dueReminders: GoalTask[];
  snoozeTask: (taskId: string, minutes: number) => void;
  startEditTask: (task: GoalTask) => void;
}) {
  const scheduled = activeTasks
    .filter((task) => task.reminderAt)
    .sort((a, b) => (a.reminderAt ?? "").localeCompare(b.reminderAt ?? ""));
  const unscheduled = activeTasks.filter((task) => !task.reminderAt);

  return (
    <div className="timeline-board">
      <div className="event-rail" aria-hidden="true">
        <span className="rail-node write"><Edit3 size={14} /></span>
        <span className="rail-line" />
        <span className="rail-node alert"><Bell size={14} /></span>
        <span className="rail-line" />
        <span className="rail-node done"><Check size={14} /></span>
        <span className="rail-line" />
        <span className="rail-node later"><CalendarDays size={14} /></span>
      </div>
      <div className="timeline-axis" aria-hidden="true">
        {["8 AM", "10 AM", "12 PM", "2 PM", "4 PM", "6 PM"].map((label) => (
          <span key={label}>{label}</span>
        ))}
      </div>
      <div className="timeline-items">
        {scheduled.length || unscheduled.length ? (
          <>
            {scheduled.map((task) => (
              <TimelineTask
                key={task.id}
                task={task}
                completeTask={completeTask}
                deleteTask={deleteTask}
                due={dueReminders.some((due) => due.id === task.id)}
                snoozeTask={snoozeTask}
                startEditTask={startEditTask}
              />
            ))}
            {unscheduled.map((task) => (
              <TimelineTask
                key={task.id}
                task={task}
                completeTask={completeTask}
                deleteTask={deleteTask}
                snoozeTask={snoozeTask}
                startEditTask={startEditTask}
                unscheduled
              />
            ))}
          </>
        ) : (
          <EmptyState text="Add your first time block. Cloud sync is primary; this device keeps a backup if Wi-Fi drops." />
        )}
      </div>
    </div>
  );
}

function TimelineTask({
  completeTask,
  deleteTask,
  due = false,
  snoozeTask,
  startEditTask,
  task,
  unscheduled = false,
}: {
  completeTask: (taskId: string) => void;
  deleteTask: (taskId: string) => void;
  due?: boolean;
  snoozeTask: (taskId: string, minutes: number) => void;
  startEditTask: (task: GoalTask) => void;
  task: GoalTask;
  unscheduled?: boolean;
}) {
  return (
    <article className={`timeline-task ${due ? "due" : ""}`}>
      <div className="timeline-time">
        {unscheduled ? <Sparkles size={15} /> : <CalendarDays size={15} />}
        <span>{unscheduled ? "Anytime" : formatReminderLabel(task.reminderAt)}</span>
      </div>
      <div className="timeline-copy">
        <strong>{task.title}</strong>
        <p>{task.notes || "No notes yet"}</p>
        <div className="task-meta">
          {task.tag ? <span>{task.tag}</span> : null}
          {task.repeatRule ? <span>{task.repeatRule}</span> : null}
        </div>
      </div>
      <div className="task-actions">
        <button type="button" onClick={() => startEditTask(task)} aria-label={`Edit ${task.title}`}>
          <Edit3 size={15} />
        </button>
        <button type="button" onClick={() => snoozeTask(task.id, 10)} aria-label={`Snooze ${task.title} 10 minutes`}>
          <RefreshCw size={15} />
        </button>
        <button type="button" onClick={() => deleteTask(task.id)} aria-label={`Delete ${task.title}`}>
          <Trash2 size={15} />
        </button>
        <button className="check-button" type="button" onClick={() => completeTask(task.id)} aria-label={`Complete ${task.title}`}>
          <Check size={17} />
        </button>
      </div>
    </article>
  );
}

function ReminderStrip({
  compact = false,
  dueReminders,
  onOpen,
  reminders,
}: {
  compact?: boolean;
  dueReminders: GoalTask[];
  onOpen: () => void;
  reminders: GoalTask[];
}) {
  return (
    <section className={`reminder-strip ${compact ? "compact" : ""}`} aria-label="Active reminders">
      <div>
        <span className="eyebrow">Active reminders</span>
        <strong>{reminders.length ? `${reminders.length} scheduled` : "No reminders scheduled"}</strong>
      </div>
      <div className="reminder-strip-list">
        {reminders.length ? (
          reminders.map((task) => (
            <span className={`reminder-strip-chip ${dueReminders.some((due) => due.id === task.id) ? "due" : ""}`} key={task.id}>
              <Bell size={15} />
              {task.title}
              <time>{formatReminderLabel(task.reminderAt)}</time>
            </span>
          ))
        ) : (
          <span className="muted">Add a reminder time when creating a task.</span>
        )}
      </div>
      <button type="button" onClick={onOpen}>
        View all
      </button>
    </section>
  );
}

function TaskRow({ task, completeTask, due = false }: { task: GoalTask; completeTask: (taskId: string) => void; due?: boolean }) {
  return (
    <article className={`task-row ${due ? "due" : ""}`}>
      <button className="check-button" type="button" onClick={() => completeTask(task.id)} aria-label={`Complete ${task.title}`}>
        <Circle size={18} />
      </button>
      <div>
        <strong>{task.title}</strong>
        <p>{task.notes || "No notes"}</p>
      </div>
      <span className="reminder-chip">{formatReminderLabel(task.reminderAt)}</span>
    </article>
  );
}

function JournalPanel({
  activeTasks,
  changeJournalDate,
  journalBody,
  journalEntry,
  journalEntries = [],
  journalMood,
  journalSearch = "",
  saveJournal,
  selectedDate = todayKey,
  setJournalBody,
  setJournalMood,
  setJournalSearch,
  wide = false,
}: {
  activeTasks: GoalTask[];
  changeJournalDate?: (offset: number) => void;
  journalBody: string;
  journalEntry: JournalEntry | undefined;
  journalEntries?: JournalEntry[];
  journalMood: string;
  journalSearch?: string;
  saveJournal: () => void;
  selectedDate?: string;
  setJournalBody: (value: string) => void;
  setJournalMood: (value: string) => void;
  setJournalSearch?: (value: string) => void;
  wide?: boolean;
}) {
  const filteredEntries = journalEntries.filter((entry) => {
    const haystack = `${entry.date} ${entry.body} ${entry.mood ?? ""}`.toLowerCase();
    return haystack.includes(journalSearch.toLowerCase());
  });

  return (
    <section className={`panel journal-panel ${wide ? "wide-panel" : ""}`}>
      <div className="panel-header">
        <div>
          <span className="eyebrow">Daily reflection</span>
          <h2>Journal</h2>
        </div>
        <select value={journalMood} onChange={(event) => setJournalMood(event.target.value)} aria-label="Mood">
          <option value="focused">Focused</option>
          <option value="clear">Clear</option>
          <option value="tired">Tired</option>
          <option value="stuck">Stuck</option>
        </select>
      </div>
      <div className="journal-toolbar">
        <button className="icon-button" type="button" onClick={() => changeJournalDate?.(-1)} aria-label="Previous journal day">
          <ChevronLeft size={17} />
        </button>
        <time>{formatFriendlyDate(selectedDate)}</time>
        <button className="icon-button" type="button" onClick={() => changeJournalDate?.(1)} aria-label="Next journal day">
          <ChevronRight size={17} />
        </button>
      </div>
      <textarea
        value={journalBody}
        onChange={(event) => setJournalBody(event.target.value)}
        placeholder="Start with what matters today, what changed, and what you want future-you to remember."
      />
      {wide ? (
        <div className="journal-archive">
          <div className="journal-search">
            <Search size={16} />
            <input
              value={journalSearch}
              onChange={(event) => setJournalSearch?.(event.target.value)}
              placeholder="Search journal"
            />
          </div>
          <h3>Past entries</h3>
          {filteredEntries
            .filter((entry) => entry.date !== selectedDate)
            .slice(0, 5)
            .map((entry) => (
              <article key={entry.id}>
                <time>{formatFriendlyDate(entry.date)}</time>
                <p>{entry.body || "Empty entry"}</p>
              </article>
            ))}
          {filteredEntries.length <= 1 ? <EmptyState text="No matching past entries yet." /> : null}
        </div>
      ) : null}
      <div className="journal-footer">
        <span>{journalEntry ? `Saved for ${formatFriendlyDate(selectedDate)}` : `${activeTasks.length} active task links ready`}</span>
        <button className="primary-button" type="button" onClick={saveJournal}>
          <Edit3 size={17} />
          Save entry
        </button>
      </div>
    </section>
  );
}

function EmptyState({ text }: { text: string }) {
  return <div className="empty-state">{text}</div>;
}
