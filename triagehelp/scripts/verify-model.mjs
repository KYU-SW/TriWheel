// 모델 연결 검증: 팀원 시험 벡터(test_vectors.json) 중 model_12inputs 사례를
// 화면이 쓰는 src/predict.js로 다시 계산해 기대값과 1e-9 이내로 맞는지 확인한다.
// 실행: npm run verify:model  (또는 node scripts/verify-model.mjs)
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { predict } from '../src/predict.js'

const root = resolve(import.meta.dirname, '..')
const readJson = (file) => JSON.parse(readFileSync(resolve(root, file), 'utf8'))
const model = readJson('src/model_12inputs.json')
const vectors = readJson('src/test_vectors.json').filter((v) => v.model === 'model_12inputs')
const TOL = 1e-9

let maxDiff = 0
const failures = []
for (const v of vectors) {
  const got = predict(model, v.input)
  const pairs = [['z', got.z, v.expected.z], ['pHigh', got.pHigh, v.expected.pHigh],
    ...v.expected.ktasProbs.map((e, k) => [`ktasProbs[${k}]`, got.ktasProbs[k], e])]
  for (const [name, a, b] of pairs) {
    const d = Math.abs(a - b)
    maxDiff = Math.max(maxDiff, d)
    if (!(d <= TOL)) failures.push({ case: v.case, name, got: a, expected: b })
  }
  if (got.alert !== v.expected.alert) failures.push({ case: v.case, name: 'alert', got: got.alert, expected: v.expected.alert })
}

const status = vectors.length && !failures.length ? 'pass' : 'fail'
console.log(JSON.stringify({ status, cases: vectors.length, tolerance: TOL, maxDiff, failures }, null, 2))
process.exit(status === 'pass' ? 0 : 1)
