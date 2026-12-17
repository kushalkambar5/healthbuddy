import { NextResponse } from 'next/server';
import { and, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/db';
import { dropoutTasks, facilities, patients, referrals, treatmentPlans, villages } from '@/db/schema';
import { getCatchmentCondition, requireStaff } from '@/lib/auth/guard';
import { calculateAge } from '@/lib/helpers';
import { DROPOUT_STATUS_VALUES, DROPOUT_TASK_TYPE_VALUES } from '@/lib/schemas';
import { syncOverdueAndDropouts } from '@/lib/syncOverdue';

const dropoutStatusFilter = z.enum(DROPOUT_STATUS_VALUES);
const dropoutTaskTypeFilter = z.enum(DROPOUT_TASK_TYPE_VALUES);

export async function GET(request: Request) {
  const auth = await requireStaff(['ASHA', 'ANM', 'MPW', 'CHO', 'MO']);
  if (!auth.ok) return auth.response;

  await syncOverdueAndDropouts();

  const { searchParams } = new URL(request.url);
  const statusFilter = searchParams.get('status') ?? 'OPEN';
  const taskTypeFilter = searchParams.get('taskType');

  const filters = [getCatchmentCondition(auth.user)];

  if (statusFilter !== 'ALL') {
    const parsedStatus = dropoutStatusFilter.safeParse(statusFilter);
    if (!parsedStatus.success) {
      return NextResponse.json({ error: `Invalid status filter: ${statusFilter}` }, { status: 400 });
    }
    filters.push(eq(dropoutTasks.status, parsedStatus.data));
  }

  if (taskTypeFilter) {
    const parsedType = dropoutTaskTypeFilter.safeParse(taskTypeFilter);
    if (!parsedType.success) {
      return NextResponse.json({ error: `Invalid taskType filter: ${taskTypeFilter}` }, { status: 400 });
    }
    filters.push(eq(dropoutTasks.taskType, parsedType.data));
  }

  const rows = await db
    .select({
      id: dropoutTasks.id,
      patientId: patients.id,
      fullName: patients.fullName,
      dob: patients.dob,
      sex: patients.sex,
      phoneNo: patients.phoneNo,
      villageName: villages.name,
      aamFacilityName: facilities.name,
      referralId: dropoutTasks.referralId,
      treatmentPlanId: dropoutTasks.treatmentPlanId,
      taskType: dropoutTasks.taskType,
      assignedRole: dropoutTasks.assignedRole,
      daysOverdue: dropoutTasks.daysOverdue,
      reasonCode: dropoutTasks.reasonCode,
      outreachNotes: dropoutTasks.outreachNotes,
      status: dropoutTasks.status,
      resolvedAt: dropoutTasks.resolvedAt,
      createdAt: dropoutTasks.createdAt,
      referralCode: referrals.referralCode,
      referralReason: referrals.reason,
      nextFollowupDueDate: treatmentPlans.nextFollowupDueDate,
    })
    .from(dropoutTasks)
    .innerJoin(patients, eq(dropoutTasks.patientId, patients.id))
    .innerJoin(villages, eq(patients.villageId, villages.id))
    .innerJoin(facilities, eq(patients.aamFacilityId, facilities.id))
    .leftJoin(referrals, eq(dropoutTasks.referralId, referrals.id))
    .leftJoin(treatmentPlans, eq(dropoutTasks.treatmentPlanId, treatmentPlans.id))
    .where(and(...filters))
    .orderBy(desc(dropoutTasks.daysOverdue), desc(dropoutTasks.createdAt));

  const tasks = rows.map((row) => ({
    ...row,
    age: calculateAge(row.dob),
  }));

  return NextResponse.json({ tasks });
}
