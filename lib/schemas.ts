import { z } from 'zod';

export const uuidSchema = z.string().uuid('Invalid UUID');

export const createCbacFieldsSchema = z.object({
  tobaccoScore: z.union([z.literal(0), z.literal(1), z.literal(2)]),
  alcoholScore: z.union([z.literal(0), z.literal(1)]),
  waistCm: z.number().min(40).max(220).nullable().optional(),
  waistScore: z.union([z.literal(0), z.literal(1), z.literal(2)]).optional(),
  physicalActivityScore: z.union([z.literal(0), z.literal(1)]),
  familyHistoryScore: z.union([z.literal(0), z.literal(2)]),
  partBRedFlag: z.boolean().default(false),
  partBSymptomsNotes: z.string().max(1000).nullable().optional(),
  additionalDetails: z.string().max(1000).nullable().optional(),
});

export const createPatientSchema = z.object({
  fullName: z.string().trim().min(2).max(150),
  dob: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'DOB must be YYYY-MM-DD'),
  sex: z.enum(['MALE', 'FEMALE', 'OTHER']),
  phoneNo: z.string().trim().regex(/^\d{10,15}$/, 'Phone number must be 10-15 digits'),
  abhaId: z.string().trim().max(30).nullable().optional(),
  householdCode: z.string().trim().max(50).nullable().optional(),
  villageId: uuidSchema,
  preferredLanguage: z.enum(['en', 'kn', 'mr']).default('en'),
  cbac: createCbacFieldsSchema.optional(),
});

export const createCbacSchema = z.object({
  patientId: uuidSchema,
}).merge(createCbacFieldsSchema);

export const createScreeningSchema = z.object({
  patientId: uuidSchema,
  cbacAssessmentId: uuidSchema.nullable().optional(),
  sbp1: z.number().int().min(50).max(300),
  dbp1: z.number().int().min(30).max(200),
  sbp2: z.number().int().min(50).max(300).nullable().optional(),
  dbp2: z.number().int().min(30).max(200).nullable().optional(),
  pulseBpm: z.number().int().min(30).max(250).nullable().optional(),
  rbsMgDl: z.number().int().min(20).max(1000),
  hasEmergencySymptoms: z.boolean().default(false),
  notes: z.string().max(1000).nullable().optional(),
}).superRefine((data, ctx) => {
  if (data.dbp1 >= data.sbp1) {
    ctx.addIssue({
      code: 'custom',
      message: 'DBP 1 must be strictly lower than SBP 1',
      path: ['dbp1'],
    });
  }
  const hasSbp2 = data.sbp2 !== null && data.sbp2 !== undefined;
  const hasDbp2 = data.dbp2 !== null && data.dbp2 !== undefined;
  if (hasSbp2 !== hasDbp2) {
    ctx.addIssue({
      code: 'custom',
      message: 'Both SBP 2 and DBP 2 must be provided together',
      path: ['sbp2'],
    });
  }
  if (hasSbp2 && hasDbp2 && data.dbp2! >= data.sbp2!) {
    ctx.addIssue({
      code: 'custom',
      message: 'DBP 2 must be strictly lower than SBP 2',
      path: ['dbp2'],
    });
  }
  // Repeat BP required when reading 1 is >= 140/90
  if ((data.sbp1 >= 140 || data.dbp1 >= 90) && (!hasSbp2 || !hasDbp2)) {
    ctx.addIssue({
      code: 'custom',
      message: 'Mandatory repeat BP (SBP 2 & DBP 2 after 2-5 min rest) is required when reading 1 is >= 140/90 mmHg',
      path: ['sbp2'],
    });
  }
});

export const createLabSchema = z.object({
  patientId: uuidSchema,
  referralId: uuidSchema.nullable().optional(),
  fbsMgDl: z.number().int().min(20).max(1000).nullable().optional(),
  ppbsMgDl: z.number().int().min(20).max(1000).nullable().optional(),
  hba1cPct: z.number().min(3.0).max(25.0).nullable().optional(),
  confirmSbp: z.number().int().min(50).max(300).nullable().optional(),
  confirmDbp: z.number().int().min(30).max(200).nullable().optional(),
  serumCreatinineMgDl: z.number().positive().max(30).nullable().optional(),
  egfr: z.number().min(0).max(200).nullable().optional(),
  urineAlbuminPositive: z.boolean().nullable().optional(),
  lipidProfileDone: z.boolean().default(false),
  ecgDone: z.boolean().default(false),
  eyeExamDone: z.boolean().default(false),
  footExamDone: z.boolean().default(false),
  hasEmergencySymptoms: z.boolean().default(false),
  notes: z.string().max(1000).nullable().optional(),
}).superRefine((data, ctx) => {
  const hasSbp = data.confirmSbp !== null && data.confirmSbp !== undefined;
  const hasDbp = data.confirmDbp !== null && data.confirmDbp !== undefined;
  if (hasSbp !== hasDbp) {
    ctx.addIssue({
      code: 'custom',
      message: 'Confirmatory SBP and DBP must be entered together',
      path: ['confirmSbp'],
    });
  }
  if (hasSbp && hasDbp && data.confirmDbp! >= data.confirmSbp!) {
    ctx.addIssue({
      code: 'custom',
      message: 'Confirmatory DBP must be strictly lower than SBP',
      path: ['confirmDbp'],
    });
  }
  const hasAny =
    data.fbsMgDl != null ||
    data.ppbsMgDl != null ||
    data.hba1cPct != null ||
    hasSbp ||
    data.serumCreatinineMgDl != null ||
    data.egfr != null ||
    data.urineAlbuminPositive != null ||
    data.lipidProfileDone ||
    data.ecgDone ||
    data.eyeExamDone ||
    data.footExamDone;
  if (!hasAny) {
    ctx.addIssue({
      code: 'custom',
      message: 'At least one lab or organ examination measurement is required',
    });
  }
});

