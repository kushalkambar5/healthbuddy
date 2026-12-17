import { NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { db } from '@/db';
import { patients } from '@/db/schema';
import { insertCbacWithRedFlagReferral, parseJsonBody } from '@/lib/api';
import { assertPatientAccess, requireStaff } from '@/lib/auth/guard';
import { calculateAge } from '@/lib/helpers';
import { createCbacSchema } from '@/lib/schemas';

export async function POST(request: Request) {
  const auth = await requireStaff(['ASHA', 'ANM', 'CHO']);
  if (!auth.ok) return auth.response;

  try {
    const parsed = await parseJsonBody(request, createCbacSchema, 'Invalid CBAC values');
    if (!parsed.ok) return parsed.response;

    const data = parsed.data;
    const access = await assertPatientAccess(auth.user, data.patientId);
    if (!access.ok) return access.response;

    const pt = access.patient;
    const age = calculateAge(pt.dob);

    const res = await db.transaction(async (tx) => {
      const created = await insertCbacWithRedFlagReferral(tx, {
        patientId: pt.id,
        assessedBy: auth.user.id,
        age,
        sex: pt.sex,
        fromFacilityId: pt.aamFacilityId,
        targetFacilityId: pt.phcFacilityId,
        cbac: data,
        defaultRedFlagReason: 'Urgent symptoms reported',
      });

      if (data.partBRedFlag) {
        await tx
          .update(patients)
          .set({ careStatus: 'SUSPECTED', updatedAt: new Date() })
          .where(eq(patients.id, pt.id));
      }

      return created;
    });

    return NextResponse.json(res, { status: 201 });
  } catch (err) {
    console.error('Create CBAC error:', err);
    return NextResponse.json({ error: 'Could not save CBAC assessment' }, { status: 500 });
  }
}
