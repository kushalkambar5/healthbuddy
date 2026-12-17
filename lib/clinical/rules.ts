import { addHours } from '@/lib/helpers';
import { classifyBp, type UrgencyTier } from './scoring';

export type MedicationItem = { drug: string; dose: string; freq: string };

type Stage2GlucoseClassification =
  | 'NORMAL'
  | 'BORDERLINE_FASTING'
  | 'IFG'
  | 'IGT'
  | 'COMBINED_IFG_IGT'
  | 'DIABETES_RANGE';

type ControlStatus = 'CONTROLLED' | 'UNCONTROLLED' | 'CRITICAL_ALERT';
type GlucoseTestType = 'FBS' | 'PPBS' | 'RBS';

export function classifyStage2Glucose(input: {
  fbsMgDl?: number | null;
  ppbsMgDl?: number | null;
  hba1cPct?: number | null;
}) {
  const fbs = input.fbsMgDl ?? null;
  const ppbs = input.ppbsMgDl ?? null;
  const hba1c = input.hba1cPct ?? null;

  const isHypoglycemia = (fbs !== null && fbs < 70) || (ppbs !== null && ppbs < 70);
  const isSevereHyperglycemia = (fbs !== null && fbs >= 300) || (ppbs !== null && ppbs >= 300);

  const build = (
    classification: Stage2GlucoseClassification,
    label: string,
    clinicalAction: string,
    isDiabetes: boolean,
    isPrediabetes: boolean,
  ) => ({
    classification,
    label,
    clinicalAction,
    isDiabetes,
    isPrediabetes,
    isHypoglycemia,
    isSevereHyperglycemia,
  });

  if ((fbs !== null && fbs >= 126) || (ppbs !== null && ppbs >= 200) || (hba1c !== null && hba1c >= 6.5)) {
    return build(
      'DIABETES_RANGE',
      'Diabetes Range (2023 NP-NCD / WHO)',
      'Route to PHC Medical Officer Queue 2 for diabetes confirmation and protocol therapy.',
      true,
      false,
    );
  }

  const fbsIfg = fbs !== null && fbs >= 110 && fbs <= 125;
  const ppbsIgt = ppbs !== null && ppbs >= 140 && ppbs <= 199;

  if (fbsIfg && ppbsIgt) {
    return build(
      'COMBINED_IFG_IGT',
      'Combined IFG + IGT (Prediabetes)',
      'High progression risk: structured lifestyle intervention at AAM and close 3-month re-testing.',
      false,
      true,
    );
  }

  if (fbsIfg) {
    return build(
      'IFG',
      'Impaired Fasting Glucose (IFG 110-125 mg/dL)',
      '2023 NP-NCD/WHO Prediabetes: intensive lifestyle counselling and re-test in 3-6 months.',
      false,
      true,
    );
  }

  if (ppbsIgt) {
    return build(
      'IGT',
      'Impaired Glucose Tolerance (IGT 140-199 mg/dL)',
      'Prediabetes: intensive diet/activity counselling at AAM and re-test in 3-6 months.',
      false,
      true,
    );
  }

  if (fbs !== null && fbs >= 100 && fbs <= 109) {
    return build(
      'BORDERLINE_FASTING',
      'Borderline Fasting (100-109 mg/dL, ADA Range)',
      'Below WHO/NP-NCD IFG cutoff; assess CV risk, counsel on diet/exercise, re-screen in 6-12 months.',
      false,
      true,
    );
  }

  return build(
    'NORMAL',
    'Normal Glucose',
    'No diabetes; continue routine annual PBS re-screening.',
    false,
    false,
  );
}

export function classifyLabGlucose(lab: {
  fbsMgDl?: number | null;
  ppbsMgDl?: number | null;
  hba1cPct?: string | number | null;
}) {
  return classifyStage2Glucose({
    fbsMgDl: lab.fbsMgDl,
    ppbsMgDl: lab.ppbsMgDl,
    hba1cPct: lab.hba1cPct != null ? Number(lab.hba1cPct) : null,
  });
}

