import { getServerSession, type Session } from 'next-auth';
import { NextResponse } from 'next/server';
import { eq, inArray, sql, type SQL } from 'drizzle-orm';
import { db } from '@/db';
import { patients } from '@/db/schema';
import { authOptions } from './auth';
import type { StaffRole } from '@/types/next-auth';

type SessionUser = Session['user'];

type AuthResult =
  | { ok: true; user: SessionUser }
  | { ok: false; response: NextResponse };

export async function requireStaff(allowedRoles?: StaffRole[]): Promise<AuthResult> {
  const session = await getServerSession(authOptions);
  if (!session?.user) {
    return { ok: false, response: NextResponse.json({ error: 'Sign in required' }, { status: 401 }) };
  }
  if (session.user.userType !== 'STAFF') {
    return { ok: false, response: NextResponse.json({ error: 'Only staff accounts can access this' }, { status: 403 }) };
  }
  if (allowedRoles?.length && !allowedRoles.includes(session.user.role as StaffRole)) {
    return {
      ok: false,
      response: NextResponse.json({ error: `Role restricted to ${allowedRoles.join(', ')}` }, { status: 403 }),
    };
  }
  return { ok: true, user: session.user };
}

export async function requirePatient(): Promise<AuthResult> {
  const session = await getServerSession(authOptions);
  if (!session?.user) {
    return { ok: false, response: NextResponse.json({ error: 'Sign in required' }, { status: 401 }) };
  }
  if (session.user.userType !== 'PATIENT' || session.user.role !== 'PATIENT') {
    return { ok: false, response: NextResponse.json({ error: 'Patient account required' }, { status: 403 }) };
  }
  return { ok: true, user: session.user };
}

export async function requireAnyAuth(): Promise<AuthResult> {
  const session = await getServerSession(authOptions);
  if (!session?.user) {
    return { ok: false, response: NextResponse.json({ error: 'Sign in required' }, { status: 401 }) };
  }
  return { ok: true, user: session.user };
}

export function getCatchmentCondition(staff: SessionUser): SQL {
  if (staff.role === 'ASHA') {
    if (!staff.assignedVillageIds?.length) {
      return sql`false`;
    }
    return inArray(patients.villageId, staff.assignedVillageIds);
  }
  if (staff.role === 'ANM' || staff.role === 'MPW' || staff.role === 'CHO') {
    return eq(patients.aamFacilityId, staff.facilityId);
  }
  // LAB_TECH and MO cover every AAM under their PHC
  return eq(patients.phcFacilityId, staff.facilityId);
}

export async function assertPatientAccess(
  user: SessionUser,
  patientId: string,
): Promise<{ ok: true; patient: typeof patients.$inferSelect } | { ok: false; response: NextResponse }> {
  const [patient] = await db.select().from(patients).where(eq(patients.id, patientId)).limit(1);
  if (!patient) {
    return { ok: false, response: NextResponse.json({ error: 'Patient not found' }, { status: 404 }) };
  }

  if (user.userType === 'PATIENT') {
    if (patient.id !== user.id) {
      return {
        ok: false,
        response: NextResponse.json({ error: 'You can only view your own record' }, { status: 403 }),
      };
    }
    return { ok: true, patient };
  }

  let allowed = false;
  if (user.role === 'ASHA') {
    allowed = user.assignedVillageIds.includes(patient.villageId);
  } else if (user.role === 'ANM' || user.role === 'MPW' || user.role === 'CHO') {
    allowed = patient.aamFacilityId === user.facilityId;
  } else if (user.role === 'LAB_TECH' || user.role === 'MO') {
    allowed = patient.phcFacilityId === user.facilityId;
  }

  if (!allowed) {
    return {
      ok: false,
      response: NextResponse.json({ error: 'Patient is outside your catchment' }, { status: 403 }),
    };
  }

  return { ok: true, patient };
}
