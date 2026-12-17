export function generateReferralCode(prefix: string = 'HB-REF'): string{
  const datePart = new Date().toISOString().slice(0,10).replace(/-/g,'');
  const randPart = Math.random().toString(36).slice(2,8).toUpperCase();
  return `${prefix}-${datePart}-${randPart}`;
}

export function addDaysIso(days: number): string{
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0,10);
}

export function calculateAge(dob: string | Date,asOf: Date = new Date()): number{
  const birth = typeof dob === 'string' ? new Date(`${dob}T00:00:00Z`) : dob;
  if(Number.isNaN(birth.getTime())){
    throw new Error('Invalid date of birth');
  }
  const y = asOf.getUTCFullYear();
  const m = asOf.getUTCMonth();
  const day = asOf.getUTCDate();

  let age = y - birth.getUTCFullYear();
  const mDiff = m - birth.getUTCMonth();
  if(mDiff < 0 || (mDiff === 0 && day < birth.getUTCDate())){
    age -= 1;
  }
  return age;
}
