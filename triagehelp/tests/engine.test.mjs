// triagehelp 단위시험 — Node 내장 시험 도구(node:test)만 사용한다(설치 없음).
// 실행: npm test  (또는 node --test tests/)
// 시험 번호(U-xx)는 「TriPle 단위시험 계획서」의 시험 항목과 1:1로 맞춘다.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

import { EMPTY_PATIENT, EXAMPLES, QUESTIONS } from '../src/data.js'
import { predict as teamPredict } from '../src/predict.js'
import { HIGH_RISK_P, predict, toModelInputs } from '../src/modelAdapter.js'
import {
  calculate, getEvidence, getMissingItems, getRangeWarnings, getRedFlags,
  getSensitivityConfig, hasCoreInput, range,
} from '../src/triageEngine.js'

const model = JSON.parse(readFileSync(new URL('../src/model_12inputs.json', import.meta.url), 'utf8'))
const vectors = JSON.parse(readFileSync(new URL('../src/test_vectors.json', import.meta.url), 'utf8'))
  .filter((v) => v.model === 'model_12inputs')

// 정상 값으로 채운 기본 환자 (위험 신호가 하나도 없는 상태)
const NORMAL = {
  ...EMPTY_PATIENT, age: '40', sex: '1', mental: '1', sbp: '120', dbp: '78', hr: '80', rr: '16',
  bt: '36.6', saturation: '98', nrs: '0', chiefComplaint: 'other', arrival: '1',
}
const patient = (changes) => ({ ...NORMAL, ...changes })
const flagNames = (p) => getRedFlags(p).map((f) => f.label)

// ---------------------------------------------------------------- 입력
test('U-01 입력 범위 경고: 범위 밖 값만 경고하고, 빈 값은 건너뛴다', () => {
  assert.deepEqual(getRangeWarnings(NORMAL), [])
  const w = getRangeWarnings(patient({ age: '15', bt: '42.5', saturation: '' }))
  assert.deepEqual(w.map((x) => x.key).sort(), ['age', 'bt'])
  assert.equal(getRangeWarnings(patient({ sbp: '50' })).length, 0)      // 경계값 50은 범위 안
  assert.equal(getRangeWarnings(patient({ sbp: '49' })).length, 1)
})

test('U-02 계산 시작 조건: 기본 항목이 하나라도 있으면 계산한다', () => {
  assert.equal(hasCoreInput(EMPTY_PATIENT), false)
  assert.equal(hasCoreInput({ ...EMPTY_PATIENT, onset: '30분 전' }), false)   // 추가 확인 항목만으로는 계산 안 함
  assert.equal(hasCoreInput({ ...EMPTY_PATIENT, hr: '90' }), true)
})

test('U-03 모델 입력 변환: 코드표와 빈 값(null), 주호소 기타 = 빈 목록', () => {
  const x = toModelInputs(patient({ saturation: '', chiefComplaint: 'chest', arrival: '2' }))
  assert.equal(x.Saturation, null)
  assert.deepEqual(x.cc, ['chest'])
  assert.equal(x.arrival, 2)
  assert.deepEqual(toModelInputs(NORMAL).cc, [])
})

// ---------------------------------------------------------------- 모델
test('U-04 모델 계산: 팀원 시험 벡터 6건과 1e-9 이내로 같다', () => {
  assert.equal(vectors.length, 6)
  for (const v of vectors) {
    const r = teamPredict(model, v.input)
    assert.ok(Math.abs(r.pHigh - v.expected.pHigh) < 1e-9, `case ${v.case} pHigh`)
    v.expected.ktasProbs.forEach((e, k) => assert.ok(Math.abs(r.ktasProbs[k] - e) < 1e-9, `case ${v.case} P${k + 1}`))
    assert.equal(r.alert, v.expected.alert)
  }
})

test('U-05 단계별 확률: 5개이고 합이 1이다', () => {
  for (const ex of Object.values(EXAMPLES)) {
    const p = calculate(ex, 'normal', {}).prediction.ktasProbs
    assert.equal(p.length, 5)
    assert.ok(Math.abs(p.reduce((a, b) => a + b, 0) - 1) < 1e-12)
  }
})

test('U-06 고위험 경고: 기준 10%를 넘으면 문장을 만들고, 아니면 빈 문장', () => {
  assert.equal(HIGH_RISK_P, 0.1)
  const high = predict(toModelInputs(EXAMPLES.chest))
  assert.equal(high.alert, true)
  assert.match(high.alertMessage, /경고 기준 10% 이상/)
  const low = predict(toModelInputs(EXAMPLES.mild))
  assert.equal(low.alert, false)
  assert.equal(low.alertMessage, '')
})

// ---------------------------------------------------------------- 위험 신호 (경계값)
test('U-07 위험 신호 – 의식 저하: 통증 반응·무반응만', () => {
  assert.ok(!flagNames(patient({ mental: '2' })).includes('의식 저하'))
  assert.ok(flagNames(patient({ mental: '3' })).includes('의식 저하'))
  assert.ok(flagNames(patient({ mental: '4' })).includes('의식 저하'))
})

test('U-08 위험 신호 – 산소포화도 90 미만, 비어 있으면 판단 안 함', () => {
  assert.ok(!flagNames(patient({ saturation: '90' })).includes('낮은 산소포화도'))
  assert.ok(flagNames(patient({ saturation: '89' })).includes('낮은 산소포화도'))
  assert.ok(!flagNames(patient({ saturation: '' })).includes('낮은 산소포화도'))
})

