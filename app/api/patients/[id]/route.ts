import {NextResponse} from 'next/server';
import {desc,eq} from 'drizzle-orm';
import {db} from '@/db';
import {
  cbacAssessments,
  dropoutTasks,
  facilities,
  initialScreenings,
  labConfirmations,
  patients,
  referrals,
  routineFollowupVisits,
  staffUsers,
  treatmentPlans,
  villages,
} from '@/db/schema';
import {assertPatientAccess,requireAnyAuth} from '@/lib/auth/guard';
import {evaluateAnnualSurveillance,classifyStage2Glucose} from '@/lib/clinical/rules';
import {classifyBp,classifyDay1Rbs} from '@/lib/clinical/scoring';
import {calculateAge} from '@/lib/helpers';
import {patientLanguageSchema} from '@/lib/schemas';

export async function GET(
  _request: Request,
  context: {params: Promise<{id: string}>},
){
  const auth = await requireAnyAuth();
  if(!auth.ok) return auth.response;

  const {id} = await context.params;
  const access = await assertPatientAccess(auth.user,id);
  if(!access.ok) return access.response;

  const pt = access.patient;

  const [vRow] = await db
    .select({name: villages.name,taluka: villages.taluka,district: villages.district})
    .from(villages)
    .where(eq(villages.id,pt.villageId))
    .limit(1);

  const [aamFacility] = await db
    .select({id: facilities.id,name: facilities.name,address: facilities.address})
    .from(facilities)
    .where(eq(facilities.id,pt.aamFacilityId))
    .limit(1);

  const [phcFacility] = await db
    .select({id: facilities.id,name: facilities.name,address: facilities.address})
    .from(facilities)
    .where(eq(facilities.id,pt.phcFacilityId))
    .limit(1);

  const ashaWorker = pt.assignedAshaId
    ? (await db
        .select({id: staffUsers.id,fullName: staffUsers.fullName,phoneNo: staffUsers.phoneNo})
        .from(staffUsers)
        .where(eq(staffUsers.id,pt.assignedAshaId))
        .limit(1))[0] ?? null
    : null;

  const [cbacs,screenings,ptRefs,labs,plans,visits,tasks] = await Promise.all([
    db.select().from(cbacAssessments).where(eq(cbacAssessments.patientId,pt.id)).orderBy(desc(cbacAssessments.assessedAt)),
    db.select().from(initialScreenings).where(eq(initialScreenings.patientId,pt.id)).orderBy(desc(initialScreenings.screenedAt)),
    db.select().from(referrals).where(eq(referrals.patientId,pt.id)).orderBy(desc(referrals.createdAt)),
    db.select().from(labConfirmations).where(eq(labConfirmations.patientId,pt.id)).orderBy(desc(labConfirmations.testedAt)),
    db.select().from(treatmentPlans).where(eq(treatmentPlans.patientId,pt.id)).orderBy(desc(treatmentPlans.startedAt)),
    db.select().from(routineFollowupVisits).where(eq(routineFollowupVisits.patientId,pt.id)).orderBy(desc(routineFollowupVisits.visitedAt)),
    db.select().from(dropoutTasks).where(eq(dropoutTasks.patientId,pt.id)).orderBy(desc(dropoutTasks.createdAt)),
  ]);

  const enrichedScreenings = screenings.map((s) => {
    const finalSbp = s.sbp2 ?? s.sbp1;
    const finalDbp = s.dbp2 ?? s.dbp1;
    return {
      ...s,
      finalSbp,
      finalDbp,
      bpCategory: classifyBp(finalSbp,finalDbp),
      rbsCategory: classifyDay1Rbs(s.rbsMgDl),
    };
  });

  const enrichedLabs = labs.map((l) => ({
    ...l,
    glucoseClassification: classifyStage2Glucose({
      fbsMgDl: l.fbsMgDl,
      ppbsMgDl: l.ppbsMgDl,
      hba1cPct: l.hba1cPct ? Number(l.hba1cPct) : null,
    }),
  }));

  return NextResponse.json({
    patient: {
      ...pt,
      age: calculateAge(pt.dob),
      villageName: vRow?.name ?? '',
      taluka: vRow?.taluka ?? '',
      district: vRow?.district ?? 'Belagavi',
      aamFacility: aamFacility ?? null,
      phcFacility: phcFacility ?? null,
      assignedAsha: ashaWorker,
    },
    cbacAssessments: cbacs,
    initialScreenings: enrichedScreenings,
    referrals: ptRefs,
    labConfirmations: enrichedLabs,
    treatmentPlans: plans,
    activeTreatmentPlan: plans.find((p) => p.isActive) ?? null,
    followupVisits: visits,
    dropoutTasks: tasks,
    annualSurveillance: evaluateAnnualSurveillance(labs),
  });
}

export async function PATCH(
  request: Request,
  context: {params: Promise<{id: string}>},
){
  const auth = await requireAnyAuth();
  if(!auth.ok) return auth.response;

  const {id} = await context.params;
  const access = await assertPatientAccess(auth.user,id);
  if(!access.ok) return access.response;

  try {
    const body = await request.json();

    if(auth.user.userType === 'PATIENT'){
      const parsed = patientLanguageSchema.safeParse(body);
      if(!parsed.success){
        return NextResponse.json(
          {error: 'Patients may only update preferredLanguage (en, kn, mr)'},
          {status: 400},
        );
      }
      const [updated] = await db
        .update(patients)
        .set({preferredLanguage: parsed.data.preferredLanguage,updatedAt: new Date()})
        .where(eq(patients.id,id))
        .returning();
      return NextResponse.json({patient: updated});
    }

    const updates: Partial<typeof patients.$inferInsert> = {updatedAt: new Date()};
    if(body.preferredLanguage && ['en','kn','mr'].includes(body.preferredLanguage)){
      updates.preferredLanguage = body.preferredLanguage;
    }
    if(typeof body.phoneNo === 'string' && /^\d{10,15}$/.test(body.phoneNo)){
      updates.phoneNo = body.phoneNo;
    }
    if(body.abhaId !== undefined){
      updates.abhaId = body.abhaId || null;
    }

    const [updated] = await db
      .update(patients)
      .set(updates)
      .where(eq(patients.id,id))
      .returning();

    return NextResponse.json({patient: updated});
  } catch {
    return NextResponse.json({error: 'Unable to update patient details'},{status: 400});
  }
}
