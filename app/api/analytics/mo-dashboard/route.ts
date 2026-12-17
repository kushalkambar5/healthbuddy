import { NextResponse } from 'next/server';
import { desc, eq, inArray } from 'drizzle-orm';
import { db } from '@/db';
import { dropoutTasks, facilities, labConfirmations, patients, routineFollowupVisits, villages } from '@/db/schema';
import { getCatchmentCondition, requireStaff } from '@/lib/auth/guard';
import { DROPOUT_REASONS, evaluateAnnualSurveillance } from '@/lib/clinical/rules';
import { firstBy, groupBy } from '@/lib/helpers';
import { syncOverdueAndDropouts } from '@/lib/syncOverdue';

export async function GET() {
  const auth = await requireStaff(['MO', 'CHO']);
  if (!auth.ok) return auth.response;

  await syncOverdueAndDropouts();

  const catchmentPatients = await db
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
    .innerJoin(villages, eq(patients.villageId, villages.id))
    .innerJoin(facilities, eq(patients.aamFacilityId, facilities.id))
    .where(getCatchmentCondition(auth.user));

  const patientIds = catchmentPatients.map((p) => p.id);
  if (patientIds.length === 0) {
    return NextResponse.json({
      kpis: {
        totalRegistered: 0,
        screenedPct: 0,
        activeCareCount: 0,
        bpControlRatePct: 0,
        glucoseControlRatePct: 0,
        overdueOrganChecksCount: 0,
        openDropoutsTotal: 0,
        ladderCounts: { preDx: 0, day31: 0, day61: 0, day90: 0 },
      },
      reasonBreakdown: [],
      stockoutAlerts: [],
      villageBreakdown: [],
    });
  }

  const [allVisits, allTasks, allLabs] = await Promise.all([
    db.select().from(routineFollowupVisits).where(inArray(routineFollowupVisits.patientId, patientIds)).orderBy(desc(routineFollowupVisits.visitedAt)),
    db.select().from(dropoutTasks).where(inArray(dropoutTasks.patientId, patientIds)).orderBy(desc(dropoutTasks.createdAt)),
    db.select().from(labConfirmations).where(inArray(labConfirmations.patientId, patientIds)).orderBy(desc(labConfirmations.testedAt)),
  ]);

  const visitsByPatient = firstBy(allVisits, (v) => v.patientId);
  const labsByPatient = groupBy(allLabs, (l) => l.patientId);

  const totalRegistered = catchmentPatients.length;
  const screenedCount = catchmentPatients.filter((p) => p.careStatus !== 'UNSCREENED').length;
  const activePatients = catchmentPatients.filter((p) => p.careStatus === 'ACTIVE_CARE');

  const bpEligible = activePatients.filter((p) => visitsByPatient.has(p.id));
  const bpControlled = bpEligible.filter((p) => visitsByPatient.get(p.id)?.bpControlStatus === 'CONTROLLED').length;
  const bpControlRatePct = bpEligible.length > 0 ? Math.round((bpControlled / bpEligible.length) * 100) : 0;

  const dmEligible = activePatients.filter((p) => p.hasDiabetes && visitsByPatient.get(p.id)?.glucoseControlStatus != null);
  const dmControlled = dmEligible.filter((p) => visitsByPatient.get(p.id)?.glucoseControlStatus === 'CONTROLLED').length;
  const glucoseControlRatePct = dmEligible.length > 0 ? Math.round((dmControlled / dmEligible.length) * 100) : 0;

  let overdueOrganChecksCount = 0;
  for (const pt of activePatients) {
    if (evaluateAnnualSurveillance(labsByPatient.get(pt.id) ?? []).anyDue) {
      overdueOrganChecksCount++;
    }
  }

  const reasonCounts = new Map<string, number>();
  for (const t of allTasks) {
    if (t.reasonCode) {
      reasonCounts.set(t.reasonCode, (reasonCounts.get(t.reasonCode) ?? 0) + 1);
    }
  }
  const reasonBreakdown = DROPOUT_REASONS.map((r) => ({
    code: r.code,
    label: r.label,
    count: reasonCounts.get(r.code) ?? 0,
  }));

  const patientMap = new Map(catchmentPatients.map((p) => [p.id, p]));
  const stockoutAlerts = allTasks
    .filter((t) => t.reasonCode === 'MEDICINE_STOCKOUT')
    .map((t) => {
      const pt = patientMap.get(t.patientId);
      return {
        id: t.id,
        patientName: pt?.fullName ?? 'Unknown',
        villageName: pt?.villageName ?? '',
        aamFacilityName: pt?.aamFacilityName ?? '',
        notes: t.outreachNotes,
        createdAt: t.createdAt,
      };
    });

  const villageGroups = new Map<string, {
    villageId: string;
    villageName: string;
    aamFacilityName: string;
    registered: number;
    activeCare: number;
    bpControlled: number;
    bpTotal: number;
  }>();

  for (const pt of catchmentPatients) {
    const group = villageGroups.get(pt.villageId) ?? {
      villageId: pt.villageId,
      villageName: pt.villageName,
      aamFacilityName: pt.aamFacilityName,
      registered: 0,
      activeCare: 0,
      bpControlled: 0,
      bpTotal: 0,
    };
    group.registered++;
    if (pt.careStatus === 'ACTIVE_CARE') {
      group.activeCare++;
      const latestVisit = visitsByPatient.get(pt.id);
      if (latestVisit) {
        group.bpTotal++;
        if (latestVisit.bpControlStatus === 'CONTROLLED') group.bpControlled++;
      }
    }
    villageGroups.set(pt.villageId, group);
  }

  const openTasks = allTasks.filter((t) => t.status === 'OPEN');

  return NextResponse.json({
    kpis: {
      totalRegistered,
      screenedPct: totalRegistered > 0 ? Math.round((screenedCount / totalRegistered) * 100) : 0,
      activeCareCount: activePatients.length,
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
