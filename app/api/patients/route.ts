import { NextResponse } from 'next/server';
import { and, desc, eq, ilike, inArray, or } from 'drizzle-orm';
import { db } from '@/db';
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
import { insertCbacWithRedFlagReferral, parseJsonBody } from '@/lib/api';
import { getCatchmentCondition, requireStaff } from '@/lib/auth/guard';
import { calculateAge, getEffectiveBp, indexFirstBy } from '@/lib/helpers';
import { createPatientSchema } from '@/lib/schemas';

export async function GET(request: Request) {
  const auth = await requireStaff();
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(request.url);
  const status = searchParams.get('status')?.trim();
  const villageId = searchParams.get('villageId')?.trim();
  const search = searchParams.get('search')?.trim();
  const limitParam = Number(searchParams.get('limit') ?? '100');
  const limit = Number.isFinite(limitParam) ? Math.min(Math.max(limitParam, 1), 250) : 100;

  const conds = [getCatchmentCondition(auth.user)];

  if (status && status !== 'ALL') {
    conds.push(eq(patients.careStatus, status as (typeof patients.$inferSelect)['careStatus']));
  }
  if (villageId && villageId !== 'ALL') {
    conds.push(eq(patients.villageId, villageId));
  }
  if (search) {
    const pat = `%${search}%`;
    const searchCond = or(
      ilike(patients.fullName, pat),
      ilike(patients.phoneNo, pat),
      ilike(patients.householdCode, pat),
    );
    if (searchCond) conds.push(searchCond);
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
    .innerJoin(villages, eq(patients.villageId, villages.id))
    .where(and(...conds))
    .orderBy(desc(patients.createdAt))
    .limit(limit);

  const pIds = rows.map((r) => r.id);
  let cbacMap = new Map<string, typeof cbacAssessments.$inferSelect>();
  let scrMap = new Map<string, typeof initialScreenings.$inferSelect>();
  let planMap = new Map<string, typeof treatmentPlans.$inferSelect>();

  if (pIds.length > 0) {
    const [cbacs, screenings, plans] = await Promise.all([
      db.select().from(cbacAssessments).where(inArray(cbacAssessments.patientId, pIds)).orderBy(desc(cbacAssessments.assessedAt)),
      db.select().from(initialScreenings).where(inArray(initialScreenings.patientId, pIds)).orderBy(desc(initialScreenings.screenedAt)),
      db.select().from(treatmentPlans).where(and(inArray(treatmentPlans.patientId, pIds), eq(treatmentPlans.isActive, true))),
    ]);

    cbacMap = indexFirstBy(cbacs, (c) => c.patientId);
    scrMap = indexFirstBy(screenings, (s) => s.patientId);
    planMap = indexFirstBy(plans, (pl) => pl.patientId);
  }

  const out = rows.map((r) => {
    const c = cbacMap.get(r.id);
    const s = scrMap.get(r.id);
    const pl = planMap.get(r.id);
    return {
      ...r,
      age: calculateAge(r.dob),
      latestCbac: c
        ? {
            cbacScore: c.cbacScore,
            isHighRisk: c.isHighRisk,
            partBRedFlag: c.partBRedFlag,
            screeningCompleted: c.screeningCompleted,
            assessedAt: c.assessedAt,
          }
        : null,
      latestScreening: s
        ? {
            ...getEffectiveBp(s),
            rbsMgDl: s.rbsMgDl,
            screenedAt: s.screenedAt,
          }
        : null,
      activePlan: pl
        ? { nextFollowupDueDate: pl.nextFollowupDueDate, refillDays: pl.refillDays }
        : null,
    };
  });

  return NextResponse.json({ patients: out });
}

export async function POST(request: Request) {
  const auth = await requireStaff(['ASHA', 'ANM', 'CHO']);
  if (!auth.ok) return auth.response;

  try {
    const parsed = await parseJsonBody(request, createPatientSchema, 'Invalid patient details');
    if (!parsed.ok) return parsed.response;

    const data = parsed.data;
    const age = calculateAge(data.dob);
    if (age < 30 || age > 120) {
      return NextResponse.json(
        { error: 'Patients must be 30 to 120 years old for NP-NCD screening.' },
        { status: 400 },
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
      .innerJoin(facilities, eq(villages.aamFacilityId, facilities.id))
      .where(eq(villages.id, data.villageId))
      .limit(1);

    if (!vRow) {
      return NextResponse.json({ error: 'Village not found' }, { status: 404 });
    }

    if (auth.user.role === 'ASHA' && !auth.user.assignedVillageIds.includes(vRow.villageId)) {
      return NextResponse.json({ error: 'Village is outside your ASHA catchment' }, { status: 403 });
    }
    if ((auth.user.role === 'ANM' || auth.user.role === 'CHO') && vRow.aamFacilityId !== auth.user.facilityId) {
      return NextResponse.json({ error: 'Village is outside your AAM catchment' }, { status: 403 });
    }

    const phcFacilityId = vRow.parentPhcId ?? vRow.aamFacilityId;

    let assignedAshaId: string | null = auth.user.role === 'ASHA' ? auth.user.id : null;
    if (!assignedAshaId) {
      const [ashaAssign] = await db
        .select({ staffId: staffVillageAssignments.staffId })
        .from(staffVillageAssignments)
        .innerJoin(staffUsers, eq(staffVillageAssignments.staffId, staffUsers.id))
        .where(and(eq(staffVillageAssignments.villageId, vRow.villageId), eq(staffUsers.role, 'ASHA')))
        .limit(1);
      assignedAshaId = ashaAssign?.staffId ?? null;
    }

    const res = await db.transaction(async (tx) => {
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
          careStatus: data.cbac?.partBRedFlag ? 'SUSPECTED' : 'UNSCREENED',
          registeredBy: auth.user.id,
        })
        .returning();

      let cbac: typeof cbacAssessments.$inferSelect | null = null;
      let referral: typeof referrals.$inferSelect | null = null;

      if (data.cbac) {
        const created = await insertCbacWithRedFlagReferral(tx, {
          patientId: pt.id,
          assessedBy: auth.user.id,
          age,
          sex: data.sex,
          fromFacilityId: vRow.aamFacilityId,
          targetFacilityId: phcFacilityId,
          cbac: data.cbac,
          defaultRedFlagReason: 'Urgent symptoms reported during household CBAC',
        });
        cbac = created.cbac;
        referral = created.referral;
      }

      return {
        patient: pt,
        cbac,
        referral,
        villageName: vRow.villageName,
        aamName: vRow.aamName,
      };
    });

    return NextResponse.json(res, { status: 201 });
  } catch (err) {
    console.error('Create patient error:', err);
    return NextResponse.json(
      { error: 'Could not register patient. Check for duplicate ABHA ID or invalid fields.' },
      { status: 500 },
    );
  }
}
