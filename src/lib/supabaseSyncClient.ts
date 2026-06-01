import { getSupabaseClient } from "./supabaseClient";
import { type SyncClient } from "./syncService";
import { type GoalTask, type HistoryEvent, type JournalEntry, type SyncCollection } from "./types";

type CloudRecord = Record<string, unknown>;

function taskToCloud(record: GoalTask): CloudRecord {
  return {
    id: record.id,
    owner_id: record.ownerId,
    title: record.title,
    notes: record.notes,
    tag: record.tag,
    repeat_rule: record.repeatRule,
    reminder_at: record.reminderAt,
    status: record.status,
    completed_at: record.completedAt,
    updated_at: record.updatedAt,
    deleted_at: record.deletedAt,
  };
}

function journalToCloud(record: JournalEntry): CloudRecord {
  return {
    id: record.id,
    owner_id: record.ownerId,
    entry_date: record.date,
    body: record.body,
    linked_task_ids: record.linkedTaskIds,
    mood: record.mood,
    updated_at: record.updatedAt,
    deleted_at: record.deletedAt,
  };
}

function historyToCloud(record: HistoryEvent): CloudRecord {
  return {
    id: record.id,
    owner_id: record.ownerId,
    type: record.type,
    task_id: record.taskId,
    title: record.title,
    notes: record.notes,
    completed_at: record.completedAt,
    journal_date: record.journalDate,
    updated_at: record.updatedAt,
  };
}

function taskFromCloud(record: CloudRecord): GoalTask {
  return {
    id: String(record.id),
    ownerId: String(record.owner_id),
    title: String(record.title ?? ""),
    notes: String(record.notes ?? ""),
    tag: typeof record.tag === "string" ? record.tag : null,
    repeatRule: typeof record.repeat_rule === "string" ? record.repeat_rule : null,
    reminderAt: typeof record.reminder_at === "string" ? record.reminder_at : null,
    status: record.status === "completed" ? "completed" : "active",
    completedAt: typeof record.completed_at === "string" ? record.completed_at : null,
    updatedAt: String(record.updated_at),
    deletedAt: typeof record.deleted_at === "string" ? record.deleted_at : null,
    syncState: "synced",
  };
}

function journalFromCloud(record: CloudRecord): JournalEntry {
  return {
    id: String(record.id),
    ownerId: String(record.owner_id),
    date: String(record.entry_date),
    body: String(record.body ?? ""),
    linkedTaskIds: Array.isArray(record.linked_task_ids) ? record.linked_task_ids.map(String) : [],
    mood: typeof record.mood === "string" ? record.mood : null,
    updatedAt: String(record.updated_at),
    deletedAt: typeof record.deleted_at === "string" ? record.deleted_at : null,
    syncState: "synced",
  };
}

function historyFromCloud(record: CloudRecord): HistoryEvent {
  return {
    id: String(record.id),
    ownerId: String(record.owner_id),
    type: "task_completed",
    taskId: String(record.task_id),
    title: String(record.title ?? ""),
    notes: String(record.notes ?? ""),
    completedAt: String(record.completed_at),
    journalDate: String(record.journal_date),
    updatedAt: String(record.updated_at),
    syncState: "synced",
  };
}

function fromCloud(collection: SyncCollection, record: CloudRecord) {
  if (collection === "tasks") return taskFromCloud(record);
  if (collection === "journal_entries") return journalFromCloud(record);
  return historyFromCloud(record);
}

function tableName(collection: SyncCollection) {
  if (collection === "journal_entries") return "journal_entries";
  if (collection === "history_events") return "history_events";
  return "tasks";
}

export function createSupabaseSyncClient(): SyncClient | null {
  const supabase = getSupabaseClient();
  if (!supabase) return null;

  return {
    async upsert(collection, record) {
      const payload =
        collection === "tasks"
          ? taskToCloud(record as GoalTask)
          : collection === "journal_entries"
            ? journalToCloud(record as JournalEntry)
            : historyToCloud(record as HistoryEvent);

      const { error } = await supabase.from(tableName(collection)).upsert(payload);
      if (error) throw error;
    },
    async list(collection, ownerId) {
      const { data, error } = await supabase
        .from(tableName(collection))
        .select("*")
        .eq("owner_id", ownerId)
        .order("updated_at", { ascending: false });
      if (error) throw error;
      return (data ?? []).map((record) => fromCloud(collection, record as CloudRecord));
    },
  };
}