export function determinePostLabOutcome(input: {
  fbsMgDl?: number | null;
  ppbsMgDl?: number | null;
  hba1cPct?: number | null;
  confirmSbp?: number | null;
  confirmDbp?: number | null;
  latestScreeningSbp?: number | null;
  latestScreeningDbp?: number | null;
  hasEmergencySymptoms?: boolean;
  now?: Date;
}) {
  const now = input.now ?? new Date();
  const glucoseEvaluation = classifyStage2Glucose({
    fbsMgDl: input.fbsMgDl,
    ppbsMgDl: input.ppbsMgDl,
    hba1cPct: input.hba1cPct,
  });

  const effectiveSbp = input.confirmSbp ?? input.latestScreeningSbp ?? null;
  const effectiveDbp = input.confirmDbp ?? input.latestScreeningDbp ?? null;
  const bpCategory = effectiveSbp !== null && effectiveDbp !== null
    ? classifyBp(effectiveSbp, effectiveDbp)
    : null;

  const isConfirmedBpHigh = bpCategory === 'GRADE_1' || bpCategory === 'GRADE_2' || bpCategory === 'GRADE_3';
  const isBpPrehypertension = bpCategory === 'PREHYPERTENSION';
  const base = { glucoseEvaluation, effectiveSbp, effectiveDbp, bpCategory };

  if (
    glucoseEvaluation.isHypoglycemia ||
    glucoseEvaluation.isSevereHyperglycemia ||
    (bpCategory === 'GRADE_3' && Boolean(input.hasEmergencySymptoms))
  ) {
    return {
      ...base,
      nextCareStatus: 'SUSPECTED' as const,
      routeToMoQueue2: true,
      urgencyTier: 1 as UrgencyTier,
      slaDueAt: addHours(4, now),
      reason: glucoseEvaluation.isHypoglycemia
        ? 'Lab hypoglycemia alert (<70 mg/dL) requiring immediate MO review.'
        : glucoseEvaluation.isSevereHyperglycemia
          ? 'Lab severe hyperglycemia (>=300 mg/dL) requiring same-day MO review.'
          : `Severe BP (${effectiveSbp}/${effectiveDbp}) with red-flag symptoms.`,
    };
  }

  if (
    bpCategory === 'GRADE_3' ||
    (isConfirmedBpHigh && glucoseEvaluation.isDiabetes) ||
    bpCategory === 'GRADE_2'
  ) {
    return {
      ...base,
      nextCareStatus: 'SUSPECTED' as const,
      routeToMoQueue2: true,
      urgencyTier: 2 as UrgencyTier,
      slaDueAt: addHours(48, now),
      reason: isConfirmedBpHigh && glucoseEvaluation.isDiabetes
        ? `Dual High Confirmed: BP ${effectiveSbp}/${effectiveDbp} + ${glucoseEvaluation.label}.`
        : `Confirmed ${bpCategory === 'GRADE_3' ? 'Grade 3' : 'Grade 2'} BP (${effectiveSbp}/${effectiveDbp}).`,
    };
  }

  if (glucoseEvaluation.isDiabetes) {
    return {
      ...base,
      nextCareStatus: 'SUSPECTED' as const,
      routeToMoQueue2: true,
      urgencyTier: 3 as UrgencyTier,
      slaDueAt: addHours(5 * 24, now),
      reason: `Confirmed Diabetes Range (FBS ${input.fbsMgDl ?? '-'} / PPBS ${input.ppbsMgDl ?? '-'} / HbA1c ${input.hba1cPct ?? '-'}) with BP <140/90.`,
    };
  }

  if (bpCategory === 'GRADE_1') {
    return {
      ...base,
      nextCareStatus: 'SUSPECTED' as const,
      routeToMoQueue2: true,
      urgencyTier: 4 as UrgencyTier,
      slaDueAt: addHours(7 * 24, now),
      reason: `Persistent Grade 1 BP (${effectiveSbp}/${effectiveDbp} mmHg) with non-diabetic glucose.`,
    };
  }

  if (glucoseEvaluation.isPrediabetes || isBpPrehypertension) {
    return {
      ...base,
      nextCareStatus: 'PRE_DISEASE' as const,
      routeToMoQueue2: false,
      urgencyTier: 5 as UrgencyTier,
      slaDueAt: addHours(90 * 24, now),
      reason: `${glucoseEvaluation.label}${isBpPrehypertension ? ' + Prehypertension' : ''}: route to AAM lifestyle counselling.`,
    };
  }

  return {
    ...base,
    nextCareStatus: 'NORMAL' as const,
    routeToMoQueue2: false,
    urgencyTier: null,
    slaDueAt: null,
    reason: 'Confirmatory labs & BP are within normal limits.',
  };
}

