"""12개 입력 모델의 5단계 일치율 미달 분석 (2026-12-03 추가, TriPle).

08_export_recommended.py와 같은 교차검증(5겹 층화, seed 7·11·23 평균)으로 얻은 예측을 가지고
  1. 혼동 행렬: 전문가 판정 × AI 최고 확률 단계 (간호사 판정과 비교)
  2. 단계별 일치율과 틀린 방향(과소·과대, 몇 단계 차이)
  3. 화면이 실제로 보여 주는 후보 범위의 정답 포함률 (경고 민감도 3단계)
  4. 확률 보정: 단계별 평균 예측 확률 vs 실제 비율
  5. 환자 묶음별 일치율 (주호소, 산소포화도 측정 여부, 나이, 도착 수단, 의식)
  6. 개선 후보 시험: 주호소 키워드 보완
  7. 개선 후보 시험: 단계 고르는 규칙(사전 확률 보정)
을 계산해 출력하고 results_error_analysis.json에 저장한다.
실행: python 10_error_analysis.py   (data.csv 필요, 1분 안팎)
"""
import json
import re

from ktas_core import *
from sklearn.model_selection import StratifiedKFold

SEEDS = [7, 11, 23]                     # 08_export_recommended.py와 같은 교차검증 seed
STAGES = [1, 2, 3, 4, 5]
SENSITIVITY = {'보통': (0.5, 0.7), '높음': (0.4, 0.7), '매우 높음': (0.33, 0.7)}   # 화면 경고 민감도 (qc, qm)

# 12개 입력 모델의 특징 (08_export_recommended.py의 model_12inputs와 같음)
NINE = ['Sex', 'Age', 'Mental', 'SBP', 'DBP', 'HR', 'RR', 'BT', 'Saturation', 'SI', 'MAP', 'PP']
ARR = ['arr_1', 'arr_2', 'arr_3', 'arr_4']
COLS_12 = NINE + CC + ARR + ['Pain', 'NRS_pain']

# 개선 후보: 7종 키워드에 빠져 있던 표현 (2026-11-27 데이터 확인에서 찾은 것)
EXTRA_KEYWORDS = {
    'neuro': r'motor weakness|\bha\b|\bloc\b|cpr',
    'dyspnea': r'hemoptysis',
    'trauma': r'\blac\b|lac\.',
}


def cv_probs(X, kt, cols):
    """교차검증 예측 확률 (환자 수 × 5단계). 각 환자는 자기를 뺀 데이터로 학습한 모델로 예측된다."""
    P = np.zeros((len(X), 5))
    for seed in SEEDS:
        for tr, te in StratifiedKFold(5, shuffle=True, random_state=seed).split(X, kt):
            imp = SimpleImputer(strategy='median').fit(X.iloc[tr][cols])
            sc = StandardScaler().fit(imp.transform(X.iloc[tr][cols]))
            w = fit(sc.transform(imp.transform(X.iloc[tr][cols])), kt[tr], 5)
            P[te] += probs(w, sc.transform(imp.transform(X.iloc[te][cols])), 5) / len(SEEDS)
    return P


def confusion(truth, pred):
    """혼동 행렬: 행 = 전문가 판정 1~5, 열 = 예측 1~5"""
    return [[int(((truth == a) & (pred == b)).sum()) for b in STAGES] for a in STAGES]


def summary(truth, pred):
    """일치율·과소·과대 (%). 과소 = 예측이 정답보다 덜 긴급(번호가 큼)"""
    return dict(n=int(len(truth)),
                agree=round(float((pred == truth).mean() * 100), 1),
                under=round(float((pred > truth).mean() * 100), 1),
                over=round(float((pred < truth).mean() * 100), 1),
                within1=round(float((abs(pred - truth) <= 1).mean() * 100), 1),
                under2=round(float((pred - truth >= 2).mean() * 100), 1))


def candidate_range(P, floor, qc, qm):
    """화면의 후보 범위 계산(predict.js range와 같은 규칙): [긴급 쪽 끝, 덜 긴급 쪽 끝]"""
    cum = np.cumsum(P, 1)
    level = lambda q: np.where((cum >= q).any(1), (cum >= q).argmax(1) + 1, 5)
    kc = np.minimum(level(qc), floor)
    km = np.maximum(level(qm), kc)
    return kc, km


def print_matrix(title, M):
    print(f'\n{title}  (행 = 전문가 판정, 열 = 예측)')
    print('        ' + ''.join(f'{f"예측{b}":>7}' for b in STAGES) + '    합계  단계 일치율')
    for a, row in zip(STAGES, M):
        total = sum(row)
        print(f'  정답{a} ' + ''.join(f'{v:>7}' for v in row) + f'  {total:>6}  {row[a - 1] / total * 100:6.1f}%')