test('U-09 위험 신호 – 호흡수 >30 또는 <10', () => {
  assert.ok(!flagNames(patient({ rr: '30' })).includes('비정상 호흡수'))
  assert.ok(flagNames(patient({ rr: '31' })).includes('비정상 호흡수'))
  assert.ok(!flagNames(patient({ rr: '10' })).includes('비정상 호흡수'))
  assert.ok(flagNames(patient({ rr: '9' })).includes('비정상 호흡수'))
})

test('U-10 위험 신호 – 저혈압(수축기 <90)과 맥박-혈압 비율(≥1)', () => {
  assert.ok(!flagNames(patient({ sbp: '90' })).includes('저혈압'))
  assert.ok(flagNames(patient({ sbp: '89' })).includes('저혈압'))
  assert.ok(flagNames(patient({ hr: '120', sbp: '120' })).includes('맥박-혈압 비율 상승'))
  assert.ok(!flagNames(patient({ hr: '119', sbp: '120' })).includes('맥박-혈압 비율 상승'))
})

test('U-11 위험 신호 – 맥박 >130 또는 <40, 체온 ≥40 또는 <35', () => {
  assert.ok(flagNames(patient({ hr: '131', sbp: '140' })).includes('비정상 맥박'))
  assert.ok(!flagNames(patient({ hr: '130', sbp: '140' })).includes('비정상 맥박'))
  assert.ok(flagNames(patient({ hr: '39' })).includes('비정상 맥박'))
  assert.ok(flagNames(patient({ bt: '40' })).includes('극단적 체온'))
  assert.ok(!flagNames(patient({ bt: '35' })).includes('극단적 체온'))
  assert.ok(flagNames(patient({ bt: '34.9' })).includes('극단적 체온'))
})

test('U-12 위험 신호 – 고위험 흉통: 흉통이고 나이≥65·NRS≥7·수축기<100 중 하나', () => {
  assert.ok(!flagNames(patient({ chiefComplaint: 'chest' })).includes('고위험 흉통'))
  assert.ok(flagNames(patient({ chiefComplaint: 'chest', age: '65' })).includes('고위험 흉통'))
  assert.ok(flagNames(patient({ chiefComplaint: 'chest', nrs: '7' })).includes('고위험 흉통'))
  assert.ok(flagNames(patient({ chiefComplaint: 'chest', sbp: '99' })).includes('고위험 흉통'))
  assert.ok(!flagNames(patient({ chiefComplaint: 'abdomen', age: '80' })).includes('고위험 흉통'))
})

test('U-13 위험 신호는 확률을 바꾸지 않는다', () => {
  const p = patient({ sbp: '85', saturation: '85' })
  const c = calculate(p, 'normal', {})
  assert.ok(c.redFlags.length >= 2)
  assert.deepEqual(c.prediction.ktasProbs, teamPredict(model, toModelInputs(p)).ktasProbs)
})

// ---------------------------------------------------------------- 후보 범위
test('U-14 후보 범위: 팀원 range 규칙(qc·qm·하한)', () => {
  const cum = [0.006, 0.144, 0.662, 0.972]
  assert.deepEqual(range(cum, 0.5, 0.7, 5), [3, 4])
  assert.deepEqual(range(cum, 0.5, 0.7, 2), [2, 4])      // 위험 신호 하한 2단계
  assert.deepEqual(range(cum, 0.5, 0.7, 1), [1, 4])      // 무반응 하한 1단계
  assert.deepEqual(range([0.01, 0.02, 0.03, 0.04], 0.5, 0.7, 5), [5, 5])   // 어느 누적확률도 기준 미달 → 5단계
  assert.deepEqual(range([], 0.5, 0.7, 2), [2, 2])
})

test('U-15 경고 민감도: 보통 0.5 · 높음 0.4 · 매우 높음 0.33, qm 0.7', () => {
  assert.deepEqual(getSensitivityConfig('normal'), { label: '보통', qc: 0.5, qm: 0.7 })
  assert.equal(getSensitivityConfig('high').qc, 0.4)
  assert.equal(getSensitivityConfig('veryHigh').qc, 0.33)
})

test('U-16 후보 범위 하한: 위험 신호 있으면 2단계, 무반응이면 1단계까지', () => {
  assert.ok(calculate(EXAMPLES.chest, 'normal', {}).aiRange[0] <= 2)
  assert.equal(calculate(patient({ mental: '4' }), 'normal', {}).aiRange[0], 1)
  assert.ok(calculate(EXAMPLES.mild, 'normal', {}).aiRange[0] >= 3)
})

// ---------------------------------------------------------------- 근거·확인할 정보
test('U-17 판단 근거: 입력된 항목 중 최대 3개, 방향 표시', () => {
  const ev = calculate(EXAMPLES.chest, 'normal', {}).evidence
  assert.equal(ev.length, 3)
  const hr = ev.find((e) => e.key === 'hr')
  assert.equal(hr.arrow, '↑')
  const only = getEvidence({ ...EMPTY_PATIENT, hr: '50' }, { groups: [{ group: '활력징후', logit: 1 }] })
  assert.equal(only.length, 1)
  assert.equal(only[0].arrow, '↓')
})

test('U-18 확인할 정보: 빈 항목과 공통·주호소별 질문', () => {
  const m = getMissingItems(patient({ saturation: '', chiefComplaint: 'neuro' }), { 혈당: true })
  assert.ok(m.missing.includes('산소포화도'))
  assert.equal(m.questions.length, QUESTIONS.common.length + QUESTIONS.neuro.length)
  assert.equal(m.complete, 1)
  assert.equal(getMissingItems(NORMAL).questions.length, QUESTIONS.common.length)   // 기타 = 공통 질문만
})
