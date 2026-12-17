import {and,eq,inArray,lt,sql} from 'drizzle-orm';
import {db} from '@/db';
import {dropoutTasks,patients,referrals,staffUsers,treatmentPlans} from '@/db/schema';

function toUtcMidnight(d: Date): Date{
  return new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),d.getUTCDate()));
}

function diffDaysUtc(later: Date,earlier: Date): number{
  const ms = toUtcMidnight(later).getTime() - toUtcMidnight(earlier).getTime();
  return Math.max(0,Math.floor(ms / (24 * 3600 * 1000)));
}

export interface SyncOverdueSummary {
  referenceDate: string;
  referralsMarkedOverdue: number;
  preDxTasksCreated: number;
  day31TasksActive: number;
  day61TasksActive: number;
  day90TasksActive: number;
}

export async function syncOverdueAndDropouts(options?: {referenceDate?: Date}): Promise<SyncOverdueSummary>{
  const refNow = options?.referenceDate ?? new Date();
  const refMidnight = toUtcMidnight(refNow);
  const refDateStr = refMidnight.toISOString().slice(0,10);

  let referralsMarkedOverdue = 0;
  let preDxTasksCreated = 0;
  let day31TasksActive = 0;
  let day61TasksActive = 0;
  let day90TasksActive = 0;

  // mark expired pending referrals as overdue first
  const expiredRefs = await db
    .select({
      referralId: referrals.id,
      patientId: referrals.patientId,
      slaDueAt: referrals.slaDueAt,
      assignedAshaId: patients.assignedAshaId,
    })
    .from(referrals)
    .innerJoin(patients,eq(referrals.patientId,patients.id))
    .where(and(eq(referrals.status,'PENDING'),lt(referrals.slaDueAt,refNow)));

  if(expiredRefs.length > 0){
    await db
      .update(referrals)
      .set({status: 'OVERDUE',updatedAt: new Date()})
      .where(inArray(referrals.id,expiredRefs.map((r) => r.referralId)));
    referralsMarkedOverdue = expiredRefs.length;
  }

  const allOverdueRefs = await db
    .select({
      referralId: referrals.id,
      patientId: referrals.patientId,
      slaDueAt: referrals.slaDueAt,
      assignedAshaId: patients.assignedAshaId,
    })
    .from(referrals)
    .innerJoin(patients,eq(referrals.patientId,patients.id))
    .where(eq(referrals.status,'OVERDUE'));

  for(const r of allOverdueRefs){
    const daysOver = Math.max(1,diffDaysUtc(refNow,r.slaDueAt));
    const existing = await db
      .select({id: dropoutTasks.id})
      .from(dropoutTasks)
      .where(and(
        eq(dropoutTasks.patientId,r.patientId),
        eq(dropoutTasks.referralId,r.referralId),
        eq(dropoutTasks.taskType,'PRE_DIAGNOSIS_OVERDUE'),
        eq(dropoutTasks.status,'OPEN'),
      ))
      .limit(1);

    if(existing.length === 0){
      await db.insert(dropoutTasks).values({
        patientId: r.patientId,
        referralId: r.referralId,
        taskType: 'PRE_DIAGNOSIS_OVERDUE',
        assignedRole: 'ASHA',
        assignedTo: r.assignedAshaId,
        daysOverdue: daysOver,
        status: 'OPEN',
      });
      preDxTasksCreated++;
    } else {
      await db
        .update(dropoutTasks)
        .set({daysOverdue: daysOver,updatedAt: new Date()})
        .where(eq(dropoutTasks.id,existing[0].id));
    }
  }

  // escalate active treatment plans whose followup date passed
  const overduePlans = await db
    .select({
      planId: treatmentPlans.id,
      patientId: patients.id,
      nextFollowupDueDate: treatmentPlans.nextFollowupDueDate,
      assignedAshaId: patients.assignedAshaId,
      aamFacilityId: patients.aamFacilityId,
      phcFacilityId: patients.phcFacilityId,
    })
    .from(treatmentPlans)
    .innerJoin(patients,eq(treatmentPlans.patientId,patients.id))
    .where(and(
      eq(treatmentPlans.isActive,true),
      eq(patients.careStatus,'ACTIVE_CARE'),
      sql`${treatmentPlans.nextFollowupDueDate} < ${refDateStr}::date`,
    ));

  const allStaff = await db
    .select({id: staffUsers.id,role: staffUsers.role,facilityId: staffUsers.facilityId})
    .from(staffUsers)
    .where(eq(staffUsers.isActive,true));

  const findFacilityStaff = (facilityId: string,roles: ('CHO' | 'ANM' | 'MPW' | 'MO')[]) => {
    for(const role of roles){
      const m = allStaff.find((s) => s.facilityId === facilityId && s.role === role);
      if(m) return m;
    }
    return null;
  };

  for(const plan of overduePlans){
    const dueDt = new Date(`${plan.nextFollowupDueDate}T00:00:00Z`);
    const daysOverdue = diffDaysUtc(refMidnight,dueDt);
    if(daysOverdue <= 0) continue;

    let targetType: 'DAY_31_60_ASHA' | 'DAY_61_90_CHO_ANM' | 'DAY_90_PLUS_MO_DEFAULTER';
    let targetRole: 'ASHA' | 'CHO' | 'ANM' | 'MO';
    let assignedTo: string | null = null;
    let closeLower: ('DAY_31_60_ASHA' | 'DAY_61_90_CHO_ANM')[] = [];

    if(daysOverdue <= 30){
      targetType = 'DAY_31_60_ASHA';
      targetRole = 'ASHA';
      assignedTo = plan.assignedAshaId;
      day31TasksActive++;
    } else if(daysOverdue <= 60){
      targetType = 'DAY_61_90_CHO_ANM';
      const aamStaff = findFacilityStaff(plan.aamFacilityId,['CHO','ANM','MPW']);
      targetRole = (aamStaff?.role as 'CHO' | 'ANM' | undefined) ?? 'CHO';
      assignedTo = aamStaff?.id ?? null;
      closeLower = ['DAY_31_60_ASHA'];
      day61TasksActive++;
    } else {
      targetType = 'DAY_90_PLUS_MO_DEFAULTER';
      const moStaff = findFacilityStaff(plan.phcFacilityId,['MO']);
      targetRole = 'MO';
      assignedTo = moStaff?.id ?? null;
      closeLower = ['DAY_31_60_ASHA','DAY_61_90_CHO_ANM'];
      day90TasksActive++;
    }

    if(closeLower.length > 0){
      await db
        .update(dropoutTasks)
        .set({
          status: 'CLOSED',
          outreachNotes: `Auto-escalated to ${targetType} at ${daysOverdue} days overdue.`,
          resolvedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(and(
          eq(dropoutTasks.patientId,plan.patientId),
          inArray(dropoutTasks.taskType,closeLower),
          eq(dropoutTasks.status,'OPEN'),
        ));
    }

    const existingTask = await db
      .select({id: dropoutTasks.id})
      .from(dropoutTasks)
      .where(and(
        eq(dropoutTasks.patientId,plan.patientId),
        eq(dropoutTasks.taskType,targetType),
        eq(dropoutTasks.status,'OPEN'),
      ))
      .limit(1);

    if(existingTask.length === 0){
      await db.insert(dropoutTasks).values({
        patientId: plan.patientId,
        treatmentPlanId: plan.planId,
        taskType: targetType,
        assignedRole: targetRole,
        assignedTo,
        daysOverdue,
        status: 'OPEN',
      });
    } else {
      await db
        .update(dropoutTasks)
        .set({daysOverdue,assignedTo,updatedAt: new Date()})
        .where(eq(dropoutTasks.id,existingTask[0].id));
    }
  }

  return {
    referenceDate: refDateStr,
    referralsMarkedOverdue,
    preDxTasksCreated,
    day31TasksActive,
    day61TasksActive,
    day90TasksActive,
  };
}
