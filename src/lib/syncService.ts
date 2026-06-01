import { type GoalJournalStore } from "./localStore";
import { type PendingSyncRecord, type SyncCollection } from "./types";

export type SyncClient = {
  upsert(collection: SyncCollection, record: PendingSyncRecord["record"]): Promise<void>;
  list(collection: SyncCollection, ownerId: string): Promise<PendingSyncRecord["record"][]>;
};

export type SyncResult = {
  pushed: number;
  pulled: number;
  failed: number;
};

export async function pushPendingChanges(store: GoalJournalStore, client: SyncClient): Promise<SyncResult> {
  const pending = await store.listPendingSyncRecords();
  let pushed = 0;
  let failed = 0;

  for (const item of pending) {
    if (!item.record.ownerId) continue;

    try {
      await client.upsert(item.collection, item.record);
      await store.markSynced(item.collection, item.id);
      pushed += 1;
    } catch {
      failed += 1;
    }
  }

  return { pushed, pulled: 0, failed };
}

export async function syncCloudData(
  store: GoalJournalStore,
  client: SyncClient,
  ownerId: string,
): Promise<SyncResult> {
  const pushed = await pushPendingChanges(store, client);
  let pulled = 0;
  let failed = pushed.failed;

  for (const collection of ["tasks", "journal_entries", "history_events"] as const) {
    try {
      const records = await client.list(collection, ownerId);
      pulled += await store.importCloudRecords(collection, records);
    } catch {
      failed += 1;
    }
  }

  return { pushed: pushed.pushed, pulled, failed };
}
