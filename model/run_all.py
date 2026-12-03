"""한 번에 실행: python run_all.py   (data.csv 필수. triage.csv, edstays.csv, diagnosis.csv, medrecon.csv가 있으면 미국 표본 검증도 실행)"""
import subprocess, sys, os, time
os.chdir(os.path.dirname(os.path.abspath(__file__)))
mimic=all(os.path.exists(f) for f in ['triage.csv','edstays.csv','diagnosis.csv','medrecon.csv'])
steps=[('00_export_features_csv.py','전처리 후 데이터 내보내기'),('01_cv_binary.py','고위험 선별 교차검증'),('02_ordinal_sim.py','5단계, 후보 범위, 간호사+AI 시뮬레이션'),('03_export_model.py','최종 모델 재학습과 기존 JSON 대조, 입력 범위'),
       ('05_mimic_checks.py','미국 표본 검증'),('06_nine_input.py','항목별 제거 시험, 9개 입력 모델, 고위험 경고 기준 비교'),('07_input_options.py','입력 구성별 성능'),('08_export_recommended.py','권장 입력 모델 11/12개'),('09_test_vectors.py','predict.js 검증 데이터')]
for f,desc in steps:
    if f.startswith('05') and not mimic: print('[건너뜀]',f,'(미국 표본 파일 없음)'); continue
    print(f'\n=== {f}: {desc} ===',flush=True); t=time.time()
    if subprocess.run([sys.executable,f]).returncode: print('실패:',f); sys.exit(1)
    print(f'({time.time()-t:.0f}초)')
print('\n완료. JS 검증은: node test_predict.js')
