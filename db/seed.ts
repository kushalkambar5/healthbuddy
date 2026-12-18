import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { sql } from 'drizzle-orm';
import { evaluateCbac } from '../lib/clinical/scoring';
import { addDaysIso } from '../lib/helpers';
import { db, pool } from './index';
import {
  facilities,
  villages,
  staffUsers,
  staffVillageAssignments,
  patients,
  cbacAssessments,
  initialScreenings,
  referrals,
  labConfirmations,
  treatmentPlans,
  routineFollowupVisits,
  dropoutTasks,
} from './schema';

const utcDay = (offset: number) => {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + offset);
  return d;
};

type Patient = typeof patients.$inferInsert;

const telmisartan = { drug: 'Telmisartan', dose: '40 mg', freq: 'OD (Morning)' };
const amlodipine = { drug: 'Amlodipine', dose: '5 mg', freq: 'OD (Morning)' };
const metformin = { drug: 'Metformin', dose: '500 mg', freq: 'BD (After Meals)' };

async function seed() {
  console.log('Seeding database...');

  await db.execute(
    sql`TRUNCATE TABLE dropout_tasks, routine_followup_visits, treatment_plans, lab_confirmations, referrals, initial_screenings, cbac_assessments, patients, staff_village_assignments, staff_users, villages, facilities CASCADE`,
  );

  const [phc] = await db
    .insert(facilities)
    .values({
      name: 'PHC Sulebhavi, Belagavi',
      type: 'PHC',
      address: 'Sulebhavi Main Road, Belagavi Taluka, Karnataka 591103',
    })
    .returning();

  const [aamMutaga, aamSambra] = await db
    .insert(facilities)
    .values([
      { name: 'AAM Mutaga (Sub-Centre)', type: 'AAM', parentPhcId: phc.id, address: 'Gram Panchayat Road, Mutaga, Belagavi' },
      { name: 'AAM Sambra (Sub-Centre)', type: 'AAM', parentPhcId: phc.id, address: 'Airport Road, Sambra, Belagavi' },
    ])
    .returning();

  const [vMutaga, vMarihal, vSambra, vBalekundri] = await db
    .insert(villages)
    .values([
      { name: 'Mutaga', taluka: 'Belagavi', aamFacilityId: aamMutaga.id },
      { name: 'Marihal', taluka: 'Belagavi', aamFacilityId: aamMutaga.id },
      { name: 'Sambra', taluka: 'Belagavi', aamFacilityId: aamSambra.id },
      { name: 'Balekundri', taluka: 'Belagavi', aamFacilityId: aamSambra.id },
    ])
    .returning();

  const passwordHash = await bcrypt.hash('HealthBuddy@123', 10);

  const [ashaLakshmi, anmSavita, mpwRamesh, choSneha, labPrakash, moVikram] = await db
    .insert(staffUsers)
    .values([
      { fullName: 'Lakshmi Patil (ASHA)', role: 'ASHA', phoneNo: '9000000001', email: 'asha.lakshmi@healthbuddy.in', passwordHash, facilityId: aamMutaga.id },
      { fullName: 'Savita Kulkarni (ANM)', role: 'ANM', phoneNo: '9000000002', email: 'anm.savita@healthbuddy.in', passwordHash, facilityId: aamMutaga.id },
      { fullName: 'Ramesh Naik (MPW)', role: 'MPW', phoneNo: '9000000003', email: 'mpw.ramesh@healthbuddy.in', passwordHash, facilityId: aamSambra.id },
      { fullName: 'Dr. Sneha Deshpande (CHO)', role: 'CHO', phoneNo: '9000000004', email: 'cho.sneha@healthbuddy.in', passwordHash, facilityId: aamMutaga.id },
      { fullName: 'Prakash Jadhav (Lab Tech)', role: 'LAB_TECH', phoneNo: '9000000005', email: 'lab.prakash@healthbuddy.in', passwordHash, facilityId: phc.id },
      { fullName: 'Dr. Vikram Hegde (PHC MO)', role: 'MO', phoneNo: '9000000006', email: 'mo.vikram@healthbuddy.in', passwordHash, facilityId: phc.id },
    ])
    .returning();

  await db.insert(staffVillageAssignments).values([
    { staffId: ashaLakshmi.id, villageId: vMutaga.id },
    { staffId: ashaLakshmi.id, villageId: vMarihal.id },
    { staffId: mpwRamesh.id, villageId: vSambra.id },
    { staffId: mpwRamesh.id, villageId: vBalekundri.id },
  ]);

  // Sambra/Balekundri have no ASHA, so MPW Ramesh acts as the registering worker
  type Village = typeof vMutaga;
  type Facility = typeof aamMutaga;
  type Staff = typeof ashaLakshmi;
  const person = (
    fullName: string,
    dob: string,
    sex: Patient['sex'],
    phoneNo: string,
    householdCode: string,
    village: Village,
    aam: Facility,
    asha: Staff | null,
    preferredLanguage: Patient['preferredLanguage'],
    careStatus: Patient['careStatus'],
    extra: Partial<Patient> = {},
  ): Patient => ({
    fullName,
    dob,
    sex,
    phoneNo,
    householdCode,
    villageId: village.id,
    assignedAshaId: asha?.id ?? null,
    aamFacilityId: aam.id,
    phcFacilityId: phc.id,
    preferredLanguage,
    careStatus,
    registeredBy: (asha ?? mpwRamesh).id,
    ...extra,
  });

  const [
    pQueueRedFlag, pQueueHigh8, pQueueTieTobacco, pQueueTieAge, pQueueBoundary4, pQueueSambra,
    pNormal, pPreHtn, pStage2Pending, pStage2Overdue,
    pQ2Tier1, pQ2Tier2Dual, pQ2Tier3Dm, pQ2Tier4Htn,
    pActiveControlled, pSharedPhoneSpouse, pActiveEscalated,
    pDropout31_60, pDropout61_90, pDefaulter90Plus,
  ] = await db
    .insert(patients)
    .values([
      person('Basavarajapa Hugar', '1970-04-12', 'MALE', '9845001001', 'MUT-HH-01', vMutaga, aamMutaga, ashaLakshmi, 'kn', 'SUSPECTED', { abhaId: '91-4401-1001-0001' }),
      person('Shantavva Angadi', '1964-08-22', 'FEMALE', '9845001002', 'MUT-HH-02', vMutaga, aamMutaga, ashaLakshmi, 'kn', 'UNSCREENED'),
      person('Mallappa Desai', '1974-03-10', 'MALE', '9845001003', 'MAR-HH-03', vMarihal, aamMutaga, ashaLakshmi, 'mr', 'UNSCREENED'),
      person('Parvati Chougule', '1963-01-19', 'FEMALE', '9845001004', 'MAR-HH-04', vMarihal, aamMutaga, ashaLakshmi, 'mr', 'UNSCREENED'),
      person('Deepak Kambar', '1988-07-05', 'MALE', '9845001005', 'MUT-HH-05', vMutaga, aamMutaga, ashaLakshmi, 'kn', 'UNSCREENED'),
      person('Sunita Shirahatti', '1972-11-15', 'FEMALE', '9845001006', 'SAM-HH-06', vSambra, aamSambra, null, 'kn', 'UNSCREENED'),
      person('Raju Mirajkar', '1989-02-14', 'MALE', '9845001007', 'MUT-HH-07', vMutaga, aamMutaga, ashaLakshmi, 'en', 'NORMAL'),
      person('Geeta Tendulkar', '1979-09-21', 'FEMALE', '9845001008', 'MAR-HH-08', vMarihal, aamMutaga, ashaLakshmi, 'mr', 'PRE_DISEASE'),
      person('Irappa Doddmani', '1969-06-30', 'MALE', '9845001009', 'MUT-HH-09', vMutaga, aamMutaga, ashaLakshmi, 'kn', 'SUSPECTED'),
      person('Kallavva Metri', '1967-12-03', 'FEMALE', '9845001010', 'MUT-HH-10', vMutaga, aamMutaga, ashaLakshmi, 'kn', 'SUSPECTED'),
      person('Vithalrao Pawar', '1958-05-18', 'MALE', '9845001011', 'SAM-HH-11', vSambra, aamSambra, null, 'mr', 'SUSPECTED'),
      person('Annapurna Hosamani', '1966-10-08', 'FEMALE', '9845001012', 'MUT-HH-12', vMutaga, aamMutaga, ashaLakshmi, 'kn', 'SUSPECTED'),
      person('Siddappa Yaligar', '1971-01-25', 'MALE', '9845001013', 'BAL-HH-13', vBalekundri, aamSambra, null, 'kn', 'SUSPECTED'),
      person('Mangala Ghorpade', '1975-08-14', 'FEMALE', '9845001014', 'MAR-HH-14', vMarihal, aamMutaga, ashaLakshmi, 'mr', 'SUSPECTED'),
      // Mahadevappa and Kamalabai share one phone number on purpose to exercise household disambiguation
      person('Mahadevappa Patil', '1965-05-15', 'MALE', '9845011223', 'MUT-HH-15', vMutaga, aamMutaga, ashaLakshmi, 'kn', 'ACTIVE_CARE', { abhaId: '91-4401-1015-0015', hasHypertension: true, hasDiabetes: true }),
      person('Kamalabai Patil', '1970-11-20', 'FEMALE', '9845011223', 'MUT-HH-15', vMutaga, aamMutaga, ashaLakshmi, 'mr', 'ACTIVE_CARE', { abhaId: '91-4401-1016-0016', hasHypertension: true }),
      person('Yallappa Kore', '1961-03-29', 'MALE', '9845001017', 'MUT-HH-17', vMutaga, aamMutaga, ashaLakshmi, 'kn', 'ACTIVE_CARE', { hasHypertension: true, hasDiabetes: true }),
      person('Renuka Savant', '1968-07-11', 'FEMALE', '9845001018', 'MAR-HH-18', vMarihal, aamMutaga, ashaLakshmi, 'mr', 'ACTIVE_CARE', { hasHypertension: true }),
      person('Shankarappa Nadkarni', '1960-02-07', 'MALE', '9845001019', 'MUT-HH-19', vMutaga, aamMutaga, ashaLakshmi, 'kn', 'ACTIVE_CARE', { hasDiabetes: true }),
      person('Bhimappa Waddar', '1957-09-16', 'MALE', '9845001020', 'BAL-HH-20', vBalekundri, aamSambra, null, 'kn', 'ACTIVE_CARE', { hasHypertension: true, hasDiabetes: true }),
    ])
    .returning();

  const cbac = (
    patient: { id: string },
    by: Staff,
    age: number,
    scores: [0 | 1 | 2, 0 | 1 | 2, 0 | 1, 0 | 1 | 2, 0 | 1, 0 | 2],
    waistCm: string,
    daysBack: number,
    done: boolean,
    extra: Partial<typeof cbacAssessments.$inferInsert> = {},
  ) => {
    const [ageScore, tobaccoScore, alcoholScore, waistScore, physicalActivityScore, familyHistoryScore] = scores;
    const scored = evaluateCbac({
      ageScore,
      tobaccoScore,
      alcoholScore,
      waistScore,
      physicalActivityScore,
      familyHistoryScore,
      partBRedFlag: Boolean(extra.partBRedFlag),
    });
    return {
      patientId: patient.id,
      assessedBy: by.id,
      ageAtAssessment: age,
      ageScore,
      tobaccoScore,
      alcoholScore,
      waistScore,
      physicalActivityScore,
      familyHistoryScore,
      waistCm,
      cbacScore: scored.totalScore,
      isHighRisk: scored.isHighRisk,
      screeningCompleted: done,
      assessedAt: utcDay(daysBack),
      ...extra,
    };
  };

  const [
    cbacRedFlag, , , , , ,
    cbacNormal, cbacPreHtn, cbacStage2Pending, cbacStage2Overdue,
    cbacQ2Tier1, cbacQ2Tier2Dual, cbacQ2Tier3Dm, cbacQ2Tier4Htn,
    cbacActiveControlled, cbacSharedPhoneSpouse, cbacActiveEscalated,
    cbacDropout31_60, cbacDropout61_90, cbacDefaulter90Plus,
  ] = await db
    .insert(cbacAssessments)
    .values([
      cbac(pQueueRedFlag, ashaLakshmi, 56, [2, 1, 0, 0, 1, 0], '88.0', -2, false, { partBRedFlag: true, partBSymptomsNotes: 'Complains of exertional chest tightness & breathlessness' }),
      cbac(pQueueHigh8, ashaLakshmi, 62, [2, 1, 0, 2, 1, 2], '94.0', -3, false),
      cbac(pQueueTieAge, ashaLakshmi, 63, [2, 1, 0, 1, 0, 2], '86.0', -1, false),
      cbac(pQueueTieTobacco, ashaLakshmi, 52, [2, 2, 1, 1, 0, 0], '95.0', -1, false),
      cbac(pQueueBoundary4, ashaLakshmi, 38, [0, 1, 0, 1, 0, 2], '92.0', -1, false),
      cbac(pQueueSambra, mpwRamesh, 54, [2, 0, 0, 2, 1, 2], '93.0', -2, false),
      cbac(pNormal, ashaLakshmi, 37, [0, 0, 0, 0, 0, 0], '82.0', -10, true),
      cbac(pPreHtn, ashaLakshmi, 47, [1, 0, 0, 1, 1, 2], '85.0', -12, true),
      cbac(pStage2Pending, ashaLakshmi, 57, [2, 1, 1, 1, 1, 0], '96.0', -4, true),
      cbac(pStage2Overdue, ashaLakshmi, 59, [2, 0, 0, 2, 1, 2], '92.0', -15, true),
      cbac(pQ2Tier1, mpwRamesh, 68, [2, 2, 1, 1, 1, 2], '96.0', -3, true),
      cbac(pQ2Tier2Dual, ashaLakshmi, 60, [2, 0, 0, 2, 1, 2], '92.0', -5, true),
      cbac(pQ2Tier3Dm, mpwRamesh, 55, [2, 1, 0, 1, 1, 2], '98.0', -7, true),
      cbac(pQ2Tier4Htn, ashaLakshmi, 51, [2, 0, 0, 1, 1, 2], '86.0', -6, true),
      cbac(pActiveControlled, ashaLakshmi, 61, [2, 1, 1, 1, 1, 2], '98.0', -105, true),
      cbac(pSharedPhoneSpouse, ashaLakshmi, 56, [2, 0, 0, 1, 1, 2], '88.0', -70, true),
      cbac(pActiveEscalated, ashaLakshmi, 65, [2, 2, 1, 2, 1, 0], '102.0', -55, true),
      cbac(pDropout31_60, ashaLakshmi, 58, [2, 0, 0, 1, 1, 2], '87.0', -85, true),
      cbac(pDropout61_90, ashaLakshmi, 66, [2, 1, 0, 1, 1, 2], '97.0', -115, true),
      cbac(pDefaulter90Plus, mpwRamesh, 69, [2, 2, 1, 2, 1, 0], '101.0', -150, true),
    ])
    .returning();

  const [, scrPreHtn, scrStage2Pending, scrStage2Overdue, scrQ2Tier1, scrQ2Tier2Dual, scrQ2Tier3Dm, scrQ2Tier4Htn] = await db
    .insert(initialScreenings)
    .values([
      { patientId: pNormal.id, cbacAssessmentId: cbacNormal.id, screenedBy: anmSavita.id, facilityId: aamMutaga.id, sbp1: 114, dbp1: 74, pulseBpm: 72, rbsMgDl: 102, screenedAt: utcDay(-9) },
      { patientId: pPreHtn.id, cbacAssessmentId: cbacPreHtn.id, screenedBy: choSneha.id, facilityId: aamMutaga.id, sbp1: 132, dbp1: 84, pulseBpm: 76, rbsMgDl: 112, screenedAt: utcDay(-11) },
      { patientId: pStage2Pending.id, cbacAssessmentId: cbacStage2Pending.id, screenedBy: anmSavita.id, facilityId: aamMutaga.id, sbp1: 126, dbp1: 80, pulseBpm: 78, rbsMgDl: 174, notes: 'Instructed for 8-12 hr overnight fast for next-morning FBS & 2-hr PPBS', screenedAt: utcDay(-2) },
      { patientId: pStage2Overdue.id, cbacAssessmentId: cbacStage2Overdue.id, screenedBy: anmSavita.id, facilityId: aamMutaga.id, sbp1: 130, dbp1: 82, pulseBpm: 80, rbsMgDl: 186, notes: 'Advised 8-12 hr overnight fast for morning FBS/PPBS at AAM', screenedAt: utcDay(-12) },
      { patientId: pQ2Tier1.id, cbacAssessmentId: cbacQ2Tier1.id, screenedBy: mpwRamesh.id, facilityId: aamSambra.id, sbp1: 192, dbp1: 116, sbp2: 186, dbp2: 114, pulseBpm: 96, rbsMgDl: 138, hasEmergencySymptoms: true, notes: 'Severe headache & blurred vision; emergency referral to PHC MO', screenedAt: utcDay(-1) },
      { patientId: pQ2Tier2Dual.id, cbacAssessmentId: cbacQ2Tier2Dual.id, screenedBy: choSneha.id, facilityId: aamMutaga.id, sbp1: 158, dbp1: 98, sbp2: 154, dbp2: 96, pulseBpm: 84, rbsMgDl: 212, screenedAt: utcDay(-3) },
      { patientId: pQ2Tier3Dm.id, cbacAssessmentId: cbacQ2Tier3Dm.id, screenedBy: mpwRamesh.id, facilityId: aamSambra.id, sbp1: 124, dbp1: 78, pulseBpm: 74, rbsMgDl: 195, screenedAt: utcDay(-5) },
      { patientId: pQ2Tier4Htn.id, cbacAssessmentId: cbacQ2Tier4Htn.id, screenedBy: anmSavita.id, facilityId: aamMutaga.id, sbp1: 150, dbp1: 96, sbp2: 146, dbp2: 94, pulseBpm: 79, rbsMgDl: 108, screenedAt: utcDay(-4) },
      { patientId: pActiveControlled.id, cbacAssessmentId: cbacActiveControlled.id, screenedBy: choSneha.id, facilityId: aamMutaga.id, sbp1: 156, dbp1: 98, sbp2: 152, dbp2: 94, pulseBpm: 82, rbsMgDl: 218, screenedAt: utcDay(-100) },
      { patientId: pSharedPhoneSpouse.id, cbacAssessmentId: cbacSharedPhoneSpouse.id, screenedBy: anmSavita.id, facilityId: aamMutaga.id, sbp1: 152, dbp1: 96, sbp2: 148, dbp2: 94, pulseBpm: 78, rbsMgDl: 110, screenedAt: utcDay(-65) },
      { patientId: pActiveEscalated.id, cbacAssessmentId: cbacActiveEscalated.id, screenedBy: choSneha.id, facilityId: aamMutaga.id, sbp1: 162, dbp1: 100, sbp2: 158, dbp2: 98, pulseBpm: 84, rbsMgDl: 224, screenedAt: utcDay(-50) },
      { patientId: pDropout31_60.id, cbacAssessmentId: cbacDropout31_60.id, screenedBy: anmSavita.id, facilityId: aamMutaga.id, sbp1: 150, dbp1: 94, sbp2: 146, dbp2: 92, pulseBpm: 76, rbsMgDl: 106, screenedAt: utcDay(-80) },
      { patientId: pDropout61_90.id, cbacAssessmentId: cbacDropout61_90.id, screenedBy: choSneha.id, facilityId: aamMutaga.id, sbp1: 128, dbp1: 82, pulseBpm: 74, rbsMgDl: 204, screenedAt: utcDay(-110) },
      { patientId: pDefaulter90Plus.id, cbacAssessmentId: cbacDefaulter90Plus.id, screenedBy: mpwRamesh.id, facilityId: aamSambra.id, sbp1: 164, dbp1: 102, sbp2: 160, dbp2: 98, pulseBpm: 86, rbsMgDl: 232, screenedAt: utcDay(-145) },
    ])
    .returning();

  await db.insert(labConfirmations).values([
    { patientId: pQ2Tier2Dual.id, enteredBy: labPrakash.id, facilityId: phc.id, fbsMgDl: 148, ppbsMgDl: 236, hba1cPct: '7.80', confirmSbp: 152, confirmDbp: 94, serumCreatinineMgDl: '1.05', egfr: '74.0', urineAlbuminPositive: false, lipidProfileDone: true, ecgDone: true, footExamDone: true, testedAt: utcDay(-1) },
    { patientId: pQ2Tier3Dm.id, enteredBy: labPrakash.id, facilityId: phc.id, fbsMgDl: 142, ppbsMgDl: 224, hba1cPct: '7.40', confirmSbp: 122, confirmDbp: 78, testedAt: utcDay(-2) },
    { patientId: pQ2Tier4Htn.id, enteredBy: choSneha.id, facilityId: aamMutaga.id, fbsMgDl: 94, ppbsMgDl: 126, confirmSbp: 146, confirmDbp: 94, testedAt: utcDay(-2) },
    { patientId: pActiveControlled.id, enteredBy: labPrakash.id, facilityId: phc.id, fbsMgDl: 138, ppbsMgDl: 210, hba1cPct: '7.20', serumCreatinineMgDl: '0.95', egfr: '82.0', urineAlbuminPositive: false, lipidProfileDone: true, ecgDone: true, eyeExamDone: true, footExamDone: true, testedAt: utcDay(-90) },
    // Tested >365 days ago so annual organ checks register as overdue
    { patientId: pDropout31_60.id, enteredBy: labPrakash.id, facilityId: phc.id, fbsMgDl: 92, ppbsMgDl: 124, serumCreatinineMgDl: '1.10', egfr: '71.0', urineAlbuminPositive: false, lipidProfileDone: true, testedAt: utcDay(-400) },
  ]);

  const refs = await db
    .insert(referrals)
    .values([
      { referralCode: 'HB-REF-2026-0001', patientId: pQueueRedFlag.id, cbacAssessmentId: cbacRedFlag.id, fromFacilityId: aamMutaga.id, targetFacilityId: phc.id, createdBy: ashaLakshmi.id, urgencyTier: 2, reason: 'CBAC Part B Red Flag: Exertional chest tightness & breathlessness', slaDueAt: utcDay(1) },
      { referralCode: 'HB-REF-2026-0002', patientId: pPreHtn.id, screeningId: scrPreHtn.id, fromFacilityId: aamMutaga.id, targetFacilityId: aamMutaga.id, createdBy: choSneha.id, urgencyTier: 5, reason: 'Prehypertension (132/84 mmHg): AAM lifestyle counselling & 3-6 month re-check', slaDueAt: utcDay(90) },
      { referralCode: 'HB-REF-2026-0003', patientId: pStage2Pending.id, screeningId: scrStage2Pending.id, fromFacilityId: aamMutaga.id, targetFacilityId: aamMutaga.id, createdBy: anmSavita.id, urgencyTier: 4, reason: 'Day-1 RBS 174 mg/dL: Stage-2 morning FBS + 2-hr PPBS confirmation', slaDueAt: utcDay(5) },
      { referralCode: 'HB-REF-2026-0004', patientId: pStage2Overdue.id, screeningId: scrStage2Overdue.id, fromFacilityId: aamMutaga.id, targetFacilityId: aamMutaga.id, createdBy: anmSavita.id, urgencyTier: 4, reason: 'Day-1 RBS 186 mg/dL: overdue for Stage-2 morning FBS/PPBS', slaDueAt: utcDay(-5), status: 'OVERDUE' },
      { referralCode: 'HB-REF-2026-0005', patientId: pQ2Tier1.id, screeningId: scrQ2Tier1.id, fromFacilityId: aamSambra.id, targetFacilityId: phc.id, createdBy: mpwRamesh.id, urgencyTier: 1, reason: 'EMERGENCY Grade 3 BP (186/114) with severe headache & blurred vision', slaDueAt: utcDay(0) },
      { referralCode: 'HB-REF-2026-0006', patientId: pQ2Tier2Dual.id, screeningId: scrQ2Tier2Dual.id, fromFacilityId: aamMutaga.id, targetFacilityId: phc.id, createdBy: choSneha.id, urgencyTier: 2, reason: 'Dual High Confirmed: BP 152/94 + FBS 148 / PPBS 236 (HbA1c 7.8%)', slaDueAt: utcDay(1) },
      { referralCode: 'HB-REF-2026-0007', patientId: pQ2Tier3Dm.id, screeningId: scrQ2Tier3Dm.id, fromFacilityId: aamSambra.id, targetFacilityId: phc.id, createdBy: mpwRamesh.id, urgencyTier: 3, reason: 'Confirmed Diabetes (FBS 142 / PPBS 224) with BP 122/78', slaDueAt: utcDay(3) },
      { referralCode: 'HB-REF-2026-0008', patientId: pQ2Tier4Htn.id, screeningId: scrQ2Tier4Htn.id, fromFacilityId: aamMutaga.id, targetFacilityId: phc.id, createdBy: anmSavita.id, urgencyTier: 4, reason: 'Persistent Grade 1 BP (146/94 on repeat clinic day) with normal glucose', slaDueAt: utcDay(5) },
    ])
    .returning();

  const refStage2Overdue = refs[3];

  const [planControlled, planSpouse, planEscalated, planDropout31, planDropout61, planDefaulter90] = await db
    .insert(treatmentPlans)
    .values([
      { patientId: pActiveControlled.id, prescribedBy: moVikram.id, facilityId: phc.id, diagnosisHtn: true, diagnosisDm: true, bpTargetSbp: 130, bpTargetDbp: 80, medications: [telmisartan, amlodipine, metformin], nextFollowupDueDate: addDaysIso(3), notes: 'Dual HTN+DM target <130/80 mmHg. Routine refills at AAM Mutaga.', startedAt: utcDay(-90) },
      { patientId: pSharedPhoneSpouse.id, prescribedBy: moVikram.id, facilityId: phc.id, diagnosisHtn: true, medications: [amlodipine], nextFollowupDueDate: addDaysIso(12), notes: 'Low-salt diet advised; collects refill with spouse at AAM Mutaga.', startedAt: utcDay(-60) },
      { patientId: pActiveEscalated.id, prescribedBy: moVikram.id, facilityId: phc.id, diagnosisHtn: true, diagnosisDm: true, bpTargetSbp: 130, bpTargetDbp: 80, medications: [amlodipine, metformin, { drug: 'Glimepiride', dose: '1 mg', freq: 'OD (Before Breakfast)' }], nextFollowupDueDate: addDaysIso(20), notes: 'Monitor for pedal edema or dizziness.', startedAt: utcDay(-45) },
      { patientId: pDropout31_60.id, prescribedBy: moVikram.id, facilityId: phc.id, diagnosisHtn: true, medications: [amlodipine], nextFollowupDueDate: addDaysIso(-15), startedAt: utcDay(-75) },
      { patientId: pDropout61_90.id, prescribedBy: moVikram.id, facilityId: phc.id, diagnosisDm: true, bpTargetSbp: 130, bpTargetDbp: 80, medications: [metformin], nextFollowupDueDate: addDaysIso(-45), startedAt: utcDay(-105) },
      { patientId: pDefaulter90Plus.id, prescribedBy: moVikram.id, facilityId: phc.id, diagnosisHtn: true, diagnosisDm: true, bpTargetSbp: 130, bpTargetDbp: 80, medications: [telmisartan, { drug: 'Metformin', dose: '1000 mg', freq: 'BD (After Meals)' }], nextFollowupDueDate: addDaysIso(-78), startedAt: utcDay(-140) },
    ])
    .returning();

  await db.insert(routineFollowupVisits).values([
    { patientId: pActiveControlled.id, treatmentPlanId: planControlled.id, recordedBy: choSneha.id, facilityId: aamMutaga.id, sbp: 142, dbp: 88, pulseBpm: 78, glucoseType: 'FBS', glucoseValueMgDl: 132, medicationAdherence: 'REGULAR', bpControlStatus: 'UNCONTROLLED', glucoseControlStatus: 'UNCONTROLLED', medicineRefillIssuedDays: 30, nextFollowupDueDate: addDaysIso(-57), visitedAt: utcDay(-87) },
    { patientId: pActiveControlled.id, treatmentPlanId: planControlled.id, recordedBy: choSneha.id, facilityId: aamMutaga.id, sbp: 128, dbp: 78, pulseBpm: 74, glucoseType: 'FBS', glucoseValueMgDl: 118, medicationAdherence: 'REGULAR', bpControlStatus: 'CONTROLLED', glucoseControlStatus: 'CONTROLLED', medicineRefillIssuedDays: 30, nextFollowupDueDate: addDaysIso(-27), visitedAt: utcDay(-57) },
    { patientId: pActiveControlled.id, treatmentPlanId: planControlled.id, recordedBy: anmSavita.id, facilityId: aamMutaga.id, sbp: 124, dbp: 76, pulseBpm: 72, glucoseType: 'FBS', glucoseValueMgDl: 112, medicationAdherence: 'REGULAR', bpControlStatus: 'CONTROLLED', glucoseControlStatus: 'CONTROLLED', medicineRefillIssuedDays: 30, nextFollowupDueDate: addDaysIso(3), visitedAt: utcDay(-27) },
    { patientId: pSharedPhoneSpouse.id, treatmentPlanId: planSpouse.id, recordedBy: anmSavita.id, facilityId: aamMutaga.id, sbp: 132, dbp: 82, pulseBpm: 75, medicationAdherence: 'REGULAR', bpControlStatus: 'CONTROLLED', medicineRefillIssuedDays: 30, nextFollowupDueDate: addDaysIso(12), visitedAt: utcDay(-18) },
    { patientId: pActiveEscalated.id, treatmentPlanId: planEscalated.id, recordedBy: choSneha.id, facilityId: aamMutaga.id, sbp: 156, dbp: 96, pulseBpm: 88, glucoseType: 'PPBS', glucoseValueMgDl: 242, medicationAdherence: 'IRREGULAR', sideEffectsReported: true, bpControlStatus: 'UNCONTROLLED', glucoseControlStatus: 'UNCONTROLLED', escalatedToMo: true, medicineRefillIssuedDays: 15, nextFollowupDueDate: addDaysIso(20), additionalDetails: 'Patient reports ankle swelling and morning dizziness; skipped doses. Escalated to PHC MO for regimen review.', visitedAt: utcDay(-2) },
    { patientId: pDropout31_60.id, treatmentPlanId: planDropout31.id, recordedBy: anmSavita.id, facilityId: aamMutaga.id, sbp: 136, dbp: 86, pulseBpm: 76, medicationAdherence: 'REGULAR', bpControlStatus: 'CONTROLLED', medicineRefillIssuedDays: 30, nextFollowupDueDate: addDaysIso(-15), visitedAt: utcDay(-45) },
    { patientId: pDropout61_90.id, treatmentPlanId: planDropout61.id, recordedBy: choSneha.id, facilityId: aamMutaga.id, sbp: 126, dbp: 78, glucoseType: 'FBS', glucoseValueMgDl: 134, medicationAdherence: 'IRREGULAR', bpControlStatus: 'CONTROLLED', glucoseControlStatus: 'UNCONTROLLED', medicineRefillIssuedDays: 30, nextFollowupDueDate: addDaysIso(-45), visitedAt: utcDay(-75) },
    { patientId: pDefaulter90Plus.id, treatmentPlanId: planDefaulter90.id, recordedBy: mpwRamesh.id, facilityId: aamSambra.id, sbp: 148, dbp: 92, glucoseType: 'RBS', glucoseValueMgDl: 228, medicationAdherence: 'STOPPED', bpControlStatus: 'UNCONTROLLED', glucoseControlStatus: 'UNCONTROLLED', medicineRefillIssuedDays: 30, nextFollowupDueDate: addDaysIso(-78), visitedAt: utcDay(-108) },
  ]);

  await db.insert(dropoutTasks).values([
    { patientId: pStage2Overdue.id, referralId: refStage2Overdue.id, taskType: 'PRE_DIAGNOSIS_OVERDUE', assignedRole: 'ASHA', assignedTo: ashaLakshmi.id, daysOverdue: 5 },
    { patientId: pDropout31_60.id, treatmentPlanId: planDropout31.id, taskType: 'DAY_31_60_ASHA', assignedRole: 'ASHA', assignedTo: ashaLakshmi.id, daysOverdue: 15 },
    { patientId: pDropout61_90.id, treatmentPlanId: planDropout61.id, taskType: 'DAY_61_90_CHO_ANM', assignedRole: 'CHO', assignedTo: choSneha.id, daysOverdue: 45 },
    { patientId: pDefaulter90Plus.id, treatmentPlanId: planDefaulter90.id, taskType: 'DAY_90_PLUS_MO_DEFAULTER', assignedRole: 'MO', assignedTo: moVikram.id, daysOverdue: 78 },
    { patientId: pActiveControlled.id, treatmentPlanId: planControlled.id, taskType: 'DAY_31_60_ASHA', assignedRole: 'ASHA', assignedTo: ashaLakshmi.id, daysOverdue: 12, reasonCode: 'FELT_FINE', outreachNotes: 'Counselled family that BP/Sugar require lifelong tablets; visited AAM next day.', status: 'RE_ENGAGED', resolvedBy: ashaLakshmi.id, resolvedAt: utcDay(-60) },
    { patientId: pSharedPhoneSpouse.id, treatmentPlanId: planSpouse.id, taskType: 'DAY_31_60_ASHA', assignedRole: 'ASHA', assignedTo: ashaLakshmi.id, daysOverdue: 9, reasonCode: 'MEDICINE_STOCKOUT', outreachNotes: 'Amlodipine 5mg temporarily out at AAM Mutaga; coordinated PHC refill.', status: 'RE_ENGAGED', resolvedBy: ashaLakshmi.id, resolvedAt: utcDay(-20) },
    { patientId: pActiveEscalated.id, treatmentPlanId: planEscalated.id, taskType: 'DAY_31_60_ASHA', assignedRole: 'ASHA', assignedTo: ashaLakshmi.id, daysOverdue: 18, reasonCode: 'TRAVEL_OR_WAGE_LOSS', outreachNotes: 'Agricultural harvest timing conflict; shifted refill to morning AAM slot.', status: 'RE_ENGAGED', resolvedBy: ashaLakshmi.id, resolvedAt: utcDay(-10) },
  ]);

  console.log('Seed done: 1 PHC, 2 AAMs, 4 villages, 6 staff, 20 patients');
}

seed()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
