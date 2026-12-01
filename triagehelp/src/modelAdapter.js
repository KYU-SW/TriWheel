/*
 * 모델 계산 경계 — 팀원 원본 모델(model_12inputs.json)과 예측기(predict.js)를 그대로 호출한다.
 * 이전 데모 계산기는 지웠다. 화면이 쓰는 값은 팀원 predict()의 결과를 그대로 두고,
 * 고위험 경고 문장(alertMessage)만 여기서 덧붙인다.
 */
import model from './model_12inputs.json' with { type: 'json' }  // Node·Vite 공통 JSON 가져오기
import { predict as originalPredict, range as originalRange } from './predict.js'

export const MODEL_STATUS = {
  source: `원본 모델 ${model.meta?.version ?? ''}`.trim(),
  isOriginal: true,
  message: `팀원 학습 모델(model_12inputs.json, 학습 ${model.meta?.n ?? '-'}건)과 predict.js로 계산합니다. 확률은 참고용입니다.`,
}

// 고위험 경고 기준: 모델 파일의 보정 확률 기준(threshold.p_cal, 현재 0.10). 판정은 predict.js의 alert(z ≥ threshold.z)를 그대로 쓴다.
export const HIGH_RISK_P = model.threshold?.p_cal ?? 0.1

const pct = (p) => `${Math.round(p * 100)}%`

export function predict(inputs) {
  const result = originalPredict(model, inputs)
  const alertMessage = result.alert
    ? `고위험(KTAS 1~2단계) 모델 확률 ${pct(result.pHigh)} — 경고 기준 ${pct(HIGH_RISK_P)} 이상입니다. 즉시 재평가를 고려하세요.`
    : ''
  return { ...result, alertMessage }
}

// 후보 범위: 팀원 predict.js의 range(cum, qc, qm, floor)를 그대로 쓴다.
export function range(cum, qc, qm, floor) {
  return originalRange(cum, qc, qm, floor)
}

// 화면 입력값 → 팀원 predict() 입력 형식 (predict.js 머리 주석의 코드표를 따름)
export function toModelInputs(patient) {
  const num = (value) => (value === '' || value == null ? null : Number(value))
  return {
    Sex: num(patient.sex), Age: num(patient.age), Mental: num(patient.mental),
    SBP: num(patient.sbp), DBP: num(patient.dbp), HR: num(patient.hr), RR: num(patient.rr),
    BT: num(patient.bt), Saturation: num(patient.saturation), NRS_pain: num(patient.nrs),
    cc: patient.chiefComplaint && patient.chiefComplaint !== 'other' ? [patient.chiefComplaint] : [],
    arrival: num(patient.arrival),
  }
}
