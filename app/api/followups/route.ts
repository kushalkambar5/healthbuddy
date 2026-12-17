import { NextResponse } from 'next/server';
import { and, eq } from 'drizzle-orm';
import { db } from '@/db';
import { routineFollowupVisits, treatmentPlans } from '@/db/schema';
import { closeDropoutTasks } from '@/lib/api';
import { assertPatientAccess, requireStaff } from '@/lib/auth/guard';
import { evaluateFollowupVisit } from '@/lib/clinical/rules';
import { addDaysIso } from '@/lib/helpers';
import { createFollowupSchema } from '@/lib/schemas';

export async function POST(request: Request) {
  const auth = await requireStaff(['ANM', 'MPW', 'CHO', 'MO']);
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Request body must be valid JSON' }, { status: 400 });
  }

  const parsed = createFollowupSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid checkup values' },
      { status: 400 },
    );
  }

  const checkup = parsed.data;
  const access = await assertPatientAccess(auth.user, checkup.patientId);
  if (!access.ok) return access.response;

  const [activePlan] = await db
    .select()
    .from(treatmentPlans)
    .where(and(eq(treatmentPlans.patientId, checkup.patientId), eq(treatmentPlans.isActive, true)))
    .limit(1);

  if (!activePlan) {
    return NextResponse.json(
      { error: 'No active treatment plan found. A Medical Officer must start treatment first.' },
      { status: 400 },
    );
  }

  const evaluation = evaluateFollowupVisit({
    sbp: checkup.sbp,
    dbp: checkup.dbp,
    targetSbp: activePlan.bpTargetSbp,
    targetDbp: activePlan.bpTargetDbp,
    glucoseType: checkup.glucoseType ?? null,
    glucoseValueMgDl: checkup.glucoseValueMgDl ?? null,
    sideEffectsReported: checkup.sideEffectsReported,
    hasRedFlagSymptoms: checkup.hasRedFlagSymptoms,
  });

  const cycleDays = checkup.medicineRefillIssuedDays > 0 ? checkup.medicineRefillIssuedDays : activePlan.refillDays;
  const nextDue = addDaysIso(cycleDays);

  try {
    const savedVisit = await db.transaction(async (tx) => {
      const [visit] = await tx
        .insert(routineFollowupVisits)
        .values({
          patientId: checkup.patientId,
          treatmentPlanId: activePlan.id,
          recordedBy: auth.user.id,
          facilityId: auth.user.facilityId,
          sbp: checkup.sbp,
          dbp: checkup.dbp,
          pulseBpm: checkup.pulseBpm ?? null,
          glucoseType: checkup.glucoseType ?? null,
          glucoseValueMgDl: checkup.glucoseValueMgDl ?? null,
          medicationAdherence: checkup.medicationAdherence,
          sideEffectsReported: checkup.sideEffectsReported,
          hasRedFlagSymptoms: checkup.hasRedFlagSymptoms,
          bpControlStatus: evaluation.bpControlStatus,
          glucoseControlStatus: evaluation.glucoseControlStatus,
          escalatedToMo: evaluation.escalatedToMo,
          medicineRefillIssuedDays: checkup.medicineRefillIssuedDays,
          nextFollowupDueDate: nextDue,
          additionalDetails: checkup.additionalDetails ?? null,
        })
        .returning();

      await tx
        .update(treatmentPlans)
        .set({ nextFollowupDueDate: nextDue, updatedAt: new Date() })
        .where(eq(treatmentPlans.id, activePlan.id));

      const resolvedTasks = await closeDropoutTasks(tx, {
        patientId: checkup.patientId,
        taskTypes: ['DAY_31_60_ASHA', 'DAY_61_90_CHO_ANM', 'DAY_90_PLUS_MO_DEFAULTER'],
        resolvedBy: auth.user.id,
        outreachNotes: `Re-engaged at follow-up visit (${checkup.sbp}/${checkup.dbp} mmHg).`,
      });

      return {
        visit,
        evaluation,
        nextFollowupDueDate: nextDue,
        resolvedTasksCount: resolvedTasks.length,
      };
    });

    return NextResponse.json(savedVisit, { status: 201 });
  } catch (err) {
    console.error('Followup save failed:', err);
    return NextResponse.json({ error: 'Failed to record follow-up visit' }, { status: 500 });
  }
}
