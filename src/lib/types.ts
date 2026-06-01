export type SyncState = "pending" | "synced" | "failed";

export type TaskStatus = "active" | "completed";

export type SyncCollection = "tasks" | "journal_entries" | "history_events";

export type GoalTask = {
  id: string;
  ownerId: string | null;
  title: string;
  notes: string;
  tag: string | null;
  repeatRule: string | null;
  reminderAt: string | null;
  status: TaskStatus;
  completedAt: string | null;
  updatedAt: string;
  deletedAt: string | null;
  syncState: SyncState;
};

export type JournalEntry = {
  id: string;
  ownerId: string | null;
  date: string;
  body: string;
  linkedTaskIds: string[];
  mood: string | null;
  updatedAt: string;
  deletedAt: string | null;
  syncState: SyncState;
};

export type HistoryEvent = {
  id: string;
  ownerId: string | null;
  type: "task_completed";
  taskId: string;
  title: string;
  notes: string;
  completedAt: string;
  journalDate: string;
  updatedAt: string;
  syncState: SyncState;
};

export type PendingSyncRecord =
  | { collection: "tasks"; id: string; record: GoalTask }
  | { collection: "journal_entries"; id: string; record: JournalEntry }
  | { collection: "history_events"; id: string; record: HistoryEvent };

export type CreateTaskInput = {
  title: string;
  notes?: string;
  tag?: string | null;
  repeatRule?: string | null;
  reminderAt?: string | null;
  ownerId?: string | null;
};

export type UpdateTaskInput = {
  title?: string;
  notes?: string;
  tag?: string | null;
  repeatRule?: string | null;
  reminderAt?: string | null;
};

export type UpsertJournalEntryInput = {
  date: string;
  body: string;
  linkedTaskIds?: string[];
  mood?: string | null;
  ownerId?: string | null;
};
