import { NextResponse } from 'next/server';
import { asc, eq, inArray } from 'drizzle-orm';
import { db } from '@/db';
import { facilities, patients, staffUsers, villages } from '@/db/schema';

export async function GET() {
  if (process.env.ENABLE_DEMO_LOGIN !== 'true') {
    return NextResponse.json({ enabled: false, staff: [], patients: [] });
  }

  const [staff, samplePatients] = await Promise.all([
    db
      .select({
        id: staffUsers.id,
        fullName: staffUsers.fullName,
        role: staffUsers.role,
        phoneNo: staffUsers.phoneNo,
        facilityName: facilities.name,
      })
      .from(staffUsers)
      .innerJoin(facilities, eq(staffUsers.facilityId, facilities.id))
      .orderBy(asc(staffUsers.phoneNo)),
    db
      .select({
        id: patients.id,
        fullName: patients.fullName,
        phoneNo: patients.phoneNo,
        dob: patients.dob,
        careStatus: patients.careStatus,
        villageName: villages.name,
      })
      .from(patients)
      .innerJoin(villages, eq(patients.villageId, villages.id))
      .where(inArray(patients.phoneNo, ['9845011223', '9845001017', '9845001018']))
      .orderBy(asc(patients.fullName)),
  ]);

  return NextResponse.json({
    enabled: true,
    staff,
    patients: samplePatients,
  });
}
