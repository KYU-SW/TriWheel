/*
 * 통합시험 자동 확인 — 통합시험 계획서의 IT 항목 중 화면에서 확인할 수 있는 것을 실제 브라우저로 다시 해 본다.
 *
 * 실행: npm run build 후 npm run test:integration
 *   - 빌드 결과(dist)를 작은 웹서버로 띄우고, PC의 Chrome/Edge를 화면 없이(headless) 열어 조작한다.
 *   - 결과: test-results/integration/ 에 result.md(항목별 결과), result.json, 화면 캡처(PNG)
 *   - 다른 위치에 남기려면: node scripts/integration-check.mjs --out <폴더>
 *
 * 사람이 해야 하는 항목(IT-28 팀 외 사용성, IT-30 재학습 성능)과 파일을 보는 항목(IT-29)은 자동 확인 대상이 아니다.
 * 실제 환자 정보는 쓰지 않는다 (가상 환자 예시와 가상의 값만 사용).
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { findBrowser, launchBrowser, serveDist } from './integration/browser.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const outArg = process.argv.indexOf('--out')
const OUT_DIR = resolve(outArg > 0 ? process.argv[outArg + 1] : join(ROOT, 'test-results', 'integration'))

// ─────────────────────────────────────────────
// 기대값 (상세설계서 5.3 예시 환자 계산 결과, 통합시험 결과서 2026.12.01과 같음)
// ─────────────────────────────────────────────
const EXPECTED = {
  '교통사고': { probs: [1, 14, 52, 31, 3], range: '2–4단계', alert: true },
  '흉통': { probs: [28, 64, 7, 1, 0], range: '2–2단계', alert: true },
  '경증': { probs: [0, 3, 21, 61, 15], range: '4–4단계', alert: false },
}
const PULSE_ONLY = { value: 90, probs: [0, 3, 24, 59, 13] }   // 맥박 하나만 입력했을 때 (IT-02)
const BASIC_FIELDS = ['나이', '성별', '의식', '수축기혈압', '이완기혈압', '맥박', '호흡수', '체온', '산소포화도', '통증 NRS', '주호소', '도착 수단']
const SENSITIVITY_PATIENT = { '나이': 60, '성별': 2, '주호소': 'chest', '수축기혈압': 130, '이완기혈압': 80, '맥박': 105, '호흡수': 18, '통증 NRS': 3 }
const SENSITIVITY_RANGES = { normal: '3–3단계', high: '3–3단계', veryHigh: '2–3단계' }   // IT-11
const RECORD_KEYS = ['complaint', 'final', 'id', 'missing', 'range', 'time']            // 판정 기록에 남는 항목 (IT-19)
const STORAGE_KEY = 'triagehelp.records.v1'
const MAX_RECORDS = 20
const ALLOWED_EXTERNAL_HOSTS = ['fonts.googleapis.com', 'fonts.gstatic.com']           // 처음 열 때 글꼴만 허용 (RSK-22)
const MIN_TOUCH_PX = 44                                                                 // 좁은 화면 버튼 최소 높이 (IT-23)
const MAX_UPDATE_MS = 2000                                                              // 갱신 시간 기준 (NFR-04)

// ─────────────────────────────────────────────
// 페이지 안에 설치하는 조작·읽기 함수 (window.T)
// 이 함수는 문자열로 바뀌어 브라우저 안에서 실행되므로 바깥 변수를 쓰지 않는다.
// ─────────────────────────────────────────────
function installHelpers() {
  // 화면이 다시 그려질 때까지 기다림 (두 프레임)
  const settle = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 0))))
  const all = (sel, root = document) => [...root.querySelectorAll(sel)]
  const text = (sel) => document.querySelector(sel)?.textContent.replace(/\s+/g, ' ').trim() ?? null

  // 입력칸 찾기: 칸 이름(예: '맥박')으로
  const field = (label) => {
    const box = all('label.field').find((el) => el.querySelector('.field-label')?.textContent.trim().startsWith(label))
    if (!box) throw new Error(`입력칸 없음: ${label}`)
    return box.querySelector('input, select')
  }
  // React가 알아채도록 값 바꾸기 (원래 setter로 넣고 input/change 사건을 보냄)
  const setValue = (el, value) => {
    const proto = el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, String(value))
    el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }))
  }
  const findButton = (label, root = document) => all('button', root).find((b) => b.textContent.trim().includes(label))

  // 외부 전송 함수 호출 횟수 (IT-26)
  window.__sendBeaconCount = 0
  const beacon = navigator.sendBeacon?.bind(navigator)
  navigator.sendBeacon = (...args) => { window.__sendBeaconCount++; return beacon ? beacon(...args) : false }

  window.T = {
    settle,
    async fill(values) {
      for (const [label, value] of Object.entries(values)) setValue(field(label), value)
      await settle()
    },
    async click(label, rootSelector) {
      const button = findButton(label, rootSelector ? document.querySelector(rootSelector) : document)
      if (!button) throw new Error(`버튼 없음: ${label}`)
      button.click()
      await settle()
    },
    async chooseKtas(stage) { all('.ktas-selector button')[stage - 1].click(); await settle() },
    async chooseReason(value) { setValue(document.querySelector('.reason-select'), value); await settle() },
    async sensitivity(value) { setValue(document.querySelector('.sensitivity-control select'), value); await settle() },
    async tab(name) { all('[role="tab"]').find((t) => t.textContent.includes(name)).click(); await settle() },
    async toggleFirstQuestion() { document.querySelector('.question-list input').click(); await settle() },
    fieldValues: () => all('.input-panel label.field').map((el) => el.querySelector('input, select').value),
    optionCount: (label) => field(label).querySelectorAll('option').length - 1,   // '선택' 제외
    pageText: () => document.querySelector('.content-wrap').textContent.replace(/\s+/g, ' '),
    // 결과 화면 상태를 한 번에 읽음
    state: () => ({
      computed: !!document.querySelector('.probability-row'),
      probs: all('.probability-number').map((e) => parseInt(e.textContent, 10)),
      range: text('.reference-label b'),
      inRange: all('.probability-row').map((r, i) => (r.classList.contains('in-range') ? i + 1 : 0)).filter(Boolean),
      flags: all('.flag-card strong').map((e) => e.textContent.trim()),
      alert: text('.high-alert p'),
      note: text('.probability-note'),
      aiNote: text('.ai-note'),
      evidenceTitle: text('.muted-label'),
      evidence: all('.evidence-row').map((r) => r.textContent.replace(/\s+/g, ' ').trim()),
      missing: all('.missing-list b').map((e) => e.textContent.trim()),
      questions: all('.question-list label').length,
      progress: text('.progress-label'),
      ktasDisabled: all('.ktas-selector button').map((b) => b.disabled),
      reasonSelect: !!document.querySelector('.reason-select'),
      recheck: text('.recheck-warning'),
      toast: text('.toast'),
      records: all('.record-item').length,
      warningFields: all('.field.has-warning').length,
      rangeWarning: text('.range-warning p'),
      modelStatus: text('.model-status'),
      disclaimer: text('.always-disclaimer'),
      exampleButtons: all('.examples button').map((b) => b.textContent.trim()),
    }),
  }
}

// ─────────────────────────────────────────────
// 시험 실행 틀
// ─────────────────────────────────────────────
const results = []      // { id, title, result, detail, shot }

/** 항목 하나 실행. check(조건, 설명)로 확인하고, 하나라도 어긋나면 '실패'. */
async function item(id, title, body) {
  const problems = []
  const check = (ok, message) => { if (!ok) problems.push(message) }
  let detail = ''
  let result = '통과'
  let shot = null
  try {
    const out = (await body(check)) || {}
    detail = out.detail || ''
    shot = out.shot || null
    if (out.partial) result = '부분 통과'
  } catch (error) {
    problems.push(`오류: ${error.message}`)
  }
  if (problems.length) result = '실패'
  const full = [detail, ...problems.map((p) => `✗ ${p}`)].filter(Boolean).join(' / ')
  results.push({ id, title, result, detail: full, shot })
  console.log(`${result === '통과' ? '✔' : result === '부분 통과' ? '△' : '✘'} ${id} ${title} — ${full}`)
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

// ─────────────────────────────────────────────
// 본 시험
// ─────────────────────────────────────────────
async function main() {
  mkdirSync(OUT_DIR, { recursive: true })
  const server = await serveDist(join(ROOT, 'dist'))
  const browser = await launchBrowser(findBrowser())
  const { page } = browser

  // 콘솔 오류와 네트워크 요청 모으기
  const consoleErrors = []
  const requests = []
  page.on((method, params) => {
    if (method === 'Runtime.exceptionThrown') consoleErrors.push(params.exceptionDetails?.exception?.description || params.exceptionDetails?.text)
    if (method === 'Runtime.consoleAPICalled' && params.type === 'error') consoleErrors.push(params.args.map((a) => a.value ?? a.description).join(' '))
    if (method === 'Network.requestWillBeSent') requests.push({ url: params.request.url, type: params.type })
  })
  await page.send('Runtime.enable')
  await page.send('Network.enable')
  await page.send('Page.enable')

  const T = (expr) => page.run(new Function(`return (async () => (${expr}))()`))   // 짧은 식 실행용
  const state = () => T('T.state()')
  const open = async () => { await page.open(server.url, '.app-shell'); await page.run(installHelpers) }
  const save = async (name) => { writeFileSync(join(OUT_DIR, name), await page.screenshot()); return name }
  const loadExample = async (name) => { await T(`T.click('${name} 환자', '.examples')`); return state() }
  const newPatient = () => T(`T.click('＋ 새 환자', '.top-actions')`)

  await page.setViewport(1366, 1400)        // 캡처에 결과 보드 전체가 들어가도록 세로를 넉넉히
  await open()
  await T(`localStorage.clear()`)

  await item('IT-01', '한 화면 구성', async (check) => {
    const s = await state()
    const fields = await T(`document.querySelectorAll('.input-panel .form-grid:not(.compact-grid) label.field').length`)
    check(fields === 12, `입력 항목 ${fields}개 (기대 12)`)
    check(await T(`!!document.querySelector('.blank-result')`), '결과 보드 첫 화면 없음')
    check(await T(`!!document.querySelector('.bottom-bar')`), '간호사 판정 영역 없음')
    check(await T(`!!document.querySelector('.sidebar')`), '사이드바 없음')
    check(s.disclaimer?.includes('실제 진료에 사용할 수 없습니다'), '하단 안내 없음')
    return { detail: `입력 ${fields}항목·결과 보드·간호사 판정 영역·사이드바 표시`, shot: await save('IT-01_첫화면.png') }
  })

  await item('IT-17', '계산 전 최종 KTAS 선택 막기', async (check) => {
    const before = (await state()).ktasDisabled
    check(before.length === 5 && before.every(Boolean), '계산 전 KTAS 버튼이 눌림')
    const after = (await loadExample('경증')).ktasDisabled
    check(after.every((d) => !d), '계산 후 KTAS 버튼이 비활성')
    await newPatient()
    return { detail: '입력 전 KTAS 1~5 버튼 비활성, 계산 후 선택 가능' }
  })

  await item('IT-02', '빈 값 처리 (계산 시작 조건)', async (check) => {
    await T(`T.fill({ '증상 발생 시각': '30분 전' })`)
    check(!(await state()).computed, '증상 발생 시각만으로 계산이 시작됨')
    await T(`T.fill({ '맥박': ${PULSE_ONLY.value} })`)
    const s = await state()
    check(s.computed, '맥박 입력 후 계산 안 됨')
    check(same(s.probs, PULSE_ONLY.probs), `맥박만 입력 확률 ${s.probs.join('/')} (기대 ${PULSE_ONLY.probs.join('/')})`)
    return { detail: `증상 발생 시각만 → 계산 안 함, 맥박 ${PULSE_ONLY.value}만 → 즉시 계산 ${s.probs.join('/')}%` }
  })

  await item('IT-03', '비어 있는 항목 안내', async (check) => {
    const s = await state()
    const basicMissing = BASIC_FIELDS.filter((f) => s.missing.includes(f))
    check(same(basicMissing, BASIC_FIELDS.filter((f) => f !== '맥박')), `기본 항목 중 표시 ${basicMissing.join(',')}`)
    const others = s.missing.filter((f) => !BASIC_FIELDS.includes(f))
    await newPatient()
    return { detail: `맥박만 입력 → 비어 있는 기본 항목 ${basicMissing.length}개 + 추가 확인 ${others.length}개(${others.join('·')}) 표시 (${s.progress})` }
  })

  await item('IT-06', '입력 범위 밖 값 안내 (계산은 계속)', async (check) => {
    await T(`T.fill({ '나이': 15, '체온': 42.5 })`)
    const s = await state()
    check(s.warningFields === 2, `경고 표시 칸 ${s.warningFields}개 (기대 2)`)
    check(s.rangeWarning?.includes('계산은 계속합니다'), '범위 안내 문구 없음')
    check(s.computed, '범위 밖 값에서 계산이 멈춤')
    const shot = await save('IT-06_범위밖값.png')
    await newPatient()
    return { detail: `나이 15·체온 42.5 → 두 칸 표시, “${s.rangeWarning}”`, shot }
  })

  await item('IT-07', '새 환자 (입력 초기화)', async (check) => {
    await loadExample('흉통')
    await T('T.chooseKtas(2)')
    await newPatient()
    const values = await T('T.fieldValues()')
    const s = await state()
    check(values.filter((v) => v !== '' && v !== 'unknown').length === 0, `지워지지 않은 칸 있음: ${values.join(',')}`)
    check(!s.computed && s.ktasDisabled.every(Boolean), '결과·KTAS 선택이 남음')
    return { detail: '[＋ 새 환자] 후 입력값·최종 단계 선택이 지워지고 KTAS 버튼 다시 비활성' }
  })

  await item('IT-21', '가상 환자 예시', async (check) => {
    const s0 = await state()
    check(s0.exampleButtons.length === 3, `예시 버튼 ${s0.exampleButtons.length}개`)
    const s = await loadExample('교통사고')
    check(s.toast?.includes('가상 환자 데이터입니다'), '가상 환자 안내 없음')
    await newPatient()
    return { detail: `예시 버튼 ${s0.exampleButtons.join('·')}, 안내 “${s.toast}”` }
  })

  const shots = {}
  await item('IT-08', '단계별 확률 표시', async (check) => {
    const parts = []
    for (const [name, exp] of Object.entries(EXPECTED)) {
      const s = await loadExample(name)
      check(same(s.probs, exp.probs), `${name} ${s.probs.join('/')} (기대 ${exp.probs.join('/')})`)
      parts.push(`${name} ${s.probs.join('/')}%`)
      shots[name] = await save(`IT-08_${name}_예시.png`)
      await newPatient()
    }
    return { detail: `${parts.join(', ')} — 상세설계서 5.3과 같음`, shot: shots['흉통'] }
  })

  await item('IT-09', '단일 단계 추천 안 함', async (check) => {
    const s = await loadExample('흉통')
    check(s.note?.includes('하나의 단계를 추천하지 않습니다'), '안내 문구 없음')
    await newPatient()
    return { detail: `“${s.note}”` }
  })

  await item('IT-10', 'AI 후보 범위', async (check) => {
    const parts = []
    for (const [name, exp] of Object.entries(EXPECTED)) {
      const s = await loadExample(name)
      check(s.range === exp.range, `${name} 범위 ${s.range} (기대 ${exp.range})`)
      const [a, b] = s.range.match(/\d/g).map(Number)
      check(same(s.inRange, Array.from({ length: b - a + 1 }, (_, i) => a + i)), `${name} 강조 줄 ${s.inRange} 이 범위와 다름`)
      parts.push(`${name} ${s.range}`)
      await newPatient()
    }
    return { detail: `${parts.join(', ')}, 범위 안 단계 줄 강조` }
  })

  await item('IT-15', '고위험 경고', async (check) => {
    const parts = []
    for (const [name, exp] of Object.entries(EXPECTED)) {
      const s = await loadExample(name)
      check(!!s.alert === exp.alert, `${name} 경고 ${s.alert ? '있음' : '없음'} (기대 ${exp.alert ? '있음' : '없음'})`)
      parts.push(`${name} ${s.alert ? (s.alert.match(/\d+%/)?.[0] ?? '') + ' 경고' : '경고 없음'}`)
      await newPatient()
    }
    return { detail: parts.join(', ') }
  })

  await item('IT-12', '판단 근거 3개', async (check) => {
    const s = await loadExample('흉통')
    check(s.evidenceTitle === '영향이 큰 상위 항목', `소제목 “${s.evidenceTitle}”`)
    check(s.evidence.length === 3, `근거 ${s.evidence.length}줄`)
    await newPatient()
    return { detail: `“${s.evidenceTitle}” — ${s.evidence.join(' · ')}` }
  })

  await item('IT-13', '확인할 정보 체크', async (check) => {
    const before = (await loadExample('흉통')).progress
    await T('T.toggleFirstQuestion()')
    const after = (await state()).progress
    check(before !== after, `체크해도 ${before} 그대로`)
    await newPatient()
    return { detail: `질문 체크 → ${before} → ${after}` }
  })

  await item('IT-05', '추가 확인 항목은 계산에 안 씀', async (check) => {
    const before = (await loadExample('흉통')).probs
    await T(`T.fill({ '출혈 경향': 'risk', '사고 기전': 'fall', '기저질환': '당뇨' })`)
    const after = (await state()).probs
    check(same(before, after), `확률이 바뀜 ${before} → ${after}`)
    await newPatient()
    return { detail: `출혈 경향·사고 기전·기저질환 입력 전후 ${after.join('/')}% 같음` }
  })

  await item('IT-04', '주호소·도착 수단 선택', async (check) => {
    const nComplaint = await T(`T.optionCount('주호소')`)
    const nArrival = await T(`T.optionCount('도착 수단')`)
    check(nComplaint === 8 && nArrival === 4, `주호소 ${nComplaint}종·도착 수단 ${nArrival}종`)
    const chest = await loadExample('흉통')
    await T(`T.fill({ '주호소': 'dyspnea' })`)
    const dyspnea = await state()
    check(!same(chest.probs, dyspnea.probs), '주호소를 바꿔도 확률이 같음')
    await newPatient()
    return { detail: `주호소 ${nComplaint}종·도착 수단 ${nArrival}종 하나씩 선택, 흉통→호흡곤란 ${chest.probs.join('/')} → ${dyspnea.probs.join('/')}, 질문 ${chest.questions} → ${dyspnea.questions}개` }
  })

  await item('IT-11', '경고 민감도 3단계', async (check) => {
    await T(`T.fill(${JSON.stringify(SENSITIVITY_PATIENT)})`)
    const parts = []
    let probs = null
    for (const [level, expRange] of Object.entries(SENSITIVITY_RANGES)) {
      await T(`T.sensitivity('${level}')`)
      const s = await state()
      check(s.range === expRange, `${level} 범위 ${s.range} (기대 ${expRange})`)
      if (probs) check(same(probs, s.probs), '민감도에 따라 확률이 바뀜')
      probs = s.probs
      parts.push(`${level} ${s.range}`)
    }
    await T(`T.sensitivity('normal')`)
    await newPatient()
    return { detail: `60세 남 흉통 130/80 맥박 105 호흡수 18 통증 3 → ${parts.join(', ')}, 확률 그대로` }
  })

  await item('IT-14', '위험 신호와 범위 하한', async (check) => {
    await loadExample('경증')
    await T(`T.fill({ '수축기혈압': 85, '산소포화도': 85 })`)
    const s1 = await state()
    check(s1.flags.includes('저혈압') && s1.flags.includes('낮은 산소포화도'), `위험 신호 ${s1.flags}`)
    check(Number(s1.range.match(/\d/)[0]) <= 2, `범위 ${s1.range} 하한이 2단계보다 덜 긴급`)
    await T(`T.fill({ '의식 · AVPU': 4 })`)
    const s2 = await state()
    check(s2.flags.includes('의식 저하'), '의식 저하 신호 없음')
    check(s2.range.startsWith('1'), `무반응인데 범위 ${s2.range}`)
    const shot = await save('IT-14_위험신호.png')
    await newPatient()
    return { detail: `경증 예시 + 수축기 85·SpO₂ 85 → ${s1.flags.join('·')}, 범위 ${s1.range} / 의식 무반응 → 범위 ${s2.range}`, shot }
  })

  await item('IT-16', '참고용 안내 상시 표시', async (check) => {
    for (const tab of ['근거와 한계', '사용 안내', '간호사 화면']) {
      await T(`T.tab('${tab}')`)
      check((await state()).disclaimer?.includes('교육·연구용'), `${tab} 탭에 안내 없음`)
    }
    const s = await loadExample('흉통')
    check(s.aiNote?.includes('AI는 참고용입니다'), '결과 보드 AI 안내 없음')
    await newPatient()
    return { detail: '세 탭 모두 하단 안내 표시, 계산 후 “AI는 참고용입니다” 추가 표시' }
  })

  await item('IT-18', '간호사 최종 판정과 범위 밖 사유', async (check) => {
    await loadExample('흉통')                       // 범위 2–2단계
    await T('T.chooseKtas(4)')
    const s1 = await state()
    check(s1.reasonSelect && s1.recheck, '범위 밖 선택에 사유 칸·재평가 문구 없음')
    await T(`T.click('확정하고 기록')`)
    const s2 = await state()
    check(s2.records === 0, '사유 없이 확정했는데 기록됨')
    await T(`T.chooseReason('additional')`)
    await T(`T.click('확정하고 기록')`)
    const s3 = await state()
    check(s3.records === 1, '사유 선택 후 기록 안 됨')
    await loadExample('흉통')
    await T('T.chooseKtas(2)')
    const s4 = await state()
    check(!s4.reasonSelect, '범위 안 단계인데 사유 칸 표시')
    await T(`T.click('확정하고 기록')`)
    check((await state()).records === 2, '범위 안 단계 확정이 기록 안 됨')
    return { detail: `범위 2–2에서 4단계 → 재평가 문구·사유 칸, 사유 없이 확정 → 기록 안 됨(“${s2.toast}”), 사유 선택 후 기록, 범위 안 2단계는 사유 없이 기록` }
  })

  await item('IT-19', '판정 기록 저장 (개인정보 항목 없음)', async (check) => {
    const keys = await T(`Object.keys(localStorage)`)
    const saved = await T(`JSON.parse(localStorage.getItem('${STORAGE_KEY}'))`)
    check(same(keys, [STORAGE_KEY]), `저장소 키 ${keys}`)
    check(saved.every((r) => same(Object.keys(r).sort(), RECORD_KEYS)), `기록 항목 ${Object.keys(saved[0]).sort()}`)
    await open()                                    // 새로고침
    const s = await state()
    check(s.records === saved.length, `새로고침 후 ${s.records}건 (기대 ${saved.length})`)
    return { detail: `새로고침 후 ${s.records}건 복원, 저장소 키 1개(${STORAGE_KEY}), 기록 항목 ${RECORD_KEYS.join('·')}만`, shot: await save('IT-19_판정기록.png') }
  })

  await item('IT-20', '기록 삭제·20건 유지·저장 실패', async (check) => {
    const n0 = (await state()).records
    await T(`(window.confirm = () => false, true)`)
    await T(`document.querySelector('.delete-record').click()`)
    check((await state()).records === n0, '삭제 취소인데 지워짐')
    await T(`(window.confirm = () => true, true)`)
    await T(`(document.querySelector('.delete-record').click(), T.settle())`)
    check((await state()).records === n0 - 1, '삭제 확인인데 남음')
    for (let i = 0; i < MAX_RECORDS + 2; i++) {
      await loadExample('경증')                     // 범위 4–4단계
      await T('T.chooseKtas(4)')
      await T(`T.click('확정하고 기록')`)
    }
    const n1 = (await state()).records
    check(n1 === MAX_RECORDS, `기록 ${n1}건 (기대 ${MAX_RECORDS})`)
    // 저장소 쓰기를 일부러 막고 확정 (D-02)
    await T(`(Storage.prototype.setItem = () => { throw new Error('저장 막힘') }, true)`)
    await loadExample('경증')
    await T('T.chooseKtas(4)')
    await T(`T.click('확정하고 기록')`)
    const s = await state()
    check(s.toast?.includes('기록했습니다'), '저장 실패 상황에서 확정 안내 없음')
    check(await T(`!!document.querySelector('.app-shell')`), '저장 실패 상황에서 화면이 멈춤')
    await open()                                    // setItem 원래대로
    return { detail: `삭제 확인 창 취소 → 유지, 확인 → 1건 삭제, ${MAX_RECORDS + 2}건 더 확정해도 ${n1}건 유지, 저장소 쓰기 예외에서도 화면 정상(“${s.toast}”)` }
  })

  await item('IT-22', '근거와 한계·사용 안내 탭', async (check) => {
    await T(`T.tab('근거와 한계')`)
    const text = await T('T.pageText()')
    for (const value of ['1,267건', '0.884', '90.9%', '0.641']) check(text.includes(value), `근거 탭에 ${value} 없음`)
    const shot = await save('IT-22_근거와한계.png')
    await T(`T.tab('사용 안내')`)
    const steps = await T(`document.querySelectorAll('.guide-step').length`)
    check(steps === 4, `사용 순서 ${steps}단계`)
    await T(`T.tab('간호사 화면')`)
    return { detail: `근거와 한계: 1,267건·AUROC 0.884·재현율 90.9%·특이도 0.641 / 사용 안내 ${steps}단계`, shot }
  })

  await item('IT-24', '모델 버전 표시', async (check) => {
    const s = await loadExample('흉통')
    check(/v\d/.test(s.modelStatus || ''), `모델 표시 “${s.modelStatus}”`)
    const jsonRequests = requests.filter((r) => r.url.endsWith('.json'))
    check(jsonRequests.length === 0, `모델 파일을 따로 내려받음 ${jsonRequests.map((r) => r.url)}`)
    await newPatient()
    return { detail: `결과 보드 머리 “${s.modelStatus}”, 모델 파일은 빌드에 포함(따로 받는 요청 0건)` }
  })

  await item('IT-27', '갱신 시간', async (check) => {
    await loadExample('흉통')
    // 맥박 값을 바꾼 순간부터 결과 보드가 바뀔 때까지 (10번)
    const times = await page.run(async (count) => {
      const input = [...document.querySelectorAll('label.field')].find((el) => el.textContent.includes('맥박')).querySelector('input')
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
      const panel = document.querySelector('.result-panel')
      const out = []
      for (let i = 0; i < count; i++) {
        const changed = new Promise((resolve) => {
          const obs = new MutationObserver(() => { obs.disconnect(); resolve(performance.now()) })
          obs.observe(panel, { subtree: true, childList: true, characterData: true, attributes: true })
        })
        const t0 = performance.now()
        setter.call(input, String(100 + i * 4))
        input.dispatchEvent(new Event('input', { bubbles: true }))
        out.push((await changed) - t0)
        await new Promise((r) => setTimeout(r, 50))
      }
      return out
    }, 10)
    const avg = times.reduce((a, b) => a + b, 0) / times.length
    const max = Math.max(...times)
    check(max < MAX_UPDATE_MS, `최대 ${max.toFixed(1)}ms`)
    await newPatient()
    return { detail: `맥박 10번 변경 → 결과 갱신 평균 ${avg.toFixed(1)}ms, 최대 ${max.toFixed(1)}ms (기준 ${MAX_UPDATE_MS}ms)` }
  })

  await item('IT-26', '입력값 외부 전송 없음', async (check) => {
    const origin = new URL(server.url).host
    const external = requests.filter((r) => !r.url.startsWith('data:') && new URL(r.url).host !== origin)
    const notAllowed = external.filter((r) => !ALLOWED_EXTERNAL_HOSTS.includes(new URL(r.url).host))
    const apiCalls = requests.filter((r) => r.type === 'Fetch' || r.type === 'XHR')
    const beacons = await T('window.__sendBeaconCount')
    check(notAllowed.length === 0, `허용 밖 외부 요청 ${notAllowed.map((r) => r.url).join(', ')}`)
    check(apiCalls.length === 0, `fetch·XHR 요청 ${apiCalls.length}건`)
    check(beacons === 0, `sendBeacon ${beacons}건`)
    const hosts = [...new Set(external.map((r) => new URL(r.url).host))]
    return { detail: `전체 시험 동안 요청 ${requests.length}건 중 fetch·XHR·sendBeacon 0건, 외부 요청은 글꼴(${hosts.join(', ') || '없음'})뿐` }
  })

  await item('IT-25', '빌드 결과 실행', async (check) => {
    const s = await loadExample('흉통')
    check(same(s.probs, EXPECTED['흉통'].probs), `빌드 결과 흉통 ${s.probs}`)
    await newPatient()
    return { detail: `npm run build 결과(dist)를 ${browser.browserName}에서 실행, 흉통 예시 ${s.probs.join('/')}%` }
  })

  // 좁은 화면은 마지막에 (창 크기를 바꾸므로)
  await item('IT-23', '좁은 화면 (375px)', async (check) => {
    await page.setViewport(375, 812, true)
    await open()
    await loadExample('흉통')
    const m = await page.run((minPx) => {
      const doc = document.scrollingElement
      const visible = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden' }
      const small = [...document.querySelectorAll('button, select')].filter(visible)
        .map((el) => ({ name: (el.getAttribute('aria-label') || el.textContent).trim().slice(0, 12), h: Math.round(el.getBoundingClientRect().height) }))
        .filter((x) => x.h < minPx)
      return { scroll: doc.scrollWidth - doc.clientWidth, menu: Math.round(document.querySelector('.mobile-menu').getBoundingClientRect().height), small }
    }, MIN_TOUCH_PX)
    check(m.scroll <= 0, `가로 스크롤 ${m.scroll}px`)
    const shot = await save('IT-23_좁은화면.png')
    const smallText = [...new Map(m.small.map((x) => [x.name, x])).values()].map((x) => `${x.name} ${x.h}`).join(', ')
    return {
      detail: `가로 스크롤 없음, ☰ 버튼 ${m.menu}px` + (m.small.length ? ` / ${MIN_TOUCH_PX}px 미만 버튼: ${smallText}px (D-04)` : ''),
      partial: m.small.length > 0,
      shot,
    }
  })

  await item('IT-01b', '시험 중 브라우저 콘솔 오류', async (check) => {
    check(consoleErrors.length === 0, `콘솔 오류 ${consoleErrors.length}건: ${consoleErrors.slice(0, 3).join(' | ')}`)
    return { detail: '전체 시험 동안 콘솔 오류 0건' }
  })

  await browser.close()
  server.close()
  writeReport(browser.browserName)
  return results.some((r) => r.result === '실패') ? 1 : 0
}

// ─────────────────────────────────────────────
// 결과 파일 (result.md, result.json)
// ─────────────────────────────────────────────
function writeReport(browserName) {
  const when = new Date().toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' })
  const count = (r) => results.filter((x) => x.result === r).length
  const lines = [
    '# 통합시험 자동 확인 결과',
    '',
    `- 실행: ${when} (한국 시간)`,
    `- 환경: Node.js ${process.version}, ${browserName} (headless), ${process.platform}`,
    '- 대상: `npm run build` 결과(dist)를 내장 웹서버로 띄워 확인',
    `- 결과: 통과 ${count('통과')} · 부분 통과 ${count('부분 통과')} · 실패 ${count('실패')} (전체 ${results.length})`,
    '- 자동 확인 대상 아님: IT-28(팀 외 사용성), IT-29(기준값 파일 확인), IT-30(재학습 후 모델 성능)',
    '',
    '| ID | 항목 | 결과 | 확인 내용 | 캡처 |',
    '| --- | --- | --- | --- | --- |',
    ...results.map((r) => `| ${r.id} | ${r.title} | ${r.result} | ${r.detail.replace(/\|/g, '\\|')} | ${r.shot ? `[${r.shot}](${encodeURI(r.shot)})` : ''} |`),
    '',
  ]
  writeFileSync(join(OUT_DIR, 'result.md'), lines.join('\n'))
  writeFileSync(join(OUT_DIR, 'result.json'), JSON.stringify({ when, node: process.version, browser: browserName, results }, null, 2))
  console.log(`\n결과: 통과 ${count('통과')}, 부분 통과 ${count('부분 통과')}, 실패 ${count('실패')} → ${OUT_DIR}`)
}

main().then((code) => process.exit(code)).catch((error) => { console.error(error); process.exit(1) })
