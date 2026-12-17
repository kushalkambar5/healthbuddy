import { addHours } from '@/lib/helpers';

export type SexType = 'MALE' | 'FEMALE' | 'OTHER';

export const PART_B_SYMPTOMS = [
  { id: 'chest_pain', label: 'Chest pain, tightness, or pressure', category: 'Cardiac / Stroke' },
  { id: 'breathlessness', label: 'Shortness of breath at rest or mild exertion', category: 'Cardiac / Respiratory' },
  { id: 'focal_weakness', label: 'Sudden weakness/numbness in face, arm, or leg, or slurred speech', category: 'Stroke' },
  { id: 'vision_loss', label: 'Sudden blurring or loss of vision', category: 'Ocular / Hypertensive' },
  { id: 'foot_ulcer', label: 'Non-healing foot ulcer, recurrent boils, or loss of foot sensation', category: 'Diabetic Complication' },
  { id: 'classic_dm', label: 'Excessive thirst, frequent urination, or unexplained rapid weight loss', category: 'Hyperglycemia' },
] as const;

export function computeAgeScore(age: number): 0 | 1 | 2 {
  if (age < 30) {
    throw new Error('Adult must be at least 30 years old for NP-NCD PBS screening');
  }
  if (age <= 39) return 0;
  if (age <= 49) return 1;
  return 2;
}

export function computeWaistScore(sex: SexType, waistCm: number): 0 | 1 | 2 {
  if (sex === 'FEMALE') {
    if (waistCm <= 80) return 0;
    if (waistCm <= 90) return 1;
    return 2;
  }
  // MALE or OTHER uses standard male cutoff per NP-NCD CBAC table
  if (waistCm <= 90) return 0;
  if (waistCm <= 100) return 1;
  return 2;
}

export interface CbacScoreInput {
  ageScore: 0 | 1 | 2;
  tobaccoScore: 0 | 1 | 2;
  alcoholScore: 0 | 1;
  waistScore: 0 | 1 | 2;
  physicalActivityScore: 0 | 1;
  familyHistoryScore: 0 | 2;
  partBRedFlag: boolean;
}

export interface CbacEvaluation {
  totalScore: number;
  isHighRisk: boolean;
  riskBucket: 'HIGH' | 'LOWER';
  requiresImmediateReferral: boolean;
}

export function evaluateCbac(input: CbacScoreInput): CbacEvaluation {
  const totalScore =
    input.ageScore +
    input.tobaccoScore +
    input.alcoholScore +
    input.waistScore +
    input.physicalActivityScore +
    input.familyHistoryScore;

  const isHighRisk = totalScore > 4;

  return {
    totalScore,
    isHighRisk,
    riskBucket: isHighRisk ? 'HIGH' : 'LOWER',
    requiresImmediateReferral: input.partBRedFlag,
  };
}

export type BpCategory = 'NORMAL' | 'PREHYPERTENSION' | 'GRADE_1' | 'GRADE_2' | 'GRADE_3';
export type Day1RbsCategory = 'HYPOGLYCEMIA' | 'NORMAL' | 'SUSPECTED' | 'HIGH_SUSPICION';
export type DecisionMatrixOutcome =
  | 'BOTH_NORMAL'
  | 'PREHYPERTENSION'
  | 'HYPOGLYCEMIA_ALERT'
  | 'BP_HIGH_ONLY'
  | 'GLUCOSE_HIGH_ONLY'
  | 'DUAL_HIGH';
export type UrgencyTier = 1 | 2 | 3 | 4 | 5;

export function classifyBp(sbp: number, dbp: number): BpCategory {
  if (sbp >= 180 || dbp >= 110) return 'GRADE_3';
  if (sbp >= 160 || dbp >= 100) return 'GRADE_2';
  if (sbp >= 140 || dbp >= 90) return 'GRADE_1';
  if (sbp >= 120 || dbp >= 80) return 'PREHYPERTENSION';
  return 'NORMAL';
}

