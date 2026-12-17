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
import { closeDropoutTasks } from '@/lib/api';
import { assertPatientAccess, getCatchmentCondition, requireStaff } from '@/lib/auth/guard';
import { classifyLabGlucose, determinePostLabOutcome, evaluateAnnualSurveillance } from '@/lib/clinical/rules';
import { addHours, calculateAge, effectiveBp, firstBy, generateReferralCode, groupBy } from '@/lib/helpers';
import { createLabSchema } from '@/lib/schemas';

export async function GET() {
  const auth = await requireStaff(['ANM', 'MPW', 'CHO', 'LAB_TECH', 'MO']);
  if (!auth.ok) return auth.response;

  const catchmentPatients = await db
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

  const patientIds = catchmentPatients.map((p) => p.id);
  if (patientIds.length === 0) {
    return NextResponse.json({
      pendingStage2: [],
      preventiveTier5: [],
      organWorkupPending: [],
      recentLabs: [],
    });
  }

  const [allScreenings, allRefs, allLabs] = await Promise.all([
    db.select().from(initialScreenings).where(inArray(initialScreenings.patientId, patientIds)).orderBy(desc(initialScreenings.screenedAt)),
    db.select().from(referrals).where(and(inArray(referrals.patientId, patientIds), inArray(referrals.status, ['PENDING', 'OVERDUE']))).orderBy(desc(referrals.createdAt)),
    db.select().from(labConfirmations).where(inArray(labConfirmations.patientId, patientIds)).orderBy(desc(labConfirmations.testedAt)),
  ]);

  const latestScreeningByPatient = firstBy(allScreenings, (s) => s.patientId);
  const openReferralByPatient = firstBy(allRefs, (r) => r.patientId);
  const labsByPatient = groupBy(allLabs, (l) => l.patientId);
  const patientMap = new Map(catchmentPatients.map((p) => [p.id, p]));

  const pendingStage2 = [];
  const preventiveTier5 = [];
  const organWorkupPending = [];

  for (const pt of catchmentPatients) {
    const rawScr = latestScreeningByPatient.get(pt.id) ?? null;
    const scr = rawScr ? { ...rawScr, ...effectiveBp(rawScr) } : null;
    const openRef = openReferralByPatient.get(pt.id) ?? null;
    const ptLabs = labsByPatient.get(pt.id) ?? [];
    const latestLab = ptLabs[0] ?? null;

    if (pt.careStatus === 'SUSPECTED') {
      const needsConfirm =
        !latestLab ||
        (scr && latestLab.testedAt < scr.screenedAt) ||
        (scr && scr.rbsMgDl >= 140 && latestLab.fbsMgDl === null && latestLab.ppbsMgDl === null);

      if (needsConfirm) {
        pendingStage2.push({
          patientId: pt.id,
          fullName: pt.fullName,
          age: calculateAge(pt.dob),
          sex: pt.sex,
          phoneNo: pt.phoneNo,
          villageName: pt.villageName,
          aamFacilityName: pt.aamFacilityName,
          latestScreening: scr,
          openReferral: openRef,
          latestLab,
        });
      }
    }

    if (pt.careStatus === 'PRE_DISEASE' || openRef?.urgencyTier === 5) {
      preventiveTier5.push({
        patientId: pt.id,
        fullName: pt.fullName,
        age: calculateAge(pt.dob),
        sex: pt.sex,
        phoneNo: pt.phoneNo,
        villageName: pt.villageName,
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

    if (pt.careStatus === 'ACTIVE_CARE' || (openRef && openRef.urgencyTier <= 4)) {
      const surv = evaluateAnnualSurveillance(ptLabs);
      if (surv.anyDue) {
        organWorkupPending.push({
          patientId: pt.id,
          fullName: pt.fullName,
          age: calculateAge(pt.dob),
          sex: pt.sex,
          phoneNo: pt.phoneNo,
          villageName: pt.villageName,
          careStatus: pt.careStatus,
          hasHypertension: pt.hasHypertension,
          hasDiabetes: pt.hasDiabetes,
          surveillance: surv,
          latestLab,
        });
      }
    }
  }

  const recentLabs = allLabs.slice(0, 25).map((lab) => {
    const pt = patientMap.get(lab.patientId);
    return {
      ...lab,
      patientName: pt?.fullName ?? 'Unknown',
      phoneNo: pt?.phoneNo ?? '',
      villageName: pt?.villageName ?? '',
      glucoseClassification: classifyLabGlucose(lab),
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

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Request body must be valid JSON' }, { status: 400 });
  }

  const parsed = createLabSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid lab measurements' },
      { status: 400 },
    );
  }

  const labInput = parsed.data;
  const access = await assertPatientAccess(auth.user, labInput.patientId);
  if (!access.ok) return access.response;
  const patient = access.patient;

  const [latestScr] = await db
    .select()
    .from(initialScreenings)
    .where(eq(initialScreenings.patientId, patient.id))
    .orderBy(desc(initialScreenings.screenedAt))
    .limit(1);

  const latestBp = latestScr ? effectiveBp(latestScr) : null;
  const outcome = determinePostLabOutcome({
    fbsMgDl: labInput.fbsMgDl ?? null,
    ppbsMgDl: labInput.ppbsMgDl ?? null,
    hba1cPct: labInput.hba1cPct ?? null,
    confirmSbp: labInput.confirmSbp ?? null,
    confirmDbp: labInput.confirmDbp ?? null,
    latestScreeningSbp: latestBp?.finalSbp ?? null,
    latestScreeningDbp: latestBp?.finalDbp ?? null,
    hasEmergencySymptoms: labInput.hasEmergencySymptoms,
  });

  try {
    const saved = await db.transaction(async (tx) => {
      const [lab] = await tx
        .insert(labConfirmations)
        .values({
          patientId: patient.id,
          referralId: labInput.referralId ?? null,
          enteredBy: auth.user.id,
          facilityId: auth.user.facilityId,
          fbsMgDl: labInput.fbsMgDl ?? null,
          ppbsMgDl: labInput.ppbsMgDl ?? null,
          hba1cPct: labInput.hba1cPct != null ? labInput.hba1cPct.toFixed(2) : null,
          confirmSbp: labInput.confirmSbp ?? null,
          confirmDbp: labInput.confirmDbp ?? null,
          serumCreatinineMgDl: labInput.serumCreatinineMgDl != null ? labInput.serumCreatinineMgDl.toFixed(2) : null,
          egfr: labInput.egfr != null ? labInput.egfr.toFixed(1) : null,
          urineAlbuminPositive: labInput.urineAlbuminPositive ?? null,
          lipidProfileDone: labInput.lipidProfileDone,
          ecgDone: labInput.ecgDone,
          eyeExamDone: labInput.eyeExamDone,
          footExamDone: labInput.footExamDone,
          notes: labInput.notes ?? null,
        })
        .returning();

      let referral: typeof referrals.$inferSelect | null = null;

      await closeDropoutTasks(tx, {
        patientId: patient.id,
        taskTypes: ['PRE_DIAGNOSIS_OVERDUE'],
        resolvedBy: auth.user.id,
        outreachNotes: 'Completed Stage-2 lab / confirmatory checkup.',
      });

      if (patient.careStatus !== 'ACTIVE_CARE') {
        const now = new Date();
        await tx
          .update(patients)
          .set({ careStatus: outcome.nextCareStatus, updatedAt: now })
          .where(eq(patients.id, patient.id));

        const openRefs = await tx
          .select()
          .from(referrals)
          .where(and(eq(referrals.patientId, patient.id), inArray(referrals.status, ['PENDING', 'OVERDUE'])))
          .orderBy(desc(referrals.createdAt));

        const primaryRef = openRefs[0] ?? null;

        if (outcome.routeToMoQueue2 && outcome.urgencyTier && outcome.slaDueAt) {
          if (primaryRef) {
            [referral] = await tx
              .update(referrals)
              .set({
                targetFacilityId: patient.phcFacilityId,
                urgencyTier: outcome.urgencyTier,
                reason: outcome.reason,
                slaDueAt: outcome.slaDueAt,
                status: 'PENDING',
                updatedAt: now,
              })
              .where(eq(referrals.id, primaryRef.id))
              .returning();
          } else {
            [referral] = await tx
              .insert(referrals)
              .values({
                referralCode: generateReferralCode('HB-REF'),
                patientId: patient.id,
                screeningId: latestScr?.id ?? null,
                fromFacilityId: auth.user.facilityId,
                targetFacilityId: patient.phcFacilityId,
                createdBy: auth.user.id,
                urgencyTier: outcome.urgencyTier,
                reason: outcome.reason,
                slaDueAt: outcome.slaDueAt,
                status: 'PENDING',
              })
              .returning();
          }
        } else if (outcome.nextCareStatus === 'PRE_DISEASE') {
          if (openRefs.length > 0) {
            await tx
              .update(referrals)
              .set({ status: 'COMPLETED', completedAt: now, updatedAt: now })
              .where(inArray(referrals.id, openRefs.map((r) => r.id)));
          }
          [referral] = await tx
            .insert(referrals)
            .values({
              referralCode: generateReferralCode('HB-PRE'),
              patientId: patient.id,
              screeningId: latestScr?.id ?? null,
              fromFacilityId: auth.user.facilityId,
              targetFacilityId: patient.aamFacilityId,
              createdBy: auth.user.id,
              urgencyTier: 5,
              reason: outcome.reason,
              slaDueAt: outcome.slaDueAt ?? addHours(90 * 24, now),
              status: 'PENDING',
            })
            .returning();
        } else if (openRefs.length > 0) {
          await tx
            .update(referrals)
            .set({ status: 'COMPLETED', completedAt: now, updatedAt: now })
            .where(inArray(referrals.id, openRefs.map((r) => r.id)));
        }
      }

      return {
        lab,
        glucoseClassification: outcome.glucoseEvaluation,
        routingOutcome: outcome,
        referral,
      };
    });

    return NextResponse.json(saved, { status: 201 });
  } catch (err) {
    console.error('Lab save failed:', err);
    return NextResponse.json({ error: 'Failed to record lab result' }, { status: 500 });
  }
}
