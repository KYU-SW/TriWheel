"""predict.js 검증용: sklearn/학습 객체로 계산한 정답을 test_vectors.json에 저장 (JS 결과와 1e-9 이내로 같아야 함)."""
import json
from ktas_core import *
df=load(); X=build_X(df); y=df.y.values; kt=df.KTAS_expert.values
NINE=['Sex','Age','Mental','SBP','DBP','HR','RR','BT','Saturation','SI','MAP','PP']; ARR=[c for c in X if c.startswith('arr_')]
M={'model_core':list(X.columns),'model_9inputs':NINE,'model_12inputs':NINE+CC+ARR+['Pain','NRS_pain']}
T=[dict(Sex=2,Age=72,Injury=1,Mental=1,NRS_pain=8,SBP=88,DBP=54,HR=118,RR=26,BT=36.8,Saturation=88,cc=['chest'],arrival=2),
   dict(Sex=2,Age=58,Injury=2,Mental=1,NRS_pain=7,SBP=92,DBP=58,HR=112,RR=24,BT=36.4,Saturation=93,cc=['trauma'],arrival=2),
   dict(Sex=1,Age=29,Injury=1,Mental=1,NRS_pain=3,SBP=122,DBP=78,HR=76,RR=16,BT=36.6,Saturation=98,cc=['abdomen'],arrival=3),
   dict(Sex=2,Age=60,Mental=2,SBP=150,HR=95),                                    # 빈 값이 많은 경우
   dict(Sex=1,Age=45,Mental=1,SBP=118,DBP=76,HR=88,RR=18,BT=36.7),               # 화면 9개 입력(산소포화도 없음)
   dict(Sex=2,Age=80,Injury=2,Mental=3,NRS_pain=0,SBP=70,DBP=40,HR=130,RR=32,BT=35.2,Saturation=85,cc=['neuro','abdomen'],arrival=4)]
def row(i):
    r={k:(i[k] if i.get(k) is not None else np.nan) for k in ['Sex','Age','Injury','Mental','NRS_pain','SBP','DBP','HR','RR','BT','Saturation']}
    r['Pain']=np.nan if i.get('NRS_pain') is None else float(i['NRS_pain']>0)
    hr,sbp,dbp=i.get('HR'),i.get('SBP'),i.get('DBP'); r['SI']=hr/sbp if hr and sbp else np.nan; r['MAP']=(sbp+2*dbp)/3 if sbp and dbp else np.nan; r['PP']=sbp-dbp if sbp and dbp else np.nan
    for k in GROUPS: r['cc_'+k]=1.0 if k in (i.get('cc') or []) else 0.0
    for k in [1,2,3,4]: r[f'arr_{k}']=(1.0 if min(i['arrival'],4)==k else 0.0) if i.get('arrival') is not None else np.nan
    return r
out=[]
for name,cols in M.items():
    pkg,(imp,sc,m,w)=fit_package(X[cols],y,kt); json.dump(pkg,open(path(name+'.json'),'w'),ensure_ascii=True,indent=1) if name!='model_core' else None
    for j,i in enumerate(T):
        r=pd.DataFrame([row(i)])[cols]; z=float(m.decision_function(r)[0]); Z=sc.transform(imp.transform(r)); pk=probs(w,Z,5)[0]
        out.append(dict(model=name,case=j,input=i,expected=dict(z=z,pHigh=float(expit(pkg['platt']['a']*z+pkg['platt']['b'])),alert=bool(z>=pkg['threshold']['z']),ktasProbs=pk.tolist())))
json.dump(out,open(path('test_vectors.json'),'w'),indent=1); print('저장 test_vectors.json',len(out),'건')
