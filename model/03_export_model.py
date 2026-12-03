"""최종 모델(v0.1) 재학습 -> model_core.json. 기존 triage_model.json이 옆에 있으면 계수가 같은지 대조."""
import json,sys
from ktas_core import *
df=load(); X=build_X(df); y=df.y.values
pkg,(imp,sc,m,w)=fit_package(X,y,df.KTAS_expert.values)
json.dump(pkg,open(path('model_core.json'),'w'),ensure_ascii=True,indent=1)      # ASCII 이스케이프: 인코딩 문제 없음
print('저장 model_core.json | 변수',len(pkg['features']),'| 경보 기준',pkg['threshold'],'| Platt',pkg['platt'])
old=path('triage_model.json')
if os.path.exists(old):
    O=json.load(open(old,encoding='utf-8'))
    for k in ['median','mean','scale','coef','intercept']: print(f'대조 {k}: 최대 차이',np.max(np.abs(np.array(O[k],float)-np.array(pkg[k],float))))
    print('대조 순서형 beta/theta:',np.max(np.abs(np.array(O['ordinal']['beta'])-np.array(pkg['ordinal']['beta']))),np.max(np.abs(np.array(O['ordinal']['theta'])-np.array(pkg['ordinal']['theta']))),'| Platt/threshold:',abs(O['platt']['a']-pkg['platt']['a']),abs(O['threshold']['z']-pkg['threshold']['z']))
# 입력 범위(전처리 후 학습 데이터)
raw=['Age','SBP','DBP','HR','RR','BT','Saturation','NRS_pain','SI','MAP','PP']
rg={c:dict(n_missing=int(df[c].isna().sum()),min=float(df[c].min()),p1=float(df[c].quantile(.01)),median=float(df[c].median()),p99=float(df[c].quantile(.99)),max=float(df[c].max())) for c in raw}
json.dump(rg,open(path('input_ranges.json'),'w'),indent=1); print(pd.DataFrame(rg).T.round(2).to_string())
print('Sex',df.Sex.value_counts().to_dict(),'| Injury',df.Injury.value_counts().to_dict(),'| Mental',df.Mental.value_counts().to_dict(),'| Pain',df.Pain.value_counts().to_dict(),'| Arrival(원본)',df['Arrival mode'].value_counts().sort_index().to_dict())
# 순서형 부호 확인: 중앙값 환자
med=np.array(pkg['median']); zs=(med-np.array(pkg['mean']))/np.array(pkg['scale']); b=np.array(pkg['ordinal']['beta']); th=np.array(pkg['ordinal']['theta'])
def pr(xb): c=np.r_[0,expit(th-xb),1]; return np.diff(c)
print('중앙값 환자 5단계 확률(%) theta - beta.x :',(pr(zs@b)*100).round(1),' | theta + beta.x :',(pr(-zs@b)*100).round(1))
# 같은 계산을 sklearn 객체로 검증
Z=sc.transform(imp.transform(pd.DataFrame([med],columns=X.columns))); print('학습 객체(probs)로 계산      :',(probs(w,Z,5)[0]*100).round(1))
