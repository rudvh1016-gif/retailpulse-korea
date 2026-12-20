import { parseBusinessHours, type BusinessHours } from './business-hours';
import { HOUR_CHOICES } from './business-preferences';

export const shiftSlots = ['오픈','미들','마감'] as const;
export type ShiftSlot = typeof shiftSlots[number];
export const commutePresets = [
 ['오픈','06:30','15:30'], ['미들','09:00','18:00'], ['마감','12:30','21:30']
] as const;
const prefix = 'koretail-shift-hours-v1-';
const inTab = new Map<ShiftSlot,BusinessHours>();

// Only a named pair of hours. The current store, area and trade stay independent.
export function readSlot(slot:ShiftSlot):BusinessHours|null {
  if (!shiftSlots.includes(slot)) return null;
  try {
    const hours = inTab.get(slot) ?? parseBusinessHours(JSON.parse(localStorage.getItem(prefix+slot) ?? 'null'));
    return hours && HOUR_CHOICES.includes(hours.open) && HOUR_CHOICES.includes(hours.close) ? hours : null;
  } catch { return null; }
}
export function writeSlot(slot:ShiftSlot, hours:BusinessHours|null) {
  if (!shiftSlots.includes(slot)) return false;
  try {
    if (hours) localStorage.setItem(prefix+slot, JSON.stringify({open:hours.open,close:hours.close}));
    else localStorage.removeItem(prefix+slot);
    inTab.delete(slot);
    return true;
  } catch {
    if (hours) inTab.set(slot,hours);
    else inTab.delete(slot);
    return false;
  }
}
