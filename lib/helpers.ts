export function generateReferralCode(prefix: string = 'HB-REF'): string{
  const datePart = new Date().toISOString().slice(0,10).replace(/-/g,'');
  const randPart = Math.random().toString(36).slice(2,8).toUpperCase();
  return `${prefix}-${datePart}-${randPart}`;
}

export function addDaysIso(days: number): string{
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0,10);
}

export function calculateAge(dob: string | Date,asOf: Date = new Date()): number{
  const birth = typeof dob === 'string' ? new Date(`${dob}T00:00:00Z`) : dob;
  if(Number.isNaN(birth.getTime())){
    throw new Error('Invalid date of birth');
  }
  const y = asOf.getUTCFullYear();
  const m = asOf.getUTCMonth();
  const day = asOf.getUTCDate();

  let age = y - birth.getUTCFullYear();
  const mDiff = m - birth.getUTCMonth();
  if(mDiff < 0 || (mDiff === 0 && day < birth.getUTCDate())){
    age -= 1;
  }
  return age;
}

export function buildLocalizedReminder(params: {
  patientName: string;
  dueDate: string;
  facilityName: string;
  language: 'en' | 'kn' | 'mr';
}): string{
  const {patientName,dueDate,facilityName,language} = params;
  if(language === 'kn'){
    return `ನಮಸ್ಕಾರ ${patientName}, ನಿಮ್ಮ 30 ದಿನಗಳ ಬಿಪಿ/ಶುಗರ್ ತಪಾಸಣೆ ಮತ್ತು ಉಚಿತ ಔಷಧಿ ವಿತರಣೆ ದಿನಾಂಕ ${dueDate} ರಂದು ${facilityName} ನಲ್ಲಿ ನಿಗದಿಯಾಗಿದೆ. ದಯವಿಟ್ಟು ಚೆನ್ನಾಗಿದ್ದರೂ ಮಾತ್ರೆಗಳನ್ನು ನಿಲ್ಲಿಸಬೇಡಿ.`;
  }
  if(language === 'mr'){
    return `नमस्कार ${patientName}, तुमची ३० दिवसांची बीपी/साखर तपासणी आणि मोफत औषध वितरण तारीख ${dueDate} रोजी ${facilityName} येथे आहे. बरे वाटत असले तरी कृपया गोळ्या बंद करू नका.`;
  }
  return `Namaste ${patientName}, your 30-day BP/Sugar checkup & free medicine refill at ${facilityName} is due on ${dueDate}. Do not stop your medicines even when you feel fine.`;
}
