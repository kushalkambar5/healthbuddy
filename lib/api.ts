import { NextResponse } from 'next/server';
import { and, eq, inArray } from 'drizzle-orm';
import type { z } from 'zod';
import { db } from '@/db';
import { cbacAssessments, dropoutTasks, referrals } from '@/db/schema';
import { computeAgeScore, computeWaistScore, evaluateCbac, type SexType } from '@/lib/clinical/scoring';
import { addHours, generateReferralCode } from '@/lib/helpers';

export type DbTx = Parameters<Parameters<typeof db.transaction>[0]>[0];
export type DropoutTaskType = (typeof dropoutTasks.$inferSelect)['taskType'];

export async function parseJsonBody<T>(
  request: Request,
  schema: z.ZodType<T>,
  fallbackError: string,
): Promise<{ ok: true; data: T } | { ok: false; response: NextResponse }> {
  const body = await request.json();
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? fallbackError },
        { status: 400 },
      ),
    };
  }
  return { ok: true, data: parsed.data };
}

export async function insertCbacWithRedFlagReferral(
  tx: DbTx,
  input: {
    patientId: string;
    assessedBy: string;
    age: number;
    sex: SexType;
    fromFacilityId: string;
    targetFacilityId: string;
    cbac: {
      tobaccoScore: 0 | 1 | 2;
      alcoholScore: 0 | 1;
      waistCm?: number | null;
      waistScore?: 0 | 1 | 2;
      physicalActivityScore: 0 | 1;
      familyHistoryScore: 0 | 2;
      partBRedFlag: boolean;
      partBSymptomsNotes?: string | null;
      additionalDetails?: string | null;
    };
    defaultRedFlagReason: string;
  },
) {
  const ageScore = computeAgeScore(input.age);
  const waistScore = input.cbac.waistCm != null
    ? computeWaistScore(input.sex, input.cbac.waistCm)
    : (input.cbac.waistScore ?? 0);

  const evalRes = evaluateCbac({
    ageScore,
    tobaccoScore: input.cbac.tobaccoScore,
    alcoholScore: input.cbac.alcoholScore,
    waistScore,
    physicalActivityScore: input.cbac.physicalActivityScore,
    familyHistoryScore: input.cbac.familyHistoryScore,
    partBRedFlag: input.cbac.partBRedFlag,
  });

  const [cbac] = await tx
    .insert(cbacAssessments)
    .values({
      patientId: input.patientId,
      assessedBy: input.assessedBy,
      ageAtAssessment: input.age,
      ageScore,
      tobaccoScore: input.cbac.tobaccoScore,
      alcoholScore: input.cbac.alcoholScore,
      waistCm: input.cbac.waistCm != null ? input.cbac.waistCm.toFixed(1) : null,
      waistScore,
      physicalActivityScore: input.cbac.physicalActivityScore,
      familyHistoryScore: input.cbac.familyHistoryScore,
      partBRedFlag: input.cbac.partBRedFlag,
      partBSymptomsNotes: input.cbac.partBSymptomsNotes || null,
      additionalDetails: input.cbac.additionalDetails || null,
      cbacScore: evalRes.totalScore,
      isHighRisk: evalRes.isHighRisk,
      screeningCompleted: false,
    })
    .returning();

  let referral: typeof referrals.$inferSelect | null = null;
  if (input.cbac.partBRedFlag) {
    const [created] = await tx
      .insert(referrals)
      .values({
        referralCode: generateReferralCode('HB-REF'),
        patientId: input.patientId,
        cbacAssessmentId: cbac.id,
        fromFacilityId: input.fromFacilityId,
        targetFacilityId: input.targetFacilityId,
        createdBy: input.assessedBy,
        urgencyTier: 2,
        reason: `CBAC Part B Red Flag: ${input.cbac.partBSymptomsNotes || input.defaultRedFlagReason}`,
        slaDueAt: addHours(24),
        status: 'PENDING',
      })
      .returning();
    referral = created;
  }

  return { cbac, referral };
}

export async function resolveOpenDropoutTasks(
  tx: DbTx,
  input: {
    patientId: string;
    taskTypes: DropoutTaskType[];
    resolvedBy: string;
    outreachNotes: string;
  },
) {
  const now = new Date();
  return tx
    .update(dropoutTasks)
    .set({
      status: 'RE_ENGAGED',
      resolvedBy: input.resolvedBy,
      resolvedAt: now,
      outreachNotes: input.outreachNotes,
      updatedAt: now,
    })
    .where(and(
      eq(dropoutTasks.patientId, input.patientId),
      inArray(dropoutTasks.taskType, input.taskTypes),
      eq(dropoutTasks.status, 'OPEN'),
    ))
    .returning({ id: dropoutTasks.id });
}
