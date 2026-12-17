import {NextResponse} from 'next/server';
import {and,eq} from 'drizzle-orm';
import {db} from '@/db';
import {dropoutTasks,patients,treatmentPlans} from '@/db/schema';
import {assertPatientAccess,requireStaff} from '@/lib/auth/guard';
import {updateDropoutTaskSchema} from '@/lib/schemas';

export async function PATCH(
  request: Request,
  context: {params: Promise<{id: string}>},
){
  const auth = await requireStaff(['ASHA','ANM','MPW','CHO','MO']);
  if(!auth.ok) return auth.response;

  const {id} = await context.params;

  const [task] = await db.select().from(dropoutTasks).where(eq(dropoutTasks.id,id)).limit(1);
  if(!task){
    return NextResponse.json({error: 'Dropout task not found'},{status: 404});
  }

  const access = await assertPatientAccess(auth.user,task.patientId);
  if(!access.ok) return access.response;

  try {
    const body = await request.json();
    const parsed = updateDropoutTaskSchema.safeParse(body);
    if(!parsed.success){
      return NextResponse.json(
        {error: parsed.error.issues[0]?.message ?? 'Invalid dropout update payload'},
        {status: 400},
      );
    }

    const data = parsed.data;
    const isResolved = data.status === 'RE_ENGAGED' || data.status === 'CLOSED';

    const res = await db.transaction(async (tx) => {
      const [updatedTask] = await tx
        .update(dropoutTasks)
        .set({
          reasonCode: data.reasonCode,
          outreachNotes: data.outreachNotes ?? null,
          status: data.status,
          resolvedBy: isResolved ? auth.user.id : null,
          resolvedAt: isResolved ? new Date() : null,
          updatedAt: new Date(),
        })
        .where(eq(dropoutTasks.id,task.id))
        .returning();

      if(data.updatePatientStatus){
        await tx
          .update(patients)
          .set({careStatus: data.updatePatientStatus,updatedAt: new Date()})
          .where(eq(patients.id,task.patientId));

        await tx
          .update(treatmentPlans)
          .set({isActive: false,updatedAt: new Date()})
          .where(and(eq(treatmentPlans.patientId,task.patientId),eq(treatmentPlans.isActive,true)));
      }

      return updatedTask;
    });

    return NextResponse.json({
      task: res,
      triggersMoReview: data.reasonCode === 'SIDE_EFFECTS',
      triggersStockoutAlert: data.reasonCode === 'MEDICINE_STOCKOUT',
    });
  } catch(err){
    console.error('Update dropout task error:',err);
    return NextResponse.json({error: 'Unable to update dropout task'},{status: 500});
  }
}
