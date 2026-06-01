import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createGoalJournalStore, type GoalJournalStore } from "./localStore";
import { pushPendingChanges, syncCloudData, type SyncClient } from "./syncService";

describe("pushPendingChanges", () => {
  let store: GoalJournalStore;

  beforeEach(async () => {
    store = createGoalJournalStore(`goal-journal-sync-test-${crypto.randomUUID()}`);
    await store.reset();
  });

  afterEach(async () => {
    await store.destroy();
  });

  it("upserts pending local records and marks them synced", async () => {
    const task = await store.createTask({ title: "Sync me" });
    await store.migrateGuestData("user-123");

    const upsert = vi.fn().mockResolvedValue(undefined);
    const client: SyncClient = { upsert, list: vi.fn().mockResolvedValue([]) };

    const result = await pushPendingChanges(store, client);

    expect(result).toEqual({ pushed: 1, pulled: 0, failed: 0 });
    expect(upsert).toHaveBeenCalledWith("tasks", expect.objectContaining({ id: task.id, ownerId: "user-123" }));
    await expect(store.listPendingSyncRecords()).resolves.toEqual([]);
  });

  it("keeps failed records pending", async () => {
    await store.createTask({ title: "Try again later" });
    await store.migrateGuestData("user-123");

    const client: SyncClient = {
      upsert: vi.fn().mockRejectedValue(new Error("network offline")),
      list: vi.fn().mockResolvedValue([]),
    };

    const result = await pushPendingChanges(store, client);

    expect(result).toEqual({ pushed: 0, pulled: 0, failed: 1 });
    expect(await store.listPendingSyncRecords()).toHaveLength(1);
  });

  it("pulls cloud records into the local store after pushing pending records", async () => {
    const remoteTask = {
      id: crypto.randomUUID(),
      ownerId: "user-123",
      title: "From another device",
      notes: "",
      tag: null,
      repeatRule: null,
      reminderAt: null,
      status: "active" as const,
      completedAt: null,
      updatedAt: "2026-05-20T18:00:00.000Z",
      deletedAt: null,
      syncState: "synced" as const,
    };
    const client: SyncClient = {
      upsert: vi.fn().mockResolvedValue(undefined),
      list: vi.fn().mockImplementation((collection) => Promise.resolve(collection === "tasks" ? [remoteTask] : [])),
    };

    const result = await syncCloudData(store, client, "user-123");

    expect(result).toEqual({ pushed: 0, pulled: 1, failed: 0 });
    await expect(store.listTasks()).resolves.toEqual([expect.objectContaining({ title: "From another device" })]);
  });
});
