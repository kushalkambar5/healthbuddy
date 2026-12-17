import {
  pgTable, uuid, varchar,text,timestamp,boolean,smallint, numeric,date,jsonb, index,uniqueIndex, primaryKey,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';

const timestamps = {
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
};

export const facilities = pgTable('facilities', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: varchar('name', { length: 150 }).notNull(),
  type: varchar('type', { enum: ['AAM', 'SUB_CENTRE', 'PHC', 'CHC'] }).notNull(),
  parentPhcId: uuid('parent_phc_id'),
  address: text('address'),
  ...timestamps,
});

export const villages = 
pgTable('villages', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: varchar('name', { length: 150 }).notNull(),
  taluka: varchar('taluka', { length: 100 }),
  district: varchar('district', { length: 100 }).default('Belagavi'),
  aamFacilityId: uuid('aam_facility_id').notNull().references(() => facilities.id),
  ...timestamps,
});

export const staffUsers = pgTable('staff_users', {
  id: uuid('id').defaultRandom().primaryKey(),
  fullName: varchar('full_name', { length: 150 }).notNull(),
  role: varchar('role', { enum: ['ASHA', 'ANM', 'MPW', 'CHO', 'LAB_TECH', 'MO'] }).notNull(),
  phoneNo: varchar('phone_no', { length: 15 }).notNull().unique(),
  email: varchar('email', { length: 255 }).unique(),
  passwordHash: text('password_hash').notNull(),
  facilityId: uuid('facility_id').notNull().references(() => facilities.id),
  isActive: boolean('is_active').default(true).notNull(),
  ...timestamps,
});

export const staffVillageAssignments = pgTable('staff_village_assignments', {
  staffId: uuid('staff_id').notNull().references(() => staffUsers.id, { onDelete: 'cascade' }),
  villageId: uuid('village_id').notNull().references(() => villages.id, { onDelete: 'cascade' }),
}, (t) => [primaryKey({ columns: [t.staffId, t.villageId] })]);

export const patients = pgTable('patients', {
  id: uuid('id').defaultRandom().primaryKey(),
  fullName: varchar('full_name', { length: 150 }).notNull(),
  dob: date('dob').notNull(),
  sex: varchar('sex', { enum: ['MALE', 'FEMALE', 'OTHER'] }).notNull(),
  phoneNo: varchar('phone_no', { length: 15 }).notNull(), // not unique, families share phones
  abhaId: varchar('abha_id', { length: 30 }).unique(),
  householdCode: varchar('household_code', { length: 50 }),
  villageId: uuid('village_id').notNull().references(() => villages.id),
  assignedAshaId: uuid('assigned_asha_id').references(() => staffUsers.id),
  aamFacilityId: uuid('aam_facility_id').notNull().references(() => facilities.id),
  phcFacilityId: uuid('phc_facility_id').notNull().references(() => facilities.id),
  preferredLanguage: varchar('preferred_language', { enum: ['en', 'kn', 'mr'] }).default('kn').notNull(),
  careStatus: varchar('care_status', {
    enum: ['UNSCREENED', 'NORMAL', 'PRE_DISEASE', 'SUSPECTED', 'ACTIVE_CARE', 'TRANSFERRED', 'DECEASED'],
  }).default('UNSCREENED').notNull(),

  hasHypertension: boolean('has_hypertension').default(false).notNull(),
  hasDiabetes: boolean('has_diabetes').default(false).notNull(),
  registeredBy: uuid('registered_by').references(() => staffUsers.id),
  ...timestamps,
}, (t) => [
  index('idx_patients_phone_dob').on(t.phoneNo, t.dob),
  index('idx_patients_village_status').on(t.villageId, t.careStatus),
]);

export const cbacAssessments = pgTable('cbac_assessments', {
  id: uuid('id').defaultRandom().primaryKey(),
  patientId: uuid('patient_id').notNull().references(() => patients.id, { onDelete: 'cascade' }),
  assessedBy: uuid('assessed_by').notNull().references(() => staffUsers.id),
  ageAtAssessment: smallint('age_at_assessment').notNull(),
  ageScore: smallint('age_score').notNull(),
  tobaccoScore: smallint('tobacco_score').notNull(),
  alcoholScore: smallint('alcohol_score').notNull(),
  waistCm: numeric('waist_cm', { precision: 5, scale: 1 }),
  waistScore: smallint('waist_score').notNull(),
  physicalActivityScore: smallint('physical_activity_score').notNull(),
  familyHistoryScore: smallint('family_history_score').notNull(),
  partBRedFlag: boolean('part_b_red_flag').default(false).notNull(),
  partBSymptomsNotes: text('part_b_symptoms_notes'),
  additionalDetails: text('additional_details'),
  cbacScore: smallint('cbac_score').notNull(),      // calculate in code
  isHighRisk: boolean('is_high_risk').notNull(),    // score > 4, calculate in code
  screeningCompleted: boolean('screening_completed').default(false).notNull(),
  assessedAt: timestamp('assessed_at').defaultNow().notNull(),
  ...timestamps,
});

