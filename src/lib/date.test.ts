import { describe, expect, it } from "vitest";
import { dateKeyFromIso, formatDateKey, toReminderIso } from "./date";

describe("date helpers", () => {
  it("keeps reminder dates editable as local date keys", () => {
    const reminder = toReminderIso("2026-06-15", "09:30");

    expect(reminder).toBeTruthy();
    expect(dateKeyFromIso(reminder)).toBe("2026-06-15");
  });

  it("formats date keys without UTC day drift", () => {
    expect(formatDateKey(new Date(2026, 4, 20))).toBe("2026-05-20");
  });
});
