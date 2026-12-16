export const normalizeHolidayName=(name)=>name.trim()
 .replace(/기독탄신일|성탄절|성탄일|성탄(?= 연휴| 전야)/gu,'크리스마스')
 .replace(/^(?:크리스마스(?: 연휴)?|Christmas(?: Day)?)(?:\s*·\s*다음 날)?$/iu,'크리스마스');
