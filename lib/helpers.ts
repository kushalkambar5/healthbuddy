export function generateReferralCode(prefix: string = 'HB-REF'): string {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const randPart = Math.random().toString(36).slice(2, 8).toUpperCase();
  return `${prefix}-${datePart}-${randPart}`;
}

export function addDaysIso(days: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function addHours(hours: number, from: Date = new Date()): Date {
  return new Date(from.getTime() + hours * 3600 * 1000);
}

export function calculateAge(dob: string | Date, asOf: Date = new Date()): number {
  const birth = typeof dob === 'string' ? new Date(`${dob}T00:00:00Z`) : dob;
  if (Number.isNaN(birth.getTime())) {
    throw new Error('Invalid date of birth');
  }
  const y = asOf.getUTCFullYear();
  const m = asOf.getUTCMonth();
  const day = asOf.getUTCDate();

  let age = y - birth.getUTCFullYear();
  const mDiff = m - birth.getUTCMonth();
  if (mDiff < 0 || (mDiff === 0 && day < birth.getUTCDate())) {
    age -= 1;
  }
  return age;
}

/** Keeps the first row seen per key, so callers should pre-sort by recency when keeping latest. */
export function indexFirstBy<T>(rows: T[], getKey: (row: T) => string): Map<string, T> {
  const map = new Map<string, T>();
  for (const row of rows) {
    const key = getKey(row);
    if (!map.has(key)) map.set(key, row);
  }
  return map;
}

export function groupByKey<T>(rows: T[], getKey: (row: T) => string): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const row of rows) {
    const key = getKey(row);
    const list = map.get(key) ?? [];
    list.push(row);
    map.set(key, list);
  }
  return map;
}

export function getEffectiveBp(s: {
  sbp1: number;
  dbp1: number;
  sbp2?: number | null;
  dbp2?: number | null;
}): { finalSbp: number; finalDbp: number } {
  return {
    finalSbp: s.sbp2 ?? s.sbp1,
    finalDbp: s.dbp2 ?? s.dbp1,
  };
}
