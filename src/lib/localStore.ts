import Dexie, { type Table } from "dexie";
import {
  type CreateTaskInput,
  type GoalTask,
  type HistoryEvent,
  type JournalEntry,
  type PendingSyncRecord,
  type SyncCollection,
  type UpdateTaskInput,
  type UpsertJournalEntryInput,
} from "./types";

class GoalJournalDatabase extends Dexie {
  tasks!: Table<GoalTask, string>;
  journalEntries!: Table<JournalEntry, string>;
  historyEvents!: Table<HistoryEvent, string>;

  constructor(name: string) {
    super(name);
    this.version(1).stores({
      tasks: "id, ownerId, status, reminderAt, syncState, updatedAt",
      journalEntries: "id, &[ownerId+date], date, ownerId, syncState, updatedAt",
      historyEvents: "id, ownerId, taskId, completedAt, syncState",
    });
  }
}

export type GoalJournalStore = {
  createTask(input: CreateTaskInput): Promise<GoalTask>;
  updateTask(taskId: string, input: UpdateTaskInput): Promise<GoalTask>;
  deleteTask(taskId: string): Promise<void>;
  snoozeTask(taskId: string, minutes: number): Promise<GoalTask>;
  completeTask(taskId: string, completedAt?: string): Promise<HistoryEvent>;
  listTasks(): Promise<GoalTask[]>;
  listActiveTasks(): Promise<GoalTask[]>;
  listDueReminders(nowIso: string): Promise<GoalTask[]>;
  upsertJournalEntry(input: UpsertJournalEntryInput): Promise<JournalEntry>;
  getJournalEntry(date: string): Promise<JournalEntry | undefined>;
  listJournalEntries(): Promise<JournalEntry[]>;
  listHistoryEvents(): Promise<HistoryEvent[]>;
  migrateGuestData(ownerId: string): Promise<void>;
  importCloudRecords(collection: SyncCollection, records: PendingSyncRecord["record"][]): Promise<number>;
  listPendingSyncRecords(): Promise<PendingSyncRecord[]>;
  markSynced(collection: SyncCollection, id: string): Promise<void>;
  reset(): Promise<void>;
  destroy(): Promise<void>;
};

const todayFromIso = (iso: string) => iso.slice(0, 10);

const nowIso = () => new Date().toISOString();

const sortByUpdated = <T extends { updatedAt: string }>(items: T[]) =>
  items.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

