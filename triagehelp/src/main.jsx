import { useEffect, useMemo, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { COMPLAINTS, EXAMPLES, EMPTY_PATIENT, KTAS } from './data.js'
import { MODEL_STATUS } from './modelAdapter.js'
import { calculate, complaintLabel, formatRange, getRangeWarnings, hasCoreInput } from './triageEngine.js'
import './styles.css'

const STORAGE_KEY = 'triagehelp.records.v1'
const clone = (value) => JSON.parse(JSON.stringify(value))

function App() {
  const [patient, setPatient] = useState(clone(EMPTY_PATIENT))
  const [sensitivity, setSensitivity] = useState('normal')
  const [activeTab, setActiveTab] = useState('nurse')
  const [checkedQuestions, setCheckedQuestions] = useState({})
  const [records, setRecords] = useState(() => {
    try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]') } catch { return [] }
  })
  const [selectedKtas, setSelectedKtas] = useState('')
  const [outsideReason, setOutsideReason] = useState('')
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [toast, setToast] = useState('')

  const computed = useMemo(() => hasCoreInput(patient) ? calculate(patient, sensitivity, checkedQuestions) : null, [patient, sensitivity, checkedQuestions])
  const warnings = useMemo(() => getRangeWarnings(patient), [patient])
  const urgentMismatch = computed && selectedKtas && Number(selectedKtas) > computed.aiRange[1]
  const outsideRange = computed && selectedKtas && (Number(selectedKtas) < computed.aiRange[0] || Number(selectedKtas) > computed.aiRange[1])

  // [TriPle 수정 D-02] 저장소를 쓸 수 없는 환경(사이트 데이터 차단 등)에서도 화면이 멈추지 않게 한다.
  // 저장에 실패하면 기록은 이 화면을 연 동안만 유지된다 (NFR-05).
  useEffect(() => {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(records)) } catch { /* 저장 실패는 무시 */ }
  }, [records])
  useEffect(() => {
    if (!toast) return undefined
    const timer = window.setTimeout(() => setToast(''), 3400)
    return () => window.clearTimeout(timer)
  }, [toast])

  const update = (key, value) => setPatient((current) => ({ ...current, [key]: value }))
  const loadExample = (example) => {
    setPatient(clone(example)); setCheckedQuestions({}); setSelectedKtas(''); setOutsideReason(''); setActiveTab('nurse'); setSidebarOpen(false)
    setToast(`${example.label} 예시를 불러왔습니다. 가상 환자 데이터입니다.`)
  }
  const resetPatient = () => {
    setPatient(clone(EMPTY_PATIENT)); setCheckedQuestions({}); setSelectedKtas(''); setOutsideReason(''); setSidebarOpen(false)
  }
  const newPatient = () => { resetPatient(); setToast('새 환자 입력을 시작합니다.') }
  const deleteRecord = (recordId) => {
    const target = records.find((record) => record.id === recordId)
    if (!target || !window.confirm(`${target.time} ${target.complaint} 기록을 삭제할까요?`)) return
    setRecords((current) => current.filter((record) => record.id !== recordId))
    setToast('환자 기록을 삭제했습니다.')
  }
  const toggleQuestion = (label) => setCheckedQuestions((current) => ({ ...current, [label]: !current[label] }))
  const confirmRecord = () => {
    if (!computed) { setToast('환자 정보를 먼저 입력해 주세요.'); return }
    if (!selectedKtas) { setToast('간호사 판정에서 최종 KTAS를 선택해 주세요.'); return }
    if (outsideRange && !outsideReason) { setToast('AI 후보 범위 밖 판정은 이유를 선택해 주세요.'); return }
    const next = {
      id: Date.now(), time: new Date().toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' }), complaint: complaintLabel(patient.chiefComplaint),
      range: formatRange(computed.aiRange), final: Number(selectedKtas), missing: computed.missing.missing.length,
    }
    setRecords((current) => [next, ...current].slice(0, 20)); resetPatient(); setToast(`최종 KTAS ${selectedKtas}단계로 기록했습니다.`)
  }

  return <div className={`app-shell ${sidebarOpen ? 'sidebar-is-open' : ''}`}>
    <Sidebar records={records} open={sidebarOpen} onClose={() => setSidebarOpen(false)} onNew={newPatient} onDelete={deleteRecord} />
    <main className="main-area">
      <header className="topbar">
        <button className="mobile-menu button-ghost" onClick={() => setSidebarOpen(true)} aria-label="환자 기록 열기">☰</button>
        <div className="top-actions">
          <label className="sensitivity-control"><span>경고 민감도</span><select value={sensitivity} onChange={(event) => setSensitivity(event.target.value)}><option value="normal">보통</option><option value="high">높음</option><option value="veryHigh">매우 높음</option></select></label>
          <button className="button-primary compact" onClick={newPatient}>＋ 새 환자</button>
        </div>
      </header>
      <div className="content-wrap">
        <section className="page-heading">
          <div className="eyebrow">EMERGENCY TRIAGE SUPPORT</div>
          <div className="heading-row"><div><h1>환자를 평가하세요</h1><p>입력한 값만으로 계산합니다. 최종 KTAS는 간호사가 확정합니다.</p></div><div className="heading-stamp"><span className="live-dot"></span> 브라우저에서만 계산</div></div>
        </section>
        <div className="tab-row" role="tablist">
          {[['nurse', '간호사 화면'], ['evidence', '근거와 한계'], ['guide', '사용 안내']].map(([id, label]) => <button key={id} className={activeTab === id ? 'active' : ''} onClick={() => setActiveTab(id)} role="tab" aria-selected={activeTab === id}>{label}</button>)}
        </div>
        {activeTab === 'nurse' && <>
          <section className="workspace-card">
            <div className="workspace-grid">
              <PatientForm patient={patient} update={update} warnings={warnings} />
              <ResultBoard computed={computed} patient={patient} checkedQuestions={checkedQuestions} toggleQuestion={toggleQuestion} onLoadExample={loadExample} />
            </div>
          </section>
          <BottomBar selectedKtas={selectedKtas} setSelectedKtas={setSelectedKtas} outsideReason={outsideReason} setOutsideReason={setOutsideReason} outsideRange={outsideRange} urgentMismatch={urgentMismatch} onConfirm={confirmRecord} disabled={!computed} />
        </>}
        {activeTab === 'evidence' && <EvidenceTab />}
        {activeTab === 'guide' && <GuideTab />}
        <div className="always-disclaimer"><span className="disclaimer-mark">i</span><strong>교육·연구용 프로토타입</strong> 실제 진료에 사용할 수 없습니다. AI는 참고용이며 단계 결정과 확정은 간호사가 합니다.</div>
      </div>
      {toast && <div className="toast" role="status">{toast}</div>}
    </main>
  </div>
}

