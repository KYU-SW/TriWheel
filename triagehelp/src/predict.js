/*
 * 판정 모델 예측기 — 모델 파일(model_12inputs.json 등)로 고위험 확률과 KTAS 5단계 확률을 계산한다.
 *
 * 팀원 원본(model/ 학습 코드와 함께 받은 predict.js)과 계산 순서·식이 같다.
 * 바꾼 것은 모양뿐이다: 한 줄에 몰린 식을 나누고 주석을 달았으며,
 * 브라우저 전역 변수·CommonJS(module.exports) 분기를 빼고 ES 모듈 export만 쓴다.
 * 결과가 같은지는 `npm run verify:model`(팀원 시험 사례 6건, 오차 1e-9 이내)로 확인한다.
 *
 * 입력 예: { Sex: 2, Age: 72, Mental: 1, NRS_pain: 8, SBP: 88, DBP: 54, HR: 118,
 *           RR: 26, BT: 36.8, Saturation: 88, cc: ['chest'], arrival: 2 }
 *  - 값이 없으면 null 또는 생략 → 학습 데이터 중앙값(model.median)으로 채우고 imputed에 이름을 남긴다
 *  - Sex 1=여 2=남(추정) | Injury 1=손상 아님 2=손상 | Mental 1=A 2=V 3=P 4=U
 *  - arrival 1=도보 2=119 구급차 3=자가용 4=그 외(5 이상도 4로 봄)
 *  - cc: 'chest','dyspnea','neuro','abdomen','fever','trauma','bleed' 중 해당하는 것 (없으면 [])
 *  - 쇼크지수(SI)·평균동맥압(MAP)·맥압(PP)은 여기서 SBP·DBP·HR로 계산한다
 *  - 모델 파일에 없는 항목은 계산에 쓰이지 않는다 (예: 12입력 모델은 Injury를 쓰지 않음)
 */

// 숫자로 쓸 수 있는 원래 입력 항목
const NUMERIC_INPUTS = ['Sex', 'Age', 'Injury', 'Mental', 'NRS_pain', 'SBP', 'DBP', 'HR', 'RR', 'BT', 'Saturation']

// 주호소 7종 (모델 특징 이름은 앞에 'cc_'를 붙인다)
const COMPLAINTS = ['chest', 'dyspnea', 'neuro', 'abdomen', 'fever', 'trauma', 'bleed']

// 도착 수단 4종 (모델 특징 이름은 'arr_1' ~ 'arr_4')
const ARRIVALS = [1, 2, 3, 4]

// 판단 근거 묶음: 묶음 이름 → 그 묶음에 속하는 모델 특징
const GROUP = {
  '활력징후': ['SBP', 'DBP', 'HR', 'RR', 'BT', 'Saturation', 'SI', 'MAP', 'PP'],
  '통증': ['Pain', 'NRS_pain'],
  '의식': ['Mental'],
  '주호소': ['cc_chest', 'cc_dyspnea', 'cc_neuro', 'cc_abdomen', 'cc_fever', 'cc_trauma', 'cc_bleed'],
  '나이·성별': ['Age', 'Sex'],
  '도착·손상': ['Injury', 'arr_1', 'arr_2', 'arr_3', 'arr_4'],
}

// 시그모이드 함수: 로짓 → 0~1 확률
const sigmoid = (t) => 1 / (1 + Math.exp(-t))

// 값이 들어왔는지 (undefined·null·NaN이면 빈 값)
const hasValue = (v) => v !== undefined && v !== null && !Number.isNaN(v)

// 배열 합 (왼쪽부터 차례로 더한다 — 원본과 같은 순서라야 결과가 비트 단위로 같다)
const sum = (values) => values.reduce((acc, x) => acc + x, 0)

/**
 * 화면 입력 → 모델 특징 값.
 * 빈 항목은 결과에 넣지 않는다(뒤에서 중앙값으로 채움).
 */
