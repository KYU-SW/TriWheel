"""전처리 후 학습 데이터(CSV) 내보내기: data.csv -> features.csv (모델 입력 26개 + KTAS_expert, KTAS_RN, 고위험 라벨 y)"""
from ktas_core import *
df=load(); X=build_X(df); out=X.copy(); out['KTAS_expert']=df.KTAS_expert.values; out['KTAS_RN']=df.KTAS_RN.values; out['y_high']=df.y.values
out.to_csv(path('features.csv'),index=False,encoding='utf-8'); print('저장 features.csv',out.shape)
