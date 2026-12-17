import {NextResponse} from 'next/server';
import {eq} from 'drizzle-orm';
import {db} from '@/db';
import {cbacAssessments,patients,referrals} from '@/db/schema';
import {assertPatientAccess,requireStaff} from '@/lib/auth/guard';
import {computeAgeScore,computeWaistScore} from '@/lib/clinical/scoring';
import {calculateAge,generateReferralCode} from '@/lib/helpers';
import {createCbacSchema} from '@/lib/schemas';

export async function POST(request: Request){
  const auth = await requireStaff(['ASHA','ANM','CHO']);
  if(!auth.ok) return auth.response;

  try {
    const body = await request.json();
    const parsed = createCbacSchema.safeParse(body);
    if(!parsed.success){
      return NextResponse.json(
        {error: parsed.error.issues[0]?.message ?? 'Invalid CBAC payload'},
        {status: 400},
      );
    }

    const data = parsed.data;
    const access = await assertPatientAccess(auth.user,data.patientId);
    if(!access.ok) return access.response;

    const pt = access.patient;
    const age = calculateAge(pt.dob);
    const ageScore = computeAgeScore(age);
    const waistScore = data.waistCm != null
      ? computeWaistScore(pt.sex,data.waistCm)
      : (data.waistScore ?? 0);

    // calcualte cbac score here since schema doesnt auto generate it
    const cbacScore =
      ageScore +
      data.tobaccoScore +
      data.alcoholScore +
      waistScore +
      data.physicalActivityScore +
      data.familyHistoryScore;

    const res = await db.transaction(async (tx) => {
      const [cbac] = await tx
        .insert(cbacAssessments)
        .values({
          patientId: pt.id,
          assessedBy: auth.user.id,
          ageAtAssessment: age,
          ageScore,
          tobaccoScore: data.tobaccoScore,
          alcoholScore: data.alcoholScore,
          waistCm: data.waistCm != null ? data.waistCm.toFixed(1) : null,
          waistScore,
          physicalActivityScore: data.physicalActivityScore,
          familyHistoryScore: data.familyHistoryScore,
          partBRedFlag: data.partBRedFlag,
          partBSymptomsNotes: data.partBSymptomsNotes || null,
          additionalDetails: data.additionalDetails || null,
          cbacScore,
          isHighRisk: cbacScore > 4,
          screeningCompleted: false,
        })
        .returning();

      let referral: typeof referrals.$inferSelect | null = null;
      if(data.partBRedFlag){
        await tx
          .update(patients)
          .set({careStatus: 'SUSPECTED',updatedAt: new Date()})
          .where(eq(patients.id,pt.id));

        const [createdRef] = await tx
          .insert(referrals)
          .values({
            referralCode: generateReferralCode('HB-REF'),
            patientId: pt.id,
            cbacAssessmentId: cbac.id,
            fromFacilityId: pt.aamFacilityId,
            targetFacilityId: pt.phcFacilityId,
            createdBy: auth.user.id,
            urgencyTier: 2,
            reason: `CBAC Part B Red Flag: ${data.partBSymptomsNotes || 'Urgent symptoms reported'}`,
            slaDueAt: new Date(Date.now() + 24 * 3600 * 1000),
            status: 'PENDING',
          })
          .returning();
        referral = createdRef;
      }

      return {cbac,referral};
    });

    return NextResponse.json(res,{status: 201});
  } catch(err){
    console.error('Create CBAC error:',err);
    return NextResponse.json({error: 'Unable to record CBAC assessment'},{status: 500});
  }
}
