import {NextResponse} from 'next/server';
import {and,eq} from 'drizzle-orm';
import {db} from '@/db';
import {cbacAssessments,facilities,initialScreenings,patients,referrals} from '@/db/schema';
import {assertPatientAccess,requireStaff} from '@/lib/auth/guard';
import {evaluateInitialScreening} from '@/lib/clinical/scoring';
import {generateReferralCode} from '@/lib/helpers';
import {createScreeningSchema} from '@/lib/schemas';

export async function POST(request: Request){
  const auth = await requireStaff(['ANM','MPW','CHO']);
  if(!auth.ok) return auth.response;

  try {
    const body = await request.json();
    const parsed = createScreeningSchema.safeParse(body);
    if(!parsed.success){
      return NextResponse.json(
        {error: parsed.error.issues[0]?.message ?? 'Invalid screening measurements'},
        {status: 400},
      );
    }

    const data = parsed.data;
    const access = await assertPatientAccess(auth.user,data.patientId);
    if(!access.ok) return access.response;

    const pt = access.patient;
    const evalRes = evaluateInitialScreening({
      sbp1: data.sbp1,
      dbp1: data.dbp1,
      sbp2: data.sbp2 ?? null,
      dbp2: data.dbp2 ?? null,
      rbsMgDl: data.rbsMgDl,
      hasEmergencySymptoms: data.hasEmergencySymptoms,
    });

    const targetFacilityId = evalRes.targetFacilityLevel === 'PHC'
      ? pt.phcFacilityId
      : pt.aamFacilityId;

    const [targetFacility] = await db
      .select({id: facilities.id,name: facilities.name})
      .from(facilities)
      .where(eq(facilities.id,targetFacilityId))
      .limit(1);

    const res = await db.transaction(async (tx) => {
      const [scr] = await tx
        .insert(initialScreenings)
        .values({
          patientId: pt.id,
          cbacAssessmentId: data.cbacAssessmentId ?? null,
          screenedBy: auth.user.id,
          facilityId: auth.user.facilityId,
          sbp1: data.sbp1,
          dbp1: data.dbp1,
          sbp2: data.sbp2 ?? null,
          dbp2: data.dbp2 ?? null,
          pulseBpm: data.pulseBpm ?? null,
          rbsMgDl: data.rbsMgDl,
          hasEmergencySymptoms: data.hasEmergencySymptoms,
          notes: data.notes ?? null,
        })
        .returning();

      await tx
        .update(cbacAssessments)
        .set({screeningCompleted: true,updatedAt: new Date()})
        .where(
          data.cbacAssessmentId
            ? eq(cbacAssessments.id,data.cbacAssessmentId)
            : and(eq(cbacAssessments.patientId,pt.id),eq(cbacAssessments.screeningCompleted,false)),
        );

      // dont overwrite status if already in active care
      if(pt.careStatus !== 'ACTIVE_CARE'){
        await tx
          .update(patients)
          .set({careStatus: evalRes.nextCareStatus,updatedAt: new Date()})
          .where(eq(patients.id,pt.id));
      }

      let referral: typeof referrals.$inferSelect | null = null;
      if(evalRes.needsReferral && evalRes.urgencyTier !== null && evalRes.slaDueAt !== null){
        const [insertedRef] = await tx
          .insert(referrals)
          .values({
            referralCode: generateReferralCode('HB-REF'),
            patientId: pt.id,
            screeningId: scr.id,
            cbacAssessmentId: data.cbacAssessmentId ?? null,
            fromFacilityId: auth.user.facilityId,
            targetFacilityId,
            createdBy: auth.user.id,
            urgencyTier: evalRes.urgencyTier,
            reason: evalRes.reason,
            slaDueAt: evalRes.slaDueAt,
            status: 'PENDING',
          })
          .returning();
        referral = insertedRef;
      }

      return {
        screening: scr,
        clinicalOutcome: evalRes,
        referral,
        targetFacilityName: targetFacility?.name ?? 'Assigned Health Facility',
      };
    });

    return NextResponse.json(res,{status: 201});
  } catch(err){
    console.error('Create screening error:',err);
    return NextResponse.json({error: 'Unable to save initial screening'},{status: 500});
  }
}
