// UTC minutes carried on existing :07/:22/:37/:52 alarms. KST 17:22, 17:37, 18:07, 19:07.
const transferSlots = new Set([8 * 60 + 22, 8 * 60 + 37, 9 * 60 + 7, 10 * 60 + 7]);

export function transferAlarm(alarm: Date): string | undefined {
  if (!transferSlots.has(alarm.getUTCHours() * 60 + alarm.getUTCMinutes())) return;
  return alarm.toISOString().slice(0, 16) + 'Z';
}

// Fail closed before opening D1. A retry keeps the original alarm, never the runner's current slot.
export function currentTransferWindow(ticket: string, now: Date): boolean {
  const alarm = new Date(ticket);
  const age = now.getTime() - alarm.getTime();
  return age >= 0 && age < 15 * 60_000 && transferAlarm(alarm) === ticket;
}
