import { COMPLAINT_LABELS, FIELD_LABELS, QUESTIONS, RANGE_RULES } from './data.js'
import { MODEL_STATUS, predict, range as modelRange, toModelInputs } from './modelAdapter.js'

export { MODEL_STATUS }

export function hasCoreInput(patient) {
  return ['age', 'sex', 'mental', 'sbp', 'dbp', 'hr', 'rr', 'bt', 'nrs', 'chiefComplaint', 'arrival'].some((key) => String(patient[key] ?? '').trim() !== '')
}

export function getRangeWarnings(patient) {
  return Object.entries(RANGE_RULES).flatMap(([key, [min, max, unit]]) => {
    const value = patient[key]
    if (value === '' || value == null) return []
    const number = Number(value)
    return number < min || number > max ? [{ key, label: FIELD_LABELS[key], value, min, max, unit }] : []
  })
}

export function getRedFlags(patient) {
  const flags = []
  const num = (key) => patient[key] === '' ? null : Number(patient[key])
  const mental = num('mental'), sat = num('saturation'), rr = num('rr'), sbp = num('sbp'), hr = num('hr'), bt = num('bt'), age = num('age'), nrs = num('nrs')
  if (mental === 3 || mental === 4) flags.push({ label: '의식 저하', detail: mental === 4 ? '무반응' : '통증 반응' })
  if (sat != null && sat < 90) flags.push({ label: '낮은 산소포화도', detail: `SpO₂ ${sat}%` })
  if (rr != null && (rr > 30 || rr < 10)) flags.push({ label: '비정상 호흡수', detail: `호흡수 ${rr}회/분` })
  if (sbp != null && sbp < 90) flags.push({ label: '저혈압', detail: `수축기 ${sbp}mmHg` })
  if (hr != null && sbp != null && sbp !== 0 && hr / sbp >= 1) flags.push({ label: '맥박-혈압 비율 상승', detail: `맥박/수축기 ${(hr / sbp).toFixed(2)}` })
  if (hr != null && (hr > 130 || hr < 40)) flags.push({ label: '비정상 맥박', detail: `맥박 ${hr}회/분` })
  if (bt != null && (bt >= 40 || bt < 35)) flags.push({ label: '극단적 체온', detail: `체온 ${bt}℃` })
  if (patient.chiefComplaint === 'chest' && (age >= 65 || nrs >= 7 || sbp < 100)) flags.push({ label: '고위험 흉통', detail: '연령·통증·혈압 기준 중 하나 이상' })
  return flags
}

// 후보 범위: 팀원 predict.js의 range()를 그대로 쓴다 (cum = P(KTAS ≤ 1~4) 4개)
export function range(cum, qc, qm, floor = 5) {
  if (!cum?.length) return [floor, floor]
  return modelRange(cum, qc, qm, floor)
}

export function getSensitivityConfig(sensitivity) {
  if (sensitivity === 'high') return { label: '높음', qc: .4, qm: .7 }
  if (sensitivity === 'veryHigh') return { label: '매우 높음', qc: .33, qm: .7 }
  return { label: '보통', qc: .5, qm: .7 }
}

function direction(key, value) {
  const number = Number(value)
  const tests = {
    sbp: number < 100 ? ['↓', '낮음'] : number > 140 ? ['↑', '높음'] : ['•', '정상 범위'],
    dbp: number < 60 ? ['↓', '낮음'] : number > 90 ? ['↑', '높음'] : ['•', '정상 범위'],
    hr: number < 60 ? ['↓', '낮음'] : number > 100 ? ['↑', '높음'] : ['•', '정상 범위'],
    rr: number < 12 ? ['↓', '낮음'] : number > 20 ? ['↑', '높음'] : ['•', '정상 범위'],
    bt: number < 36 ? ['↓', '낮음'] : number > 37.5 ? ['↑', '높음'] : ['•', '정상 범위'],
    saturation: number < 95 ? ['↓', '낮음'] : ['•', '정상 범위'],
    nrs: number >= 7 ? ['↑', '높음'] : number >= 4 ? ['↑', '중등도'] : ['•', '낮음'],
    age: number >= 65 ? ['↑', '고령'] : ['•', '일반 범위'],
  }
  return tests[key] || ['•', '확인']
}

// 팀원 predict()의 groups(묶음별 로짓 합, 배열)를 묶음 이름 → |로짓| 으로 바꾼다
function groupWeights(prediction) {
  return Object.fromEntries((prediction.groups || []).map(({ group, logit }) => [group, Math.abs(logit)]))
}

export function getEvidence(patient, prediction) {
  const g = groupWeights(prediction)
  const candidates = [
    ['hr', patient.hr, '맥박', '회/분', g['활력징후'] || 0], ['sbp', patient.sbp, '수축기혈압', 'mmHg', g['활력징후'] || 0], ['rr', patient.rr, '호흡수', '회/분', g['활력징후'] || 0],
    ['saturation', patient.saturation, '산소포화도', '%', g['활력징후'] || 0], ['nrs', patient.nrs, '통증 NRS', '점', g['통증'] || 0], ['bt', patient.bt, '체온', '℃', g['활력징후'] || 0],
    ['mental', patient.mental, '의식', '', g['의식'] || 0], ['age', patient.age, '나이', '세', g['나이·성별'] || 0],
  ].filter(([, value]) => value !== '' && value != null).sort((a, b) => b[4] - a[4]).slice(0, 3)
  return candidates.map(([key, value, label, unit]) => {
    const [arrow, status] = direction(key, value)
    const display = key === 'mental' ? ({ 1: '명료', 2: '언어 반응', 3: '통증 반응', 4: '무반응' }[value] || value) : `${value}${unit}`
    return { key, text: `${label} ${display}`, arrow, status }
  })
}

export function getMissingItems(patient, checkedQuestions = {}) {
  const missing = Object.entries({ age: patient.age, sex: patient.sex, mental: patient.mental, sbp: patient.sbp, dbp: patient.dbp, hr: patient.hr, rr: patient.rr, bt: patient.bt, saturation: patient.saturation, nrs: patient.nrs, chiefComplaint: patient.chiefComplaint, arrival: patient.arrival, onset: patient.onset, conditions: patient.conditions }).filter(([, value]) => value === '' || value == null).map(([key]) => FIELD_LABELS[key])
  const questionKeys = ['common', ...(patient.chiefComplaint && QUESTIONS[patient.chiefComplaint] ? [patient.chiefComplaint] : [])]
  const questions = questionKeys.flatMap((section) => (QUESTIONS[section] || []).map((label) => ({ label, checked: Boolean(checkedQuestions[label]) })))
  return { missing, questions, total: missing.length + questions.length, complete: questions.filter((item) => item.checked).length }
}

export function calculate(patient, sensitivity, checkedQuestions) {
  const prediction = predict(toModelInputs(patient))
  const redFlags = getRedFlags(patient)
  const config = getSensitivityConfig(sensitivity)
  const floor = redFlags.length ? (redFlags.some((flag) => flag.label === '의식 저하' && flag.detail === '무반응') ? 1 : 2) : 5
  const aiRange = range(prediction.cum, config.qc, config.qm, floor)
  return { prediction, redFlags, aiRange, evidence: getEvidence(patient, prediction), missing: getMissingItems(patient, checkedQuestions), rangeConfig: config }
}

export function formatRange([min, max]) { return `${min}–${max}단계` }
export function complaintLabel(key) { return COMPLAINT_LABELS[key] || '주호소 미입력' }