function Sidebar({ records, open, onClose, onNew, onDelete }) {
  return <aside className={`sidebar ${open ? 'open' : ''}`}>
    <div className="brand-row"><div className="brand-mark">T</div><div><div className="brand-name">트리아지 평가 보조</div><div className="brand-sub">TriWheel · 간호사 화면</div></div><button className="sidebar-close" onClick={onClose} aria-label="사이드바 닫기">×</button></div>
    <div className="sidebar-heading"><h2>환자 기록</h2><span>{records.length}</span></div>
    <button className="new-patient-dashed" onClick={onNew}><span>＋</span> 새 환자 추가</button>
    <div className="record-list">{records.length === 0 ? <div className="empty-records"><div className="empty-record-icon">◌</div><p>아직 확정한 환자가 없습니다.</p><small>확정한 기록이 이곳에 남습니다.</small></div> : records.map((record) => <div className="record-item" key={record.id}><div className="record-top"><span>{record.time}</span><span className="record-dot" style={{ background: KTAS[record.final].color }}></span></div><div className="record-title-row"><strong>{record.complaint}</strong><button className="delete-record" onClick={() => onDelete(record.id)} aria-label={`${record.complaint} 기록 삭제`} title="기록 삭제">×</button></div><div className="record-meta"><span>AI {record.range}</span><span>최종 {record.final}단계</span></div></div>)}</div>
    <div className="sidebar-footer"><div className="security-line"><span>⌁</span> 서버 저장 없음</div><small>모든 입력은 이 브라우저에만 저장됩니다.</small></div>
  </aside>
}