export function features(input) {
  const f = {}

  // 1) 숫자 항목: 값이 있으면 숫자로 바꿔 넣는다
  NUMERIC_INPUTS.forEach((key) => {
    if (hasValue(input[key])) f[key] = +input[key]
  })

  // 2) 통증 여부: 통증 점수가 0보다 크면 1
  if (hasValue(input.NRS_pain)) f.Pain = input.NRS_pain > 0 ? 1 : 0

  // 3) 파생 변수: 필요한 활력징후가 있을 때만 계산
  if (input.HR && input.SBP) f.SI = input.HR / input.SBP                 // 쇼크지수 = 맥박 / 수축기
  if (input.SBP && input.DBP) f.MAP = (input.SBP + 2 * input.DBP) / 3    // 평균동맥압
  if (input.SBP && input.DBP) f.PP = input.SBP - input.DBP               // 맥압

  // 4) 주호소: 7종 각각 해당하면 1, 아니면 0 (주호소가 없으면 모두 0)
  const complaints = input.cc || []
  COMPLAINTS.forEach((key) => {
    f['cc_' + key] = complaints.includes(key) ? 1 : 0
  })

  // 5) 도착 수단: 4종 중 하나만 1 (5 이상은 4 = 그 외로 묶음). 비어 있으면 넣지 않음
  if (hasValue(input.arrival)) {
    const arrival = Math.min(+input.arrival, 4)
    ARRIVALS.forEach((k) => {
      f['arr_' + k] = arrival === k ? 1 : 0
    })
  }

  return f
}

/**
 * 모델 계산.
 * 반환: z(고위험 로짓), pHigh(고위험 확률), alert(고위험 경고 여부),
 *       ktasProbs(1~5단계 확률), cum(누적확률 P(KTAS ≤ 1~4)),
 *       contributions(특징별 영향), groups(묶음별 영향), imputed(중앙값으로 채운 특징)
 */
export function predict(model, input) {
  const f = features(input)
  const imputed = []

  // 1) 표준화: 빈 값은 학습 데이터 중앙값으로 채운 뒤 (값 − 평균) / 표준편차
  const zs = model.features.map((name, j) => {
    let v = f[name]
    if (!hasValue(v)) {
      v = model.median[j]
      imputed.push(name)
    }
    return (v - model.mean[j]) / model.scale[j]
  })

  // 2) 고위험(KTAS 1~2) 모델: 로지스틱 로짓 z → Platt 보정 확률
  const z = model.intercept + sum(zs.map((s, j) => model.coef[j] * s))
  const pHigh = sigmoid(model.platt.a * z + model.platt.b)

  // 3) 5단계 순서형 모델: P(KTAS ≤ k) = sigmoid(theta_k − beta·x)
  const xb = sum(zs.map((s, j) => model.ordinal.beta[j] * s))
  const cum = model.ordinal.theta.map((t) => sigmoid(t - xb))
  const c = [0, ...cum, 1]
  const ktasProbs = [0, 1, 2, 3, 4].map((k) => c[k + 1] - c[k])   // 이웃한 누적확률의 차이

  // 4) 특징별 영향: 고위험 모델 로짓에 더해진 값(coef × 표준화 값), 절댓값이 큰 순
  const contributions = model.features
    .map((name, j) => ({
      name,
      value: hasValue(f[name]) ? f[name] : model.median[j],
      imputed: !hasValue(f[name]),
      logit: model.coef[j] * zs[j],
    }))
    .sort((a, b) => Math.abs(b.logit) - Math.abs(a.logit))

  // 5) 묶음별 영향: 묶음에 속한 특징 영향의 합, 절댓값이 큰 순 (화면 판단 근거에 씀)
  const groups = Object.entries(GROUP)
    .map(([group, names]) => ({
      group,
      logit: sum(contributions.filter((x) => names.includes(x.name)).map((x) => x.logit)),
    }))
    .sort((a, b) => Math.abs(b.logit) - Math.abs(a.logit))

  return { z, pHigh, alert: z >= model.threshold.z, ktasProbs, cum, contributions, groups, imputed }
}

/**
 * 후보 범위 [긴급 쪽 끝, 덜 긴급 쪽 끝] (단계 번호, 1이 가장 긴급).
 *  - 긴급 쪽 끝 = 누적확률이 qc 이상이 되는 첫 단계. 위험 신호 하한(floor)이 있으면 그보다 덜 긴급할 수 없음
 *  - 덜 긴급 쪽 끝 = 누적확률이 qm 이상이 되는 첫 단계 (긴급 쪽 끝보다 앞설 수 없음)
 *  - 어느 누적확률도 기준에 못 미치면 5단계
 */
export function range(cum, qc, qm, floor) {
  const levelAt = (q) => cum.findIndex((p) => p >= q) + 1 || 5
  const urgentEnd = Math.min(levelAt(qc), floor || 5)
  const lessUrgentEnd = Math.max(levelAt(qm), urgentEnd)
  return [urgentEnd, lessUrgentEnd]
}
