# model — 판정 모델 학습 코드

`triagehelp/src/model_12inputs.json`(웹 프로그램이 쓰는 모델)을 만든 학습·평가 코드입니다.
팀원(정인교)이 작성한 코드를 그대로 올렸고, 계산 부분은 고치지 않았습니다(`10_error_analysis.py`·`11_holdout_test.py`·`ANALYSIS.md`만 TriPle에서 추가).
`MODEL_SPEC.md`(팀원 작성 모델 설명서)는 사람 이름 한 줄만 가렸습니다.

> 교육·연구용입니다. 실제 진료에 쓸 수 없습니다.

## 1. 실행 방법

1. Python 3.10 이상과 라이브러리를 준비합니다.

   ```
   pip install -r requirements.txt
   ```

2. 학습 데이터 `data.csv`를 이 폴더(`model/`)에 둡니다. 데이터는 저장소에 올리지 않습니다(2절).
3. 전체를 한 번에 실행합니다. Windows에서는 한글 출력이 깨지지 않도록 UTF-8 모드를 켭니다.

   ```
   $env:PYTHONUTF8=1      # PowerShell (bash는 export PYTHONUTF8=1)
   python run_all.py
   ```

   전체 약 1분 30초가 걸립니다(개발 PC 기준). 실행하면 같은 폴더에 `features.csv`, `results_*.json`, `model_*.json`, `test_vectors.json`이 생깁니다.

## 2. 데이터

| 데이터 | 쓰는 곳 | 받는 곳 | 비고 |
| --- | --- | --- | --- |
| 한국 응급실 KTAS 데이터 1,267건 (`data.csv`) | 학습·교차검증 전체 | 원 출처: Moon SH 외, *PLoS One* 2019;14(9):e0216972 보충자료 S1. 팀원은 Kaggle에 올라온 사본(세미콜론 구분, latin1)을 사용 | 정답 = 전문가 판정 `KTAS_expert`. 이용 조건(라이선스) 원문 미열람 |
| MIMIC-IV-ED 데모 (`triage.csv`, `edstays.csv`, `diagnosis.csv`, `medrecon.csv`) | `05_mimic_checks.py`만 | PhysioNet MIMIC-IV-ED Demo | 없으면 05번은 건너뜀. 이번 재현 확인에서는 실행하지 않음 |

- 팀원 코드의 성능은 **5겹 층화 교차검증 3회 반복의 fold 평균**입니다. 학습에 쓰지 않은 고정 시험 데이터로 잰 값은 `11_holdout_test.py`(4절 아래)를 봅니다.
- MIMIC-IV-ED 데모는 미국 자료(ESI 5단계, 분류 체계가 KTAS와 다름)이고 222건뿐입니다. 결과는 **탐색적 확인**이며 외부 검증(외부 타당성 입증)이 아닙니다.

## 3. 파일

| 파일 | 하는 일 |
| --- | --- |
| `ktas_core.py` | 공통 코드: 데이터 읽기, 파생 변수(쇼크지수·MAP·맥압), 주호소 7종 분류(키워드), 위험 신호 규칙 7개, 로지스틱·순서형 학습, 모델 JSON 만들기 |
| `00_export_features_csv.py` | 전처리한 학습 데이터를 `features.csv`로 내보내기 |
| `01_cv_binary.py` | 고위험(KTAS 1~2) 선별 교차검증: 로지스틱 vs 부스팅, 위험 신호 규칙 단독 |
| `02_ordinal_sim.py` | 5단계 순서형 모델, 후보 범위 기준, 간호사+AI 시뮬레이션 |
| `03_export_model.py` | 입력 26개 모델(`model_core.json`) 만들기, 입력 값 범위(`input_ranges.json`) |
| `05_mimic_checks.py` | 미국 표본(MIMIC-IV-ED 데모) 탐색적 확인 |
| `06_nine_input.py` | 항목별 제거 시험, 9개 입력 모델, 고위험 경고 기준 비교 |
| `07_input_options.py` | 입력 구성별 성능 비교 (12개 입력을 고른 근거) |
| `08_export_recommended.py` | 권장 입력 모델 `model_11inputs.json`·**`model_12inputs.json`** 만들기 |
| `09_test_vectors.py` | 브라우저 예측기(`predict.js`) 검증용 `test_vectors.json` 만들기 |
| `10_error_analysis.py` | **(TriPle 추가)** 5단계 일치율 미달 분석: 혼동 행렬, 후보 범위 정답 포함률, 환자 묶음별 일치율, 개선 후보 시험. 결과 해석은 [`ANALYSIS.md`](ANALYSIS.md). `run_all.py`에는 넣지 않았으므로 따로 실행 |
| `11_holdout_test.py` | **(TriPle 추가)** 고정 시험 데이터 분리 시험(통합시험 IT-30): 20% 층화 분리 → 80%로 다시 학습 → 시험 20%에서 측정, seed 20개 반복으로 흔들림 확인. `run_all.py`에는 넣지 않았으므로 따로 실행 |
| `run_all.py` | 위 스크립트(10·11번 제외)를 순서대로 실행 |
| `MODEL_SPEC.md` | 팀원 작성 모델 설명서 (계산식, 코드표, 성능, 주의 사항) |