export function createGoalJournalStore(name = "goal-journal"): GoalJournalStore {
  const db = new GoalJournalDatabase(name);

  const tableFor = (collection: SyncCollection) => {
    if (collection === "tasks") return db.tasks;
    if (collection === "journal_entries") return db.journalEntries;
    return db.historyEvents;
  };

  return {
    async createTask(input) {
      const timestamp = nowIso();
      const task: GoalTask = {
        id: crypto.randomUUID(),
        ownerId: input.ownerId ?? null,
        title: input.title.trim(),
        notes: input.notes?.trim() ?? "",
        tag: input.tag ?? null,
        repeatRule: input.repeatRule ?? null,
        reminderAt: input.reminderAt ?? null,
        status: "active",
        completedAt: null,
        updatedAt: timestamp,
        deletedAt: null,
        syncState: "pending",
      };

      await db.tasks.add(task);
      return task;
    },

    async updateTask(taskId, input) {
      const task = await db.tasks.get(taskId);
      if (!task) throw new Error(`Task ${taskId} does not exist`);
      const updated: GoalTask = {
        ...task,
        title: input.title?.trim() ?? task.title,
        notes: input.notes?.trim() ?? task.notes,
        tag: input.tag !== undefined ? input.tag : task.tag,
        repeatRule: input.repeatRule !== undefined ? input.repeatRule : task.repeatRule,
        reminderAt: input.reminderAt !== undefined ? input.reminderAt : task.reminderAt,
        updatedAt: nowIso(),
        syncState: "pending",
      };
      await db.tasks.put(updated);
      return updated;
    },

    async deleteTask(taskId) {
      const task = await db.tasks.get(taskId);
      if (!task) return;
      await db.tasks.put({ ...task, deletedAt: nowIso(), updatedAt: nowIso(), syncState: "pending" });
    },

    async snoozeTask(taskId, minutes) {
      const task = await db.tasks.get(taskId);
      if (!task) throw new Error(`Task ${taskId} does not exist`);
      const base = task.reminderAt ? new Date(task.reminderAt) : new Date();
      const reminderAt = new Date(base.getTime() + minutes * 60_000).toISOString();
      const updated: GoalTask = { ...task, reminderAt, updatedAt: nowIso(), syncState: "pending" };
      await db.tasks.put(updated);
      return updated;
    },

    async completeTask(taskId, completedAt = nowIso()) {
      const task = await db.tasks.get(taskId);
      if (!task) throw new Error(`Task ${taskId} does not exist`);
      if (task.status === "completed") {
        const existing = await db.historyEvents.where("taskId").equals(taskId).first();
        if (existing) return existing;
      }

      const updatedTask: GoalTask = {
        ...task,
        status: "completed",
        completedAt,
        updatedAt: completedAt,
        syncState: "pending",
      };
      const event: HistoryEvent = {
        id: crypto.randomUUID(),
        ownerId: task.ownerId,
        type: "task_completed",
        taskId: task.id,
        title: task.title,
        notes: task.notes,
        completedAt,
        journalDate: todayFromIso(completedAt),
        updatedAt: completedAt,
        syncState: "pending",
      };

      await db.transaction("rw", db.tasks, db.historyEvents, async () => {
        await db.tasks.put(updatedTask);
        await db.historyEvents.add(event);
        if (task.repeatRule && task.reminderAt) {
          const nextReminder = nextRepeatReminder(task.reminderAt, task.repeatRule);
          if (nextReminder) {
            await db.tasks.add({
              ...task,
              id: crypto.randomUUID(),
              reminderAt: nextReminder,
              status: "active",
              completedAt: null,
              updatedAt: completedAt,
              deletedAt: null,
              syncState: "pending",
            });
          }
        }
      });

      return event;
    },

    async listTasks() {
      return sortByUpdated(await db.tasks.toArray()).filter((task) => task.deletedAt === null);
    },

    async listActiveTasks() {
      return sortByUpdated(await db.tasks.where("status").equals("active").toArray()).filter(
        (task) => task.deletedAt === null,
      );
    },

    async listDueReminders(now) {
      return (await db.tasks.where("status").equals("active").toArray())
        .filter((task) => task.deletedAt === null && task.reminderAt !== null && task.reminderAt <= now)
        .sort((a, b) => (a.reminderAt ?? "").localeCompare(b.reminderAt ?? ""));
    },

    async upsertJournalEntry(input) {
      const timestamp = nowIso();
      const ownerId = input.ownerId ?? null;
      const existing = ownerId
        ? await db.journalEntries.where("[ownerId+date]").equals([ownerId, input.date]).first()
        : await db.journalEntries
            .filter((entry) => entry.ownerId === null && entry.date === input.date)
            .first();
      const entry: JournalEntry = {
        id: existing?.id ?? crypto.randomUUID(),
        ownerId: existing?.ownerId ?? ownerId,
        date: input.date,
        body: input.body,
        linkedTaskIds: input.linkedTaskIds ?? [],
        mood: input.mood ?? null,
        updatedAt: timestamp,
        deletedAt: null,
        syncState: "pending",
      };

      await db.journalEntries.put(entry);
      return entry;
    },

    async getJournalEntry(date) {
      return db.journalEntries.where("date").equals(date).first();
    },

    async listJournalEntries() {
      return sortByUpdated(await db.journalEntries.toArray()).filter((entry) => entry.deletedAt === null);
    },

    async listHistoryEvents() {
      return (await db.historyEvents.toArray()).sort((a, b) => b.completedAt.localeCompare(a.completedAt));
    },

    async migrateGuestData(ownerId) {
      const timestamp = nowIso();
      await db.transaction("rw", db.tasks, db.journalEntries, db.historyEvents, async () => {
        const tasks = await db.tasks.filter((task) => task.ownerId === null).toArray();
        const entries = await db.journalEntries.filter((entry) => entry.ownerId === null).toArray();
        const history = await db.historyEvents.filter((event) => event.ownerId === null).toArray();

        await Promise.all([
          ...tasks.map((task) => db.tasks.put({ ...task, ownerId, updatedAt: timestamp, syncState: "pending" })),
          ...entries.map((entry) =>
            db.journalEntries.put({ ...entry, ownerId, updatedAt: timestamp, syncState: "pending" }),
          ),
          ...history.map((event) =>
            db.historyEvents.put({ ...event, ownerId, updatedAt: timestamp, syncState: "pending" }),
          ),
        ]);
      });
    },

    async importCloudRecords(collection, records) {
      let imported = 0;

      await db.transaction("rw", db.tasks, db.journalEntries, db.historyEvents, async () => {
        for (const record of records) {
          const table = tableFor(collection);
          const existing = await table.get(record.id);
          if (existing?.syncState === "pending" && existing.updatedAt > record.updatedAt) continue;
          if (existing && existing.updatedAt > record.updatedAt) continue;

          if (collection === "tasks") {
            await db.tasks.put({ ...(record as GoalTask), syncState: "synced" });
          } else if (collection === "journal_entries") {
            await db.journalEntries.put({ ...(record as JournalEntry), syncState: "synced" });
          } else {
            await db.historyEvents.put({ ...(record as HistoryEvent), syncState: "synced" });
          }
          imported += 1;
        }
      });

      return imported;
    },

    async listPendingSyncRecords() {
      const [tasks, journalEntries, historyEvents] = await Promise.all([
        db.tasks.where("syncState").equals("pending").toArray(),
        db.journalEntries.where("syncState").equals("pending").toArray(),
        db.historyEvents.where("syncState").equals("pending").toArray(),
      ]);

      return [
        ...tasks.map((record): PendingSyncRecord => ({ collection: "tasks", id: record.id, record })),
        ...journalEntries.map((record): PendingSyncRecord => ({ collection: "journal_entries", id: record.id, record })),
        ...historyEvents.map((record): PendingSyncRecord => ({ collection: "history_events", id: record.id, record })),
      ];
    },

    async markSynced(collection, id) {
      await tableFor(collection).update(id, { syncState: "synced" });
    },

    async reset() {
      await db.delete();
      await db.open();
    },

    async destroy() {
      db.close();
      await Dexie.delete(name);
    },
  };
}

function nextRepeatReminder(reminderAt: string, repeatRule: string) {
  const date = new Date(reminderAt);
  if (Number.isNaN(date.getTime())) return null;
  if (repeatRule === "daily") date.setDate(date.getDate() + 1);
  else if (repeatRule === "weekdays") {
    do {
      date.setDate(date.getDate() + 1);
    } while ([0, 6].includes(date.getDay()));
  } else if (repeatRule === "weekly") date.setDate(date.getDate() + 7);
  else return null;
  return date.toISOString();
}
