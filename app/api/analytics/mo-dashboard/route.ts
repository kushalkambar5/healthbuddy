import {NextResponse} from 'next/server';
import {desc,eq,inArray} from 'drizzle-orm';
import {db} from '@/db';
import {dropoutTasks,facilities,labConfirmations,patients,routineFollowupVisits,villages} from '@/db/schema';
import {getCatchmentCondition,requireStaff} from '@/lib/auth/guard';
import {DROPOUT_REASONS,evaluateAnnualSurveillance} from '@/lib/clinical/rules';
import {syncOverdueAndDropouts} from '@/lib/syncOverdue';

export async function GET(){
  const auth = await requireStaff(['MO','CHO']);
  if(!auth.ok) return auth.response;

  await syncOverdueAndDropouts();

  const catchmentPts = await db
    .select({
      id: patients.id,
      fullName: patients.fullName,
      villageId: villages.id,
      villageName: villages.name,
      aamFacilityName: facilities.name,
      careStatus: patients.careStatus,
      hasHypertension: patients.hasHypertension,
      hasDiabetes: patients.hasDiabetes,
    })
    .from(patients)
    .innerJoin(villages,eq(patients.villageId,villages.id))
    .innerJoin(facilities,eq(patients.aamFacilityId,facilities.id))
    .where(getCatchmentCondition(auth.user));

  const pIds = catchmentPts.map((p) => p.id);
  if(pIds.length === 0){
    return NextResponse.json({
      kpis: {
        totalRegistered: 0,
        screenedPct: 0,
        activeCareCount: 0,
        bpControlRatePct: 0,
        glucoseControlRatePct: 0,
        overdueOrganChecksCount: 0,
        openDropoutsTotal: 0,
      },
      reasonBreakdown: [],
      stockoutAlerts: [],
      villageBreakdown: [],
    });
  }

  const [allVisits,allTasks,allLabs] = await Promise.all([
    db.select().from(routineFollowupVisits).where(inArray(routineFollowupVisits.patientId,pIds)).orderBy(desc(routineFollowupVisits.visitedAt)),
    db.select().from(dropoutTasks).where(inArray(dropoutTasks.patientId,pIds)).orderBy(desc(dropoutTasks.createdAt)),
    db.select().from(labConfirmations).where(inArray(labConfirmations.patientId,pIds)).orderBy(desc(labConfirmations.testedAt)),
  ]);

  const latestVisitMap = new Map<string,typeof routineFollowupVisits.$inferSelect>();
  for(const v of allVisits){
    if(!latestVisitMap.has(v.patientId)) latestVisitMap.set(v.patientId,v);
  }

  const labsMap = new Map<string,(typeof labConfirmations.$inferSelect)[]>();
  for(const l of allLabs){
    const arr = labsMap.get(l.patientId) ?? [];
    arr.push(l);
    labsMap.set(l.patientId,arr);
  }

  const totalRegistered = catchmentPts.length;
  const screenedCount = catchmentPts.filter((p) => p.careStatus !== 'UNSCREENED').length;
  const activePts = catchmentPts.filter((p) => p.careStatus === 'ACTIVE_CARE');

  const bpEligible = activePts.filter((p) => latestVisitMap.has(p.id));
  const bpControlled = bpEligible.filter((p) => latestVisitMap.get(p.id)?.bpControlStatus === 'CONTROLLED').length;
  const bpControlRatePct = bpEligible.length > 0 ? Math.round((bpControlled / bpEligible.length) * 100) : 0;

  const dmEligible = activePts.filter((p) => p.hasDiabetes && latestVisitMap.get(p.id)?.glucoseControlStatus != null);
  const dmControlled = dmEligible.filter((p) => latestVisitMap.get(p.id)?.glucoseControlStatus === 'CONTROLLED').length;
  const glucoseControlRatePct = dmEligible.length > 0 ? Math.round((dmControlled / dmEligible.length) * 100) : 0;

  let overdueOrganChecksCount = 0;
  for(const p of activePts){
    const surv = evaluateAnnualSurveillance(labsMap.get(p.id) ?? []);
    if(surv.anyDue) overdueOrganChecksCount++;
  }

  const reasonCounts = new Map<string,number>();
  for(const t of allTasks){
    if(t.reasonCode){
      reasonCounts.set(t.reasonCode,(reasonCounts.get(t.reasonCode) ?? 0) + 1);
    }
  }
  const reasonBreakdown = DROPOUT_REASONS.map((r) => ({
    code: r.code,
    label: r.label,
    count: reasonCounts.get(r.code) ?? 0,
  }));

  const ptMap = new Map(catchmentPts.map((p) => [p.id,p]));
  const stockoutAlerts = allTasks
    .filter((t) => t.reasonCode === 'MEDICINE_STOCKOUT')
    .map((t) => {
      const p = ptMap.get(t.patientId);
      return {
        id: t.id,
        patientName: p?.fullName ?? 'Unknown',
        villageName: p?.villageName ?? '',
        aamFacilityName: p?.aamFacilityName ?? '',
        notes: t.outreachNotes,
        createdAt: t.createdAt,
      };
    });

  const villageGroups = new Map<string,{
    villageId: string;
    villageName: string;
    aamFacilityName: string;
    registered: number;
    activeCare: number;
    bpControlled: number;
    bpTotal: number;
  }>();

  for(const p of catchmentPts){
    const g = villageGroups.get(p.villageId) ?? {
      villageId: p.villageId,
      villageName: p.villageName,
      aamFacilityName: p.aamFacilityName,
      registered: 0,
      activeCare: 0,
      bpControlled: 0,
      bpTotal: 0,
    };
    g.registered++;
    if(p.careStatus === 'ACTIVE_CARE'){
      g.activeCare++;
      const lv = latestVisitMap.get(p.id);
      if(lv){
        g.bpTotal++;
        if(lv.bpControlStatus === 'CONTROLLED') g.bpControlled++;
      }
    }
    villageGroups.set(p.villageId,g);
  }

  const openTasks = allTasks.filter((t) => t.status === 'OPEN');

  return NextResponse.json({
    kpis: {
      totalRegistered,
      screenedPct: totalRegistered > 0 ? Math.round((screenedCount / totalRegistered) * 100) : 0,
      activeCareCount: activePts.length,
      bpControlRatePct,
      glucoseControlRatePct,
      overdueOrganChecksCount,
      openDropoutsTotal: openTasks.length,
      ladderCounts: {
        preDx: openTasks.filter((t) => t.taskType === 'PRE_DIAGNOSIS_OVERDUE').length,
        day31: openTasks.filter((t) => t.taskType === 'DAY_31_60_ASHA').length,
        day61: openTasks.filter((t) => t.taskType === 'DAY_61_90_CHO_ANM').length,
        day90: openTasks.filter((t) => t.taskType === 'DAY_90_PLUS_MO_DEFAULTER').length,
      },
    },
    reasonBreakdown,
    stockoutAlerts,
    villageBreakdown: Array.from(villageGroups.values()).map((v) => ({
      ...v,
      bpControlPct: v.bpTotal > 0 ? Math.round((v.bpControlled / v.bpTotal) * 100) : 0,
    })),
  });
}
