import { NextResponse } from 'next/server';
import { and, eq } from 'drizzle-orm';
import { db } from '@/db';
import { cbacAssessments, facilities, initialScreenings, patients, referrals } from '@/db/schema';
import { assertPatientAccess, requireStaff } from '@/lib/auth/guard';
import { evaluateInitialScreening } from '@/lib/clinical/scoring';
import { generateReferralCode } from '@/lib/helpers';
import { createScreeningSchema } from '@/lib/schemas';

export async function POST(request: Request) {
  const auth = await requireStaff(['ANM', 'MPW', 'CHO']);
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Request body must be valid JSON' }, { status: 400 });
  }

  const parsed = createScreeningSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid BP or RBS readings' },
      { status: 400 },
    );
  }

  const vitals = parsed.data;
  const access = await assertPatientAccess(auth.user, vitals.patientId);
  if (!access.ok) return access.response;

  const patient = access.patient;
  const outcome = evaluateInitialScreening({
    sbp1: vitals.sbp1,
    dbp1: vitals.dbp1,
    sbp2: vitals.sbp2 ?? null,
    dbp2: vitals.dbp2 ?? null,
    rbsMgDl: vitals.rbsMgDl,
    hasEmergencySymptoms: vitals.hasEmergencySymptoms,
  });

  const targetFacilityId = outcome.targetFacilityLevel === 'PHC'
    ? patient.phcFacilityId
    : patient.aamFacilityId;

  const [targetFacility] = await db
    .select({ id: facilities.id, name: facilities.name })
    .from(facilities)
    .where(eq(facilities.id, targetFacilityId))
    .limit(1);

  try {
    const saved = await db.transaction(async (tx) => {
      const [screening] = await tx
        .insert(initialScreenings)
        .values({
          patientId: patient.id,
          cbacAssessmentId: vitals.cbacAssessmentId ?? null,
          screenedBy: auth.user.id,
          facilityId: auth.user.facilityId,
          sbp1: vitals.sbp1,
          dbp1: vitals.dbp1,
          sbp2: vitals.sbp2 ?? null,
          dbp2: vitals.dbp2 ?? null,
          pulseBpm: vitals.pulseBpm ?? null,
          rbsMgDl: vitals.rbsMgDl,
          hasEmergencySymptoms: vitals.hasEmergencySymptoms,
          notes: vitals.notes ?? null,
        })
        .returning();

      await tx
        .update(cbacAssessments)
        .set({ screeningCompleted: true, updatedAt: new Date() })
        .where(
          vitals.cbacAssessmentId
            ? eq(cbacAssessments.id, vitals.cbacAssessmentId)
            : and(eq(cbacAssessments.patientId, patient.id), eq(cbacAssessments.screeningCompleted, false)),
        );

      // Keep ACTIVE_CARE patients on treatment instead of downgrading their status
      if (patient.careStatus !== 'ACTIVE_CARE') {
        await tx
          .update(patients)
          .set({ careStatus: outcome.nextCareStatus, updatedAt: new Date() })
          .where(eq(patients.id, patient.id));
      }

      let referral: typeof referrals.$inferSelect | null = null;
      if (outcome.needsReferral && outcome.urgencyTier !== null && outcome.slaDueAt !== null) {
        [referral] = await tx
          .insert(referrals)
          .values({
            referralCode: generateReferralCode('HB-REF'),
            patientId: patient.id,
            screeningId: screening.id,
            cbacAssessmentId: vitals.cbacAssessmentId ?? null,
            fromFacilityId: auth.user.facilityId,
            targetFacilityId,
            createdBy: auth.user.id,
            urgencyTier: outcome.urgencyTier,
            reason: outcome.reason,
            slaDueAt: outcome.slaDueAt,
            status: 'PENDING',
          })
          .returning();
      }

      return {
        screening,
        clinicalOutcome: outcome,
        referral,
        targetFacilityName: targetFacility?.name ?? 'Health Facility',
      };
    });

    return NextResponse.json(saved, { status: 201 });
  } catch (err) {
    console.error('Screening save failed:', err);
    return NextResponse.json({ error: 'Failed to save screening readings' }, { status: 500 });
  }
}