export function requiresRepeatBp(sbp1: number, dbp1: number): boolean {
  return sbp1 >= 140 || dbp1 >= 90;
}

export function classifyDay1Rbs(rbsMgDl: number): Day1RbsCategory {
  if (rbsMgDl < 70) return 'HYPOGLYCEMIA';
  if (rbsMgDl <= 139) return 'NORMAL';
  if (rbsMgDl <= 199) return 'SUSPECTED';
  return 'HIGH_SUSPICION';
}

export interface InitialScreeningInput {
  sbp1: number;
  dbp1: number;
  sbp2?: number | null;
  dbp2?: number | null;
  rbsMgDl: number;
  hasEmergencySymptoms: boolean;
  now?: Date;
}

export interface InitialScreeningEvaluation {
  effectiveSbp: number;
  effectiveDbp: number;
  repeatRequired: boolean;
  bpCategory: BpCategory;
  rbsCategory: Day1RbsCategory;
  decisionOutcome: DecisionMatrixOutcome;
  needsReferral: boolean;
  urgencyTier: UrgencyTier | null;
  slaHours: number | null;
  slaDueAt: Date | null;
  targetFacilityLevel: 'PHC' | 'AAM' | null;
  nextCareStatus: 'NORMAL' | 'PRE_DISEASE' | 'SUSPECTED';
  reason: string;
  actionSummary: string;
}

