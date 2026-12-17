import { getServerSession, type Session } from 'next-auth';
import { NextResponse } from 'next/server';
import { eq, inArray, sql, type SQL } from 'drizzle-orm';
import { db } from '@/db';
import { patients } from '@/db/schema';
import { authOptions } from './auth';
import type { StaffRole } from '@/types/next-auth';

export type SessionUser = Session['user'];

type AuthRes =
  | { ok: true; user: SessionUser }
  | { ok: false; response: NextResponse };

export async function getSessionServer() {
  return getServerSession(authOptions);
}

export async function requireStaff(allowedRoles?: StaffRole[]): Promise<AuthRes> {
  const session = await getSessionServer();
  if (!session?.user) {
    return { ok: false, response: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) };
  }
  if (session.user.userType !== 'STAFF') {
    return { ok: false, response: NextResponse.json({ error: 'Staff access required' }, { status: 403 }) };
  }
  if (allowedRoles && allowedRoles.length > 0 && !allowedRoles.includes(session.user.role as StaffRole)) {
    return {
      ok: false,
      response: NextResponse.json({ error: `Requires role: ${allowedRoles.join(', ')}` }, { status: 403 }),
    };
  }
  return { ok: true, user: session.user };
}

export async function requirePatient(): Promise<AuthRes> {
  const session = await getSessionServer();
  if (!session?.user) {
    return { ok: false, response: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) };
  }
  if (session.user.userType !== 'PATIENT' || session.user.role !== 'PATIENT') {
    return { ok: false, response: NextResponse.json({ error: 'Patient access required' }, { status: 403 }) };
  }
  return { ok: true, user: session.user };
}

export async function requireAnyAuth(): Promise<AuthRes> {
  const session = await getSessionServer();
  if (!session?.user) {
    return { ok: false, response: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) };
  }
  return { ok: true, user: session.user };
}

export function getCatchmentCondition(staff: SessionUser): SQL {
  if (staff.role === 'ASHA') {
    if (!staff.assignedVillageIds || staff.assignedVillageIds.length === 0) {
      return sql`false`;
    }
    return inArray(patients.villageId, staff.assignedVillageIds);
  }
  if (staff.role === 'ANM' || staff.role === 'MPW' || staff.role === 'CHO') {
    return eq(patients.aamFacilityId, staff.facilityId);
  }
  // LAB_TECH and MO see everything under their PHC
  return eq(patients.phcFacilityId, staff.facilityId);
}

export async function assertPatientAccess(
  user: SessionUser,
  patientId: string,
): Promise<{ ok: true; patient: typeof patients.$inferSelect } | { ok: false; response: NextResponse }> {
  const [pt] = await db.select().from(patients).where(eq(patients.id, patientId)).limit(1);
  if (!pt) {
    return { ok: false, response: NextResponse.json({ error: 'Patient not found' }, { status: 404 }) };
  }

  if (user.userType === 'PATIENT') {
    if (pt.id !== user.id) {
      return {
        ok: false,
        response: NextResponse.json({ error: 'Cannot access another patient record' }, { status: 403 }),
      };
    }
    return { ok: true, patient: pt };
  }

  let ok = false;
  if (user.role === 'ASHA') {
    ok = user.assignedVillageIds.includes(pt.villageId);
  } else if (user.role === 'ANM' || user.role === 'MPW' || user.role === 'CHO') {
    ok = pt.aamFacilityId === user.facilityId;
  } else if (user.role === 'LAB_TECH' || user.role === 'MO') {
    ok = pt.phcFacilityId === user.facilityId;
  }

  if (!ok) {
    return {
      ok: false,
      response: NextResponse.json({ error: 'Patient is outside your assigned catchment' }, { status: 403 }),
    };
  }

  return { ok: true, patient: pt };
}
