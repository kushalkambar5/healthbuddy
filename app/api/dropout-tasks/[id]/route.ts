import { NextResponse } from 'next/server';
import { and, eq } from 'drizzle-orm';
import { db } from '@/db';
import { dropoutTasks, patients, treatmentPlans } from '@/db/schema';
import { assertPatientAccess, requireStaff } from '@/lib/auth/guard';
import { updateDropoutTaskSchema, uuidSchema } from '@/lib/schemas';

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireStaff(['ASHA', 'ANM', 'MPW', 'CHO', 'MO']);
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: 'Invalid task ID' }, { status: 400 });
  }

  const [task] = await db.select().from(dropoutTasks).where(eq(dropoutTasks.id, id)).limit(1);
  if (!task) {
    return NextResponse.json({ error: 'Dropout task not found' }, { status: 404 });
  }

  const access = await assertPatientAccess(auth.user, task.patientId);
  if (!access.ok) return access.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Request body must be valid JSON' }, { status: 400 });
  }

  const parsed = updateDropoutTaskSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid outreach update' },
      { status: 400 },
    );
  }

  const patch = parsed.data;
  const isResolved = patch.status === 'RE_ENGAGED' || patch.status === 'CLOSED';
  const now = new Date();

  try {
    const updatedTask = await db.transaction(async (tx) => {
      const [saved] = await tx
        .update(dropoutTasks)
        .set({
          reasonCode: patch.reasonCode,
          outreachNotes: patch.outreachNotes ?? null,
          status: patch.status,
          resolvedBy: isResolved ? auth.user.id : null,
          resolvedAt: isResolved ? now : null,
          updatedAt: now,
        })
        .where(eq(dropoutTasks.id, task.id))
        .returning();

      if (patch.updatePatientStatus) {
        await tx
          .update(patients)
          .set({ careStatus: patch.updatePatientStatus, updatedAt: now })
          .where(eq(patients.id, task.patientId));

        await tx
          .update(treatmentPlans)
          .set({ isActive: false, updatedAt: now })
          .where(and(eq(treatmentPlans.patientId, task.patientId), eq(treatmentPlans.isActive, true)));
      }

      return saved;
    });

    return NextResponse.json({
      task: updatedTask,
      triggersMoReview: patch.reasonCode === 'SIDE_EFFECTS',
      triggersStockoutAlert: patch.reasonCode === 'MEDICINE_STOCKOUT',
    });
  } catch (err) {
    console.error('Dropout task update failed:', err);
    return NextResponse.json({ error: 'Failed to update outreach task' }, { status: 500 });
  }
}