export const initialScreenings = pgTable('initial_screenings', {
  id: uuid('id').defaultRandom().primaryKey(),
  patientId: uuid('patient_id').notNull().references(() => patients.id, { onDelete: 'cascade' }),
  cbacAssessmentId: uuid('cbac_assessment_id').references(() => cbacAssessments.id),
  screenedBy: uuid('screened_by').notNull().references(() => staffUsers.id),
  facilityId: uuid('facility_id').notNull().references(() => facilities.id),
  sbp1: smallint('sbp_1').notNull(),
  dbp1: smallint('dbp_1').notNull(),
  sbp2: smallint('sbp_2'),
  dbp2: smallint('dbp_2'),
  pulseBpm: smallint('pulse_bpm'),
  rbsMgDl: smallint('rbs_mg_dl').notNull(),
  hasEmergencySymptoms: boolean('has_emergency_symptoms').default(false).notNull(),
  notes: text('notes'),
  screenedAt: timestamp('screened_at').defaultNow().notNull(),
  ...timestamps,
}, (t) => [index('idx_screenings_patient_time').on(t.patientId, t.screenedAt)]);

export const referrals = pgTable('referrals', {
  id: uuid('id').defaultRandom().primaryKey(),
  referralCode: varchar('referral_code', { length: 30 }).notNull().unique(),
  patientId: uuid('patient_id').notNull().references(() => patients.id, { onDelete: 'cascade' }),
  screeningId: uuid('screening_id').references(() => initialScreenings.id),
  cbacAssessmentId: uuid('cbac_assessment_id').references(() => cbacAssessments.id),
  fromFacilityId: uuid('from_facility_id').notNull().references(() => facilities.id),
  targetFacilityId: uuid('target_facility_id').notNull().references(() => facilities.id),
  createdBy: uuid('created_by').notNull().references(() => staffUsers.id),
  urgencyTier: smallint('urgency_tier').notNull(), // 1 to 5
  reason: text('reason').notNull(),
  slaDueAt: timestamp('sla_due_at').notNull(),
  status: varchar('status', { enum: ['PENDING', 'COMPLETED', 'OVERDUE', 'CANCELLED'] })
    .default('PENDING').notNull(),
  completedAt: timestamp('completed_at'),
  ...timestamps,
}, (t) => [index('idx_referrals_queue').on(t.targetFacilityId, t.status, t.urgencyTier, t.slaDueAt)]);

export const labConfirmations = pgTable('lab_confirmations', {
  id: uuid('id').defaultRandom().primaryKey(),
  patientId: uuid('patient_id').notNull().references(() => patients.id, { onDelete: 'cascade' }),
  referralId: uuid('referral_id').references(() => referrals.id),
  enteredBy: uuid('entered_by').notNull().references(() => staffUsers.id),
  facilityId: uuid('facility_id').notNull().references(() => facilities.id),
  fbsMgDl: smallint('fbs_mg_dl'),
  ppbsMgDl: smallint('ppbs_mg_dl'),

  
  hba1cPct: numeric('hba1c_pct', { precision: 4, scale: 2 }),
  
  confirmSbp: smallint('confirm_sbp'),
  
  confirmDbp: smallint('confirm_dbp'),
  
  serumCreatinineMgDl: numeric('serum_creatinine_mg_dl', { precision: 5, scale: 2 }),
  
  egfr: numeric('egfr', { precision: 5, scale: 1 }),
  urineAlbuminPositive: boolean('urine_albumin_positive'),
  lipidProfileDone: boolean('lipid_profile_done').default(false).notNull(),
  ecgDone: boolean('ecg_done').default(false).notNull(),
  eyeExamDone: boolean('eye_exam_done').default(false).notNull(),
  footExamDone: boolean('foot_exam_done').default(false).notNull(),
  notes: text('notes'),
  testedAt: timestamp('tested_at').defaultNow().notNull(),
  ...timestamps,
});