export const medicationItemSchema = z.object({
  drug: z.string().trim().min(1).max(100),
  dose: z.string().trim().min(1).max(50),
  freq: z.string().trim().min(1).max(50),
});

export const createTreatmentPlanSchema = z.object({
  patientId: uuidSchema,
  referralId: uuidSchema.nullable().optional(),
  diagnosisHtn: z.boolean(),
  diagnosisDm: z.boolean(),
  bpTargetSbp: z.union([z.literal(130), z.literal(140)]).default(140),
  bpTargetDbp: z.union([z.literal(80), z.literal(90)]).default(90),
  medications: z.array(medicationItemSchema).min(1, 'At least one medication is required'),
  refillDays: z.union([z.literal(15), z.literal(30), z.literal(60), z.literal(90)]).default(30),
  nextFollowupDueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  notes: z.string().max(1500).nullable().optional(),
}).superRefine((data, ctx) => {
  if (!data.diagnosisHtn && !data.diagnosisDm) {
    ctx.addIssue({
      code: 'custom',
      message: 'Must confirm Hypertension and/or Diabetes diagnosis',
      path: ['diagnosisHtn'],
    });
  }
});

export const createFollowupSchema = z.object({
  patientId: uuidSchema,
  sbp: z.number().int().min(50).max(300),
  dbp: z.number().int().min(30).max(200),
  pulseBpm: z.number().int().min(30).max(250).nullable().optional(),
  glucoseType: z.enum(['FBS', 'PPBS', 'RBS']).nullable().optional(),
  glucoseValueMgDl: z.number().int().min(20).max(1000).nullable().optional(),
  medicationAdherence: z.enum(['REGULAR', 'IRREGULAR', 'STOPPED']),
  sideEffectsReported: z.boolean().default(false),
  hasRedFlagSymptoms: z.boolean().default(false),
  medicineRefillIssuedDays: z.number().int().min(0).max(90).default(30),
  additionalDetails: z.string().max(1000).nullable().optional(),
}).superRefine((data, ctx) => {
  if (data.dbp >= data.sbp) {
    ctx.addIssue({
      code: 'custom',
      message: 'DBP must be strictly lower than SBP',
      path: ['dbp'],
    });
  }
  const hasType = data.glucoseType !== null && data.glucoseType !== undefined;
  const hasVal = data.glucoseValueMgDl !== null && data.glucoseValueMgDl !== undefined;
  if (hasType !== hasVal) {
    ctx.addIssue({
      code: 'custom',
      message: 'Both glucose test type and value must be provided together',
      path: ['glucoseValueMgDl'],
    });
  }
});

export const updateDropoutTaskSchema = z.object({
  reasonCode: z.enum([
    'FELT_FINE',
    'SIDE_EFFECTS',
    'MEDICINE_STOCKOUT',
    'TRAVEL_OR_WAGE_LOSS',
    'PRIVATE_OR_ALT_CARE',
    'MIGRATED_OR_RELOCATED',
    'DECEASED_OR_OTHER',
  ]),
  outreachNotes: z.string().max(1500).nullable().optional(),
  status: z.enum(['OPEN', 'RE_ENGAGED', 'CLOSED']).default('RE_ENGAGED'),
  updatePatientStatus: z.enum(['TRANSFERRED', 'DECEASED']).optional(),
});

export const patientLookupSchema = z.object({
  phoneNo: z.string().trim().regex(/^\d{10,15}$/, 'Enter a valid 10-digit phone number'),
  dob: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'DOB must be YYYY-MM-DD').optional(),
});

export const patientLanguageSchema = z.object({
  preferredLanguage: z.enum(['en', 'kn', 'mr']),
});
