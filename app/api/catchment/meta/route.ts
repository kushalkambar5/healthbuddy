import {NextResponse} from 'next/server';
import {asc,eq,inArray} from 'drizzle-orm';
import {db} from '@/db';
import {facilities,patients,staffVillageAssignments,villages} from '@/db/schema';
import {requireStaff} from '@/lib/auth/guard';

export async function GET(){
  const auth = await requireStaff();
  if(!auth.ok) return auth.response;

  const staff = auth.user;

  const [myFacility] = await db
    .select()
    .from(facilities)
    .where(eq(facilities.id,staff.facilityId))
    .limit(1);

  const parentPhc = myFacility?.parentPhcId
    ? (await db.select().from(facilities).where(eq(facilities.id,myFacility.parentPhcId)).limit(1))[0] ?? null
    : myFacility?.type === 'PHC'
      ? myFacility
      : null;

  let catchmentVillages: (typeof villages.$inferSelect)[] = [];
  if(staff.role === 'ASHA'){
    if(staff.assignedVillageIds.length > 0){
      catchmentVillages = await db
        .select()
        .from(villages)
        .where(inArray(villages.id,staff.assignedVillageIds))
        .orderBy(asc(villages.name));
    }
  } else if(staff.role === 'ANM' || staff.role === 'MPW' || staff.role === 'CHO'){
    catchmentVillages = await db
      .select()
      .from(villages)
      .where(eq(villages.aamFacilityId,staff.facilityId))
      .orderBy(asc(villages.name));
  } else {
    // LAB_TECH / MO: grab all villages under AAMs linked to this PHC
    const linkedAams = await db
      .select({id: facilities.id})
      .from(facilities)
      .where(eq(facilities.parentPhcId,staff.facilityId));
    const aamIds = linkedAams.map((f) => f.id);
    if(aamIds.length > 0){
      catchmentVillages = await db
        .select()
        .from(villages)
        .where(inArray(villages.aamFacilityId,aamIds))
        .orderBy(asc(villages.name));
    }
  }

  const villageIds = catchmentVillages.map((v) => v.id);
  let stats: {
    villageId: string;
    villageName: string;
    aamFacilityId: string;
    workersCount: number;
    registeredPeopleCount: number;
    activeCareCount: number;
  }[] = [];

  if(villageIds.length > 0){
    // compute village stats directly since schema doesnt have a village_stats view
    const [assigns,pts] = await Promise.all([
      db
        .select({villageId: staffVillageAssignments.villageId,staffId: staffVillageAssignments.staffId})
        .from(staffVillageAssignments)
        .where(inArray(staffVillageAssignments.villageId,villageIds)),
      db
        .select({villageId: patients.villageId,careStatus: patients.careStatus})
        .from(patients)
        .where(inArray(patients.villageId,villageIds)),
    ]);

    const workerSets = new Map<string,Set<string>>();
    for(const a of assigns){
      const s = workerSets.get(a.villageId) ?? new Set<string>();
      s.add(a.staffId);
      workerSets.set(a.villageId,s);
    }

    const ptCounts = new Map<string,{total: number; active: number}>();
    for(const p of pts){
      const c = ptCounts.get(p.villageId) ?? {total: 0,active: 0};
      c.total++;
      if(p.careStatus === 'ACTIVE_CARE') c.active++;
      ptCounts.set(p.villageId,c);
    }

    stats = catchmentVillages.map((v) => {
      const c = ptCounts.get(v.id);
      return {
        villageId: v.id,
        villageName: v.name,
        aamFacilityId: v.aamFacilityId,
        workersCount: workerSets.get(v.id)?.size ?? 0,
        registeredPeopleCount: c?.total ?? 0,
        activeCareCount: c?.active ?? 0,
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
    facility: myFacility ?? null,
    parentPhc,
    villages: catchmentVillages,
    villageStats: stats,
  });
}