export const treatmentPlans = pgTable('treatment_plans', {
  id: uuid('id').defaultRandom().primaryKey(),
  patientId: uuid('patient_id').notNull().references(() => patients.id, { onDelete: 'cascade' }),
  referralId: uuid('referral_id').references(() => referrals.id),
  prescribedBy: uuid('prescribed_by').notNull().references(() => staffUsers.id),
  facilityId: uuid('facility_id').notNull().references(() => facilities.id),
  diagnosisHtn: boolean('diagnosis_htn').default(false).notNull(),
  diagnosisDm: boolean('diagnosis_dm').default(false).notNull(),

  bpTargetSbp: smallint('bp_target_sbp').default(140).notNull(),
  bpTargetDbp: smallint('bp_target_dbp').default(90).notNull(),
  medications: jsonb('medications')
    .$type<{ drug: string; dose: string; freq: string }[]>()
    .default([])
    .notNull(),
  refillDays: smallint('refill_days').default(30).notNull(),
  nextFollowupDueDate: date('next_followup_due_date').notNull(),
  isActive: boolean('is_active').default(true).notNull(),
  notes: text('notes'),
  startedAt: timestamp('started_at').defaultNow().notNull(),
  ...timestamps,
}, (t) => [
  // only one active plan per patienttss
  uniqueIndex('one_active_plan_per_patient').on(t.patientId).where(sql`${t.isActive} = true`),
]);

export const routineFollowupVisits = pgTable('routine_followup_visits', {
  id: uuid('id').defaultRandom().primaryKey(),
  patientId: uuid('patient_id').notNull().references(() => patients.id, { onDelete: 'cascade' }),
  treatmentPlanId: uuid('treatment_plan_id').notNull().references(() => treatmentPlans.id),
  recordedBy: uuid('recorded_by').notNull().references(() => staffUsers.id),
  facilityId: uuid('facility_id').notNull().references(() => facilities.id),
  sbp: smallint('sbp').notNull(),
  dbp: smallint('dbp').notNull(),
  pulseBpm: smallint('pulse_bpm'),
  glucoseType: varchar('glucose_type', { enum: ['FBS', 'PPBS', 'RBS'] }),
  glucoseValueMgDl: smallint('glucose_value_mg_dl'),
  medicationAdherence: varchar('medication_adherence', {
    enum: ['REGULAR', 'IRREGULAR', 'STOPPED'],
  }).notNull(),
  sideEffectsReported: boolean('side_effects_reported').default(false).notNull(),
  hasRedFlagSymptoms: boolean('has_red_flag_symptoms').default(false).notNull(),



  bpControlStatus: varchar('bp_control_status', {
    enum: ['CONTROLLED', 'UNCONTROLLED', 'CRITICAL_ALERT'],
  }),
  glucoseControlStatus: varchar('glucose_control_status', {
    enum: ['CONTROLLED', 'UNCONTROLLED', 'CRITICAL_ALERT'],
  }),
  escalatedToMo: boolean('escalated_to_mo').default(false).notNull(),
  medicineRefillIssuedDays: smallint('medicine_refill_issued_days').default(0).notNull(),
  nextFollowupDueDate: date('next_followup_due_date').notNull(),
  additionalDetails: text('additional_details'),
  visitedAt: timestamp('visited_at').defaultNow().notNull(),
  ...timestamps,
}, (t) => [index('idx_followups_patient_time').on(t.patientId, t.visitedAt)]);

export const dropoutTasks = pgTable('dropout_tasks', {
  id: uuid('id').defaultRandom().primaryKey(),
  patientId: uuid('patient_id').notNull().references(() => patients.id, { onDelete: 'cascade' }),
  referralId: uuid('referral_id').references(() => referrals.id),
  treatmentPlanId: uuid('treatment_plan_id').references(() => treatmentPlans.id),
  taskType: varchar('task_type', {
    enum: ['PRE_DIAGNOSIS_OVERDUE', 'DAY_31_60_ASHA', 'DAY_61_90_CHO_ANM', 'DAY_90_PLUS_MO_DEFAULTER'],
  }).notNull(),
  assignedRole: varchar('assigned_role', {
    enum: ['ASHA', 'ANM', 'MPW', 'CHO', 'LAB_TECH', 'MO'],
  }).notNull(),
  assignedTo: uuid('assigned_to').references(() => staffUsers.id),
  daysOverdue: smallint('days_overdue').default(0).notNull(),
  reasonCode: varchar('reason_code', {
    enum: [
      'FELT_FINE', 'SIDE_EFFECTS', 'MEDICINE_STOCKOUT', 'TRAVEL_OR_WAGE_LOSS',
      'PRIVATE_OR_ALT_CARE', 'MIGRATED_OR_RELOCATED', 'DECEASED_OR_OTHER',
    ],
  }),
  outreachNotes: text('outreach_notes'),
  status: varchar('status', { enum: ['OPEN', 'RE_ENGAGED', 'CLOSED'] }).default('OPEN').notNull(),
  resolvedBy: uuid('resolved_by').references(() => staffUsers.id),
  resolvedAt: timestamp('resolved_at'),
  ...timestamps,
}, (t) => [index('idx_dropout_open').on(t.assignedTo, t.taskType, t.status)]);