import { NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { db } from '@/db';
import { patients } from '@/db/schema';
import { recordCbac } from '@/lib/api';
import { assertPatientAccess, requireStaff } from '@/lib/auth/guard';
import { calculateAge } from '@/lib/helpers';
import { createCbacSchema } from '@/lib/schemas';

export async function POST(request: Request) {
  const auth = await requireStaff(['ASHA', 'ANM', 'CHO']);
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Request body must be valid JSON' }, { status: 400 });
  }

  const parsed = createCbacSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Check CBAC scores and try again' },
      { status: 400 },
    );
  }

  const fields = parsed.data;
  const access = await assertPatientAccess(auth.user, fields.patientId);
  if (!access.ok) return access.response;

  const patient = access.patient;
  const age = calculateAge(patient.dob);

  try {
    const saved = await db.transaction(async (tx) => {
      const outcome = await recordCbac(tx, {
        patientId: patient.id,
        assessedBy: auth.user.id,
        age,
        sex: patient.sex,
        fromFacilityId: patient.aamFacilityId,
        targetFacilityId: patient.phcFacilityId,
        cbac: fields,
        defaultRedFlagReason: 'Urgent symptoms reported',
      });

      if (fields.partBRedFlag && patient.careStatus !== 'ACTIVE_CARE') {
        await tx
          .update(patients)
          .set({ careStatus: 'SUSPECTED', updatedAt: new Date() })
          .where(eq(patients.id, patient.id));
      }

      return outcome;
    });

    return NextResponse.json(saved, { status: 201 });
  } catch (err) {
    console.error('CBAC save failed:', err);
    return NextResponse.json({ error: 'Failed to save CBAC assessment' }, { status: 500 });
  }
}