export function evaluateInitialScreening(input: InitialScreeningInput): InitialScreeningEvaluation {
  const now = input.now ?? new Date();
  const effectiveSbp = input.sbp2 ?? input.sbp1;
  const effectiveDbp = input.dbp2 ?? input.dbp1;
  const repeatRequired = requiresRepeatBp(input.sbp1, input.dbp1);

  const bpCategory = classifyBp(effectiveSbp, effectiveDbp);
  const rbsCategory = classifyDay1Rbs(input.rbsMgDl);

  const isBpHigh = bpCategory === 'GRADE_1' || bpCategory === 'GRADE_2' || bpCategory === 'GRADE_3';
  const isGlucoseHigh = rbsCategory === 'SUSPECTED' || rbsCategory === 'HIGH_SUSPICION';

  let decisionOutcome: DecisionMatrixOutcome;
  if (rbsCategory === 'HYPOGLYCEMIA') {
    decisionOutcome = 'HYPOGLYCEMIA_ALERT';
  } else if (isBpHigh && isGlucoseHigh) {
    decisionOutcome = 'DUAL_HIGH';
  } else if (isBpHigh) {
    decisionOutcome = 'BP_HIGH_ONLY';
  } else if (isGlucoseHigh) {
    decisionOutcome = 'GLUCOSE_HIGH_ONLY';
  } else if (bpCategory === 'PREHYPERTENSION') {
    decisionOutcome = 'PREHYPERTENSION';
  } else {
    decisionOutcome = 'BOTH_NORMAL';
  }

  let urgencyTier: UrgencyTier | null = null;
  let slaHours: number | null = null;
  let targetFacilityLevel: 'PHC' | 'AAM' | null = null;
  let nextCareStatus: 'NORMAL' | 'PRE_DISEASE' | 'SUSPECTED' = 'NORMAL';
  let reason = 'Normal BP (<120/80) and normal Day-1 RBS (70-139 mg/dL).';
  let actionSummary = 'Schedule routine annual PBS re-screening.';

  const isEmergency =
    (bpCategory === 'GRADE_3' && input.hasEmergencySymptoms) ||
    rbsCategory === 'HYPOGLYCEMIA' ||
    input.rbsMgDl >= 300;

  if (isEmergency) {
    urgencyTier = 1;
    slaHours = 4;
    targetFacilityLevel = 'PHC';
    nextCareStatus = 'SUSPECTED';
    if (rbsCategory === 'HYPOGLYCEMIA') {
      reason = `Hypoglycemia Alert: Day-1 RBS ${input.rbsMgDl} mg/dL (<70).`;
      actionSummary = 'Give fast-acting oral glucose/sugar if alert; immediate PHC MO evaluation.';
    } else if (input.rbsMgDl >= 300) {
      reason = `Severe Hyperglycemia Alert: Day-1 RBS ${input.rbsMgDl} mg/dL (>=300).`;
      actionSummary = 'Same-day PHC MO evaluation to rule out DKA/HHS and start therapy.';
    } else {
      reason = `Grade 3 BP (${effectiveSbp}/${effectiveDbp}) with red-flag symptoms.`;
      actionSummary = 'Immediate emergency referral to PHC/CHC Medical Officer (same day).';
    }
  } else if (
    bpCategory === 'GRADE_3' ||
    decisionOutcome === 'DUAL_HIGH' ||
    bpCategory === 'GRADE_2' ||
    rbsCategory === 'HIGH_SUSPICION'
  ) {
    urgencyTier = 2;
    slaHours = 48;
    targetFacilityLevel = 'PHC';
    nextCareStatus = 'SUSPECTED';
    if (decisionOutcome === 'DUAL_HIGH') {
      reason = `Dual High Risk: BP ${effectiveSbp}/${effectiveDbp} mmHg and Day-1 RBS ${input.rbsMgDl} mg/dL.`;
      actionSummary = 'Urgent 48h PHC MO referral + Stage-2 morning FBS/PPBS confirmation.';
    } else if (bpCategory === 'GRADE_3') {
      reason = `Asymptomatic Grade 3 BP (${effectiveSbp}/${effectiveDbp} mmHg).`;
      actionSummary = 'Urgent 24-48h PHC Medical Officer evaluation and confirmation.';
    } else if (bpCategory === 'GRADE_2') {
      reason = `Grade 2 Elevated BP (${effectiveSbp}/${effectiveDbp} mmHg).`;
      actionSummary = 'Prompt PHC Medical Officer evaluation within 24-48 hours.';
    } else {
      reason = `High-Suspicion Day-1 RBS (${input.rbsMgDl} mg/dL >=200).`;
      actionSummary = 'Expedited 24-48h Stage-2 FBS/PPBS & PHC Medical Officer review.';
    }
  } else if (bpCategory === 'GRADE_1' || rbsCategory === 'SUSPECTED') {
    urgencyTier = 4;
    slaHours = 7 * 24;
    nextCareStatus = 'SUSPECTED';
    if (bpCategory === 'GRADE_1') {
      targetFacilityLevel = 'PHC';
      reason = `Grade 1 Elevated BP (${effectiveSbp}/${effectiveDbp} mmHg).`;
      actionSummary = 'Refer for repeat BP measurement on another day within 7 days.';
    } else {
      targetFacilityLevel = 'AAM';
      reason = `Suspected Diabetes: Day-1 RBS ${input.rbsMgDl} mg/dL (140-199).`;
      actionSummary = 'Refer for next-morning Stage-2 FBS & 2-hr PPBS at AAM/PHC within 7 days.';
    }
  } else if (bpCategory === 'PREHYPERTENSION') {
    urgencyTier = 5;
    slaHours = 90 * 24;
    targetFacilityLevel = 'AAM';
    nextCareStatus = 'PRE_DISEASE';
    reason = `Prehypertension (${effectiveSbp}/${effectiveDbp} mmHg) with normal RBS (${input.rbsMgDl} mg/dL).`;
    actionSummary = 'Provide low-salt & lifestyle counselling at AAM; re-check BP in 3-6 months.';
  }

  const slaDueAt = slaHours !== null ? addHours(slaHours, now) : null;

  return {
    effectiveSbp,
    effectiveDbp,
    repeatRequired,
    bpCategory,
    rbsCategory,
    decisionOutcome,
    needsReferral: urgencyTier !== null,
    urgencyTier,
    slaHours,
    slaDueAt,
    targetFacilityLevel,
    nextCareStatus,
    reason,
    actionSummary,
  };
}
