type Env = {
  SUPABASE_URL: string;
  SUPABASE_SERVICE_ROLE_KEY: string;
  VAPID_PUBLIC_KEY: string;
  VAPID_PRIVATE_KEY: string;
  VAPID_SUBJECT: string;
};

type TaskRecord = {
  id: string;
  owner_id: string;
  reminder_at: string | null;
  last_notified_at: string | null;
};

type PushSubscriptionRecord = {
  endpoint: string;
  owner_id: string;
};

const encoder = new TextEncoder();

function base64Url(input: ArrayBuffer | Uint8Array | string) {
  const bytes =
    typeof input === "string"
      ? encoder.encode(input)
      : input instanceof Uint8Array
        ? input
        : new Uint8Array(input);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function decodeBase64Url(value: string) {
  const padded = `${value}${"=".repeat((4 - (value.length % 4)) % 4)}`.replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(padded);
  return Uint8Array.from([...raw].map((char) => char.charCodeAt(0)));
}

function vapidPublicParts(publicKey: string) {
  const bytes = decodeBase64Url(publicKey);
  if (bytes.length !== 65 || bytes[0] !== 4) throw new Error("VAPID public key must be an uncompressed P-256 key.");
  return {
    x: base64Url(bytes.slice(1, 33)),
    y: base64Url(bytes.slice(33, 65)),
  };
}

async function vapidToken(endpoint: string, env: Env) {
  const aud = new URL(endpoint).origin;
  const exp = Math.floor(Date.now() / 1000) + 12 * 60 * 60;
  const header = base64Url(JSON.stringify({ typ: "JWT", alg: "ES256" }));
  const payload = base64Url(JSON.stringify({ aud, exp, sub: env.VAPID_SUBJECT }));
  const { x, y } = vapidPublicParts(env.VAPID_PUBLIC_KEY);
  const privateKey = await crypto.subtle.importKey(
    "jwk",
    {
      kty: "EC",
      crv: "P-256",
      x,
      y,
      d: env.VAPID_PRIVATE_KEY,
      ext: true,
    },
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, privateKey, encoder.encode(`${header}.${payload}`));
  return `${header}.${payload}.${base64Url(signature)}`;
}

async function supabaseFetch<T>(env: Env, path: string, init: RequestInit = {}) {
  const response = await fetch(`${env.SUPABASE_URL}/rest/v1/${path}`, {
    ...init,
    headers: {
      apikey: env.SUPABASE_SERVICE_ROLE_KEY,
      authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
      "content-type": "application/json",
      ...(init.headers ?? {}),
    },
  });
  if (!response.ok) throw new Error(`${response.status} ${await response.text()}`);
  if (response.status === 204) return null as T;
  return response.json() as Promise<T>;
}

async function listDueTasks(env: Env) {
  const now = new Date().toISOString();
  const query = new URLSearchParams({
    select: "id,owner_id,reminder_at,last_notified_at",
    status: "eq.active",
    deleted_at: "is.null",
    reminder_at: `lte.${now}`,
    limit: "100",
  });
  const tasks = await supabaseFetch<TaskRecord[]>(env, `tasks?${query}`);
  return tasks.filter((task) => task.reminder_at && (!task.last_notified_at || task.last_notified_at < task.reminder_at));
}

async function listSubscriptions(env: Env, ownerIds: string[]) {
  if (!ownerIds.length) return [];
  const uniqueOwnerIds = [...new Set(ownerIds)];
  const query = new URLSearchParams({
    select: "endpoint,owner_id",
    owner_id: `in.(${uniqueOwnerIds.join(",")})`,
  });
  return supabaseFetch<PushSubscriptionRecord[]>(env, `push_subscriptions?${query}`);
}

async function sendPush(endpoint: string, env: Env) {
  const token = await vapidToken(endpoint, env);
  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      authorization: `vapid t=${token}, k=${env.VAPID_PUBLIC_KEY}`,
      ttl: "3600",
      urgency: "normal",
      "content-length": "0",
    },
  });
  return response.status === 201 || response.status === 204;
}

async function markNotified(env: Env, taskIds: string[]) {
  if (!taskIds.length) return;
  const now = new Date().toISOString();
  await Promise.all(
    taskIds.map((id) =>
      supabaseFetch(env, `tasks?id=eq.${id}`, {
        method: "PATCH",
        headers: { prefer: "return=minimal" },
        body: JSON.stringify({ last_notified_at: now }),
      }),
    ),
  );
}

async function runReminderPush(env: Env) {
  const tasks = await listDueTasks(env);
  const subscriptions = await listSubscriptions(env, tasks.map((task) => task.owner_id));
  const subscriptionsByOwner = new Map<string, PushSubscriptionRecord[]>();
  for (const subscription of subscriptions) {
    const ownerSubscriptions = subscriptionsByOwner.get(subscription.owner_id) ?? [];
    ownerSubscriptions.push(subscription);
    subscriptionsByOwner.set(subscription.owner_id, ownerSubscriptions);
  }

  const notifiedTaskIds: string[] = [];
  for (const task of tasks) {
    const ownerSubscriptions = subscriptionsByOwner.get(task.owner_id) ?? [];
    const results = await Promise.all(ownerSubscriptions.map((subscription) => sendPush(subscription.endpoint, env)));
    if (results.some(Boolean)) notifiedTaskIds.push(task.id);
  }

  await markNotified(env, notifiedTaskIds);
  return { dueTasks: tasks.length, subscriptions: subscriptions.length, notifiedTasks: notifiedTaskIds.length };
}

export default {
  async fetch(_request: Request, env: Env) {
    const result = await runReminderPush(env);
    return Response.json(result);
  },

  async scheduled(_event: ScheduledEvent, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(runReminderPush(env));
  },
};