export function evaluateBpControl(
  sbp: number,
  dbp: number,
  targetSbp = 140,
  targetDbp = 90,
): ControlStatus {
  if (sbp >= 180 || dbp >= 110) return 'CRITICAL_ALERT';
  if (sbp < targetSbp && dbp < targetDbp) return 'CONTROLLED';
  return 'UNCONTROLLED';
}

export function evaluateGlucoseControl(type: GlucoseTestType, value: number) {
  if (value < 70 || value >= 300) {
    return {
      programStatus: 'CRITICAL_ALERT' as ControlStatus,
      clinicalTargetMet: false,
      clinicalTargetRange: type === 'FBS' ? '80-130 mg/dL' : type === 'PPBS' ? '<180 mg/dL' : '<180-200 mg/dL',
      programCutoffLabel: type === 'FBS' ? '<126 mg/dL' : '<200 mg/dL',
      alertType: (value < 70 ? 'HYPOGLYCEMIA' : 'SEVERE_HYPERGLYCEMIA') as 'HYPOGLYCEMIA' | 'SEVERE_HYPERGLYCEMIA',
    };
  }

  if (type === 'FBS') {
    return {
      programStatus: (value < 126 ? 'CONTROLLED' : 'UNCONTROLLED') as ControlStatus,
      clinicalTargetMet: value >= 80 && value <= 130,
      clinicalTargetRange: 'ICMR STW: 80-130 mg/dL',
      programCutoffLabel: 'IHCI/NP-NCD: <126 mg/dL',
      alertType: 'NONE' as const,
    };
  }

  return {
    programStatus: (value < 200 ? 'CONTROLLED' : 'UNCONTROLLED') as ControlStatus,
    clinicalTargetMet: value < 180,
    clinicalTargetRange: type === 'PPBS' ? 'ICMR STW: <180 mg/dL' : 'ICMR STW: <180-200 mg/dL',
    programCutoffLabel: 'IHCI/NP-NCD: <200 mg/dL',
    alertType: 'NONE' as const,
  };
}

export function evaluateFollowupVisit(input: {
  sbp: number;
  dbp: number;
  targetSbp?: number;
  targetDbp?: number;
  glucoseType?: GlucoseTestType | null;
  glucoseValueMgDl?: number | null;
  sideEffectsReported: boolean;
  hasRedFlagSymptoms: boolean;
}) {
  const targetSbp = input.targetSbp ?? 140;
  const targetDbp = input.targetDbp ?? 90;
  const bpControlStatus = evaluateBpControl(input.sbp, input.dbp, targetSbp, targetDbp);

  const glucoseDetails = input.glucoseType && input.glucoseValueMgDl != null
    ? evaluateGlucoseControl(input.glucoseType, input.glucoseValueMgDl)
    : null;
  const glucoseControlStatus = glucoseDetails?.programStatus ?? null;

  const reasons: string[] = [];
  if (bpControlStatus === 'CRITICAL_ALERT') {
    reasons.push(`Severe BP Alert (${input.sbp}/${input.dbp} mmHg)`);
  } else if (bpControlStatus === 'UNCONTROLLED') {
    reasons.push(`Uncontrolled BP (${input.sbp}/${input.dbp} vs target <${targetSbp}/${targetDbp})`);
  }

  if (glucoseControlStatus === 'CRITICAL_ALERT') {
    reasons.push(
      glucoseDetails?.alertType === 'HYPOGLYCEMIA'
        ? `Hypoglycemia Alert (${input.glucoseValueMgDl} mg/dL <70)`
        : `Severe Hyperglycemia Alert (${input.glucoseValueMgDl} mg/dL >=300)`,
    );
  } else if (glucoseControlStatus === 'UNCONTROLLED') {
    reasons.push(`Uncontrolled ${input.glucoseType} (${input.glucoseValueMgDl} mg/dL)`);
  }

  if (input.sideEffectsReported) reasons.push('Drug side effects reported');
  if (input.hasRedFlagSymptoms) reasons.push('Red-flag symptoms reported');

  return {
    bpControlStatus,
    glucoseControlStatus,
    glucoseDetails,
    escalatedToMo: reasons.length > 0,
    escalationReasons: reasons,
  };
}