function PatientForm({ patient, update, warnings }) {
  const fieldWarning = (key) => warnings.find((warning) => warning.key === key)
  return <div className="input-panel">
    <div className="panel-heading"><div><span className="section-kicker">01 · PATIENT INPUT</span><h2>환자 정보</h2></div><span className="required-note">* 필수에 가까운 기본값</span></div>
    <div className="form-grid">
      <Field label="나이" required warning={fieldWarning('age')}><input type="number" min="16" max="100" inputMode="numeric" placeholder="예: 52" value={patient.age} onChange={(e) => update('age', e.target.value)} /></Field>
      <Field label="성별" required><select value={patient.sex} onChange={(e) => update('sex', e.target.value)}><option value="">선택</option><option value="1">여성</option><option value="2">남성</option></select></Field>
      <Field label="의식 · AVPU" required><select value={patient.mental} onChange={(e) => update('mental', e.target.value)}><option value="">선택</option><option value="1">명료</option><option value="2">언어 반응</option><option value="3">통증 반응</option><option value="4">무반응</option></select></Field>
      <Field label="수축기혈압" suffix="mmHg" required warning={fieldWarning('sbp')}><input type="number" min="50" max="275" inputMode="numeric" placeholder="120" value={patient.sbp} onChange={(e) => update('sbp', e.target.value)} /></Field>
      <Field label="이완기혈압" suffix="mmHg" required warning={fieldWarning('dbp')}><input type="number" min="30" max="160" inputMode="numeric" placeholder="75" value={patient.dbp} onChange={(e) => update('dbp', e.target.value)} /></Field>
      <Field label="맥박" suffix="회/분" required warning={fieldWarning('hr')}><input type="number" min="30" max="150" inputMode="numeric" placeholder="80" value={patient.hr} onChange={(e) => update('hr', e.target.value)} /></Field>
      <Field label="호흡수" suffix="회/분" required warning={fieldWarning('rr')}><input type="number" min="10" max="40" inputMode="numeric" placeholder="18" value={patient.rr} onChange={(e) => update('rr', e.target.value)} /></Field>
      <Field label="체온" suffix="℃" required warning={fieldWarning('bt')}><input type="number" step="0.1" min="34" max="42" inputMode="decimal" placeholder="36.5" value={patient.bt} onChange={(e) => update('bt', e.target.value)} /></Field>
      <Field label="산소포화도" suffix="%" optional warning={fieldWarning('saturation')}><input type="number" min="20" max="100" inputMode="numeric" placeholder="선택 입력" value={patient.saturation} onChange={(e) => update('saturation', e.target.value)} /></Field>
      <Field label="통증 NRS" suffix="/ 10" required warning={fieldWarning('nrs')}><input type="number" min="0" max="10" inputMode="numeric" placeholder="통증 없으면 0" value={patient.nrs} onChange={(e) => update('nrs', e.target.value)} /></Field>
      <Field label="주호소" required wide><select value={patient.chiefComplaint} onChange={(e) => update('chiefComplaint', e.target.value)}><option value="">선택</option>{COMPLAINTS.map(([key, label]) => <option value={key} key={key}>{label}</option>)}</select></Field>
      <Field label="도착 수단" required wide><select value={patient.arrival} onChange={(e) => update('arrival', e.target.value)}><option value="">선택</option><option value="1">도보</option><option value="2">119 구급차</option><option value="3">자가용</option><option value="4">그 외</option></select></Field>
    </div>
    {warnings.length > 0 && <div className="range-warning"><span>!</span><div><strong>입력 범위를 확인하세요</strong><p>{warnings.map((warning) => `${warning.label} ${warning.min}–${warning.max}${warning.unit}`).join(' · ')} 밖이지만 계산은 계속합니다.</p></div></div>}
    <div className="subsection-divider"></div>
    <div className="additional-heading"><div><span className="section-kicker">02 · FOLLOW-UP</span><h3>추가 확인</h3></div><span>계산에는 사용하지 않음</span></div>
    <div className="form-grid compact-grid">
      <Field label="출혈 경향"><select value={patient.bleeding} onChange={(e) => update('bleeding', e.target.value)}><option value="unknown">미확인</option><option value="none">없음</option><option value="risk">항응고제·출혈 질환</option></select></Field>
      <Field label="사고 기전"><select value={patient.mechanism} onChange={(e) => update('mechanism', e.target.value)}><option value="unknown">미확인</option><option value="fall">낙상</option><option value="traffic">교통사고</option><option value="other">기타</option></select></Field>
      <Field label="증상 발생 시각"><input type="text" placeholder="예: 30분 전" value={patient.onset} onChange={(e) => update('onset', e.target.value)} /></Field>
      <Field label="기저질환"><input type="text" placeholder="없음 또는 질환명" value={patient.conditions} onChange={(e) => update('conditions', e.target.value)} /></Field>
    </div>
  </div>
}

