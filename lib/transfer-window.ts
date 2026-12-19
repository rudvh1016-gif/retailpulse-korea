// Keep four slots on existing alarms. Reserve one for a delayed publication or outage.
const finalSlot = 14 * 60 + 7; // 23:07 KST
const transferSlots = new Set([8 * 60 + 22, 8 * 60 + 37, 10 * 60 + 7, finalSlot]);

export function transferAlarm(alarm: Date): string | undefined {
  if (!transferSlots.has(alarm.getUTCHours() * 60 + alarm.getUTCMinutes())) return;
  return alarm.toISOString().slice(0, 16) + 'Z';
}

// Fail closed before opening D1. A retry keeps the original alarm, never the runner's current slot.
export function currentTransferWindow(ticket: string, now: Date): boolean {
  const alarm = new Date(ticket);
  const age = now.getTime() - alarm.getTime();
  const slot = alarm.getUTCHours() * 60 + alarm.getUTCMinutes();
  // No later slot competes with the final one. Its deadline is KST midnight (15:00 UTC).
  const minutes = slot === finalSlot ? 15 * 60 - finalSlot : 15;
  return age >= 0 && age < minutes * 60_000 && transferAlarm(alarm) === ticket;
}
