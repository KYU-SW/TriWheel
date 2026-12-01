export const EMPTY_PATIENT = {
  age: '', sex: '', mental: '', sbp: '', dbp: '', hr: '', rr: '', bt: '', saturation: '', nrs: '', chiefComplaint: '', arrival: '',
  bleeding: 'unknown', mechanism: 'unknown', onset: '', conditions: '',
}

export const EXAMPLES = {
  accident: {
    label: '교통사고 환자',
    note: '가상 환자 · 외상/119',
    age: '34', sex: '2', mental: '1', sbp: '102', dbp: '68', hr: '118', rr: '26', bt: '36.7', saturation: '94', nrs: '7', chiefComplaint: 'trauma', arrival: '2',
    bleeding: 'unknown', mechanism: 'traffic', onset: '20분 전', conditions: '',
  },
  chest: {
    label: '흉통 환자',
    note: '가상 환자 · 흉통',
    age: '72', sex: '2', mental: '1', sbp: '88', dbp: '54', hr: '118', rr: '26', bt: '36.8', saturation: '88', nrs: '8', chiefComplaint: 'chest', arrival: '2',
    bleeding: 'none', mechanism: 'unknown', onset: '1시간 전', conditions: '고혈압',
  },
  mild: {
    label: '경증 환자',
    note: '가상 환자 · 경증',
    age: '29', sex: '1', mental: '1', sbp: '122', dbp: '76', hr: '78', rr: '16', bt: '36.6', saturation: '98', nrs: '2', chiefComplaint: 'fever', arrival: '1',
    bleeding: 'none', mechanism: 'unknown', onset: '어제 저녁', conditions: '',
  },
}

export const COMPLAINTS = [
  ['chest', '흉통'], ['dyspnea', '호흡곤란'], ['neuro', '신경계·어지럼'], ['abdomen', '복통·소화기'], ['fever', '발열'], ['trauma', '외상'], ['bleed', '출혈'], ['other', '기타'],
]

export const COMPLAINT_LABELS = Object.fromEntries(COMPLAINTS)

export const QUESTIONS = {
  common: ['증상 발생 시각', '기저질환'],
  chest: ['통증 양상과 방사통', '식은땀·호흡곤란'],
  dyspnea: ['말할 때 문장이 끊기는지', '천명·기침'],
  neuro: ['마지막 정상 시각', '편측 마비·언어 장애', '혈당'],
  abdomen: ['토혈·흑색변·혈변', '임신 가능성'],
  fever: ['면역저하', '의식 변화'],
  bleed: ['출혈 시작 시각과 양', '어지러움·실신'],
  trauma: ['출혈 부위와 양', '의식 소실', '목·척추 통증'],
}

export const FIELD_LABELS = {
  age: '나이', sex: '성별', mental: '의식', sbp: '수축기혈압', dbp: '이완기혈압', hr: '맥박', rr: '호흡수', bt: '체온', saturation: '산소포화도', nrs: '통증 NRS', chiefComplaint: '주호소', arrival: '도착 수단', bleeding: '출혈 경향', mechanism: '사고 기전', onset: '증상 발생 시각', conditions: '기저질환',
}

export const RANGE_RULES = {
  age: [16, 100, '세'], sbp: [50, 275, 'mmHg'], dbp: [30, 160, 'mmHg'], hr: [30, 150, '회/분'], rr: [10, 40, '회/분'], bt: [34, 42, '℃'], saturation: [20, 100, '%'], nrs: [0, 10, '점'],
}

export const KTAS = {
  1: { title: '소생', color: '#1e88e5' }, 2: { title: '응급', color: '#d32f2f' }, 3: { title: '긴급', color: '#f9a825' }, 4: { title: '준응급', color: '#43a047' }, 5: { title: '비응급', color: '#bdbdbd' },
}
