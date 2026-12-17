import 'next-auth';
import 'next-auth/jwt';

export type StaffRole = 'ASHA' | 'ANM' | 'MPW' | 'CHO' | 'LAB_TECH' | 'MO';
export type AppRole = StaffRole | 'PATIENT';
export type FacilityType = 'AAM' | 'SUB_CENTRE' | 'PHC' | 'CHC';

declare module 'next-auth' {
  interface Session {
    user: {
      id: string;
      name: string;
      userType: 'STAFF' | 'PATIENT';
      role: AppRole;
      phoneNo: string;
      facilityId: string;
      facilityName: string;
      facilityType: FacilityType;
      parentPhcId: string | null;
      assignedVillageIds: string[];
      preferredLanguage: 'en' | 'kn' | 'mr';
    };
  }

  interface User {
    id: string;
    name: string;
    userType: 'STAFF' | 'PATIENT';
    role: AppRole;
    phoneNo: string;
    facilityId: string;
    facilityName: string;
    facilityType: FacilityType;
    parentPhcId: string | null;
    assignedVillageIds: string[];
    preferredLanguage: 'en' | 'kn' | 'mr';
  }
}

declare module 'next-auth/jwt' {
  interface JWT {
    id: string;
    name: string;
    userType: 'STAFF' | 'PATIENT';
    role: AppRole;
    phoneNo: string;
    facilityId: string;
    facilityName: string;
    facilityType: FacilityType;
    parentPhcId: string | null;
    assignedVillageIds: string[];
    preferredLanguage: 'en' | 'kn' | 'mr';
  }
}
