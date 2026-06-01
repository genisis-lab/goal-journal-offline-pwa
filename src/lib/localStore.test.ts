import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createGoalJournalStore, type GoalJournalStore } from "./localStore";

describe("GoalJournalStore", () => {
  let store: GoalJournalStore;

  beforeEach(async () => {
    store = createGoalJournalStore(`goal-journal-test-${crypto.randomUUID()}`);
    await store.reset();
  });

  afterEach(async () => {
    await store.destroy();
  });

  it("removes a completed task from active tasks and preserves a history event", async () => {
    const task = await store.createTask({
      title: "Draft launch goals",
      notes: "Write the first version before lunch.",
      reminderAt: "2026-05-20T14:00:00.000Z",
    });

    await store.completeTask(task.id, "2026-05-20T15:10:00.000Z");

    const activeTasks = await store.listActiveTasks();
    const history = await store.listHistoryEvents();

    expect(activeTasks).toHaveLength(0);
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({
      taskId: task.id,
      title: "Draft launch goals",
      completedAt: "2026-05-20T15:10:00.000Z",
      type: "task_completed",
    });
  });

  it("saves one journal entry per date and keeps task links", async () => {
    const task = await store.createTask({ title: "Morning planning" });

    await store.upsertJournalEntry({
      date: "2026-05-20",
      body: "I want a quieter, more realistic plan today.",
      linkedTaskIds: [task.id],
      mood: "focused",
    });

    await store.upsertJournalEntry({
      date: "2026-05-20",
      body: "I narrowed the day to one deep-work session.",
      linkedTaskIds: [task.id],
      mood: "clear",
    });

    const entry = await store.getJournalEntry("2026-05-20");
    const entries = await store.listJournalEntries();

    expect(entries).toHaveLength(1);
    expect(entry).toMatchObject({
      date: "2026-05-20",
      body: "I narrowed the day to one deep-work session.",
      linkedTaskIds: [task.id],
      mood: "clear",
    });
  });

  it("migrates guest records into the signed-in user and marks them pending sync", async () => {
    const task = await store.createTask({ title: "Offline task" });
    await store.upsertJournalEntry({
      date: "2026-05-20",
      body: "Written before sign-in.",
      linkedTaskIds: [task.id],
    });
    await store.completeTask(task.id, "2026-05-20T16:00:00.000Z");

    await store.migrateGuestData("user-123");

    const [tasks, entries, history, pending] = await Promise.all([
      store.listTasks(),
      store.listJournalEntries(),
      store.listHistoryEvents(),
      store.listPendingSyncRecords(),
    ]);

    expect(tasks.every((item) => item.ownerId === "user-123")).toBe(true);
    expect(entries.every((item) => item.ownerId === "user-123")).toBe(true);
    expect(history.every((item) => item.ownerId === "user-123")).toBe(true);
    expect(pending.map((item) => item.collection).sort()).toEqual([
      "history_events",
      "journal_entries",
      "tasks",
    ]);
  });

  it("creates signed-in records with an owner id immediately", async () => {
    const task = await store.createTask({ title: "Cloud first task", ownerId: "user-123" });
    await store.upsertJournalEntry({
      date: "2026-05-20",
      body: "Signed-in writing.",
      linkedTaskIds: [task.id],
      ownerId: "user-123",
    });

    const [tasks, entries, pending] = await Promise.all([
      store.listTasks(),
      store.listJournalEntries(),
      store.listPendingSyncRecords(),
    ]);

    expect(tasks[0].ownerId).toBe("user-123");
    expect(entries[0].ownerId).toBe("user-123");
    expect(pending).toHaveLength(2);
  });

  it("updates, snoozes, and archives active tasks as pending sync changes", async () => {
    const task = await store.createTask({
      title: "Plan review",
      reminderAt: "2026-05-20T14:00:00.000Z",
      ownerId: "user-123",
    });

    await store.updateTask(task.id, {
      title: "Plan production review",
      tag: "Work",
      repeatRule: "weekly",
    });
    await store.snoozeTask(task.id, 10);

    const [updated] = await store.listActiveTasks();
    expect(updated).toMatchObject({
      title: "Plan production review",
      tag: "Work",
      repeatRule: "weekly",
      reminderAt: "2026-05-20T14:10:00.000Z",
      syncState: "pending",
    });

    await store.deleteTask(task.id);

    await expect(store.listActiveTasks()).resolves.toEqual([]);
    await expect(store.listPendingSyncRecords()).resolves.toHaveLength(1);
  });

  it("creates the next reminder when a repeating task is completed", async () => {
    const task = await store.createTask({
      title: "Daily reflection",
      reminderAt: "2026-05-20T21:00:00.000Z",
      repeatRule: "daily",
      ownerId: "user-123",
    });

    await store.completeTask(task.id, "2026-05-20T21:05:00.000Z");

    const active = await store.listActiveTasks();
    expect(active).toHaveLength(1);
    expect(active[0]).toMatchObject({
      title: "Daily reflection",
      reminderAt: "2026-05-21T21:00:00.000Z",
      status: "active",
    });
  });

  it("imports newer cloud records without overwriting newer pending local edits", async () => {
    const local = await store.createTask({ title: "Local newer", ownerId: "user-123" });

    await store.importCloudRecords("tasks", [
      {
        ...local,
        title: "Older cloud title",
        updatedAt: "2020-01-01T00:00:00.000Z",
        syncState: "synced",
      },
      {
        id: crypto.randomUUID(),
        ownerId: "user-123",
        title: "Other device task",
        notes: "",
        tag: null,
        repeatRule: null,
        reminderAt: null,
        status: "active",
        completedAt: null,
        updatedAt: "2026-05-20T18:00:00.000Z",
        deletedAt: null,
        syncState: "synced",
      },
    ]);

    const tasks = await store.listTasks();

    expect(tasks.map((task) => task.title).sort()).toEqual(["Local newer", "Other device task"]);
  });


  it("returns due reminders only for incomplete tasks", async () => {
    await store.createTask({
      title: "Take a walk",
      reminderAt: "2026-05-20T12:00:00.000Z",
    });
    const done = await store.createTask({
      title: "Already handled",
      reminderAt: "2026-05-20T12:00:00.000Z",
    });
    await store.completeTask(done.id, "2026-05-20T12:05:00.000Z");

    const due = await store.listDueReminders("2026-05-20T12:30:00.000Z");

    expect(due.map((task) => task.title)).toEqual(["Take a walk"]);
  });
});
