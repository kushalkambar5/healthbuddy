import {NextResponse} from 'next/server';
import {and,desc,eq,inArray} from 'drizzle-orm';
import {db} from '@/db';
import {
  dropoutTasks,
  facilities,
  initialScreenings,
  labConfirmations,
  patients,
  referrals,
  villages,
} from '@/db/schema';
import {assertPatientAccess,getCatchmentCondition,requireStaff} from '@/lib/auth/guard';
import {classifyStage2Glucose,determinePostLabOutcome,evaluateAnnualSurveillance} from '@/lib/clinical/rules';
import {calculateAge,generateReferralCode} from '@/lib/helpers';
import {createLabSchema} from '@/lib/schemas';

export async function GET(){
  const auth = await requireStaff(['ANM','MPW','CHO','LAB_TECH','MO']);
  if(!auth.ok) return auth.response;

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
    .innerJoin(villages,eq(patients.villageId,villages.id))
    .innerJoin(facilities,eq(patients.aamFacilityId,facilities.id))
    .where(getCatchmentCondition(auth.user));

  const pIds = catchmentPts.map((p) => p.id);
  if(pIds.length === 0){
    return NextResponse.json({
      pendingStage2: [],
      preventiveTier5: [],
      organWorkupPending: [],
      recentLabs: [],
    });
  }

  const [allScreenings,allRefs,allLabs] = await Promise.all([
    db.select().from(initialScreenings).where(inArray(initialScreenings.patientId,pIds)).orderBy(desc(initialScreenings.screenedAt)),
    db.select().from(referrals).where(and(inArray(referrals.patientId,pIds),inArray(referrals.status,['PENDING','OVERDUE']))).orderBy(desc(referrals.createdAt)),
    db.select().from(labConfirmations).where(inArray(labConfirmations.patientId,pIds)).orderBy(desc(labConfirmations.testedAt)),
  ]);

  const latestScrByPt = new Map<string,typeof initialScreenings.$inferSelect>();
  for(const s of allScreenings){
    if(!latestScrByPt.has(s.patientId)) latestScrByPt.set(s.patientId,s);
  }

  const openRefByPt = new Map<string,typeof referrals.$inferSelect>();
  for(const r of allRefs){
    if(!openRefByPt.has(r.patientId)) openRefByPt.set(r.patientId,r);
  }

  const labsByPt = new Map<string,(typeof labConfirmations.$inferSelect)[]>();
  for(const l of allLabs){
    const arr = labsByPt.get(l.patientId) ?? [];
    arr.push(l);
    labsByPt.set(l.patientId,arr);
  }

  const ptMap = new Map(catchmentPts.map((p) => [p.id,p]));

  const pendingStage2 = [];
  const preventiveTier5 = [];
  const organWorkupPending = [];

  for(const p of catchmentPts){
    const rawScr = latestScrByPt.get(p.id) ?? null;
    const scr = rawScr ? {...rawScr,finalSbp: rawScr.sbp2 ?? rawScr.sbp1,finalDbp: rawScr.dbp2 ?? rawScr.dbp1} : null;
    const openRef = openRefByPt.get(p.id) ?? null;
    const pLabs = labsByPt.get(p.id) ?? [];
    const latestLab = pLabs[0] ?? null;

    if(p.careStatus === 'SUSPECTED'){
      const needsConfirm =
        !latestLab ||
        (scr && latestLab.testedAt < scr.screenedAt) ||
        (scr && scr.rbsMgDl >= 140 && latestLab.fbsMgDl === null && latestLab.ppbsMgDl === null);

      if(needsConfirm){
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

    if(p.careStatus === 'PRE_DISEASE' || openRef?.urgencyTier === 5){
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
              glucoseClassification: classifyStage2Glucose({
                fbsMgDl: latestLab.fbsMgDl,
                ppbsMgDl: latestLab.ppbsMgDl,
                hba1cPct: latestLab.hba1cPct ? Number(latestLab.hba1cPct) : null,
              }),
            }
          : null,
        openReferral: openRef,
      });
    }

    if(p.careStatus === 'ACTIVE_CARE' || (openRef && openRef.urgencyTier <= 4)){
      const surv = evaluateAnnualSurveillance(pLabs);
      if(surv.anyDue){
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

  const recentLabs = allLabs.slice(0,25).map((l) => {
    const p = ptMap.get(l.patientId);
    return {
      ...l,
      patientName: p?.fullName ?? 'Unknown',
      phoneNo: p?.phoneNo ?? '',
      villageName: p?.villageName ?? '',
      glucoseClassification: classifyStage2Glucose({
        fbsMgDl: l.fbsMgDl,
        ppbsMgDl: l.ppbsMgDl,
        hba1cPct: l.hba1cPct ? Number(l.hba1cPct) : null,
      }),
    };
  });

  return NextResponse.json({
    pendingStage2,
    preventiveTier5,
    organWorkupPending,
    recentLabs,
  });
}

export async function POST(request: Request){
  const auth = await requireStaff(['ANM','MPW','CHO','LAB_TECH','MO']);
  if(!auth.ok) return auth.response;

  try {
    const body = await request.json();
    const parsed = createLabSchema.safeParse(body);
    if(!parsed.success){
      return NextResponse.json(
        {error: parsed.error.issues[0]?.message ?? 'Invalid lab payload'},
        {status: 400},
      );
    }

    const data = parsed.data;
    const access = await assertPatientAccess(auth.user,data.patientId);
    if(!access.ok) return access.response;
    const pt = access.patient;

    const [latestScr] = await db
      .select()
      .from(initialScreenings)
      .where(eq(initialScreenings.patientId,pt.id))
      .orderBy(desc(initialScreenings.screenedAt))
      .limit(1);

    const outcome = determinePostLabOutcome({
      fbsMgDl: data.fbsMgDl ?? null,
      ppbsMgDl: data.ppbsMgDl ?? null,
      hba1cPct: data.hba1cPct ?? null,
      confirmSbp: data.confirmSbp ?? null,
      confirmDbp: data.confirmDbp ?? null,
      latestScreeningSbp: latestScr ? (latestScr.sbp2 ?? latestScr.sbp1) : null,
      latestScreeningDbp: latestScr ? (latestScr.dbp2 ?? latestScr.dbp1) : null,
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
          hba1cPct: data.hba1cPct !== null && data.hba1cPct !== undefined ? data.hba1cPct.toFixed(2) : null,
          confirmSbp: data.confirmSbp ?? null,
          confirmDbp: data.confirmDbp ?? null,
          serumCreatinineMgDl: data.serumCreatinineMgDl !== null && data.serumCreatinineMgDl !== undefined
            ? data.serumCreatinineMgDl.toFixed(2)
            : null,
          egfr: data.egfr !== null && data.egfr !== undefined ? data.egfr.toFixed(1) : null,
          urineAlbuminPositive: data.urineAlbuminPositive ?? null,
          lipidProfileDone: data.lipidProfileDone,
          ecgDone: data.ecgDone,
          eyeExamDone: data.eyeExamDone,
          footExamDone: data.footExamDone,
          notes: data.notes ?? null,
        })
        .returning();

      let referral: typeof referrals.$inferSelect | null = null;

      await tx
        .update(dropoutTasks)
        .set({
          status: 'RE_ENGAGED',
          resolvedBy: auth.user.id,
          resolvedAt: new Date(),
          outreachNotes: 'Completed Stage-2 lab / confirmatory checkup.',
          updatedAt: new Date(),
        })
        .where(and(
          eq(dropoutTasks.patientId,pt.id),
          eq(dropoutTasks.taskType,'PRE_DIAGNOSIS_OVERDUE'),
          eq(dropoutTasks.status,'OPEN'),
        ));

      if(pt.careStatus !== 'ACTIVE_CARE'){
        await tx
          .update(patients)
          .set({careStatus: outcome.nextCareStatus,updatedAt: new Date()})
          .where(eq(patients.id,pt.id));

        const existingOpenRefs = await tx
          .select()
          .from(referrals)
          .where(and(eq(referrals.patientId,pt.id),inArray(referrals.status,['PENDING','OVERDUE'])))
          .orderBy(desc(referrals.createdAt));

        const primaryRef = existingOpenRefs[0] ?? null;

        if(outcome.routeToMoQueue2 && outcome.urgencyTier && outcome.slaDueAt){
          if(primaryRef){
            const [updatedRef] = await tx
              .update(referrals)
              .set({
                targetFacilityId: pt.phcFacilityId,
                urgencyTier: outcome.urgencyTier,
                reason: outcome.reason,
                slaDueAt: outcome.slaDueAt,
                status: 'PENDING',
                updatedAt: new Date(),
              })
              .where(eq(referrals.id,primaryRef.id))
              .returning();
            referral = updatedRef;
          } else {
            const [createdRef] = await tx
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
            referral = createdRef;
          }
        } else if(outcome.nextCareStatus === 'PRE_DISEASE'){
          if(primaryRef){
            await tx
              .update(referrals)
              .set({status: 'COMPLETED',completedAt: new Date(),updatedAt: new Date()})
              .where(eq(referrals.id,primaryRef.id));
          }
          const [tier5Ref] = await tx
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
              slaDueAt: outcome.slaDueAt ?? new Date(Date.now() + 90 * 24 * 3600 * 1000),
              status: 'PENDING',
            })
            .returning();
          referral = tier5Ref;
        } else if(existingOpenRefs.length > 0){
          await tx
            .update(referrals)
            .set({status: 'COMPLETED',completedAt: new Date(),updatedAt: new Date()})
            .where(inArray(referrals.id,existingOpenRefs.map((r) => r.id)));
        }
      }

      return {
        lab,
        glucoseClassification: outcome.glucoseEvaluation,
        routingOutcome: outcome,
        referral,
      };
    });

    return NextResponse.json(res,{status: 201});
  } catch(err){
    console.error('Create lab error:',err);
    return NextResponse.json({error: 'Unable to save lab confirmation'},{status: 500});
  }
}
