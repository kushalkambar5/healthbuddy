import { NextResponse } from 'next/server';
import { and, desc, eq } from 'drizzle-orm';
import { db } from '@/db';
import { dropoutTasks, facilities, patients, referrals, treatmentPlans, villages } from '@/db/schema';
import { getCatchmentCondition, requireStaff } from '@/lib/auth/guard';
import { calculateAge } from '@/lib/helpers';
import { syncOverdueAndDropouts } from '@/lib/syncOverdue';

export async function GET(request: Request) {
  const auth = await requireStaff(['ASHA', 'ANM', 'MPW', 'CHO', 'MO']);
  if (!auth.ok) return auth.response;

  await syncOverdueAndDropouts();

  const { searchParams } = new URL(request.url);
  const statusFilter = searchParams.get('status') ?? 'OPEN';
  const taskTypeFilter = searchParams.get('taskType');

  const conds = [getCatchmentCondition(auth.user)];

  if (statusFilter !== 'ALL') {
    conds.push(eq(dropoutTasks.status, statusFilter as (typeof dropoutTasks.$inferSelect)['status']));
  }
  if (taskTypeFilter) {
    conds.push(eq(dropoutTasks.taskType, taskTypeFilter as (typeof dropoutTasks.$inferSelect)['taskType']));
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
    .where(and(...conds))
    .orderBy(desc(dropoutTasks.daysOverdue), desc(dropoutTasks.createdAt));

  const tasks = rows.map((r) => ({
    ...r,
    age: calculateAge(r.dob),
  }));

  return NextResponse.json({ tasks });
}
