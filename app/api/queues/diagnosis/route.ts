import { NextResponse } from 'next/server';
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { db } from '@/db';
import { facilities, initialScreenings, labConfirmations, patients, referrals, villages } from '@/db/schema';
import { getCatchmentCondition, requireStaff } from '@/lib/auth/guard';
import { classifyLabGlucose } from '@/lib/clinical/rules';
import { calculateAge, getEffectiveBp, indexFirstBy } from '@/lib/helpers';

export async function GET() {
  const auth = await requireStaff(['MO', 'CHO', 'LAB_TECH']);
  if (!auth.ok) return auth.response;

  const openRefs = await db
    .select({
      referralId: referrals.id,
      referralCode: referrals.referralCode,
      patientId: patients.id,
      fullName: patients.fullName,
      dob: patients.dob,
      sex: patients.sex,
      phoneNo: patients.phoneNo,
      careStatus: patients.careStatus,
      villageName: villages.name,
      fromFacilityName: facilities.name,
      urgencyTier: referrals.urgencyTier,
      reason: referrals.reason,
      slaDueAt: referrals.slaDueAt,
      status: referrals.status,
      createdAt: referrals.createdAt,
    })
    .from(referrals)
    .innerJoin(patients, eq(referrals.patientId, patients.id))
    .innerJoin(villages, eq(patients.villageId, villages.id))
    .innerJoin(facilities, eq(referrals.fromFacilityId, facilities.id))
    .where(and(inArray(referrals.status, ['PENDING', 'OVERDUE']), getCatchmentCondition(auth.user)))
    .orderBy(asc(referrals.urgencyTier), asc(referrals.slaDueAt));

  const pIds = [...new Set(openRefs.map((r) => r.patientId))];

  let scrMap = new Map<string, typeof initialScreenings.$inferSelect>();
  let labMap = new Map<string, typeof labConfirmations.$inferSelect>();

  if (pIds.length > 0) {
    const [screenings, labs] = await Promise.all([
      db.select().from(initialScreenings).where(inArray(initialScreenings.patientId, pIds)).orderBy(desc(initialScreenings.screenedAt)),
      db.select().from(labConfirmations).where(inArray(labConfirmations.patientId, pIds)).orderBy(desc(labConfirmations.testedAt)),
    ]);
    scrMap = indexFirstBy(screenings, (s) => s.patientId);
    labMap = indexFirstBy(labs, (l) => l.patientId);
  }

  const enriched = openRefs.map((ref) => {
    const rawScr = scrMap.get(ref.patientId) ?? null;
    const scr = rawScr ? { ...rawScr, ...getEffectiveBp(rawScr) } : null;
    const lab = labMap.get(ref.patientId) ?? null;
    const age = calculateAge(ref.dob);
    const effectiveSbp = lab?.confirmSbp ?? scr?.finalSbp ?? 0;
    const effectiveDbp = lab?.confirmDbp ?? scr?.finalDbp ?? 0;
    const maxGlucose = Math.max(lab?.ppbsMgDl ?? 0, lab?.fbsMgDl ?? 0, scr?.rbsMgDl ?? 0);
    const severityScore = effectiveSbp * 2 + effectiveDbp + maxGlucose;

    return {
      ...ref,
      age,
      latestScreening: scr,
      latestLab: lab ? { ...lab, glucoseClassification: classifyLabGlucose(lab) } : null,
      severityScore,
    };
  });

  const moQueue = enriched
    .filter((r) => r.urgencyTier <= 4)
    .sort((a, b) => {
      if (a.urgencyTier !== b.urgencyTier) return a.urgencyTier - b.urgencyTier;
      if (b.severityScore !== a.severityScore) return b.severityScore - a.severityScore;
      if (b.age !== a.age) return b.age - a.age;
      return new Date(a.slaDueAt).getTime() - new Date(b.slaDueAt).getTime();
    });

  const tier5Preventive = enriched.filter((r) => r.urgencyTier === 5);

  return NextResponse.json({
    queue: moQueue,
    tier5Preventive,
    counts: {
      tier1: moQueue.filter((r) => r.urgencyTier === 1).length,
      tier2: moQueue.filter((r) => r.urgencyTier === 2).length,
      tier3: moQueue.filter((r) => r.urgencyTier === 3).length,
      tier4: moQueue.filter((r) => r.urgencyTier === 4).length,
      tier5: tier5Preventive.length,
    },
  });
}
