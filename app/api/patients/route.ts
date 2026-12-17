import {NextResponse} from 'next/server';
import {and,desc,eq,ilike,inArray,or} from 'drizzle-orm';
import {db} from '@/db';
import {
  cbacAssessments,
  facilities,
  initialScreenings,
  patients,
  referrals,
  staffUsers,
  staffVillageAssignments,
  treatmentPlans,
  villages,
} from '@/db/schema';
import {getCatchmentCondition,requireStaff} from '@/lib/auth/guard';
import {computeAgeScore,computeWaistScore} from '@/lib/clinical/scoring';
import {calculateAge,generateReferralCode} from '@/lib/helpers';
import {createPatientSchema} from '@/lib/schemas';

export async function GET(request: Request){
  const auth = await requireStaff();
  if(!auth.ok) return auth.response;

  const {searchParams} = new URL(request.url);
  const status = searchParams.get('status')?.trim();
  const villageId = searchParams.get('villageId')?.trim();
  const search = searchParams.get('search')?.trim();
  const limitParam = Number(searchParams.get('limit') ?? '100');
  const limit = Number.isFinite(limitParam) ? Math.min(Math.max(limitParam,1),250) : 100;

  const conds = [getCatchmentCondition(auth.user)];

  if(status && status !== 'ALL'){
    conds.push(eq(patients.careStatus,status as (typeof patients.$inferSelect)['careStatus']));
  }
  if(villageId && villageId !== 'ALL'){
    conds.push(eq(patients.villageId,villageId));
  }
  if(search){
    const pat = `%${search}%`;
    const searchCond = or(
      ilike(patients.fullName,pat),
      ilike(patients.phoneNo,pat),
      ilike(patients.householdCode,pat),
    );
    if(searchCond) conds.push(searchCond);
  }

  const rows = await db
    .select({
      id: patients.id,
      fullName: patients.fullName,
      dob: patients.dob,
      sex: patients.sex,
      phoneNo: patients.phoneNo,
      abhaId: patients.abhaId,
      householdCode: patients.householdCode,
      villageId: patients.villageId,
      villageName: villages.name,
      aamFacilityId: patients.aamFacilityId,
      phcFacilityId: patients.phcFacilityId,
      preferredLanguage: patients.preferredLanguage,
      careStatus: patients.careStatus,
      hasHypertension: patients.hasHypertension,
      hasDiabetes: patients.hasDiabetes,
      createdAt: patients.createdAt,
    })
    .from(patients)
    .innerJoin(villages,eq(patients.villageId,villages.id))
    .where(and(...conds))
    .orderBy(desc(patients.createdAt))
    .limit(limit);

  const pIds = rows.map((r) => r.id);
  const cbacMap = new Map<string,{
    cbacScore: number;
    isHighRisk: boolean;
    partBRedFlag: boolean;
    screeningCompleted: boolean;
    assessedAt: Date;
  }>();
  const scrMap = new Map<string,{
    finalSbp: number;
    finalDbp: number;
    rbsMgDl: number;
    screenedAt: Date;
  }>();
  const planMap = new Map<string,{nextFollowupDueDate: string; refillDays: number}>();

  if(pIds.length > 0){
    const cbacs = await db
      .select()
      .from(cbacAssessments)
      .where(inArray(cbacAssessments.patientId,pIds))
      .orderBy(desc(cbacAssessments.assessedAt));
    for(const c of cbacs){
      if(!cbacMap.has(c.patientId)){
        cbacMap.set(c.patientId,{
          cbacScore: c.cbacScore,
          isHighRisk: c.isHighRisk,
          partBRedFlag: c.partBRedFlag,
          screeningCompleted: c.screeningCompleted,
          assessedAt: c.assessedAt,
        });
      }
    }

    const screenings = await db
      .select()
      .from(initialScreenings)
      .where(inArray(initialScreenings.patientId,pIds))
      .orderBy(desc(initialScreenings.screenedAt));
    for(const s of screenings){
      if(!scrMap.has(s.patientId)){
        scrMap.set(s.patientId,{
          finalSbp: s.sbp2 ?? s.sbp1,
          finalDbp: s.dbp2 ?? s.dbp1,
          rbsMgDl: s.rbsMgDl,
          screenedAt: s.screenedAt,
        });
      }
    }

    const plans = await db
      .select()
      .from(treatmentPlans)
      .where(and(inArray(treatmentPlans.patientId,pIds),eq(treatmentPlans.isActive,true)));
    for(const pl of plans){
      planMap.set(pl.patientId,{
        nextFollowupDueDate: pl.nextFollowupDueDate,
        refillDays: pl.refillDays,
      });
    }
  }

  const out = rows.map((r) => ({
    ...r,
    age: calculateAge(r.dob),
    latestCbac: cbacMap.get(r.id) ?? null,
    latestScreening: scrMap.get(r.id) ?? null,
    activePlan: planMap.get(r.id) ?? null,
  }));

  return NextResponse.json({patients: out});
}