export function evaluateAnnualSurveillance(
  labs: {
    testedAt: Date | string;
    serumCreatinineMgDl: string | number | null;
    egfr: string | number | null;
    urineAlbuminPositive: boolean | null;
    lipidProfileDone: boolean;
    ecgDone: boolean;
    eyeExamDone: boolean;
    footExamDone: boolean;
  }[],
  referenceDate = new Date(),
) {
  const cutoffMs = referenceDate.getTime() - 365 * 24 * 3600 * 1000;

  let lastKidney: Date | null = null;
  let lastEyes: Date | null = null;
  let lastHeart: Date | null = null;
  let lastFoot: Date | null = null;

  for (const lab of labs) {
    const dt = typeof lab.testedAt === 'string' ? new Date(lab.testedAt) : lab.testedAt;
    if (Number.isNaN(dt.getTime())) continue;

    if (lab.serumCreatinineMgDl !== null && lab.urineAlbuminPositive !== null && (!lastKidney || dt > lastKidney)) {
      lastKidney = dt;
    }
    if (lab.eyeExamDone && (!lastEyes || dt > lastEyes)) {
      lastEyes = dt;
    }
    if (lab.lipidProfileDone && lab.ecgDone && (!lastHeart || dt > lastHeart)) {
      lastHeart = dt;
    }
    if (lab.footExamDone && (!lastFoot || dt > lastFoot)) {
      lastFoot = dt;
    }
  }

  const kidneyDue = !lastKidney || lastKidney.getTime() < cutoffMs;
  const eyesDue = !lastEyes || lastEyes.getTime() < cutoffMs;
  const heartDue = !lastHeart || lastHeart.getTime() < cutoffMs;
  const footDue = !lastFoot || lastFoot.getTime() < cutoffMs;

  return {
    kidneyDue,
    eyesDue,
    heartDue,
    footDue,
    anyDue: kidneyDue || eyesDue || heartDue || footDue,
    lastKidneyDate: lastKidney?.toISOString() ?? null,
    lastEyesDate: lastEyes?.toISOString() ?? null,
    lastHeartDate: lastHeart?.toISOString() ?? null,
    lastFootDate: lastFoot?.toISOString() ?? null,
  };
}

