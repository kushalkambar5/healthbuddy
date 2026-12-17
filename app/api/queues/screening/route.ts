import { NextResponse } from 'next/server';
import { and, asc, desc, eq, sql } from 'drizzle-orm';
import { db } from '@/db';
import { cbacAssessments, facilities, patients, villages } from '@/db/schema';
import { getCatchmentCondition, requireStaff } from '@/lib/auth/guard';

export async function GET() {
  const auth = await requireStaff(['ASHA', 'ANM', 'MPW', 'CHO']);
  if (!auth.ok) return auth.response;

  const rows = await db
    .select({
      cbacId: cbacAssessments.id,
      patientId: patients.id,
      fullName: patients.fullName,
      dob: patients.dob,
      sex: patients.sex,
      phoneNo: patients.phoneNo,
      householdCode: patients.householdCode,
      preferredLanguage: patients.preferredLanguage,
      careStatus: patients.careStatus,
      villageId: villages.id,
      villageName: villages.name,
      aamFacilityName: facilities.name,
      ageAtAssessment: cbacAssessments.ageAtAssessment,
      ageScore: cbacAssessments.ageScore,
      tobaccoScore: cbacAssessments.tobaccoScore,
      alcoholScore: cbacAssessments.alcoholScore,
      waistCm: cbacAssessments.waistCm,
      waistScore: cbacAssessments.waistScore,
      physicalActivityScore: cbacAssessments.physicalActivityScore,
      familyHistoryScore: cbacAssessments.familyHistoryScore,
      partBRedFlag: cbacAssessments.partBRedFlag,
      partBSymptomsNotes: cbacAssessments.partBSymptomsNotes,
      cbacScore: cbacAssessments.cbacScore,
      isHighRisk: cbacAssessments.isHighRisk,
      assessedAt: cbacAssessments.assessedAt,
    })
    .from(cbacAssessments)
    .innerJoin(patients, eq(cbacAssessments.patientId, patients.id))
    .innerJoin(villages, eq(patients.villageId, villages.id))
    .innerJoin(facilities, eq(patients.aamFacilityId, facilities.id))
    .where(and(eq(cbacAssessments.screeningCompleted, false), getCatchmentCondition(auth.user)))
    .orderBy(
      desc(cbacAssessments.partBRedFlag),
      desc(cbacAssessments.cbacScore),
      desc(cbacAssessments.ageAtAssessment),
      desc(cbacAssessments.tobaccoScore),
      desc(cbacAssessments.familyHistoryScore),
      desc(cbacAssessments.waistScore),
      sql`(${cbacAssessments.alcoholScore} + ${cbacAssessments.physicalActivityScore}) DESC`,
      asc(cbacAssessments.assessedAt),
    );

  const queue = rows.map((row, idx) => ({
    queuePosition: idx + 1,
    ...row,
    alcoholActivityCombined: row.alcoholScore + row.physicalActivityScore,
    riskBucket: row.isHighRisk ? 'HIGH' : 'LOWER',
  }));

  return NextResponse.json({ queue, total: queue.length });
}
