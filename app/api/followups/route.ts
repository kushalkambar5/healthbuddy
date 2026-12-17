import { NextResponse } from 'next/server';
import { and, eq } from 'drizzle-orm';
import { db } from '@/db';
import { routineFollowupVisits, treatmentPlans } from '@/db/schema';
import { parseJsonBody, resolveOpenDropoutTasks } from '@/lib/api';
import { assertPatientAccess, requireStaff } from '@/lib/auth/guard';
import { evaluateFollowupVisit } from '@/lib/clinical/rules';
import { addDaysIso } from '@/lib/helpers';
import { createFollowupSchema } from '@/lib/schemas';

export async function POST(request: Request) {
  const auth = await requireStaff(['ANM', 'MPW', 'CHO', 'MO']);
  if (!auth.ok) return auth.response;

  try {
    const parsed = await parseJsonBody(request, createFollowupSchema, 'Invalid follow-up values');
    if (!parsed.ok) return parsed.response;

    const data = parsed.data;
    const access = await assertPatientAccess(auth.user, data.patientId);
    if (!access.ok) return access.response;

    const [activePlan] = await db
      .select()
      .from(treatmentPlans)
      .where(and(eq(treatmentPlans.patientId, data.patientId), eq(treatmentPlans.isActive, true)))
      .limit(1);

    if (!activePlan) {
      return NextResponse.json(
        { error: 'No active treatment plan found. A Medical Officer must start treatment first.' },
        { status: 400 },
      );
    }

    const evaluation = evaluateFollowupVisit({
      sbp: data.sbp,
      dbp: data.dbp,
      targetSbp: activePlan.bpTargetSbp,
      targetDbp: activePlan.bpTargetDbp,
      glucoseType: data.glucoseType ?? null,
      glucoseValueMgDl: data.glucoseValueMgDl ?? null,
      sideEffectsReported: data.sideEffectsReported,
      hasRedFlagSymptoms: data.hasRedFlagSymptoms,
    });

    const cycleDays = data.medicineRefillIssuedDays > 0 ? data.medicineRefillIssuedDays : activePlan.refillDays;
    const nextDue = addDaysIso(cycleDays);

    const res = await db.transaction(async (tx) => {
      const [visit] = await tx
        .insert(routineFollowupVisits)
        .values({
          patientId: data.patientId,
          treatmentPlanId: activePlan.id,
          recordedBy: auth.user.id,
          facilityId: auth.user.facilityId,
          sbp: data.sbp,
          dbp: data.dbp,
          pulseBpm: data.pulseBpm ?? null,
          glucoseType: data.glucoseType ?? null,
          glucoseValueMgDl: data.glucoseValueMgDl ?? null,
          medicationAdherence: data.medicationAdherence,
          sideEffectsReported: data.sideEffectsReported,
          hasRedFlagSymptoms: data.hasRedFlagSymptoms,
          bpControlStatus: evaluation.bpControlStatus,
          glucoseControlStatus: evaluation.glucoseControlStatus,
          escalatedToMo: evaluation.escalatedToMo,
          medicineRefillIssuedDays: data.medicineRefillIssuedDays,
          nextFollowupDueDate: nextDue,
          additionalDetails: data.additionalDetails ?? null,
        })
        .returning();

      await tx
        .update(treatmentPlans)
        .set({ nextFollowupDueDate: nextDue, updatedAt: new Date() })
        .where(eq(treatmentPlans.id, activePlan.id));

      const resolvedTasks = await resolveOpenDropoutTasks(tx, {
        patientId: data.patientId,
        taskTypes: ['DAY_31_60_ASHA', 'DAY_61_90_CHO_ANM', 'DAY_90_PLUS_MO_DEFAULTER'],
        resolvedBy: auth.user.id,
        outreachNotes: `Re-engaged at follow-up visit (${data.sbp}/${data.dbp} mmHg).`,
      });

      return {
        visit,
        evaluation,
        nextFollowupDueDate: nextDue,
        resolvedTasksCount: resolvedTasks.length,
      };
    });

    return NextResponse.json(res, { status: 201 });
  } catch (err) {
    console.error('Create followup error:', err);
    return NextResponse.json({ error: 'Could not save follow-up visit' }, { status: 500 });
  }
}