export const IHCI_NPNCD_PROTOCOLS: {
  id: string;
  title: string;
  condition: 'HTN' | 'DM' | 'DUAL';
  description: string;
  bpTargetSbp: 130 | 140;
  bpTargetDbp: 80 | 90;
  diagnosisHtn: boolean;
  diagnosisDm: boolean;
  medications: MedicationItem[];
}[] = [
  {
    id: 'htn_step1',
    title: 'IHCI Step 1: Hypertension',
    condition: 'HTN',
    description: 'Initial CCB monotherapy for Grade 1/2 uncomplicated HTN',
    bpTargetSbp: 140,
    bpTargetDbp: 90,
    diagnosisHtn: true,
    diagnosisDm: false,
    medications: [{ drug: 'Amlodipine', dose: '5 mg', freq: 'OD (Morning)' }],
  },
  {
    id: 'htn_step2',
    title: 'IHCI Step 2: Hypertension Dual',
    condition: 'HTN',
    description: 'CCB + ARB combination for uncontrolled BP',
    bpTargetSbp: 140,
    bpTargetDbp: 90,
    diagnosisHtn: true,
    diagnosisDm: false,
    medications: [
      { drug: 'Amlodipine', dose: '5 mg', freq: 'OD (Morning)' },
      { drug: 'Telmisartan', dose: '40 mg', freq: 'OD (Morning)' },
    ],
  },
  {
    id: 'htn_step3',
    title: 'IHCI Step 3: Resistant HTN Triple',
    condition: 'HTN',
    description: 'CCB + ARB + Thiazide diuretic intensification',
    bpTargetSbp: 140,
    bpTargetDbp: 90,
    diagnosisHtn: true,
    diagnosisDm: false,
    medications: [
      { drug: 'Amlodipine', dose: '10 mg', freq: 'OD (Morning)' },
      { drug: 'Telmisartan', dose: '40 mg', freq: 'OD (Morning)' },
      { drug: 'Hydrochlorothiazide', dose: '12.5 mg', freq: 'OD (Morning)' },
    ],
  },
  {
    id: 'dm_step1',
    title: 'NP-NCD Step 1: Type 2 Diabetes',
    condition: 'DM',
    description: 'First-line Biguanide monotherapy with meal',
    bpTargetSbp: 130,
    bpTargetDbp: 80,
    diagnosisHtn: false,
    diagnosisDm: true,
    medications: [{ drug: 'Metformin', dose: '500 mg', freq: 'BD (After Meals)' }],
  },
  {
    id: 'dm_step2',
    title: 'NP-NCD Step 2: Diabetes Dual',
    condition: 'DM',
    description: 'Metformin + Sulfonylurea for uncontrolled HbA1c/FBS',
    bpTargetSbp: 130,
    bpTargetDbp: 80,
    diagnosisHtn: false,
    diagnosisDm: true,
    medications: [
      { drug: 'Metformin', dose: '1000 mg', freq: 'BD (After Meals)' },
      { drug: 'Glimepiride', dose: '1 mg', freq: 'OD (Before Breakfast)' },
    ],
  },
  {
    id: 'dual_htn_dm',
    title: 'Dual HTN + Diabetes Protocol (<130/80 Target)',
    condition: 'DUAL',
    description: 'Renoprotective ARB + CCB + Metformin per NP-NCD comorbidity rules',
    bpTargetSbp: 130,
    bpTargetDbp: 80,
    diagnosisHtn: true,
    diagnosisDm: true,
    medications: [
      { drug: 'Telmisartan', dose: '40 mg', freq: 'OD (Morning)' },
      { drug: 'Amlodipine', dose: '5 mg', freq: 'OD (Morning)' },
      { drug: 'Metformin', dose: '500 mg', freq: 'BD (After Meals)' },
    ],
  },
];

export const DROPOUT_REASONS = [
  {
    code: 'FELT_FINE',
    label: 'Felt fine / thought cured',
    actionHint: 'Counsel that BP & diabetes are silent lifelong conditions; never stop tablets without MO advice.',
    severity: 'counsel',
  },
  {
    code: 'SIDE_EFFECTS',
    label: 'Drug side effects (dizziness, cough, gastric upset)',
    actionHint: 'Flags PHC Medical Officer review for drug substitution or dose adjustment.',
    severity: 'mo_alert',
  },
  {
    code: 'MEDICINE_STOCKOUT',
    label: 'Medicine stockout at AAM / PHC',
    actionHint: 'Triggers pharmacy stockout alert on PHC MO Dashboard; arrange emergency supply.',
    severity: 'stockout',
  },
  {
    code: 'TRAVEL_OR_WAGE_LOSS',
    label: 'Travel distance / work timing / wage loss',
    actionHint: 'Shift refills to nearest AAM and consider 60-90 day stable refill duration.',
    severity: 'decentralize',
  },
  {
    code: 'PRIVATE_OR_ALT_CARE',
    label: 'Switched to private clinic / alternative system',
    actionHint: 'Verify continuity of medication and record external follow-up status.',
    severity: 'info',
  },
  {
    code: 'MIGRATED_OR_RELOCATED',
    label: 'Temporary migration / relocated',
    actionHint: 'Issue ABHA-linked transfer summary or mark patient as TRANSFERRED.',
    severity: 'transfer',
  },
  {
    code: 'DECEASED_OR_OTHER',
    label: 'Deceased / other outcome',
    actionHint: 'Verify outcome and optionally close active treatment plan.',
    severity: 'close',
  },
] as const;
