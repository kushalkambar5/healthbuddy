import { NextResponse } from 'next/server';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { db } from '@/db';
import {
  dropoutTasks,
  facilities,
  labConfirmations,
  patients,
  routineFollowupVisits,
  treatmentPlans,
  villages,
} from '@/db/schema';
import { getCatchmentCondition, requireStaff } from '@/lib/auth/guard';
import { evaluateAnnualSurveillance } from '@/lib/clinical/rules';
import { addDaysIso, calculateAge, firstBy, groupBy } from '@/lib/helpers';
import { syncOverdueAndDropouts } from '@/lib/syncOverdue';

export async function GET() {
  const auth = await requireStaff(['ASHA', 'ANM', 'MPW', 'CHO', 'MO']);
  if (!auth.ok) return auth.response;

  await syncOverdueAndDropouts();

  const catchmentPatients = await db
    .select({
      id: patients.id,
      fullName: patients.fullName,
      dob: patients.dob,
      sex: patients.sex,
      phoneNo: patients.phoneNo,
      preferredLanguage: patients.preferredLanguage,
      careStatus: patients.careStatus,
      hasHypertension: patients.hasHypertension,
      hasDiabetes: patients.hasDiabetes,
      villageName: villages.name,
      aamFacilityName: facilities.name,
    })
    .from(patients)
    .innerJoin(villages, eq(patients.villageId, villages.id))
    .innerJoin(facilities, eq(patients.aamFacilityId, facilities.id))
    .where(getCatchmentCondition(auth.user));

  const patientIds = catchmentPatients.map((p) => p.id);
  const patientMap = new Map(catchmentPatients.map((p) => [p.id, p]));

  if (patientIds.length === 0) {
    return NextResponse.json({
      upcoming_due: [],
      on_track: [],
      overdue_31_60: [],
      overdue_61_90: [],
      defaulter_90_plus: [],
      mo_escalations: [],
      annual_surveillance_due: [],
    });
  }

  const [activePlans, openTasks, allVisits, allLabs] = await Promise.all([
    db.select().from(treatmentPlans).where(and(inArray(treatmentPlans.patientId, patientIds), eq(treatmentPlans.isActive, true))),
    db.select().from(dropoutTasks).where(and(inArray(dropoutTasks.patientId, patientIds), eq(dropoutTasks.status, 'OPEN'))),
    db.select().from(routineFollowupVisits).where(inArray(routineFollowupVisits.patientId, patientIds)).orderBy(desc(routineFollowupVisits.visitedAt)),
    db.select().from(labConfirmations).where(inArray(labConfirmations.patientId, patientIds)).orderBy(desc(labConfirmations.testedAt)),
  ]);

  const todayStr = addDaysIso(0);
  const plus5Str = addDaysIso(5);
  const latestVisitByPatient = firstBy(allVisits, (v) => v.patientId);
  const activePlanByPatient = new Map(activePlans.map((pl) => [pl.patientId, pl]));

  const dueSoon = [];
  const onTrack = [];

  for (const plan of activePlans) {
    const pt = patientMap.get(plan.patientId);
    if (!pt || pt.careStatus !== 'ACTIVE_CARE') continue;

    const entry = {
      patientId: pt.id,
      fullName: pt.fullName,
      age: calculateAge(pt.dob),
      sex: pt.sex,
      phoneNo: pt.phoneNo,
      preferredLanguage: pt.preferredLanguage,
      villageName: pt.villageName,
      aamFacilityName: pt.aamFacilityName,
      hasHypertension: pt.hasHypertension,
      hasDiabetes: pt.hasDiabetes,
      treatmentPlanId: plan.id,
      bpTargetSbp: plan.bpTargetSbp,
      bpTargetDbp: plan.bpTargetDbp,
      medications: plan.medications,
      refillDays: plan.refillDays,
      nextFollowupDueDate: plan.nextFollowupDueDate,
      latestVisit: latestVisitByPatient.get(plan.patientId) ?? null,
    };

    if (plan.nextFollowupDueDate >= todayStr && plan.nextFollowupDueDate <= plus5Str) {
      dueSoon.push(entry);
    } else if (plan.nextFollowupDueDate > plus5Str) {
      onTrack.push(entry);
    }
  }

  const formatTask = (task: typeof dropoutTasks.$inferSelect) => {
    const pt = patientMap.get(task.patientId);
    const plan = activePlanByPatient.get(task.patientId);
    return {
      taskId: task.id,
      patientId: task.patientId,
      fullName: pt?.fullName ?? 'Unknown',
      age: pt ? calculateAge(pt.dob) : 0,
      phoneNo: pt?.phoneNo ?? '',
      villageName: pt?.villageName ?? '',
      aamFacilityName: pt?.aamFacilityName ?? '',
      taskType: task.taskType,
      assignedRole: task.assignedRole,
      daysOverdue: task.daysOverdue,
      status: task.status,
      nextFollowupDueDate: plan?.nextFollowupDueDate ?? null,
      medications: plan?.medications ?? [],
      bpTargetSbp: plan?.bpTargetSbp ?? 140,
      bpTargetDbp: plan?.bpTargetDbp ?? 90,
      createdAt: task.createdAt,
    };
  };

  const escalations = [];
  for (const pt of catchmentPatients) {
    const latestVisit = latestVisitByPatient.get(pt.id);
    if (!latestVisit?.escalatedToMo) continue;
    const plan = activePlanByPatient.get(pt.id);
    // Skip if the MO already updated the regimen after this visit
    if (plan && plan.startedAt > latestVisit.visitedAt) continue;

    escalations.push({
      visitId: latestVisit.id,
      patientId: pt.id,
      fullName: pt.fullName,
      age: calculateAge(pt.dob),
      phoneNo: pt.phoneNo,
      villageName: pt.villageName,
      sbp: latestVisit.sbp,
      dbp: latestVisit.dbp,
      glucoseType: latestVisit.glucoseType,
      glucoseValueMgDl: latestVisit.glucoseValueMgDl,
      bpControlStatus: latestVisit.bpControlStatus,
      glucoseControlStatus: latestVisit.glucoseControlStatus,
      sideEffectsReported: latestVisit.sideEffectsReported,
      hasRedFlagSymptoms: latestVisit.hasRedFlagSymptoms,
      medicationAdherence: latestVisit.medicationAdherence,
      additionalDetails: latestVisit.additionalDetails,
      visitedAt: latestVisit.visitedAt,
    });
  }

  const labsByPatient = groupBy(allLabs, (l) => l.patientId);
  const annualDue = [];
  for (const pt of catchmentPatients) {
    if (pt.careStatus !== 'ACTIVE_CARE') continue;
    const surv = evaluateAnnualSurveillance(labsByPatient.get(pt.id) ?? []);
    if (surv.anyDue) {
      annualDue.push({
        patientId: pt.id,
        fullName: pt.fullName,
        age: calculateAge(pt.dob),
        sex: pt.sex,
        phoneNo: pt.phoneNo,
        villageName: pt.villageName,
        hasHypertension: pt.hasHypertension,
        hasDiabetes: pt.hasDiabetes,
        ...surv,
      });
    }
  }

  return NextResponse.json({
    upcoming_due: dueSoon,
    on_track: onTrack,
    overdue_31_60: openTasks.filter((t) => t.taskType === 'DAY_31_60_ASHA').map(formatTask),
    overdue_61_90: openTasks.filter((t) => t.taskType === 'DAY_61_90_CHO_ANM').map(formatTask),
    defaulter_90_plus: openTasks.filter((t) => t.taskType === 'DAY_90_PLUS_MO_DEFAULTER').map(formatTask),
    mo_escalations: escalations,
    annual_surveillance_due: annualDue,
  });
}