function Field({ label, suffix, required, optional, warning, wide, children }) {
  return <label className={`field ${wide ? 'wide' : ''} ${warning ? 'has-warning' : ''}`}><span className="field-label">{label} {required && <i>*</i>}{optional && <em>선택</em>}</span><div className="field-control">{children}{suffix && <span className="field-suffix">{suffix}</span>}</div>{warning && <span className="field-warning-note">범위 {warning.min}–{warning.max}</span>}</label>
}

function ResultBoard({ computed, patient, checkedQuestions, toggleQuestion, onLoadExample }) {
  if (!computed) return <div className="result-panel blank-result"><div className="result-illustration"><span className="pulse-line">⌁</span><span className="cross-mark">+</span></div><h2>값을 입력하면 바로 계산합니다</h2><p>왼쪽 환자 정보를 입력하거나 아래 가상 환자 예시를 선택해 보세요.</p><div className="examples"><span>가상 환자 예시</span><div><button onClick={() => onLoadExample(EXAMPLES.accident)}>교통사고 환자</button><button onClick={() => onLoadExample(EXAMPLES.chest)}>흉통 환자</button><button onClick={() => onLoadExample(EXAMPLES.mild)}>경증 환자</button></div></div><div className="blank-note">입력값은 서버로 전송되지 않습니다.</div></div>
  const { prediction, redFlags, aiRange, evidence, missing } = computed
  return <div className="result-panel">
    <div className="result-heading"><div><span className="section-kicker">03 · SUPPORT BOARD</span><h2>평가 보조 결과</h2></div><div className="model-status"><span className="status-dot"></span>{MODEL_STATUS.source}</div></div>
    <div className="model-warning"><span>i</span><div><strong>참고용 결과</strong><p>{MODEL_STATUS.message}</p></div></div>
    <div className="alert-section"><div className="result-section-title"><span className="number-badge danger">1</span><h3>주의</h3>{redFlags.length > 0 && <span className="count-chip danger">Red Flag {redFlags.length}</span>}</div>{redFlags.length === 0 && !prediction.alert ? <div className="safe-line"><span>✓</span> 현재 입력에서 설계된 Red Flag가 감지되지 않았습니다.</div> : <div className="flag-list">{redFlags.map((flag) => <div className="flag-card" key={flag.label}><span className="flag-icon">!</span><div><strong>{flag.label}</strong><span>{flag.detail}</span></div></div>)}{prediction.alert && <div className="high-alert"><span>!</span><div><strong>고위험 경고</strong><p>{prediction.alertMessage}</p></div></div>}</div>}</div>
    <div className="result-section probability-section"><div className="result-section-title"><span className="number-badge purple">2</span><h3>KTAS 후보 확률</h3><span className="reference-label">AI 후보 범위(참고) <b>{formatRange(aiRange)}</b></span></div><div className="probability-list">{prediction.ktasProbs.map((probability, index) => { const stage = index + 1; return <div className={`probability-row ${stage >= aiRange[0] && stage <= aiRange[1] ? 'in-range' : ''}`} key={stage}><div className="stage-label"><span className="stage-color" style={{ background: KTAS[stage].color }}></span><b>{stage}</b><span>{KTAS[stage].title}</span></div><div className="probability-track"><div className="probability-fill" style={{ width: `${Math.round(probability * 100)}%`, background: KTAS[stage].color }}></div></div><strong className="probability-number">{Math.round(probability * 100)}%</strong></div> })}</div><p className="probability-note">하나의 단계를 추천하지 않습니다. 확률과 후보 범위를 함께 참고하세요.</p></div>
    <div className="result-section"><div className="result-section-title"><span className="number-badge teal">3</span><h3>판단 근거</h3><span className="muted-label">영향이 큰 상위 항목</span></div><div className="evidence-list">{evidence.map((item) => <div className="evidence-row" key={item.key}><span className={`direction ${item.arrow === '↑' ? 'up' : item.arrow === '↓' ? 'down' : ''}`}>{item.arrow}</span><span>{item.text}</span><strong>{item.status}</strong></div>)}</div></div>
    <div className="result-section info-section"><div className="result-section-title"><span className="number-badge orange">4</span><h3>확인할 정보</h3><span className="progress-label">정보 수집 {Math.max(0, 14 - missing.missing.length + missing.complete)}/{14 + missing.questions.length}</span></div>{missing.missing.length > 0 && <div className="missing-list"><span>비어 있는 항목</span>{missing.missing.map((item) => <b key={item}>{item}</b>)}</div>}<div className="question-list">{missing.questions.map((question) => <label key={question.label} className={question.checked ? 'checked' : ''}><input type="checkbox" checked={question.checked} onChange={() => toggleQuestion(question.label)} /><span className="fake-check">✓</span>{question.label}</label>)}</div></div>
    <div className="ai-note"><span>✦</span><span><strong>AI는 참고용입니다.</strong> 단계 결정과 확정은 간호사가 합니다.</span></div>
  </div>
}

