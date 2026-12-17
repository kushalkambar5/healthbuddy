import {NextResponse} from 'next/server';
import {and,eq} from 'drizzle-orm';
import {db} from '@/db';
import {facilities,patients,villages} from '@/db/schema';
import {patientLookupSchema} from '@/lib/schemas';

export async function POST(request: Request){
  try {
    const body = await request.json();
    const parsed = patientLookupSchema.safeParse(body);
    if(!parsed.success){
      return NextResponse.json(
        {error: parsed.error.issues[0]?.message ?? 'Invalid phone number'},
        {status: 400},
      );
    }

    const {phoneNo,dob} = parsed.data;

    // families share one phone no so return all matching members
    const members = await db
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
      .innerJoin(villages,eq(patients.villageId,villages.id))
      .innerJoin(facilities,eq(patients.aamFacilityId,facilities.id))
      .where(dob ? and(eq(patients.phoneNo,phoneNo),eq(patients.dob,dob)) : eq(patients.phoneNo,phoneNo));

    if(members.length === 0){
      return NextResponse.json(
        {
          error: dob
            ? 'No household member found matching this phone number and date of birth.'
            : 'No patient profile found for this phone number.',
        },
        {status: 404},
      );
    }

    const allOnPhone = dob
      ? await db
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
          .innerJoin(villages,eq(patients.villageId,villages.id))
          .innerJoin(facilities,eq(patients.aamFacilityId,facilities.id))
          .where(eq(patients.phoneNo,phoneNo))
      : members;

    return NextResponse.json({
      matched: members,
      householdMembers: allOnPhone,
      isSharedPhone: allOnPhone.length > 1,
    });
  } catch(err){
    console.error('Patient lookup error:',err);
    return NextResponse.json({error: 'Unable to look up patient profile'},{status: 500});
  }
}
