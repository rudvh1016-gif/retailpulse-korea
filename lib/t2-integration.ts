import type { AirportScope } from './airport-scope-preference';
import type { MapFlight } from './airport-departure-map';
import { isValidKstDay, kstDayOf } from './kst';

export const t2Bulletin = 'https://www.airport.kr/co_ko/664/subview.do?enc=Zm5jdDF8QEB8JTJGYmJzJTJGY29fa28lMkY4NCUyRjEzOTc0NiUyRmFydGNsVmlldy5kbyUzRg%3D%3D';
export const launchDay = '2026-12-17';
const lastDay = '2026-12-26';

// The early opening applies only on the seven dates in section 2 of the notice.
export function integrationDay(selectedDay: string | null, now: number, scope: AirportScope = 'all') {
  if ((scope !== 'all' && scope !== 'T2') || !Number.isFinite(now)) return null;
  const today = kstDayOf(new Date(now).toISOString());
  // The announcements list follows the current KST day, independent of the flight date picker.
  const day = selectedDay ?? today;
  if (!isValidKstDay(day)) return null;
  if (today < '2026-12-16' || day < today || day > lastDay) return null;
  return {
    preview: day < launchDay,
    early: (day >= launchDay && day <= '2026-12-19') || day >= '2026-12-23',
  };
}

// Input is glanceFlights' T2 collection, already deduplicated by physical ID.
// Use the operating number. The provider's airline text can be a marketing partner.
function selected(f: MapFlight, day: string) {
  return f.building === 'T2' && f.scheduledAt.slice(0, 10) === day && f.status !== 'cancelled';
}
export function routeBrief(day: string, departures: readonly MapFlight[]) {
  if (day < launchDay || day > lastDay || !departures.length) return null;
  const counts = Array<number>(24).fill(0);
  const sides = { WEST: 0, CENTER: 0, EAST: 0, UNVERIFIED: 0 };
  let count = 0;
  for (const flight of departures) {
    if (!selected(flight, day) || !/^[A-Z0-9]{2}\d{1,4}[A-Z]?$/.test(flight.flightNumber)) return null;
    if (!flight.flightNumber.startsWith('KE')) continue;
    if (flight.group === 'UNKNOWN') return null;
    if (flight.group !== 'JP' && flight.group !== 'EUROPE') continue;
    const hour = Number(flight.scheduledAt.slice(11, 13));
    if (!Number.isInteger(hour) || hour < 0 || hour > 23) return null;
    counts[hour]++;
    sides[flight.side]++;
    count++;
  }
  if (!count) return null;
  const peak = Math.max(...counts);
  return { count, peak, hours: counts.flatMap((n, i) => n === peak ? [i] : []), sides };
}

// ICN outbound only. Asiana notice CM202611030002530975, international table,
// checked 2026-12-16 before flyasiana.com began redirecting to the closure page.
// Excludes Gimpo, domestic, return legs and entries beginning March 2027.
// A mapping is a search alias, never another departure or a promised booking.
const changes: Record<string, [string, string]> = {
  OZ202: ['KE015', 'LAX'],  OZ204: ['KE019', 'LAX'],  OZ222: ['KE083', 'JFK'],
  OZ224: ['KE087', 'JFK'],  OZ212: ['KE027', 'SFO'],  OZ501: ['KE903', 'CDG'],
  OZ521: ['KE909', 'LHR'],  OZ541: ['KE945', 'FRA'],  OZ561: ['KE931', 'FCO'],
  OZ581: ['KE927', 'MXP'],  OZ511: ['KE915', 'BCN'],  OZ551: ['KE955', 'IST'],
  OZ545: ['KE969', 'PRG'],  OZ601: ['KE403', 'SYD'],  OZ743: ['KE661', 'BKK'],
  OZ741: ['KE667', 'BKK'],  OZ747: ['KE675', 'HKT'],  OZ729: ['KE445', 'HAN'],
  OZ733: ['KE449', 'HAN'],  OZ731: ['KE469', 'SGN'],  OZ735: ['KE477', 'SGN'],
  OZ751: ['KE641', 'SIN'],  OZ701: ['KE615', 'MNL'],  OZ703: ['KE629', 'MNL'],
  OZ707: ['KE605', 'CRK'],  OZ761: ['KE435', 'CGK'],  OZ739: ['KE691', 'KTI'],
  OZ331: ['KE853', 'PEK'],  OZ333: ['KE859', 'PEK'],  OZ335: ['KE861', 'PEK'],
  OZ361: ['KE883', 'PVG'],  OZ363: ['KE885', 'PVG'],  OZ365: ['KE889', 'PVG'],
  OZ367: ['KE893', 'PVG'],  OZ327: ['KE809', 'TSN'],  OZ301: ['KE871', 'DLC'],
  OZ369: ['KE865', 'CAN'],  OZ357: ['KE869', 'CAN'],  OZ371: ['KE837', 'SZX'],
  OZ349: ['KE103', 'NKG'],  OZ359: ['KE109', 'HGH'],  OZ347: ['KE139', 'XIY'],
  OZ321: ['KE145', 'CSX'],  OZ351: ['KE117', 'YNJ'],  OZ721: ['KE2003', 'HKG'],
  OZ745: ['KE2007', 'HKG'],  OZ711: ['KE2021', 'TPE'],  OZ713: ['KE2027', 'TPE'],
  OZ323: ['KE173', 'TFU'],  OZ339: ['KE197', 'HRB'],  OZ303: ['KE189', 'CGQ'],
  OZ337: ['KE121', 'YNZ'],  OZ178: ['KE755', 'HND'],  OZ102: ['KE701', 'NRT'],
  OZ106: ['KE715', 'NRT'],  OZ108: ['KE717', 'NRT'],  OZ112: ['KE729', 'KIX'],
  OZ114: ['KE733', 'KIX'],  OZ118: ['KE739', 'KIX'],  OZ116: ['KE735', 'KIX'],
  OZ1163: ['KE2167', 'UKB'],  OZ134: ['KE779', 'FUK'],  OZ132: ['KE777', 'FUK'],
  OZ122: ['KE743', 'NGO'],  OZ124: ['KE747', 'NGO'],  OZ174: ['KE761', 'CTS'],
  OZ172: ['KE2149', 'OKA'],  OZ158: ['KE2163', 'KMI'],  OZ152: ['KE2195', 'SDJ'],
  OZ567: ['KE2045', 'UBN'],
};

function publishedNumber(term: string, day: string) {
  if (!/^OZ\d{3,4}$/.test(term) || !changes[term] || !isValidKstDay(day) || day < launchDay || day > lastDay) return null;
  const weekday = new Date(day + 'T00:00:00Z').getUTCDay();
  const [standard, iata] = changes[term];
  let code = standard;
  if (term === 'OZ501') {
    if (weekday === 0) code = 'KE901';
    else if (![1, 3, 5, 6].includes(weekday)) return null;
  }
  if (term === 'OZ551' && ![2, 4, 6].includes(weekday)) return null;
  return {oz: term, ke: code, iata};
}

export function numberChanges(day: string) {
  return Object.keys(changes).flatMap(term => publishedNumber(term, day) ?? [])
    .sort((a,b) => Number(a.oz.slice(2)) - Number(b.oz.slice(2)));
}

export function mappedFlight(term: string, day: string, departures: readonly MapFlight[]) {
  const pair = publishedNumber(term, day);
  if (!pair || departures.some(f => f.flightNumber === term)) return null;
  const matches = departures.filter(f => selected(f, day) && f.flightNumber === pair.ke && f.destination?.iata === pair.iata);
  return matches.length === 1 ? matches[0] : null;
}
