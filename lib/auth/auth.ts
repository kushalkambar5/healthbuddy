import type {NextAuthOptions} from 'next-auth';
import CredentialsProvider from 'next-auth/providers/credentials';
import bcrypt from 'bcryptjs';
import {and,eq} from 'drizzle-orm';
import {db} from '@/db';
import {facilities,patients,staffUsers,staffVillageAssignments} from '@/db/schema';
import type {AppRole,FacilityType} from '@/types/next-auth';
export {getPortalPathForRole} from './roles';

export const authOptions: NextAuthOptions = {
  secret: process.env.NEXTAUTH_SECRET,
  session: {
    strategy: 'jwt',
    maxAge: 24 * 60 * 60,
  },
  pages: {
    signIn: '/login',
  },
  providers: [
    CredentialsProvider({
      id: 'staff-credentials',
      name: 'Staff Sign-In',
      credentials: {
        phoneNo: {label: 'Phone Number',type: 'text'},
        password: {label: 'Password',type: 'password'},
        demoMode: {label: 'Demo Quick Switch',type: 'text'},
      },
      async authorize(credentials){
        const phoneNo = credentials?.phoneNo?.trim();
        const password = credentials?.password ?? '';
        const isDemo = credentials?.demoMode === 'true' && process.env.ENABLE_DEMO_LOGIN === 'true';

        if(!phoneNo) return null;

        const [staff] = await db
          .select({
            id: staffUsers.id,
            fullName: staffUsers.fullName,
            role: staffUsers.role,
            phoneNo: staffUsers.phoneNo,
            passwordHash: staffUsers.passwordHash,
            facilityId: staffUsers.facilityId,
            isActive: staffUsers.isActive,
            facilityName: facilities.name,
            facilityType: facilities.type,
            parentPhcId: facilities.parentPhcId,
          })
          .from(staffUsers)
          .innerJoin(facilities,eq(staffUsers.facilityId,facilities.id))
          .where(eq(staffUsers.phoneNo,phoneNo))
          .limit(1);

        if(!staff || !staff.isActive) return null;

        if(!isDemo){
          if(!password) return null;
          const ok = await bcrypt.compare(password,staff.passwordHash);
          if(!ok) return null;
        }

        const vRows = await db
          .select({villageId: staffVillageAssignments.villageId})
          .from(staffVillageAssignments)
          .where(eq(staffVillageAssignments.staffId,staff.id));

        return {
          id: staff.id,
          name: staff.fullName,
          userType: 'STAFF' as const,
          role: staff.role as AppRole,
          phoneNo: staff.phoneNo,
          facilityId: staff.facilityId,
          facilityName: staff.facilityName,
          facilityType: staff.facilityType as FacilityType,
          parentPhcId: staff.parentPhcId ?? null,
          assignedVillageIds: vRows.map((v) => v.villageId),
          preferredLanguage: 'en' as const,
        };
      },
    }),
    CredentialsProvider({
      id: 'patient-credentials',
      name: 'Patient Sign-In',
      credentials: {
        phoneNo: {label: 'Phone Number',type: 'text'},
        dob: {label: 'Date of Birth',type: 'text'},
        patientId: {label: 'Patient ID',type: 'text'},
      },
      async authorize(credentials){
        const phoneNo = credentials?.phoneNo?.trim();
        const dob = credentials?.dob?.trim();
        const patientId = credentials?.patientId?.trim();

        if(!phoneNo || !dob) return null;

        // shared phone nos can belong to multiple family members, so patientId narrows it down
        const whereCond = patientId
          ? and(eq(patients.id,patientId),eq(patients.phoneNo,phoneNo),eq(patients.dob,dob))
          : and(eq(patients.phoneNo,phoneNo),eq(patients.dob,dob));

        const matches = await db
          .select({
            id: patients.id,
            fullName: patients.fullName,
            phoneNo: patients.phoneNo,
            aamFacilityId: patients.aamFacilityId,
            phcFacilityId: patients.phcFacilityId,
            preferredLanguage: patients.preferredLanguage,
            facilityName: facilities.name,
            facilityType: facilities.type,
          })
          .from(patients)
          .innerJoin(facilities,eq(patients.aamFacilityId,facilities.id))
          .where(whereCond)
          .limit(2);

        // reject if ambiguous (e.g. twins or missing patientId)
        if(matches.length !== 1) return null;

        const pt = matches[0];
        return {
          id: pt.id,
          name: pt.fullName,
          userType: 'PATIENT' as const,
          role: 'PATIENT' as const,
          phoneNo: pt.phoneNo,
          facilityId: pt.aamFacilityId,
          facilityName: pt.facilityName,
          facilityType: pt.facilityType as FacilityType,
          parentPhcId: pt.phcFacilityId,
          assignedVillageIds: [],
          preferredLanguage: pt.preferredLanguage,
        };
      },
    }),
  ],
  callbacks: {
    async jwt({token,user}){
      if(user){
        token.id = user.id;
        token.name = user.name;
        token.userType = user.userType;
        token.role = user.role;
        token.phoneNo = user.phoneNo;
        token.facilityId = user.facilityId;
        token.facilityName = user.facilityName;
        token.facilityType = user.facilityType;
        token.parentPhcId = user.parentPhcId;
        token.assignedVillageIds = user.assignedVillageIds;
        token.preferredLanguage = user.preferredLanguage;
      }
      return token;
    },
    async session({session,token}){
      session.user = {
        id: token.id,
        name: token.name,
        userType: token.userType,
        role: token.role,
        phoneNo: token.phoneNo,
        facilityId: token.facilityId,
        facilityName: token.facilityName,
        facilityType: token.facilityType,
        parentPhcId: token.parentPhcId,
        assignedVillageIds: token.assignedVillageIds ?? [],
        preferredLanguage: token.preferredLanguage ?? 'en',
      };
      return session;
    },
  },
};

export async function fetchDemoAccounts(){
  const res = await fetch('/api/auth/demo-accounts');
  if(!res.ok) return null;
  return res.json() as Promise<{
    enabled: boolean;
    staff: {id: string; fullName: string; role: string; phoneNo: string; facilityName: string}[];
    patients: {id: string; fullName: string; phoneNo: string; dob: string; careStatus: string; villageName: string}[];
  }>;
}
