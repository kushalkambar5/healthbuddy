import { NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { db } from '@/db';
import { facilities, patients, villages } from '@/db/schema';
import { parseJsonBody } from '@/lib/api';
import { patientLookupSchema } from '@/lib/schemas';

export async function POST(request: Request) {
  try {
    const parsed = await parseJsonBody(request, patientLookupSchema, 'Invalid phone number');
    if (!parsed.ok) return parsed.response;

    const { phoneNo, dob } = parsed.data;

    // Families share one phone number, so fetch all members on this number once
    const allOnPhone = await db
      .select({
        id: patients.id,
        fullName: patients.fullName,
        dob: patients.dob,
        sex: patients.sex,
        careStatus: patients.careStatus,
        villageName: villages.name,
        aamName: facilities.name,
      })
      .from(patients)
      .innerJoin(villages, eq(patients.villageId, villages.id))
      .innerJoin(facilities, eq(patients.aamFacilityId, facilities.id))
      .where(eq(patients.phoneNo, phoneNo));

    const members = dob ? allOnPhone.filter((m) => m.dob === dob) : allOnPhone;

    if (members.length === 0) {
      return NextResponse.json(
        {
          error: dob
            ? 'No household member found matching this phone number and date of birth.'
            : 'No patient profile found for this phone number.',
        },
        { status: 404 },
      );
    }

    return NextResponse.json({
      matched: members,
      householdMembers: allOnPhone,
      isSharedPhone: allOnPhone.length > 1,
    });
  } catch (err) {
    console.error('Patient lookup error:', err);
    return NextResponse.json({ error: 'Could not look up patient profile' }, { status: 500 });
  }
}