## 4. 재현 확인 (2026-12-03)

저장소의 이 폴더만 빈 폴더에 복사하고 `data.csv`를 넣어 `python run_all.py`를 실행했습니다(05번은 MIMIC 파일이 없어 건너뜀).
환경: Windows 11, Python 3.14.3, pandas 3.1.0, numpy 2.5.4, scipy 1.18.1, scikit-learn 1.9.1.

| 항목 (12개 입력 모델) | 문서에 적은 값 | 다시 실행한 값 | 나오는 곳 |
| --- | --- | --- | --- |
| 고위험 선별 AUROC | 0.884 | 0.884 ± 0.032 | `07_input_options.py` |
| 고위험 재현율 / 특이도 | 0.909 / 0.641 | 0.909 / 0.641 | `07_input_options.py` |
| 5단계 일치율 | 60.5% | 60.5% | `08_export_recommended.py` |
| 5단계 과소 / 과대분류 | 22.7% / 16.8% | 22.7% / 16.8% | `08_export_recommended.py` |
| 간호사(KTAS_RN) 일치율·과소분류 (비교 기준) | 85.3% / 10.3% | 85.3% / 10.3% | `02_ordinal_sim.py` |

- 다시 만든 `model_12inputs.json`과 웹 프로그램의 `triagehelp/src/model_12inputs.json`은 항목 구성이 같고, 계수 최대 차이는 4.6e-6입니다(라이브러리 버전 차이로 보임).
- 두 모델로 `test_vectors.json`의 18개 사례를 계산해 비교하면 확률 최대 차이는 5.1e-7입니다. 화면에 나오는 % 값에는 영향이 없습니다.
- 5단계 일치율 60.5%는 목표(70% 이상)에 못 미칩니다. 그래서 화면은 단일 단계를 추천하지 않고, 단계별 확률과 후보 범위만 보여 주며 최종 단계는 간호사가 정합니다. 원인과 개선 방향은 [`ANALYSIS.md`](ANALYSIS.md)에 정리했습니다.

### 고정 시험 데이터 20% (`11_holdout_test.py`)

| 항목 | 시험 20% (seed 2026, 254건) | seed 20개 반복 평균 (범위) | 목표 (NFR-07) |
| --- | --- | --- | --- |
| 5단계 일치율 | 60.2% | 59.8% (54.3 ~ 64.6%) | 70% 이상 — 미달 |
| 과소 / 과대분류 | 22.4% / 17.3% | 23.7% / 16.5% | 10.3% 미만 — 미달 / 25% 이하 — 충족 |
| 고위험 재현율 | 0.959 | 0.895 (0.776 ~ 0.980) | 90% 이상 — 대표 분리는 충족, 분리에 따라 미달 |
| 고위험 AUROC / 특이도 | 0.874 / 0.629 | 0.882 / 0.660 | - |
| 간호사(KTAS_RN) 일치율 / 과소 | 85.8% / 11.0% | - | 비교 기준 |

- 교차검증 값과 거의 같아, 교차검증 수치가 지나치게 좋게 나온 것은 아님을 확인했습니다.
- 같은 연구 데이터에서 뗀 20%이므로 다른 병원 데이터에서의 성능(외부 검증)은 아닙니다.

## 5. 주의

- 코드표 일부(성별, 도착 수단 이름)는 값 분포로 판단한 **추정**입니다(`MODEL_SPEC.md` 3절).
- 위험 신호(Red flag) 기준값과 확인 질문은 **설계 예시**이며 임상 검토 전입니다.
- 팀원이 이전에 한 큰 데이터(예일 병원 공개 자료) 실험, 주호소 문장 모델 실험 코드는 이 폴더에 없습니다. 그 수치는 이 코드로 재현되지 않으므로 문서에 쓰지 않습니다.
- `03_export_model.py`는 옛 모델 `triage_model.json`이 같은 폴더에 있으면 비교하고, 없으면 그 부분을 건너뜁니다.
