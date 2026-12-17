import { NextResponse } from 'next/server';
import { asc, eq, inArray } from 'drizzle-orm';
import { db } from '@/db';
import { facilities, patients, staffVillageAssignments, villages } from '@/db/schema';
import { requireStaff } from '@/lib/auth/guard';

export async function GET() {
  const auth = await requireStaff();
  if (!auth.ok) return auth.response;

  const staff = auth.user;

  const [facility] = await db
    .select()
    .from(facilities)
    .where(eq(facilities.id, staff.facilityId))
    .limit(1);

  const parentPhc = facility?.parentPhcId
    ? (await db.select().from(facilities).where(eq(facilities.id, facility.parentPhcId)).limit(1))[0] ?? null
    : facility?.type === 'PHC'
      ? facility
      : null;

  let catchmentVillages: (typeof villages.$inferSelect)[] = [];
  if (staff.role === 'ASHA') {
    if (staff.assignedVillageIds.length > 0) {
      catchmentVillages = await db
        .select()
        .from(villages)
        .where(inArray(villages.id, staff.assignedVillageIds))
        .orderBy(asc(villages.name));
    }
  } else if (staff.role === 'ANM' || staff.role === 'MPW' || staff.role === 'CHO') {
    catchmentVillages = await db
      .select()
      .from(villages)
      .where(eq(villages.aamFacilityId, staff.facilityId))
      .orderBy(asc(villages.name));
  } else {
    // LAB_TECH / MO cover every village under AAMs linked to their PHC
    const linkedAams = await db
      .select({ id: facilities.id })
      .from(facilities)
      .where(eq(facilities.parentPhcId, staff.facilityId));
    const aamIds = linkedAams.map((f) => f.id);
    if (aamIds.length > 0) {
      catchmentVillages = await db
        .select()
        .from(villages)
        .where(inArray(villages.aamFacilityId, aamIds))
        .orderBy(asc(villages.name));
    }
  }

  const villageIds = catchmentVillages.map((v) => v.id);
  let villageStats: {
    villageId: string;
    villageName: string;
    aamFacilityId: string;
    workersCount: number;
    registeredPeopleCount: number;
    activeCareCount: number;
  }[] = [];

  if (villageIds.length > 0) {
    const [assignments, ptRows] = await Promise.all([
      db
        .select({ villageId: staffVillageAssignments.villageId, staffId: staffVillageAssignments.staffId })
        .from(staffVillageAssignments)
        .where(inArray(staffVillageAssignments.villageId, villageIds)),
      db
        .select({ villageId: patients.villageId, careStatus: patients.careStatus })
        .from(patients)
        .where(inArray(patients.villageId, villageIds)),
    ]);

    const workersByVillage = new Map<string, Set<string>>();
    for (const row of assignments) {
      const set = workersByVillage.get(row.villageId) ?? new Set<string>();
      set.add(row.staffId);
      workersByVillage.set(row.villageId, set);
    }

    const countsByVillage = new Map<string, { total: number; active: number }>();
    for (const pt of ptRows) {
      const count = countsByVillage.get(pt.villageId) ?? { total: 0, active: 0 };
      count.total++;
      if (pt.careStatus === 'ACTIVE_CARE') count.active++;
      countsByVillage.set(pt.villageId, count);
    }

    villageStats = catchmentVillages.map((v) => {
      const counts = countsByVillage.get(v.id);
      return {
        villageId: v.id,
        villageName: v.name,
        aamFacilityId: v.aamFacilityId,
        workersCount: workersByVillage.get(v.id)?.size ?? 0,
        registeredPeopleCount: counts?.total ?? 0,
        activeCareCount: counts?.active ?? 0,
      };
    });
  }

  return NextResponse.json({
    staff: {
      id: staff.id,
      name: staff.name,
      role: staff.role,
      facilityId: staff.facilityId,
      facilityName: staff.facilityName,
      facilityType: staff.facilityType,
    },
    facility: facility ?? null,
    parentPhc,
    villages: catchmentVillages,
    villageStats,
  });
}
