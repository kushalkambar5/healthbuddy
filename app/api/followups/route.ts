import {NextResponse} from 'next/server';
import {and,eq,inArray} from 'drizzle-orm';
import {db} from '@/db';
import {dropoutTasks,routineFollowupVisits,treatmentPlans} from '@/db/schema';
import {assertPatientAccess,requireStaff} from '@/lib/auth/guard';
import {evaluateFollowupVisit} from '@/lib/clinical/rules';
import {addDaysIso} from '@/lib/helpers';
import {createFollowupSchema} from '@/lib/schemas';

export async function POST(request: Request){
  const auth = await requireStaff(['ANM','MPW','CHO','MO']);
  if(!auth.ok) return auth.response;

  try {
    const body = await request.json();
    const parsed = createFollowupSchema.safeParse(body);
    if(!parsed.success){
      return NextResponse.json(
        {error: parsed.error.issues[0]?.message ?? 'Invalid follow-up payload'},
        {status: 400},
      );
    }

    const data = parsed.data;
    const access = await assertPatientAccess(auth.user,data.patientId);
    if(!access.ok) return access.response;

    const [activePlan] = await db
      .select()
      .from(treatmentPlans)
      .where(and(eq(treatmentPlans.patientId,data.patientId),eq(treatmentPlans.isActive,true)))
      .limit(1);

    if(!activePlan){
      return NextResponse.json(
        {error: 'Patient has no active Digital Treatment Card. MO must initiate treatment first.'},
        {status: 400},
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

    const cycleDays = data.medicineRefillIssuedDays > 0 ? data.medicineRefillIssuedDays : activePlan.refillDays || 30;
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
        .set({nextFollowupDueDate: nextDue,updatedAt: new Date()})
        .where(eq(treatmentPlans.id,activePlan.id));

      const resolvedTasks = await tx
        .update(dropoutTasks)
        .set({
          status: 'RE_ENGAGED',
          resolvedBy: auth.user.id,
          resolvedAt: new Date(),
          outreachNotes: `Re-engaged at follow-up visit (${data.sbp}/${data.dbp} mmHg).`,
          updatedAt: new Date(),
        })
        .where(and(
          eq(dropoutTasks.patientId,data.patientId),
          inArray(dropoutTasks.taskType,['DAY_31_60_ASHA','DAY_61_90_CHO_ANM','DAY_90_PLUS_MO_DEFAULTER']),
          eq(dropoutTasks.status,'OPEN'),
        ))
        .returning({id: dropoutTasks.id});

      return {
        visit,
        evaluation,
        nextFollowupDueDate: nextDue,
        resolvedTasksCount: resolvedTasks.length,
      };
    });

    return NextResponse.json(res,{status: 201});
  } catch(err){
    console.error('Create followup error:',err);
    return NextResponse.json({error: 'Unable to record 30-day follow-up visit'},{status: 500});
  }
}
