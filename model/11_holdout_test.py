"""20% 고정 시험 데이터 분리 시험 (2026-12-03 추가, TriPle) — 통합시험 IT-30 대체.

병원 데이터 재학습(IT-30)을 하기 전에, 지금 데이터로 같은 절차를 미리 해 본다.
  1. data.csv를 전문가 판정(KTAS_expert) 비율을 유지해 학습 80% / 시험 20%로 나눈다(층화, seed 2026).
  2. 학습 80%만으로 웹 프로그램과 같은 방식(fit_package)의 12개 입력 모델을 만든다.
  3. 학습에 쓰지 않은 시험 20%에서 고위험 선별(AUROC·재현율·특이도)과 5단계 일치율·과소·과대분류,
     화면 후보 범위의 정답 포함률을 잰다. 간호사 판정(KTAS_RN)도 같은 시험 데이터로 비교한다.
  4. 나누는 방법에 따라 수치가 얼마나 흔들리는지 보려고 seed 20개로 같은 절차를 반복한다.
결과는 출력하고 results_holdout.json에 저장한다. 시험 데이터 행 번호도 함께 저장해 다시 확인할 수 있게 한다.
실행: python 11_holdout_test.py   (data.csv 필요, 1~2분)
"""
import json

from ktas_core import *
from sklearn.metrics import roc_auc_score
from sklearn.model_selection import train_test_split

MAIN_SEED = 2026                        # 대표 분리 seed (결과서에 적는 값)
REPEAT_SEEDS = list(range(1, 21))       # 흔들림 확인용 seed 20개
TEST_SIZE = 0.20
SENSITIVITY = {'보통': (0.5, 0.7), '높음': (0.4, 0.7), '매우 높음': (0.33, 0.7)}   # 화면 경고 민감도 (qc, qm)

# 12개 입력 모델의 특징 (08_export_recommended.py의 model_12inputs와 같음)
NINE = ['Sex', 'Age', 'Mental', 'SBP', 'DBP', 'HR', 'RR', 'BT', 'Saturation', 'SI', 'MAP', 'PP']
ARR = ['arr_1', 'arr_2', 'arr_3', 'arr_4']
COLS_12 = NINE + CC + ARR + ['Pain', 'NRS_pain']


def apply_package(pkg, X):
    """모델 JSON 값만으로 계산 (predict.js와 같은 순서): 중앙값 채움 → 표준화 → 고위험 z, 5단계 확률"""
    v = X[pkg['features']].to_numpy(dtype=float)
    v = np.where(np.isnan(v), np.array(pkg['median']), v)
    Z = (v - np.array(pkg['mean'])) / np.array(pkg['scale'])
    z = Z @ np.array(pkg['coef']) + pkg['intercept']
    p_high = expit(pkg['platt']['a'] * z + pkg['platt']['b'])           # 보정한 고위험 확률
    beta, theta = np.array(pkg['ordinal']['beta']), np.array(pkg['ordinal']['theta'])
    c = expit(theta[None, :] - (Z @ beta)[:, None])
    c = np.c_[np.zeros(len(Z)), c, np.ones(len(Z))]
    return z, p_high, np.clip(np.diff(c, axis=1), 1e-9, 1)


def candidate_range(P, floor, qc, qm):
    """화면 후보 범위 (predict.js range와 같은 규칙): [긴급 쪽 끝, 덜 긴급 쪽 끝]"""
    cum = np.cumsum(P, 1)
    level = lambda q: np.where((cum >= q).any(1), (cum >= q).argmax(1) + 1, 5)
    kc = np.minimum(level(qc), floor)
    return kc, np.maximum(level(qm), kc)


def pct(x):
    return round(float(np.mean(x) * 100), 1)


def evaluate(df, X, seed):
    """seed 하나로 80/20 분리 → 학습 → 시험 20% 지표"""
    kt = df.KTAS_expert.values
    tr, te = train_test_split(np.arange(len(df)), test_size=TEST_SIZE, stratify=kt, random_state=seed)
    pkg, _ = fit_package(X.iloc[tr][COLS_12], df.y.values[tr], kt[tr], version=f'holdout-seed{seed}')
    z, p_high, P = apply_package(pkg, X.iloc[te])

    y_te, k_te = df.y.values[te], kt[te]
    alert = z >= pkg['threshold']['z']                                     # 학습 데이터로 정한 경고 기준
    pick = P.argmax(1) + 1
    floor = rf_floor(df.iloc[te], redflags(df.iloc[te]).max(axis=1).values)
    r = dict(seed=seed, n_train=int(len(tr)), n_test=int(len(te)), n_test_high=int(y_te.sum()),
             auroc=round(float(roc_auc_score(y_te, z)), 3),
             recall=round(float(alert[y_te == 1].mean()), 3),
             specificity=round(float((~alert)[y_te == 0].mean()), 3),
             threshold_p=pkg['threshold']['p_cal'],
             agree=pct(pick == k_te), under=pct(pick > k_te), over=pct(pick < k_te),
             nurse_agree=pct(df.KTAS_RN.values[te] == k_te), nurse_under=pct(df.KTAS_RN.values[te] > k_te),
             range={})
    for name, (qc, qm) in SENSITIVITY.items():
        kc, km = candidate_range(P, floor, qc, qm)
        r['range'][name] = dict(contains=pct((k_te >= kc) & (k_te <= km)), under=pct(k_te < kc))
    return r, te


def main():
    df = load()
    X = build_X(df)

    main_result, test_rows = evaluate(df, X, MAIN_SEED)
    print(f'[대표 분리 seed {MAIN_SEED}] 학습 {main_result["n_train"]}건 / 시험 {main_result["n_test"]}건 (고위험 {main_result["n_test_high"]}건)')
    print(f'  고위험 선별: AUROC {main_result["auroc"]} 재현율 {main_result["recall"]} 특이도 {main_result["specificity"]} (경고 기준 p ≥ {main_result["threshold_p"]})')
    print(f'  5단계: 일치율 {main_result["agree"]}% 과소 {main_result["under"]}% 과대 {main_result["over"]}% | 간호사 일치율 {main_result["nurse_agree"]}% 과소 {main_result["nurse_under"]}%')
    for name, v in main_result['range'].items():
        print(f'  후보 범위 {name:6s}: 정답 포함 {v["contains"]}% 범위 기준 과소 {v["under"]}%')

    print(f'\n[흔들림 확인] seed {REPEAT_SEEDS[0]}~{REPEAT_SEEDS[-1]} ({len(REPEAT_SEEDS)}회)')
    runs = [evaluate(df, X, s)[0] for s in REPEAT_SEEDS]
    keys = ['auroc', 'recall', 'specificity', 'agree', 'under', 'over']
    spread = {k: dict(mean=round(float(np.mean([r[k] for r in runs])), 3), sd=round(float(np.std([r[k] for r in runs], ddof=1)), 3),
                      min=float(min(r[k] for r in runs)), max=float(max(r[k] for r in runs))) for k in keys}
    for k, s in spread.items():
        print(f'  {k:12s} 평균 {s["mean"]} ± {s["sd"]} (최소 {s["min"]}, 최대 {s["max"]})')

    out = dict(main=main_result, main_test_rows=[int(i) for i in sorted(test_rows)], repeat=spread, repeat_runs=runs)
    json.dump(out, open(path('results_holdout.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print('\n저장 results_holdout.json')


if __name__ == '__main__':
    main()
