import { NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { db } from '@/db';
import { facilities, patients, villages } from '@/db/schema';
import { patientLookupSchema } from '@/lib/schemas';

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Request body must be valid JSON' }, { status: 400 });
  }

  const parsed = patientLookupSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Enter a valid phone number' },
      { status: 400 },
    );
  }

  const { phoneNo, dob } = parsed.data;

  try {
    // Families share one phone number, so fetch all members on this number once
    const household = await db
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

    const matches = dob ? household.filter((m) => m.dob === dob) : household;

    if (matches.length === 0) {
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
      matched: matches,
      householdMembers: household,
      isSharedPhone: household.length > 1,
    });
  } catch (err) {
    console.error('Patient lookup failed:', err);
    return NextResponse.json({ error: 'Failed to look up patient profile' }, { status: 500 });
  }
}
