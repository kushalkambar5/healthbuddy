export function generateReferralCode(prefix = 'HB-REF'): string {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const randPart = Math.random().toString(36).slice(2, 8).toUpperCase();
  return `${prefix}-${datePart}-${randPart}`;
}

export function addDaysIso(days: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function addHours(hours: number, from = new Date()): Date {
  return new Date(from.getTime() + hours * 3600 * 1000);
}

export function calculateAge(dob: string | Date, asOf = new Date()): number {
  const birth = typeof dob === 'string' ? new Date(`${dob}T00:00:00Z`) : dob;
  if (Number.isNaN(birth.getTime())) {
    throw new Error('Invalid date of birth');
  }

  let age = asOf.getUTCFullYear() - birth.getUTCFullYear();
  const mDiff = asOf.getUTCMonth() - birth.getUTCMonth();
  if (mDiff < 0 || (mDiff === 0 && asOf.getUTCDate() < birth.getUTCDate())) {
    age -= 1;
  }
  return age;
}

export function firstBy<T>(rows: T[], getKey: (row: T) => string): Map<string, T> {
  const map = new Map<string, T>();
  for (const row of rows) {
    const key = getKey(row);
    if (!map.has(key)) map.set(key, row);
  }
  return map;
}

export function groupBy<T>(rows: T[], getKey: (row: T) => string): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const row of rows) {
    const key = getKey(row);
    const list = map.get(key);
    if (list) {
      list.push(row);
    } else {
      map.set(key, [row]);
    }
  }
  return map;
}

export function effectiveBp(s: {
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

export function isPgUniqueViolation(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const pgErr = err as { code?: string; cause?: { code?: string } };
  return pgErr.code === '23505' || pgErr.cause?.code === '23505';
}