function BottomBar({ selectedKtas, setSelectedKtas, outsideReason, setOutsideReason, outsideRange, urgentMismatch, onConfirm, disabled }) {
  return <div className="bottom-bar"><div className="decision-block"><span className="decision-label">간호사 판정 <small>최종 KTAS</small></span><div className="ktas-selector">{[1, 2, 3, 4, 5].map((stage) => <button key={stage} className={selectedKtas === String(stage) ? 'selected' : ''} onClick={() => setSelectedKtas(String(stage))} disabled={disabled} style={{ '--stage-color': KTAS[stage].color }}><b>{stage}</b><span>{KTAS[stage].title}</span></button>)}</div></div><div className="confirm-actions">{urgentMismatch && <div className="recheck-warning"><span>!</span> AI가 더 긴급한 단계를 제안합니다. 재평가를 고려하세요.</div>}{outsideRange && <select className="reason-select" value={outsideReason} onChange={(e) => setOutsideReason(e.target.value)}><option value="">범위 밖 사유 선택 *</option><option value="additional">추가 문진·관찰 반영</option><option value="more-urgent">임상 판단상 더 긴급</option><option value="less-urgent">임상 판단상 덜 긴급</option><option value="other">기타</option></select>}<button className="button-primary confirm-button" onClick={onConfirm} disabled={disabled}>확정하고 기록 <span>→</span></button></div></div>
}

