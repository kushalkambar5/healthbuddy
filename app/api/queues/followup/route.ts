import {NextResponse} from 'next/server';
import {and,desc,eq,inArray} from 'drizzle-orm';
import {db} from '@/db';
import {
  dropoutTasks,
  facilities,
  labConfirmations,
  patients,
  routineFollowupVisits,
  treatmentPlans,
  villages,
} from '@/db/schema';
import {getCatchmentCondition,requireStaff} from '@/lib/auth/guard';
import {evaluateAnnualSurveillance} from '@/lib/clinical/rules';
import {buildLocalizedReminder,calculateAge} from '@/lib/helpers';
import {syncOverdueAndDropouts} from '@/lib/syncOverdue';

export async function GET(){
  const auth = await requireStaff(['ASHA','ANM','MPW','CHO','MO']);
  if(!auth.ok) return auth.response;

  await syncOverdueAndDropouts();

  const catchmentPts = await db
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
    .innerJoin(villages,eq(patients.villageId,villages.id))
    .innerJoin(facilities,eq(patients.aamFacilityId,facilities.id))
    .where(getCatchmentCondition(auth.user));

  const pIds = catchmentPts.map((p) => p.id);
  const ptMap = new Map(catchmentPts.map((p) => [p.id,p]));

  if(pIds.length === 0){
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

  const [activePlans,openTasks,allVisits,allLabs] = await Promise.all([
    db.select().from(treatmentPlans).where(and(inArray(treatmentPlans.patientId,pIds),eq(treatmentPlans.isActive,true))),
    db.select().from(dropoutTasks).where(and(inArray(dropoutTasks.patientId,pIds),eq(dropoutTasks.status,'OPEN'))),
    db.select().from(routineFollowupVisits).where(inArray(routineFollowupVisits.patientId,pIds)).orderBy(desc(routineFollowupVisits.visitedAt)),
    db.select().from(labConfirmations).where(inArray(labConfirmations.patientId,pIds)).orderBy(desc(labConfirmations.testedAt)),
  ]);

  const todayStr = new Date().toISOString().slice(0,10);
  const plus5 = new Date();
  plus5.setUTCDate(plus5.getUTCDate() + 5);
  const plus5Str = plus5.toISOString().slice(0,10);

  const latestVisitByPt = new Map<string,typeof routineFollowupVisits.$inferSelect>();
  for(const v of allVisits){
    if(!latestVisitByPt.has(v.patientId)) latestVisitByPt.set(v.patientId,v);
  }

  const activePlanByPt = new Map(activePlans.map((pl) => [pl.patientId,pl]));

  const upcoming_due = [];
  const on_track = [];

  for(const plan of activePlans){
    const p = ptMap.get(plan.patientId);
    if(!p || p.careStatus !== 'ACTIVE_CARE') continue;
    const latestVisit = latestVisitByPt.get(plan.patientId) ?? null;

    const item = {
      patientId: p.id,
      fullName: p.fullName,
      age: calculateAge(p.dob),
      sex: p.sex,
      phoneNo: p.phoneNo,
      preferredLanguage: p.preferredLanguage,
      villageName: p.villageName,
      aamFacilityName: p.aamFacilityName,
      hasHypertension: p.hasHypertension,
      hasDiabetes: p.hasDiabetes,
      treatmentPlanId: plan.id,
      bpTargetSbp: plan.bpTargetSbp,
      bpTargetDbp: plan.bpTargetDbp,
      medications: plan.medications,
      refillDays: plan.refillDays,
      nextFollowupDueDate: plan.nextFollowupDueDate,
      latestVisit,
      localizedReminder: buildLocalizedReminder({
        patientName: p.fullName,
        dueDate: plan.nextFollowupDueDate,
        facilityName: p.aamFacilityName,
        language: p.preferredLanguage,
      }),
    };

    if(plan.nextFollowupDueDate >= todayStr && plan.nextFollowupDueDate <= plus5Str){
      upcoming_due.push(item);
    } else if(plan.nextFollowupDueDate > plus5Str){
      on_track.push(item);
    }
  }

  const fmtTask = (t: typeof dropoutTasks.$inferSelect) => {
    const p = ptMap.get(t.patientId);
    const plan = activePlanByPt.get(t.patientId);
    return {
      taskId: t.id,
      patientId: t.patientId,
      fullName: p?.fullName ?? 'Unknown',
      age: p ? calculateAge(p.dob) : 0,
      phoneNo: p?.phoneNo ?? '',
      villageName: p?.villageName ?? '',
      aamFacilityName: p?.aamFacilityName ?? '',
      taskType: t.taskType,
      assignedRole: t.assignedRole,
      daysOverdue: t.daysOverdue,
      status: t.status,
      nextFollowupDueDate: plan?.nextFollowupDueDate ?? null,
      medications: plan?.medications ?? [],
      bpTargetSbp: plan?.bpTargetSbp ?? 140,
      bpTargetDbp: plan?.bpTargetDbp ?? 90,
      createdAt: t.createdAt,
    };
  };

  const overdue_31_60 = openTasks.filter((t) => t.taskType === 'DAY_31_60_ASHA').map(fmtTask);
  const overdue_61_90 = openTasks.filter((t) => t.taskType === 'DAY_61_90_CHO_ANM').map(fmtTask);
  const defaulter_90_plus = openTasks.filter((t) => t.taskType === 'DAY_90_PLUS_MO_DEFAULTER').map(fmtTask);

  const mo_escalations = [];
  for(const p of catchmentPts){
    const latestVisit = latestVisitByPt.get(p.id);
    if(!latestVisit || !latestVisit.escalatedToMo) continue;
    const plan = activePlanByPt.get(p.id);
    // skip if MO already stepped up the regimen after this visit
    if(plan && plan.startedAt > latestVisit.visitedAt) continue;

    mo_escalations.push({
      visitId: latestVisit.id,
      patientId: p.id,
      fullName: p.fullName,
      age: calculateAge(p.dob),
      phoneNo: p.phoneNo,
      villageName: p.villageName,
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

  const labsByPt = new Map<string,(typeof labConfirmations.$inferSelect)[]>();
  for(const l of allLabs){
    const arr = labsByPt.get(l.patientId) ?? [];
    arr.push(l);
    labsByPt.set(l.patientId,arr);
  }

  const annual_surveillance_due = [];
  for(const p of catchmentPts){
    if(p.careStatus !== 'ACTIVE_CARE') continue;
    const surv = evaluateAnnualSurveillance(labsByPt.get(p.id) ?? []);
    if(surv.anyDue){
      annual_surveillance_due.push({
        patientId: p.id,
        fullName: p.fullName,
        age: calculateAge(p.dob),
        sex: p.sex,
        phoneNo: p.phoneNo,
        villageName: p.villageName,
        hasHypertension: p.hasHypertension,
        hasDiabetes: p.hasDiabetes,
        ...surv,
      });
    }
  }

  return NextResponse.json({
    upcoming_due,
    on_track,
    overdue_31_60,
    overdue_61_90,
    defaulter_90_plus,
    mo_escalations,
    annual_surveillance_due,
  });
}
