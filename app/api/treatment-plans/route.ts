import { NextResponse } from 'next/server';
import { and, eq, inArray } from 'drizzle-orm';
import { db } from '@/db';
import { patients, referrals, treatmentPlans } from '@/db/schema';
import { closeDropoutTasks } from '@/lib/api';
import { assertPatientAccess, requireStaff } from '@/lib/auth/guard';
import { addDaysIso } from '@/lib/helpers';
import { createTreatmentPlanSchema } from '@/lib/schemas';

export async function POST(request: Request) {
  const auth = await requireStaff(['MO']);
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Request body must be valid JSON' }, { status: 400 });
  }

  const parsed = createTreatmentPlanSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid prescription details' },
      { status: 400 },
    );
  }

  const rx = parsed.data;
  const access = await assertPatientAccess(auth.user, rx.patientId);
  if (!access.ok) return access.response;

  const nextDueDate = rx.nextFollowupDueDate ?? addDaysIso(rx.refillDays);

  try {
    const savedPlan = await db.transaction(async (tx) => {
      const now = new Date();
      // Close old active plan first so the unique active-plan index doesn't conflict
      await tx
        .update(treatmentPlans)
        .set({ isActive: false, updatedAt: now })
        .where(and(eq(treatmentPlans.patientId, rx.patientId), eq(treatmentPlans.isActive, true)));

      const [treatmentPlan] = await tx
        .insert(treatmentPlans)
        .values({
          patientId: rx.patientId,
          referralId: rx.referralId ?? null,
          prescribedBy: auth.user.id,
          facilityId: auth.user.facilityId,
          diagnosisHtn: rx.diagnosisHtn,
          diagnosisDm: rx.diagnosisDm,
          bpTargetSbp: rx.bpTargetSbp,
          bpTargetDbp: rx.bpTargetDbp,
          medications: rx.medications,
          refillDays: rx.refillDays,
          nextFollowupDueDate: nextDueDate,
          isActive: true,
          notes: rx.notes ?? null,
        })
        .returning();

      const [updatedPatient] = await tx
        .update(patients)
        .set({
          careStatus: 'ACTIVE_CARE',
          hasHypertension: rx.diagnosisHtn,
          hasDiabetes: rx.diagnosisDm,
          updatedAt: now,
        })
        .where(eq(patients.id, rx.patientId))
        .returning();

      await tx
        .update(referrals)
        .set({ status: 'COMPLETED', completedAt: now, updatedAt: now })
        .where(
          rx.referralId
            ? eq(referrals.id, rx.referralId)
            : and(eq(referrals.patientId, rx.patientId), inArray(referrals.status, ['PENDING', 'OVERDUE'])),
        );

      await closeDropoutTasks(tx, {
        patientId: rx.patientId,
        taskTypes: ['PRE_DIAGNOSIS_OVERDUE'],
        resolvedBy: auth.user.id,
        outreachNotes: 'Treatment plan initiated by PHC Medical Officer.',
      });

      return { treatmentPlan, patient: updatedPatient };
    });

    return NextResponse.json(savedPlan, { status: 201 });
  } catch (err) {
    console.error('Treatment plan save failed:', err);
    return NextResponse.json({ error: 'Failed to save treatment plan' }, { status: 500 });
  }
}
