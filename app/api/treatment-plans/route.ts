import { NextResponse } from 'next/server';
import { and, eq, inArray } from 'drizzle-orm';
import { db } from '@/db';
import { patients, referrals, treatmentPlans } from '@/db/schema';
import { parseJsonBody, resolveOpenDropoutTasks } from '@/lib/api';
import { assertPatientAccess, requireStaff } from '@/lib/auth/guard';
import { addDaysIso } from '@/lib/helpers';
import { createTreatmentPlanSchema } from '@/lib/schemas';

export async function POST(request: Request) {
  const auth = await requireStaff(['MO']);
  if (!auth.ok) return auth.response;

  try {
    const parsed = await parseJsonBody(request, createTreatmentPlanSchema, 'Invalid treatment plan values');
    if (!parsed.ok) return parsed.response;

    const data = parsed.data;
    const access = await assertPatientAccess(auth.user, data.patientId);
    if (!access.ok) return access.response;

    const nextDueDate = data.nextFollowupDueDate ?? addDaysIso(data.refillDays);

    const res = await db.transaction(async (tx) => {
      // Close old active plan so the unique active-plan index doesn't conflict
      await tx
        .update(treatmentPlans)
        .set({ isActive: false, updatedAt: new Date() })
        .where(and(eq(treatmentPlans.patientId, data.patientId), eq(treatmentPlans.isActive, true)));

      const [treatmentPlan] = await tx
        .insert(treatmentPlans)
        .values({
          patientId: data.patientId,
          referralId: data.referralId ?? null,
          prescribedBy: auth.user.id,
          facilityId: auth.user.facilityId,
          diagnosisHtn: data.diagnosisHtn,
          diagnosisDm: data.diagnosisDm,
          bpTargetSbp: data.bpTargetSbp,
          bpTargetDbp: data.bpTargetDbp,
          medications: data.medications,
          refillDays: data.refillDays,
          nextFollowupDueDate: nextDueDate,
          isActive: true,
          notes: data.notes ?? null,
        })
        .returning();

      const [updatedPt] = await tx
        .update(patients)
        .set({
          careStatus: 'ACTIVE_CARE',
          hasHypertension: data.diagnosisHtn,
          hasDiabetes: data.diagnosisDm,
          updatedAt: new Date(),
        })
        .where(eq(patients.id, data.patientId))
        .returning();

      await tx
        .update(referrals)
        .set({ status: 'COMPLETED', completedAt: new Date(), updatedAt: new Date() })
        .where(
          data.referralId
            ? eq(referrals.id, data.referralId)
            : and(eq(referrals.patientId, data.patientId), inArray(referrals.status, ['PENDING', 'OVERDUE'])),
        );

      await resolveOpenDropoutTasks(tx, {
        patientId: data.patientId,
        taskTypes: ['PRE_DIAGNOSIS_OVERDUE'],
        resolvedBy: auth.user.id,
        outreachNotes: 'Treatment plan initiated by PHC Medical Officer.',
      });

      return { treatmentPlan, patient: updatedPt };
    });

    return NextResponse.json(res, { status: 201 });
  } catch (err) {
    console.error('Create treatment plan error:', err);
    return NextResponse.json({ error: 'Could not save treatment plan' }, { status: 500 });
  }
}