export async function POST(request: Request){
  const auth = await requireStaff(['ASHA','ANM','CHO']);
  if(!auth.ok) return auth.response;

  try {
    const body = await request.json();
    const parsed = createPatientSchema.safeParse(body);
    if(!parsed.success){
      return NextResponse.json(
        {error: parsed.error.issues[0]?.message ?? 'Invalid patient payload'},
        {status: 400},
      );
    }

    const data = parsed.data;
    const age = calculateAge(data.dob);
    if(age < 30 || age > 120){
      return NextResponse.json(
        {error: 'Only adults aged 30 to 120 years are eligible under NP-NCD Population-Based Screening.'},
        {status: 400},
      );
    }

    const [vRow] = await db
      .select({
        villageId: villages.id,
        villageName: villages.name,
        aamFacilityId: villages.aamFacilityId,
        aamName: facilities.name,
        parentPhcId: facilities.parentPhcId,
      })
      .from(villages)
      .innerJoin(facilities,eq(villages.aamFacilityId,facilities.id))
      .where(eq(villages.id,data.villageId))
      .limit(1);

    if(!vRow){
      return NextResponse.json({error: 'Village not found'},{status: 404});
    }

    if(auth.user.role === 'ASHA' && !auth.user.assignedVillageIds.includes(vRow.villageId)){
      return NextResponse.json({error: 'Forbidden: village is outside your ASHA catchment'},{status: 403});
    }
    if((auth.user.role === 'ANM' || auth.user.role === 'CHO') && vRow.aamFacilityId !== auth.user.facilityId){
      return NextResponse.json({error: 'Forbidden: village is outside your AAM catchment'},{status: 403});
    }

    const phcFacilityId = vRow.parentPhcId ?? vRow.aamFacilityId;

    let assignedAshaId: string | null = auth.user.role === 'ASHA' ? auth.user.id : null;
    if(!assignedAshaId){
      const [ashaAssign] = await db
        .select({staffId: staffVillageAssignments.staffId})
        .from(staffVillageAssignments)
        .innerJoin(staffUsers,eq(staffVillageAssignments.staffId,staffUsers.id))
        .where(and(eq(staffVillageAssignments.villageId,vRow.villageId),eq(staffUsers.role,'ASHA')))
        .limit(1);
      assignedAshaId = ashaAssign?.staffId ?? null;
    }

    const res = await db.transaction(async (tx) => {
      const initialStatus = data.cbac?.partBRedFlag === true ? 'SUSPECTED' : 'UNSCREENED';

      const [pt] = await tx
        .insert(patients)
        .values({
          fullName: data.fullName,
          dob: data.dob,
          sex: data.sex,
          phoneNo: data.phoneNo,
          abhaId: data.abhaId || null,
          householdCode: data.householdCode || null,
          villageId: vRow.villageId,
          assignedAshaId,
          aamFacilityId: vRow.aamFacilityId,
          phcFacilityId,
          preferredLanguage: data.preferredLanguage,
          careStatus: initialStatus,
          registeredBy: auth.user.id,
        })
        .returning();

      let cbac: typeof cbacAssessments.$inferSelect | null = null;
      let referral: typeof referrals.$inferSelect | null = null;

      if(data.cbac){
        const ageScore = computeAgeScore(age);
        const waistScore = data.cbac.waistCm != null
          ? computeWaistScore(data.sex,data.cbac.waistCm)
          : (data.cbac.waistScore ?? 0);

        // calcualte cbac score here since schema doesnt auto generate it
        const cbacScore =
          ageScore +
          data.cbac.tobaccoScore +
          data.cbac.alcoholScore +
          waistScore +
          data.cbac.physicalActivityScore +
          data.cbac.familyHistoryScore;

        const [insertedCbac] = await tx
          .insert(cbacAssessments)
          .values({
            patientId: pt.id,
            assessedBy: auth.user.id,
            ageAtAssessment: age,
            ageScore,
            tobaccoScore: data.cbac.tobaccoScore,
            alcoholScore: data.cbac.alcoholScore,
            waistCm: data.cbac.waistCm != null ? data.cbac.waistCm.toFixed(1) : null,
            waistScore,
            physicalActivityScore: data.cbac.physicalActivityScore,
            familyHistoryScore: data.cbac.familyHistoryScore,
            partBRedFlag: data.cbac.partBRedFlag,
            partBSymptomsNotes: data.cbac.partBSymptomsNotes || null,
            additionalDetails: data.cbac.additionalDetails || null,
            cbacScore,
            isHighRisk: cbacScore > 4,
            screeningCompleted: false,
          })
          .returning();

        cbac = insertedCbac;

        if(data.cbac.partBRedFlag){
          const slaDueAt = new Date(Date.now() + 24 * 3600 * 1000);
          const [insertedRef] = await tx
            .insert(referrals)
            .values({
              referralCode: generateReferralCode('HB-REF'),
              patientId: pt.id,
              cbacAssessmentId: insertedCbac.id,
              fromFacilityId: vRow.aamFacilityId,
              targetFacilityId: phcFacilityId,
              createdBy: auth.user.id,
              urgencyTier: 2,
              reason: `CBAC Part B Red Flag: ${data.cbac.partBSymptomsNotes || 'Urgent symptoms reported during household CBAC'}`,
              slaDueAt,
              status: 'PENDING',
            })
            .returning();
          referral = insertedRef;
        }
      }

      return {
        patient: pt,
        cbac,
        referral,
        villageName: vRow.villageName,
        aamName: vRow.aamName,
      };
    });

    return NextResponse.json(res,{status: 201});
  } catch(err){
    console.error('Create patient error:',err);
    return NextResponse.json(
      {error: 'Unable to register patient (check duplicate ABHA ID or inputs)'},
      {status: 500},
    );
  }
}
