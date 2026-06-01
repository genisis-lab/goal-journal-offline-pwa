import { type GoalTask } from "./types";
import { getSupabaseClient } from "./supabaseClient";

const notifiedTaskIds = new Set<string>();

export function canUseNotifications() {
  return "Notification" in window;
}

export function getNotificationPermission(): NotificationPermission | "unsupported" {
  if (!canUseNotifications()) return "unsupported";
  return Notification.permission;
}

export async function requestNotificationPermission() {
  if (!canUseNotifications()) return "unsupported";
  return Notification.requestPermission();
}

async function showReminderNotification(task: GoalTask) {
  const registration = "serviceWorker" in navigator ? await navigator.serviceWorker.ready.catch(() => null) : null;
  if (registration?.active) {
    registration.active.postMessage({
      type: "SHOW_NOTIFICATION",
      notification: {
        title: "Goal Journal reminder",
        body: task.title,
        tag: `goal-journal-${task.id}`,
      },
    });
    return;
  }

  new Notification("Goal Journal reminder", {
    body: task.title,
    tag: `goal-journal-${task.id}`,
    icon: "/pwa-icon.svg",
  });
}

export async function notifyDueTasks(tasks: GoalTask[]) {
  if (!canUseNotifications() || Notification.permission !== "granted") return 0;
  let count = 0;

  for (const task of tasks) {
    if (notifiedTaskIds.has(task.id)) continue;
    await showReminderNotification(task);
    notifiedTaskIds.add(task.id);
    count += 1;
  }

  return count;
}

export function supportsBackgroundWebPush() {
  return "serviceWorker" in navigator && "PushManager" in window;
}

export function isBackgroundPushConfigured() {
  return Boolean(import.meta.env.VITE_VAPID_PUBLIC_KEY);
}

function urlBase64ToUint8Array(value: string) {
  const padding = "=".repeat((4 - (value.length % 4)) % 4);
  const base64 = `${value}${padding}`.replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  return Uint8Array.from([...rawData].map((char) => char.charCodeAt(0)));
}

export async function subscribeToBackgroundPush(ownerId: string) {
  if (!supportsBackgroundWebPush()) {
    return { ok: false, message: "Background push is not available in this browser." };
  }
  if (!isBackgroundPushConfigured()) {
    return { ok: false, message: "Background push needs the VAPID public key in this build." };
  }

  const supabase = getSupabaseClient();
  if (!supabase) {
    return { ok: false, message: "Supabase is not configured, so this device cannot register for push yet." };
  }

  const registration = await navigator.serviceWorker.ready;
  const existing = await registration.pushManager.getSubscription();
  const subscription =
    existing ??
    (await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(import.meta.env.VITE_VAPID_PUBLIC_KEY),
    }));

  const { error } = await supabase.from("push_subscriptions").upsert(
    {
      owner_id: ownerId,
      endpoint: subscription.endpoint,
      subscription: subscription.toJSON(),
      user_agent: navigator.userAgent,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "endpoint" },
  );

  if (error) {
    return { ok: false, message: error.message };
  }

  return { ok: true, message: "Background push is registered on this device." };
}
