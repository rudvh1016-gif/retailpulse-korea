// UTC on the existing realtime clock. Each ticket gets one attempt per missing
// terminal. After KST midnight the forecast still targets the same service day.
const transferSlots = new Set([
  8 * 60 + 7, 8 * 60 + 22, 8 * 60 + 37, 8 * 60 + 52,
  9 * 60 + 22, 10 * 60 + 7, 11 * 60 + 7, 12 * 60 + 37, 14 * 60 + 7,
  15 * 60 + 7, 18 * 60 + 7, 22 * 60 + 7,
]);

export function transferAlarm(alarm: Date): string | undefined {
  if (!transferSlots.has(alarm.getUTCHours() * 60 + alarm.getUTCMinutes())) return;
  return alarm.toISOString().slice(0, 16) + 'Z';
}

export function currentTransferWindow(ticket: string, now: Date): boolean {
  const alarm = new Date(ticket);
  const age = now.getTime() - alarm.getTime();
  if (!(age >= 0) || transferAlarm(alarm) !== ticket) return false;
  // Keep the last evening slot open until KST midnight for delayed runners.
  const late = alarm.getUTCHours() === 14;
  return age < (late ? 53 : 15) * 60_000;
}
