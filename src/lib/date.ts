export function formatDateKey(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function formatFriendlyDate(dateKey: string): string {
  const [year, month, day] = dateKey.split("-").map(Number);
  return new Intl.DateTimeFormat(undefined, {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
  }).format(new Date(year, month - 1, day));
}

export function formatTime(iso: string | null): string {
  if (!iso) return "No reminder";
  return new Intl.DateTimeFormat(undefined, {
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(iso));
}

export function formatShortDate(iso: string | null): string {
  if (!iso) return "No date";
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
  }).format(new Date(iso));
}

export function dateKeyFromIso(iso: string | null): string {
  if (!iso) return formatDateKey();
  return formatDateKey(new Date(iso));
}

export function toReminderIso(dateKey: string, time: string): string | null {
  if (!time) return null;
  return new Date(`${dateKey}T${time}:00`).toISOString();
}
