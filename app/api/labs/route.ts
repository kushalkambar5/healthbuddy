import { NextResponse } from 'next/server';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { db } from '@/db';
import {
  facilities,
  initialScreenings,
  labConfirmations,
  patients,
  referrals,
  villages,
} from '@/db/schema';
import { parseJsonBody, resolveOpenDropoutTasks } from '@/lib/api';
import { assertPatientAccess, getCatchmentCondition, requireStaff } from '@/lib/auth/guard';
import { classifyLabGlucose, determinePostLabOutcome, evaluateAnnualSurveillance } from '@/lib/clinical/rules';
import { addHours, calculateAge, generateReferralCode, getEffectiveBp, groupByKey, indexFirstBy } from '@/lib/helpers';
import { createLabSchema } from '@/lib/schemas';

export async function GET() {
  const auth = await requireStaff(['ANM', 'MPW', 'CHO', 'LAB_TECH', 'MO']);
  if (!auth.ok) return auth.response;

  const catchmentPts = await db
    .select({
      id: patients.id,
      fullName: patients.fullName,
      dob: patients.dob,
      sex: patients.sex,
      phoneNo: patients.phoneNo,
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

  const pIds = catchmentPts.map((p) => p.id);
  if (pIds.length === 0) {
    return NextResponse.json({
      pendingStage2: [],
      preventiveTier5: [],
      organWorkupPending: [],
      recentLabs: [],
    });
  }

  const [allScreenings, allRefs, allLabs] = await Promise.all([
    db.select().from(initialScreenings).where(inArray(initialScreenings.patientId, pIds)).orderBy(desc(initialScreenings.screenedAt)),
    db.select().from(referrals).where(and(inArray(referrals.patientId, pIds), inArray(referrals.status, ['PENDING', 'OVERDUE']))).orderBy(desc(referrals.createdAt)),
    db.select().from(labConfirmations).where(inArray(labConfirmations.patientId, pIds)).orderBy(desc(labConfirmations.testedAt)),
  ]);

  const latestScrByPt = indexFirstBy(allScreenings, (s) => s.patientId);
  const openRefByPt = indexFirstBy(allRefs, (r) => r.patientId);
  const labsByPt = groupByKey(allLabs, (l) => l.patientId);
  const ptMap = new Map(catchmentPts.map((p) => [p.id, p]));

  const pendingStage2 = [];
  const preventiveTier5 = [];
  const organWorkupPending = [];

  for (const p of catchmentPts) {
    const rawScr = latestScrByPt.get(p.id) ?? null;
    const scr = rawScr ? { ...rawScr, ...getEffectiveBp(rawScr) } : null;
    const openRef = openRefByPt.get(p.id) ?? null;
    const pLabs = labsByPt.get(p.id) ?? [];
    const latestLab = pLabs[0] ?? null;

    if (p.careStatus === 'SUSPECTED') {
      const needsConfirm =
        !latestLab ||
        (scr && latestLab.testedAt < scr.screenedAt) ||
        (scr && scr.rbsMgDl >= 140 && latestLab.fbsMgDl === null && latestLab.ppbsMgDl === null);

      if (needsConfirm) {
        pendingStage2.push({
          patientId: p.id,
          fullName: p.fullName,
          age: calculateAge(p.dob),
          sex: p.sex,
          phoneNo: p.phoneNo,
          villageName: p.villageName,
          aamFacilityName: p.aamFacilityName,
          latestScreening: scr,
          openReferral: openRef,
          latestLab,
        });
      }
    }

    if (p.careStatus === 'PRE_DISEASE' || openRef?.urgencyTier === 5) {
      preventiveTier5.push({
        patientId: p.id,
        fullName: p.fullName,
        age: calculateAge(p.dob),
        sex: p.sex,
        phoneNo: p.phoneNo,
        villageName: p.villageName,
        latestScreening: scr,
        latestLab: latestLab
          ? {
              ...latestLab,
              glucoseClassification: classifyLabGlucose(latestLab),
            }
          : null,
        openReferral: openRef,
      });
    }

    if (p.careStatus === 'ACTIVE_CARE' || (openRef && openRef.urgencyTier <= 4)) {
      const surv = evaluateAnnualSurveillance(pLabs);
      if (surv.anyDue) {
        organWorkupPending.push({
          patientId: p.id,
          fullName: p.fullName,
          age: calculateAge(p.dob),
          sex: p.sex,
          phoneNo: p.phoneNo,
          villageName: p.villageName,
          careStatus: p.careStatus,
          hasHypertension: p.hasHypertension,
          hasDiabetes: p.hasDiabetes,
          surveillance: surv,
          latestLab,
        });
      }
    }
  }

  const recentLabs = allLabs.slice(0, 25).map((l) => {
    const p = ptMap.get(l.patientId);
    return {
      ...l,
      patientName: p?.fullName ?? 'Unknown',
      phoneNo: p?.phoneNo ?? '',
      villageName: p?.villageName ?? '',
      glucoseClassification: classifyLabGlucose(l),
    };
  });

  return NextResponse.json({
    pendingStage2,
    preventiveTier5,
    organWorkupPending,
    recentLabs,
  });
}

export async function POST(request: Request) {
  const auth = await requireStaff(['ANM', 'MPW', 'CHO', 'LAB_TECH', 'MO']);
  if (!auth.ok) return auth.response;

  try {
    const parsed = await parseJsonBody(request, createLabSchema, 'Invalid lab values');
    if (!parsed.ok) return parsed.response;

    const data = parsed.data;
    const access = await assertPatientAccess(auth.user, data.patientId);
    if (!access.ok) return access.response;
    const pt = access.patient;

    const [latestScr] = await db
      .select()
      .from(initialScreenings)
      .where(eq(initialScreenings.patientId, pt.id))
      .orderBy(desc(initialScreenings.screenedAt))
      .limit(1);

    const latestBp = latestScr ? getEffectiveBp(latestScr) : null;
    const outcome = determinePostLabOutcome({
      fbsMgDl: data.fbsMgDl ?? null,
      ppbsMgDl: data.ppbsMgDl ?? null,
      hba1cPct: data.hba1cPct ?? null,
      confirmSbp: data.confirmSbp ?? null,
      confirmDbp: data.confirmDbp ?? null,
      latestScreeningSbp: latestBp?.finalSbp ?? null,
      latestScreeningDbp: latestBp?.finalDbp ?? null,
      hasEmergencySymptoms: data.hasEmergencySymptoms,
    });

    const res = await db.transaction(async (tx) => {
      const [lab] = await tx
        .insert(labConfirmations)
        .values({
          patientId: pt.id,
          referralId: data.referralId ?? null,
          enteredBy: auth.user.id,
          facilityId: auth.user.facilityId,
          fbsMgDl: data.fbsMgDl ?? null,
          ppbsMgDl: data.ppbsMgDl ?? null,
          hba1cPct: data.hba1cPct != null ? data.hba1cPct.toFixed(2) : null,
          confirmSbp: data.confirmSbp ?? null,
          confirmDbp: data.confirmDbp ?? null,
          serumCreatinineMgDl: data.serumCreatinineMgDl != null ? data.serumCreatinineMgDl.toFixed(2) : null,
          egfr: data.egfr != null ? data.egfr.toFixed(1) : null,
          urineAlbuminPositive: data.urineAlbuminPositive ?? null,
          lipidProfileDone: data.lipidProfileDone,
          ecgDone: data.ecgDone,
          eyeExamDone: data.eyeExamDone,
          footExamDone: data.footExamDone,
          notes: data.notes ?? null,
        })
        .returning();

      let referral: typeof referrals.$inferSelect | null = null;

      await resolveOpenDropoutTasks(tx, {
        patientId: pt.id,
        taskTypes: ['PRE_DIAGNOSIS_OVERDUE'],
        resolvedBy: auth.user.id,
        outreachNotes: 'Completed Stage-2 lab / confirmatory checkup.',
      });

      if (pt.careStatus !== 'ACTIVE_CARE') {
        await tx
          .update(patients)
          .set({ careStatus: outcome.nextCareStatus, updatedAt: new Date() })
          .where(eq(patients.id, pt.id));

        const existingOpenRefs = await tx
          .select()
          .from(referrals)
          .where(and(eq(referrals.patientId, pt.id), inArray(referrals.status, ['PENDING', 'OVERDUE'])))
          .orderBy(desc(referrals.createdAt));

        const primaryRef = existingOpenRefs[0] ?? null;

        if (outcome.routeToMoQueue2 && outcome.urgencyTier && outcome.slaDueAt) {
          if (primaryRef) {
            [referral] = await tx
              .update(referrals)
              .set({
                targetFacilityId: pt.phcFacilityId,
                urgencyTier: outcome.urgencyTier,
                reason: outcome.reason,
                slaDueAt: outcome.slaDueAt,
                status: 'PENDING',
                updatedAt: new Date(),
              })
              .where(eq(referrals.id, primaryRef.id))
              .returning();
          } else {
            [referral] = await tx
              .insert(referrals)
              .values({
                referralCode: generateReferralCode('HB-REF'),
                patientId: pt.id,
                screeningId: latestScr?.id ?? null,
                fromFacilityId: auth.user.facilityId,
                targetFacilityId: pt.phcFacilityId,
                createdBy: auth.user.id,
                urgencyTier: outcome.urgencyTier,
                reason: outcome.reason,
                slaDueAt: outcome.slaDueAt,
                status: 'PENDING',
              })
              .returning();
          }
        } else if (outcome.nextCareStatus === 'PRE_DISEASE') {
          if (primaryRef) {
            await tx
              .update(referrals)
              .set({ status: 'COMPLETED', completedAt: new Date(), updatedAt: new Date() })
              .where(eq(referrals.id, primaryRef.id));
          }
          [referral] = await tx
            .insert(referrals)
            .values({
              referralCode: generateReferralCode('HB-PRE'),
              patientId: pt.id,
              screeningId: latestScr?.id ?? null,
              fromFacilityId: auth.user.facilityId,
              targetFacilityId: pt.aamFacilityId,
              createdBy: auth.user.id,
              urgencyTier: 5,
              reason: outcome.reason,
              slaDueAt: outcome.slaDueAt ?? addHours(90 * 24),
              status: 'PENDING',
            })
            .returning();
        } else if (existingOpenRefs.length > 0) {
          await tx
            .update(referrals)
            .set({ status: 'COMPLETED', completedAt: new Date(), updatedAt: new Date() })
            .where(inArray(referrals.id, existingOpenRefs.map((r) => r.id)));
        }
      }

      return {
        lab,
        glucoseClassification: outcome.glucoseEvaluation,
        routingOutcome: outcome,
        referral,
      };
    });

    return NextResponse.json(res, { status: 201 });
  } catch (err) {
    console.error('Create lab error:', err);
    return NextResponse.json({ error: 'Could not save lab result' }, { status: 500 });
  }
}