function EvidenceTab() {
  return <section className="info-page"><div className="info-hero"><span className="section-kicker">EVIDENCE & LIMITS</span><h2>근거를 알고, 한계를 함께 보세요.</h2><p>이 도구는 간호사의 초기 정보 수집을 돕기 위한 교육·연구용 프로토타입입니다. 결과를 단독으로 해석하거나 진료에 사용하지 마세요.</p></div><div className="stats-grid"><Stat value="1,267건" label="국내 응급실 데이터" /><Stat value="0.884" label="고위험 선별 AUROC" /><Stat value="90.9%" label="재현율" /><Stat value="24%" label="경고 약" /></div><div className="evidence-columns"><InfoBlock title="데이터와 성능"><p>국내 응급실 1,267건(고위험 246건), 5겹 교차검증 3회 반복.</p><p>고위험 선별(12입력 모델): AUROC 0.884, 재현율 0.909, 특이도 0.641.</p><p>Red Flag 단독 양성예측도 67.5%(국내), 85.7%(미국 표본).</p></InfoBlock><InfoBlock title="시뮬레이션 참고"><p>간호사 + AI 시뮬레이션(경고 민감도 보통): 과소분류 10.3% → 4.0%, 경고 약 24%.</p><p>간호사가 AI 제안을 모두 따른다고 가정한 값이며 실제 효과는 사용성 검증이 필요합니다.</p><p>후보 범위(민감도 매우 높음): 과소분류 8.4%, 정답 포함 81.9%.</p></InfoBlock><InfoBlock title="한계와 출처"><p>AI 단독 정확도 약 62%, 미국 응급실 표본에서 AUROC 0.75로 낮아져 병원별 재보정이 필요합니다.</p><p>Red Flag 기준과 질문 목록은 설계 예시이며 임상 검토 전입니다. 단일 공개 데이터에 기반합니다.</p><p className="source-line">출처: 대한응급의학회 KTAS위원회(ktas.org), Park 외 J Korean Med Sci 2019;34(28):e189.</p></InfoBlock></div></section>
}
function Stat({ value, label }) { return <div className="stat-card"><strong>{value}</strong><span>{label}</span></div> }
function InfoBlock({ title, children }) { return <article className="info-block"><h3>{title}</h3>{children}</article> }

function GuideTab() {
  return <section className="info-page guide-page"><div className="info-hero"><span className="section-kicker">QUICK GUIDE</span><h2>입력하고, 확인하고, 간호사가 확정합니다.</h2><p>이 화면은 응급실 초기 트리아지에서 확인할 정보를 한곳에 모아 보여 주는 보조 화면입니다.</p></div><div className="guide-steps"><GuideStep number="01" title="환자 정보 입력"><p>나이, 의식, 활력징후, 통증, 주호소와 도착 수단을 입력하세요. 산소포화도는 비워 둘 수 있습니다.</p></GuideStep><GuideStep number="02" title="경고와 후보 범위 확인"><p>Red Flag와 고위험 경고는 확률과 별도로 표시됩니다. AI 후보 범위는 하나의 단계를 뜻하지 않습니다.</p></GuideStep><GuideStep number="03" title="확인할 정보 체크"><p>비어 있는 기본 항목과 주호소별 질문을 확인하고, 추가 문진이 끝난 항목을 체크하세요.</p></GuideStep><GuideStep number="04" title="최종 KTAS 확정"><p>간호사 판정을 직접 선택합니다. AI 후보 범위 밖이면 판단 이유를 선택한 뒤 확정하고 기록하세요.</p></GuideStep></div><div className="guide-callout"><span>!</span><div><strong>항상 기억하세요</strong><p>교육·연구용 프로토타입이며 실제 진료에 쓸 수 없습니다. AI는 단계를 결정하지 않으며, 최종 KTAS는 간호사가 확정합니다.</p></div></div></section>
}
function GuideStep({ number, title, children }) { return <article className="guide-step"><span>{number}</span><div><h3>{title}</h3>{children}</div></article> }

createRoot(document.getElementById('root')).render(<App />)
