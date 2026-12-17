import {NextResponse} from 'next/server';
import {and,eq,inArray} from 'drizzle-orm';
import {db} from '@/db';
import {dropoutTasks,patients,referrals,treatmentPlans} from '@/db/schema';
import {assertPatientAccess,requireStaff} from '@/lib/auth/guard';
import {addDaysIso} from '@/lib/helpers';
import {createTreatmentPlanSchema} from '@/lib/schemas';

export async function POST(request: Request){
  const auth = await requireStaff(['MO']);
  if(!auth.ok) return auth.response;

  try {
    const body = await request.json();
    const parsed = createTreatmentPlanSchema.safeParse(body);
    if(!parsed.success){
      return NextResponse.json(
        {error: parsed.error.issues[0]?.message ?? 'Invalid treatment plan payload'},
        {status: 400},
      );
    }

    const data = parsed.data;
    const access = await assertPatientAccess(auth.user,data.patientId);
    if(!access.ok) return access.response;

    const nextDueDate = data.nextFollowupDueDate ?? addDaysIso(data.refillDays);

    const res = await db.transaction(async (tx) => {
      // close old active plan so unique idx doesnt fail
      await tx
        .update(treatmentPlans)
        .set({isActive: false,updatedAt: new Date()})
        .where(and(eq(treatmentPlans.patientId,data.patientId),eq(treatmentPlans.isActive,true)));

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
        .where(eq(patients.id,data.patientId))
        .returning();

      await tx
        .update(referrals)
        .set({status: 'COMPLETED',completedAt: new Date(),updatedAt: new Date()})
        .where(
          data.referralId
            ? eq(referrals.id,data.referralId)
            : and(eq(referrals.patientId,data.patientId),inArray(referrals.status,['PENDING','OVERDUE'])),
        );

      await tx
        .update(dropoutTasks)
        .set({
          status: 'RE_ENGAGED',
          resolvedBy: auth.user.id,
          resolvedAt: new Date(),
          outreachNotes: 'Treatment plan initiated by PHC Medical Officer.',
          updatedAt: new Date(),
        })
        .where(and(
          eq(dropoutTasks.patientId,data.patientId),
          eq(dropoutTasks.taskType,'PRE_DIAGNOSIS_OVERDUE'),
          eq(dropoutTasks.status,'OPEN'),
        ));

      return {treatmentPlan,patient: updatedPt};
    });

    return NextResponse.json(res,{status: 201});
  } catch(err){
    console.error('Create treatment plan error:',err);
    return NextResponse.json({error: 'Unable to save Digital Treatment Card'},{status: 500});
  }
}