def main():
    df = load()
    X = build_X(df)
    kt = df.KTAS_expert.values
    rn = df.KTAS_RN.values
    floor = rf_floor(df, redflags(df).max(axis=1).values)
    out = {}

    # ── 1·2. 혼동 행렬과 일치율 ─────────────────────────
    P = cv_probs(X, kt, COLS_12)
    ai = P.argmax(1) + 1
    out['dataset'] = {'n': int(len(df)), 'expert_dist': {s: int((kt == s).sum()) for s in STAGES}}
    out['ai'] = summary(kt, ai) | {'confusion': confusion(kt, ai)}
    out['nurse'] = summary(kt, rn) | {'confusion': confusion(kt, rn)}
    print('전문가 판정 분포:', out['dataset']['expert_dist'])
    print_matrix('[1] AI(최고 확률 단계) 혼동 행렬', out['ai']['confusion'])
    print_matrix('[1] 간호사(KTAS_RN) 혼동 행렬 (비교 기준)', out['nurse']['confusion'])
    for who in ['ai', 'nurse']:
        s = out[who]
        print(f"  {who:5s} 일치율 {s['agree']}% 과소 {s['under']}% (2단계 이상 {s['under2']}%) 과대 {s['over']}% ±1단계 {s['within1']}%")

    # 틀린 곳이 어디에 몰려 있는지: 이웃 단계(3↔4 등) 혼동 비율
    wrong = ai != kt
    pairs = {}
    for a, b in zip(kt[wrong], ai[wrong]):
        key = f'{min(a, b)}↔{max(a, b)}'
        pairs[key] = pairs.get(key, 0) + 1
    out['ai']['wrong_pairs'] = dict(sorted(pairs.items(), key=lambda x: -x[1]))
    print('\n[2] AI가 틀린', int(wrong.sum()), '건의 단계 쌍:', out['ai']['wrong_pairs'])

    # ── 3. 화면 후보 범위 ─────────────────────────────
    out['range'] = {}
    print('\n[3] 화면 후보 범위 (위험 신호 하한은 학습 코드 7개 규칙으로 근사)')
    for name, (qc, qm) in SENSITIVITY.items():
        kc, km = candidate_range(P, floor, qc, qm)
        r = dict(contains=round(float(((kt >= kc) & (kt <= km)).mean() * 100), 1),
                 under=round(float((kt < kc).mean() * 100), 1),
                 over=round(float((kt > km).mean() * 100), 1),
                 width=round(float((km - kc + 1).mean()), 2),
                 single=round(float((km == kc).mean() * 100), 1))
        out['range'][name] = r
        print(f"  {name:6s} 정답 포함 {r['contains']}% 과소 {r['under']}% 과대 {r['over']}% 평균 후보 수 {r['width']} (한 단계만 {r['single']}%)")

    # ── 4. 확률 보정 ────────────────────────────────
    out['calibration'] = {s: dict(mean_prob=round(float(P[:, s - 1].mean() * 100), 1),
                                  actual=round(float((kt == s).mean() * 100), 1),
                                  argmax_share=round(float((ai == s).mean() * 100), 1)) for s in STAGES}
    print('\n[4] 단계별 평균 예측 확률 vs 실제 비율 vs 최고 확률로 고른 비율 (%)')
    for s, c in out['calibration'].items():
        print(f"  {s}단계: 평균 확률 {c['mean_prob']:5.1f} | 실제 {c['actual']:5.1f} | 최고 확률 단계로 뽑힌 비율 {c['argmax_share']:5.1f}")

    # ── 5. 환자 묶음별 일치율 ───────────────────────────
    cc_none = (df[CC].sum(axis=1) == 0)
    groups = {
        '주호소 7종 해당': ~cc_none, '주호소 기타(7종 키워드 없음)': cc_none,
        '산소포화도 측정': df.Saturation.notna(), '산소포화도 없음': df.Saturation.isna(),
        '65세 미만': df.Age < 65, '65세 이상': df.Age >= 65,
        '119 구급차 도착': df['Arrival mode'] == 2, '그 외 도착': df['Arrival mode'] != 2,
        '의식 명료(A)': df.Mental == 1, '의식 V·P·U': df.Mental >= 2,
        '간호사도 틀림(KTAS_RN ≠ 전문가)': rn != kt, '간호사 맞음': rn == kt,
    }
    out['subgroups'] = {}
    print('\n[5] 환자 묶음별 AI 일치율')
    for name, mask in groups.items():
        m = np.asarray(mask)
        s = summary(kt[m], ai[m])
        out['subgroups'][name] = s
        print(f"  {name:28s} {s['n']:5d}명  일치율 {s['agree']:5.1f}%  과소 {s['under']:5.1f}%  과대 {s['over']:5.1f}%")

    # ── 6. 개선 후보: 주호소 키워드 보완 ─────────────────────
    cc_text = df.Chief_complain.astype(str).str.lower()
    X2 = X.copy()
    changed = 0
    for group, pattern in EXTRA_KEYWORDS.items():
        hit = cc_text.str.contains(pattern, regex=True)
        changed += int((hit & (X2['cc_' + group] == 0)).sum())
        X2.loc[hit, 'cc_' + group] = 1
    P2 = cv_probs(X2, kt, COLS_12)
    out['keyword_fix'] = summary(kt, P2.argmax(1) + 1) | {'changed_flags': changed}
    k = out['keyword_fix']
    print(f"\n[6] 주호소 키워드 보완 시험: 표시가 바뀐 경우 {changed}건 → 일치율 {k['agree']}% (기존 {out['ai']['agree']}%), 과소 {k['under']}%, 과대 {k['over']}%")

    # ── 7. 개선 후보: 단계 고르는 규칙 바꾸기 (모델은 그대로) ─────────────
    # 확률을 단계 비율(사전 확률)^a 로 나눈 뒤 가장 큰 단계를 고른다. a=0이면 지금 방식(최고 확률).
    prior = np.array([(kt == s).mean() for s in STAGES])
    out['decision_rule'] = {}
    print('\n[7] 단계 고르는 규칙 시험: 확률 ÷ (단계 비율)^a 중 최대')
    for a in [0, 0.5, 1.0]:
        pick = (P / prior ** a).argmax(1) + 1
        s = summary(kt, pick)
        s['stage_recall'] = {st: round(float((pick[kt == st] == st).mean() * 100), 1) for st in STAGES}
        out['decision_rule'][str(a)] = s
        print(f"  a={a}: 일치율 {s['agree']}% 과소 {s['under']}% 과대 {s['over']}% | 단계별 일치율 {s['stage_recall']}")

    json.dump(out, open(path('results_error_analysis.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print('\n저장 results_error_analysis.json')


if __name__ == '__main__':
    main()
